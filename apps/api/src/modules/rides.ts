import {
  emergencyContactSchema,
  favouriteSchema,
  finishRideSchema,
  liveShareSchema,
  pointsSchema,
  ridePlanSchema,
  rideSettingsSchema,
  saveRideSchema,
  startRideSchema,
  trackStats,
  type GpsPoint,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db';
import type { RidePoint } from '../generated/prisma/client';
import { horseAccess, userNames } from '../lib/access';
import { conflict, notFound, route } from '../lib/http';
import { accountFor, tellContact } from '../lib/rides';
import { toUtc } from '../lib/time';
import { logHorseEvent } from '../lib/training';

const sha = (token: string) => createHash('sha256').update(token).digest('hex');
const toPoint = (p: RidePoint): GpsPoint => ({ seq: p.seq, segment: p.segment, t: p.at.getTime(), lat: p.lat, lng: p.lng, accuracy: p.accuracy, altitude: p.altitude, altitudeAccuracy: p.altitudeAccuracy, speed: p.speed });
const pointsOf = async (rideId: string) => (await db.ridePoint.findMany({ where: { rideId }, orderBy: { seq: 'asc' } })).map(toPoint);

async function ownRide(userId: string, id: string) {
  const ride = await db.ride.findUnique({ where: { id } });
  if (!ride || ride.userId !== userId) throw notFound();
  return ride;
}

async function recalculate(rideId: string) {
  await db.ride.update({ where: { id: rideId }, data: trackStats(await pointsOf(rideId)) });
}

/** Para, której uczestnikiem jest użytkownik. */
async function myPair(userId: string, pairId: string) {
  const pair = await db.pair.findFirst({ where: { id: pairId, status: 'ACTIVE', OR: [{ riderId: userId }, { trainerId: userId }] } });
  if (!pair) throw notFound();
  return pair;
}

const myHorse = async (userId: string, horseId: string) => {
  if (!(await horseAccess(userId, horseId))?.write.has('TRAINING')) throw notFound();
};

async function ownContacts(userId: string, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((i): i is string => Boolean(i)))];
  if ((await db.emergencyContact.count({ where: { userId, id: { in: wanted } } })) !== wanted.length) throw notFound();
}

export function rideRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/rides', {}, async ({ user }) => {
    const [rides, plans, contacts, routes, shares, setting, horses, pairs, planned] = await Promise.all([
      db.ride.findMany({ where: { userId: user.id }, orderBy: { startedAt: 'desc' }, take: 300 }),
      db.ridePlan.findMany({ where: { userId: user.id, status: { not: 'CANCELLED' } }, orderBy: { departAt: 'desc' }, take: 50 }),
      db.emergencyContact.findMany({ where: { userId: user.id }, orderBy: { name: 'asc' } }),
      db.favouriteRoute.findMany({ where: { userId: user.id }, orderBy: { name: 'asc' } }),
      db.liveShare.findMany({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } } }),
      db.rideSetting.findUnique({ where: { userId: user.id } }),
      db.horse.findMany({ where: { OR: [{ people: { some: { userId: user.id } } }, { grants: { some: { userId: user.id, revokedAt: null, write: { has: 'TRAINING' } } } }] }, select: { id: true, name: true } }),
      db.pair.findMany({ where: { status: 'ACTIVE', OR: [{ riderId: user.id }, { trainerId: user.id }] } }),
      db.trainingSession.findMany({ where: { riderId: user.id, status: 'PLANNED' }, orderBy: { date: 'asc' }, take: 30 }),
    ]);
    const allHorses = await db.horse.findMany({ where: { id: { in: [...rides, ...plans].flatMap((r) => (r.horseId ? [r.horseId] : [])).concat(pairs.map((p) => p.horseId)) } }, select: { id: true, name: true } });
    const horseName = (id: string | null) => [...horses, ...allHorses].find((h) => h.id === id)?.name ?? null;
    const riders = await userNames(pairs.map((p) => p.riderId));
    const contactName = (id: string) => contacts.find((c) => c.id === id)?.name ?? '—';
    // Plany, które ktoś mi udostępnił (kontakt z moim adresem e-mail).
    const me = await db.user.findUnique({ where: { id: user.id } });
    const asContact = me?.emailVerified ? await db.emergencyContact.findMany({ where: { email: me.email } }) : [];
    const shared = await db.ridePlan.findMany({
      where: { status: { in: ['PLANNED', 'STARTED'] }, OR: [{ contactId: { in: asContact.map((c) => c.id) } }, { sharedWith: { hasSome: asContact.map((c) => c.id) } }] },
    });
    const owner = await userNames(shared.map((s) => s.userId));
    return {
      horses,
      pairs: pairs.map((p) => ({ id: p.id, horseId: p.horseId, label: `${horseName(p.horseId)} · ${riders(p.riderId)}`, hasTrainer: Boolean(p.trainerId) })),
      planned: planned.map((s) => ({ id: s.id, label: `${s.date} ${s.plan ?? s.type}` })),
      rides: rides.map((r) => ({ ...r, horse: horseName(r.horseId) })),
      plans: plans.map((p) => ({ ...p, horse: horseName(p.horseId), sharedNames: p.sharedWith.map(contactName), contact: p.contactId ? contactName(p.contactId) : null })),
      shared: shared.map((p) => ({ id: p.id, owner: owner(p.userId), startPlace: p.startPlace, route: p.route, returnAt: p.returnAt, status: p.status })),
      contacts,
      routes,
      shares: shares.map((s) => ({ id: s.id, rideId: s.rideId, expiresAt: s.expiresAt, recipients: s.recipients.map(contactName) })),
      retentionDays: setting?.retentionDays ?? null,
    };
  });

  route(app, 'POST', '/v1/rides', { body: startRideSchema }, async ({ user, body }) => {
    const existing = await db.ride.findUnique({ where: { id: body.id } });
    if (existing) {
      if (existing.userId !== user.id) throw notFound();
      return { id: existing.id };
    }
    const pair = body.pairId ? await myPair(user.id, body.pairId) : null;
    const horseId = pair?.horseId ?? body.horseId;
    if (horseId && !pair) await myHorse(user.id, horseId);
    if (body.planId) {
      const { count } = await db.ridePlan.updateMany({ where: { id: body.planId, userId: user.id, status: { in: ['PLANNED', 'STARTED'] } }, data: { status: 'STARTED' } });
      if (!count) throw notFound();
    }
    await db.ride.createMany({ data: [{ ...body, horseId, userId: user.id, startedAt: new Date(body.startedAt) }], skipDuplicates: true });
    return { id: body.id };
  });

  // Paczki punktów z telefonu; powtórzona paczka niczego nie dubluje.
  route(app, 'POST', '/v1/rides/:id/points', { body: pointsSchema }, async ({ user, params, body }) => {
    const ride = await ownRide(user.id, params.id!);
    await db.ridePoint.createMany({
      data: body.points.map(({ t, ...p }) => ({ ...p, rideId: ride.id, at: new Date(t) })),
      skipDuplicates: true,
    });
    await recalculate(ride.id);
  });

  route(app, 'POST', '/v1/rides/:id/finish', { body: finishRideSchema }, async ({ user, params, body }) => {
    const ride = await ownRide(user.id, params.id!);
    await db.ride.update({ where: { id: ride.id }, data: { status: 'FINISHED', endedAt: new Date(body.endedAt), totalSeconds: body.totalSeconds } });
    await recalculate(ride.id);
  });

  // Zapis w dzienniku: nowy wpis albo wykonanie zaplanowanego treningu.
  route(app, 'POST', '/v1/rides/:id/save', { body: saveRideSchema }, async ({ user, params, body }) => {
    const ride = await ownRide(user.id, params.id!);
    if (ride.status !== 'FINISHED') throw conflict('RIDE_ACTIVE');
    if (ride.sessionId) return { sessionId: ride.sessionId };
    const pairId = body.pairId ?? ride.pairId;
    const pair = pairId ? await myPair(user.id, pairId) : null;
    const horseId = pair?.horseId ?? ride.horseId;
    const minutes = Math.max(1, Math.round(ride.totalSeconds / 60));
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(ride.startedAt);
    const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }).format(ride.startedAt);
    const data = { horseId, pairId: pair?.id ?? null, minutes, date, time, intensity: body.intensity, note: body.note, status: 'DONE' };
    let session;
    if (body.sessionId) {
      const planned = await db.trainingSession.findFirst({ where: { id: body.sessionId, riderId: user.id, status: 'PLANNED' } });
      if (!planned) throw notFound();
      session = await db.trainingSession.update({ where: { id: planned.id }, data: { ...data, horseId: horseId ?? planned.horseId, pairId: data.pairId ?? planned.pairId } });
    } else {
      session = await db.trainingSession.create({
        data: { ...data, type: ride.type, plan: ride.goal, riderId: pair?.riderId ?? user.id, trainerId: pair?.trainerId ?? null, createdById: user.id },
      });
    }
    await db.ride.update({ where: { id: ride.id }, data: { sessionId: session.id, horseId, pairId: session.pairId, shareWithTrainer: body.shareWithTrainer } });
    await logHorseEvent(session, user.id, `Jazda z GPS – ${(ride.distanceM / 1000).toFixed(1)} km, ${minutes} min`);
    return { sessionId: session.id };
  });

  // Ślad widzi właściciel oraz – tylko za zgodą – trener z wpisu w dzienniku.
  route(app, 'GET', '/v1/rides/:id', {}, async ({ user, params }) => {
    const ride = await db.ride.findUnique({ where: { id: params.id! } });
    const session = ride?.sessionId ? await db.trainingSession.findUnique({ where: { id: ride.sessionId } }) : null;
    const mine = ride?.userId === user.id;
    if (!ride || !(mine || (ride.shareWithTrainer && session?.trainerId === user.id))) throw notFound();
    return { ...ride, mine, points: await pointsOf(ride.id) };
  });
  route(app, 'GET', '/v1/shared-rides', {}, async ({ user }) => {
    const sessions = await db.trainingSession.findMany({ where: { trainerId: user.id }, select: { id: true } });
    const rides = await db.ride.findMany({ where: { sessionId: { in: sessions.map((s) => s.id) }, shareWithTrainer: true }, orderBy: { startedAt: 'desc' } });
    const name = await userNames(rides.map((r) => r.userId));
    return rides.map((r) => ({ id: r.id, rider: name(r.userId), startedAt: r.startedAt, distanceM: r.distanceM }));
  });
  route(app, 'POST', '/v1/rides/:id/unshare', {}, async ({ user, params }) => {
    const ride = await ownRide(user.id, params.id!);
    await db.ride.update({ where: { id: ride.id }, data: { shareWithTrainer: false } });
  });
  route(app, 'DELETE', '/v1/rides/:id', {}, async ({ user, params }) => {
    const ride = await ownRide(user.id, params.id!);
    await db.$transaction(async (tx) => {
      await tx.liveShare.deleteMany({ where: { rideId: ride.id } });
      await tx.ride.delete({ where: { id: ride.id } });
      if (ride.sessionId) {
        await tx.horseEvent.deleteMany({ where: { sourceKey: `session:${ride.sessionId}` } });
        await tx.trainingSession.deleteMany({ where: { id: ride.sessionId } });
      }
    });
  });
  route(app, 'PUT', '/v1/ride-settings', { body: rideSettingsSchema }, async ({ user, body }) => {
    await db.rideSetting.upsert({ where: { userId: user.id }, create: { userId: user.id, ...body }, update: body });
  });

  route(app, 'POST', '/v1/favourite-routes', { body: favouriteSchema }, async ({ user, body }) => {
    const ride = await ownRide(user.id, body.rideId);
    const points = (await pointsOf(ride.id)).map((p) => [p.lat, p.lng]);
    if (points.length < 2) throw conflict('NO_TRACK');
    await db.favouriteRoute.create({ data: { userId: user.id, name: body.name, distanceM: ride.distanceM, points } });
  });
  route(app, 'DELETE', '/v1/favourite-routes/:id', {}, async ({ user, params }) => {
    await db.favouriteRoute.deleteMany({ where: { id: params.id, userId: user.id } });
  });

  route(app, 'POST', '/v1/contacts', { body: emergencyContactSchema }, async ({ user, body }) => {
    if (!body.phone && !body.email) throw conflict('CONTACT_EMPTY');
    await db.emergencyContact.create({ data: { ...body, email: body.email?.toLowerCase() ?? null, userId: user.id } });
  });
  route(app, 'DELETE', '/v1/contacts/:id', {}, async ({ user, params }) => {
    await db.emergencyContact.deleteMany({ where: { id: params.id, userId: user.id } });
  });

  route(app, 'POST', '/v1/ride-plans', { body: ridePlanSchema }, async ({ user, body }) => {
    const departAt = toUtc(body.departAt);
    const returnAt = toUtc(body.returnAt);
    if (returnAt <= departAt) throw conflict('BAD_RANGE');
    if (body.horseId) await myHorse(user.id, body.horseId);
    await ownContacts(user.id, [body.contactId, ...body.sharedWith]);
    if (body.routeId && !(await db.favouriteRoute.count({ where: { id: body.routeId, userId: user.id } }))) throw notFound();
    const plan = await db.ridePlan.create({ data: { ...body, departAt, returnAt, userId: user.id } });
    for (const id of body.sharedWith) {
      await tellContact(id, `${user.name} udostępnia plan wyjazdu`, `Start: ${body.startPlace}, ${body.departAt}. Planowany powrót: ${body.returnAt}.`, '/rides', `ride-plan:${plan.id}:${id}`);
    }
    return { id: plan.id };
  });
  // Wyjazd bez nagrywania GPS i potwierdzenie bezpiecznego powrotu.
  for (const [action, from, to] of [
    ['start', ['PLANNED'], 'STARTED'],
    ['safe', ['PLANNED', 'STARTED'], 'SAFE'],
    ['cancel', ['PLANNED', 'STARTED'], 'CANCELLED'],
  ] as const) {
    route(app, 'POST', `/v1/ride-plans/:id/${action}`, {}, async ({ user, params }) => {
      const plan = await db.ridePlan.findFirst({ where: { id: params.id, userId: user.id } });
      if (!plan) throw notFound();
      const { count } = await db.ridePlan.updateMany({ where: { id: plan.id, status: { in: [...from] } }, data: { status: to } });
      if (!count) throw conflict('ALREADY_DONE');
      if (to === 'SAFE' && plan.alertedAt && plan.contactId) {
        await tellContact(plan.contactId, 'Powrót potwierdzony', `${user.name} potwierdził(a) bezpieczny powrót.`, '/notifications', `ride-safe:${plan.id}`);
      }
    });
  }

  // Udostępnianie pozycji: tylko na żądanie, na czas jednej jazdy.
  route(app, 'POST', '/v1/live-shares', { body: liveShareSchema }, async ({ user, body }) => {
    const ride = await ownRide(user.id, body.rideId);
    if (ride.status !== 'RECORDING') throw conflict('RIDE_FINISHED');
    await ownContacts(user.id, body.recipients);
    const token = randomBytes(32).toString('base64url');
    const share = await db.liveShare.create({
      data: { userId: user.id, rideId: ride.id, tokenHash: sha(token), recipients: body.recipients, expiresAt: new Date(Date.now() + body.hours * 3_600_000) },
    });
    for (const id of body.recipients) {
      await tellContact(id, `${user.name} udostępnia pozycję podczas jazdy`, `Link ważny ${body.hours} h.`, `/live/${token}`, `live:${share.id}:${id}`);
    }
    return { id: share.id, path: `/live/${token}` };
  });
  route(app, 'DELETE', '/v1/live-shares/:id', {}, async ({ user, params }) => {
    const { count } = await db.liveShare.updateMany({ where: { id: params.id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!count) throw notFound();
  });
  app.get<{ Params: { token: string } }>('/v1/public/live/:token', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const share = await db.liveShare.findUnique({ where: { tokenHash: sha(request.params.token) } });
    if (!share || share.revokedAt || share.expiresAt <= new Date()) return reply.code(404).send({ code: 'NOT_FOUND' });
    const ride = await db.ride.findUnique({ where: { id: share.rideId } });
    if (!ride) return reply.code(404).send({ code: 'NOT_FOUND' });
    const plan = ride.planId ? await db.ridePlan.findUnique({ where: { id: ride.planId } }) : null;
    const user = await db.user.findUnique({ where: { id: share.userId } });
    // Po zakończeniu jazdy nie pokazujemy już pozycji.
    const last = ride.status === 'RECORDING' ? await db.ridePoint.findFirst({ where: { rideId: ride.id }, orderBy: { seq: 'desc' } }) : null;
    return {
      name: user?.name ?? '',
      status: ride.status,
      returnAt: plan?.returnAt ?? null,
      expiresAt: share.expiresAt,
      position: last ? { lat: last.lat, lng: last.lng, accuracy: last.accuracy, at: last.at } : null,
    };
  });
}
