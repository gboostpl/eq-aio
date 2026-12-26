import { acceptSchema, appointmentSchema, connectSchema, proProfileSchema, proposeSchema, visitReportSchema, rolePermissions, visitDaySchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import type { Appointment } from '../generated/prisma/client';
import { audit, horseAccess, requireOrg, userNames } from '../lib/access';
import { addCharge, ruledPrice } from '../lib/billing';
import { allocationKeys, lockKeys } from '../lib/booking';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { notify } from '../lib/notify';
import { saveFile } from '../lib/storage';
import { localDate, toLocal, toUtc } from '../lib/time';
import { readUpload } from '../lib/upload';
import { insertBooking, release } from './bookings';
import { myClients } from './training';

const PRO_ORGS = ['TRAINING', 'PRACTICE'];
const PROVIDER_ROLES = ['OWNER', 'MANAGER', 'TRAINER', 'SPECIALIST'];
const ACCESS_DAYS = 30;

const costCategory: Record<string, string> = { TRAINER: 'TRAINING', VET: 'VET', FARRIER: 'FARRIER', PHYSIO: 'PHYSIO', DENTIST: 'VET', SADDLE_FITTER: 'EQUIPMENT' };
const healthKind: Record<string, string> = { VET: 'VET', FARRIER: 'FARRIER', PHYSIO: 'PHYSIO', EQUIPMENT: 'SADDLE' };

/** Klient praktyki – potrzebny do rozliczeń; powstaje przy pierwszej współpracy. */
async function ensureClient(organizationId: string, userId: string) {
  const key = { organizationId, userId };
  const existing = await db.membership.findUnique({ where: { organizationId_userId: key } });
  if (existing?.status === 'ACTIVE') return;
  await db.membership.upsert({
    where: { organizationId_userId: key },
    create: { ...key, role: 'CLIENT', permissions: [...rolePermissions.CLIENT], status: 'ACTIVE' },
    update: { role: 'CLIENT', permissions: [...rolePermissions.CLIENT], status: 'ACTIVE', endedAt: null },
  });
}

async function providerRole(userId: string, organizationId: string) {
  const m = await db.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  return m?.status === 'ACTIVE' && PROVIDER_ROLES.includes(m.role);
}

/** Czasowy wgląd w wybrane części kartoteki; właściciel może go cofnąć w „Dostęp”. */
async function shareHorse(a: Appointment, read: string[], by: string) {
  if (!a.horseId || !read.length) return;
  const access = await horseAccess(by, a.horseId);
  if (!access?.isOwner) return;
  const expiresAt = new Date((a.startsAt?.getTime() ?? Date.now()) + ACCESS_DAYS * 86_400_000);
  await db.sharingGrant.create({ data: { horseId: a.horseId, userId: a.providerId, read, write: [], expiresAt, createdById: by } });
  await audit(by, 'ACCESS_GRANTED', { horseId: a.horseId, detail: `${a.title}: ${read.join(', ')}` });
}

/** Termin zajmuje wykonawcę (i konia przy treningu) we wspólnym silniku rezerwacji. */
async function reserve(a: Appointment) {
  if (!a.startsAt) throw conflict('BAD_RANGE');
  const slot = {
    organizationId: a.organizationId,
    resourceIds: [],
    horseIds: a.kind === 'TRAINING' && a.horseId ? [a.horseId] : [],
    participantIds: [a.providerId],
    startsAt: a.startsAt,
    endsAt: new Date(a.startsAt.getTime() + a.minutes * 60_000),
    exclusive: false,
  };
  return db.$transaction(async (tx) => {
    await lockKeys(tx, allocationKeys(slot));
    const booking = await insertBooking(tx, slot, { userId: a.clientId, role: 'CLIENT', manage: true, staff: true }, {
      title: a.title, type: a.kind === 'TRAINING' ? 'TRAINING' : 'SERVICE', openForJoin: false, note: null, seriesId: null, requestKey: `appt:${a.id}`,
    });
    // Koszt rozlicza wizyta, nie rezerwacja.
    await tx.booking.update({ where: { id: booking.id }, data: { priceGrosze: null } });
    return booking.id;
  });
}

async function createAppointment(input: {
  organizationId: string; providerId: string; clientId: string; horseId: string | null; serviceTypeId: string; start: string | null;
  place: string | null; note: string | null; travel: number; status: string; createdById: string; hostOrgId?: string; share: string[];
}) {
  const service = await db.serviceType.findFirst({ where: { id: input.serviceTypeId, organizationId: input.organizationId, active: true } });
  if (!service) throw notFound();
  const org = await db.organization.findUniqueOrThrow({ where: { id: input.organizationId } });
  const profile = await db.proProfile.findUnique({ where: { userId: input.providerId } });
  const kind = org.type === 'TRAINING' || profile?.kinds[0] === 'TRAINER' ? 'TRAINING' : 'VISIT';
  const startsAt = input.start ? toUtc(input.start) : null;
  if (startsAt && startsAt < new Date()) throw conflict('IN_PAST');
  const date = startsAt ? localDate(startsAt) : localDate();
  const price = (await ruledPrice(db, org.id, service.id, input.clientId, date)) ?? service.priceGrosze;
  const { start: _, travel, share, ...data } = input;
  return db.appointment.create({
    data: {
      ...data, title: service.name, kind, category: costCategory[kind === 'TRAINING' ? 'TRAINER' : (profile?.kinds[0] ?? '')] ?? 'OTHER',
      startsAt, minutes: service.minutes, priceGrosze: price, travelGrosze: travel, shareRead: share,
    },
  });
}

async function load(userId: string, id: string) {
  const a = await db.appointment.findUnique({ where: { id } });
  if (!a || (a.clientId !== userId && a.providerId !== userId)) throw notFound();
  return { a, provider: a.providerId === userId };
}

const when = (a: Appointment) => (a.startsAt ? toLocal(a.startsAt) : 'termin do ustalenia');

export function visitRoutes(app: FastifyInstance) {
  route(app, 'PUT', '/v1/pro/profile', { body: proProfileSchema }, async ({ user, body }) => {
    await db.proProfile.upsert({ where: { userId: user.id }, create: { userId: user.id, ...body }, update: body });
  });

  /** Klient łączy się z praktyką kodem od specjalisty lub trenera. */
  route(app, 'POST', '/v1/pro/connect', { body: connectSchema }, async ({ user, body }) => {
    const org = await db.organization.findFirst({ where: { joinCode: body.joinCode, type: { in: PRO_ORGS } } });
    if (!org) throw notFound();
    await ensureClient(org.id, user.id);
    return { id: org.id };
  });

  route(app, 'GET', '/v1/visits', {}, async ({ user }) => {
    const memberships = await db.membership.findMany({ where: { userId: user.id, status: 'ACTIVE' }, include: { organization: true } });
    const practices = memberships.filter((m) => PRO_ORGS.includes(m.organization.type));
    const rows = await db.appointment.findMany({ where: { OR: [{ clientId: user.id }, { providerId: user.id }] }, orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }], take: 200 });
    const owners = await db.membership.findMany({ where: { organizationId: { in: practices.map((p) => p.organizationId) }, status: 'ACTIVE' }, include: { user: true } });
    const [services, profiles, horses, documents] = await Promise.all([
      db.serviceType.findMany({ where: { organizationId: { in: practices.map((p) => p.organizationId) }, active: true }, orderBy: { name: 'asc' } }),
      db.proProfile.findMany({ where: { userId: { in: [user.id, ...owners.map((o) => o.userId)] } } }),
      db.horse.findMany({ where: { id: { in: rows.flatMap((r) => (r.horseId ? [r.horseId] : [])) } } }),
      db.document.findMany({ where: { appointmentId: { in: rows.map((r) => r.id) }, deletedAt: null } }),
    ]);
    const name = await userNames(rows.flatMap((r) => [r.clientId, r.providerId]));
    // Konie klientów udostępnione wykonawcy lub widniejące w jego wizytach.
    const myHorses = await db.horse.findMany({
      where: { OR: [{ people: { some: { userId: user.id } } }, { grants: { some: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } } } }] },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const providerAt = practices.filter((p) => PROVIDER_ROLES.includes(p.role));
    return {
      me: user.id,
      profile: profiles.find((p) => p.userId === user.id) ?? null,
      providing: providerAt.map((p) => ({ id: p.organizationId, name: p.organization.name, joinCode: p.organization.joinCode })),
      clients: owners.filter((o) => o.role === 'CLIENT' && providerAt.some((p) => p.organizationId === o.organizationId)).map((o) => ({ id: o.userId, name: o.user.name, organizationId: o.organizationId })),
      // Praktyki, u których mogę zamówić usługę.
      practices: practices.map((p) => {
        const owner = owners.find((o) => o.organizationId === p.organizationId && o.role === 'OWNER');
        const profile = profiles.find((x) => x.userId === owner?.userId);
        return {
          id: p.organizationId, name: p.organization.name, mine: p.role !== 'CLIENT', kinds: profile?.kinds ?? [], headline: profile?.headline ?? null,
          services: services.filter((s) => s.organizationId === p.organizationId).map((s) => ({ id: s.id, name: s.name, priceGrosze: s.priceGrosze, minutes: s.minutes })),
        };
      }),
      horses: myHorses,
      appointments: rows.map((a) => {
        const provider = a.providerId === user.id;
        return {
          id: a.id, title: a.title, kind: a.kind, status: a.status, startsAt: a.startsAt?.toISOString() ?? null, minutes: a.minutes, place: a.place, note: a.note,
          priceGrosze: a.priceGrosze === null ? null : a.priceGrosze + a.travelGrosze, report: a.report, recommendations: a.recommendations, followUpOn: a.followUpOn,
          horseId: a.horseId, horse: horses.find((h) => h.id === a.horseId)?.name ?? null, client: name(a.clientId), provider: name(a.providerId), asProvider: provider,
          canPropose: provider && (a.status === 'REQUESTED' || a.status === 'PROPOSED'),
          canAccept: !provider && a.status === 'PROPOSED',
          canReport: provider && a.status === 'ACCEPTED',
          canCancel: ['REQUESTED', 'PROPOSED', 'ACCEPTED'].includes(a.status),
          documents: documents.filter((d) => d.appointmentId === a.id).map((d) => ({ id: d.id, title: d.fileName })),
        };
      }),
    };
  });

  route(app, 'POST', '/v1/visits', { body: appointmentSchema }, async ({ user, body }) => {
    const { organizationId } = body;
    const asProvider = await providerRole(user.id, organizationId);
    const clientId = asProvider && body.clientId ? body.clientId : user.id;
    await requireOrg(clientId, organizationId);
    let providerId = user.id;
    if (!asProvider) {
      const owner = await db.membership.findFirst({ where: { organizationId, role: 'OWNER', status: 'ACTIVE' } });
      if (!owner || !PRO_ORGS.includes((await db.organization.findUniqueOrThrow({ where: { id: organizationId } })).type)) throw notFound();
      providerId = owner.userId;
    }
    // Koń musi należeć do klienta (lub być przez niego prowadzony).
    if (body.horseId && !(await horseAccess(clientId, body.horseId))?.relationship) throw notFound();
    const a = await createAppointment({
      ...body, organizationId, providerId, clientId, createdById: user.id,
      share: asProvider ? [] : body.share,
      status: asProvider && body.start ? 'PROPOSED' : 'REQUESTED',
    });
    if (!asProvider) await shareHorse(a, a.shareRead, user.id);
    await notify([asProvider ? clientId : providerId], {
      title: asProvider ? 'Propozycja terminu' : 'Nowa prośba o wizytę', body: `${a.title}: ${when(a)}`, link: '/visits', key: `appt:${a.id}`,
    });
    return { id: a.id };
  });

  route(app, 'POST', '/v1/visits/:id/propose', { body: proposeSchema }, async ({ user, params, body }) => {
    const { a, provider } = await load(user.id, params.id!);
    if (!provider) throw forbidden();
    const startsAt = toUtc(body.start);
    if (startsAt < new Date()) throw conflict('IN_PAST');
    const { count } = await db.appointment.updateMany({
      where: { id: a.id, status: { in: ['REQUESTED', 'PROPOSED'] } },
      data: { status: 'PROPOSED', startsAt, ...(body.travel !== null && { travelGrosze: body.travel }) },
    });
    if (!count) throw conflict('ALREADY_DONE');
    await notify([a.clientId], { title: 'Propozycja terminu', body: `${a.title}: ${toLocal(startsAt)}`, link: '/visits', key: `appt-propose:${a.id}:${+startsAt}` });
  });

  route(app, 'POST', '/v1/visits/:id/accept', { body: acceptSchema }, async ({ user, params, body }) => {
    const { a, provider } = await load(user.id, params.id!);
    if (provider) throw forbidden();
    if (a.status !== 'PROPOSED') throw conflict('ALREADY_DONE');
    const bookingId = await reserve(a);
    await db.appointment.update({ where: { id: a.id }, data: { status: 'ACCEPTED', bookingId } });
    await shareHorse(a, body.share, user.id);
    await notify([a.providerId], { title: 'Termin zaakceptowany', body: `${a.title}: ${when(a)}`, link: '/visits', key: `appt-accept:${a.id}` });
  });

  route(app, 'POST', '/v1/visits/:id/cancel', {}, async ({ user, params }) => {
    const { a, provider } = await load(user.id, params.id!);
    const { count } = await db.appointment.updateMany({ where: { id: a.id, status: { in: ['REQUESTED', 'PROPOSED', 'ACCEPTED'] } }, data: { status: 'CANCELLED' } });
    if (!count) throw conflict('ALREADY_DONE');
    if (a.bookingId) await release(a.bookingId, 'CANCELLED', user.id).catch(() => {});
    await notify([provider ? a.clientId : a.providerId], { title: 'Odwołano termin', body: `${a.title}: ${when(a)}`, link: '/visits', key: `appt-cancel:${a.id}` });
  });

  // Wykonanie + raport: należność, wpis w historii konia i termin kontrolny – raz.
  route(app, 'POST', '/v1/visits/:id/report', { body: visitReportSchema }, async ({ user, params, body }) => {
    const { a, provider } = await load(user.id, params.id!);
    if (!provider) throw forbidden();
    if (a.startsAt && a.startsAt.getTime() - Date.now() > 3600_000) throw conflict('NOT_STARTED');
    const date = localDate(a.startsAt ?? new Date());
    await db.$transaction(async (tx) => {
      const { count } = await tx.appointment.updateMany({ where: { id: a.id, status: 'ACCEPTED' }, data: { ...body, status: 'DONE' } });
      if (!count) throw conflict('ALREADY_DONE');
      await addCharge(tx, {
        organizationId: a.organizationId, clientId: a.clientId, horseId: a.horseId, category: a.category, description: `${a.title} (${date})`,
        detail: a.travelGrosze ? 'w tym dojazd' : a.priceGrosze === null ? 'Do wyceny' : null,
        amountGrosze: (a.priceGrosze ?? 0) + a.travelGrosze, status: a.priceGrosze === null ? 'DRAFT' : 'OPEN', sourceKey: `appt:${a.id}`, date,
      });
      if (a.horseId) {
        await tx.horseEvent.create({
          data: {
            horseId: a.horseId, authorId: user.id, category: a.kind === 'TRAINING' ? 'TRAINING' : 'HEALTH', title: a.title,
            body: [body.report, body.recommendations].filter(Boolean).join('\n\n'), occurredAt: a.startsAt ?? new Date(), sourceKey: `appt:${a.id}`,
          },
        });
        if (a.kind === 'VISIT') {
          await tx.healthRecord.create({
            data: {
              horseId: a.horseId, authorId: user.id, kind: healthKind[a.category] ?? 'OBSERVATION', title: a.title, date,
              provider: user.name, description: [body.report, body.recommendations].filter(Boolean).join('\n\n'), nextDueDate: body.followUpOn,
            },
          });
        }
      }
    });
    if (a.kind === 'TRAINING' && a.horseId) {
      // Wpis w dzienniku; historia konia ma już wpis z wizyty.
      await db.trainingSession.create({
        data: { horseId: a.horseId, riderId: a.clientId, trainerId: a.providerId, date, minutes: a.minutes, type: 'OTHER', done: body.report, note: body.recommendations, createdById: a.providerId },
      });
    }
    await notify([a.clientId], { title: 'Raport i rozliczenie', body: a.title, link: '/visits', key: `appt-report:${a.id}` });
  });

  route(app, 'POST', '/v1/visits/:id/documents', {}, async ({ user, params, request }) => {
    const { a, provider } = await load(user.id, params.id!);
    if (!provider) throw forbidden();
    const { file } = await readUpload(request);
    await db.document.create({
      data: { appointmentId: a.id, uploadedById: user.id, category: 'HEALTH', title: file.fileName, fileName: file.fileName, mime: file.mime, size: file.data.length, storageKey: await saveFile(file.data) },
    });
  });

  /** Stajnia organizuje dzień (np. kowala): każdy właściciel dostaje własny termin do akceptacji. */
  route(app, 'POST', '/v1/orgs/:id/visit-day', { body: visitDaySchema }, async ({ user, params, body }) => {
    const stableId = params.id!;
    const stable = await requireOrg(user.id, stableId, 'stable.manage');
    const practice = await db.organization.findFirst({ where: { joinCode: body.joinCode, type: { in: PRO_ORGS } } });
    if (!practice) throw notFound();
    const owner = await db.membership.findFirst({ where: { organizationId: practice.id, role: 'OWNER', status: 'ACTIVE' } });
    const service = await db.serviceType.findFirst({ where: { id: body.serviceTypeId, organizationId: practice.id } });
    if (!owner || !service) throw notFound();
    const stays = await db.stay.findMany({ where: { organizationId: stableId, status: 'ACTIVE', horseId: { in: body.horseIds } } });
    if (stays.length !== new Set(body.horseIds).size) throw conflict('HORSE_NOT_BOARDED');
    let start = toUtc(body.start);
    for (const horseId of body.horseIds) {
      const stay = stays.find((s) => s.horseId === horseId)!;
      await ensureClient(practice.id, stay.requestedById);
      const a = await createAppointment({
        organizationId: practice.id, providerId: owner.userId, clientId: stay.requestedById, horseId, serviceTypeId: service.id, start: toLocal(start),
        place: stable.organization.name, note: null, travel: 0, status: 'PROPOSED', createdById: user.id, hostOrgId: stableId, share: [],
      });
      await notify([a.clientId], { title: 'Termin w stajni', body: `${a.title}: ${toLocal(start)} – zaakceptuj`, link: '/visits', key: `appt:${a.id}` });
      start = new Date(start.getTime() + service.minutes * 60_000);
    }
    await audit(user.id, 'VISIT_DAY', { organizationId: stableId, detail: `${service.name}: ${body.horseIds.length}` });
    return { count: body.horseIds.length };
  });

  /** Konie klienta, które mogę wskazać przy umawianiu – tylko identyfikator i imię. */
  route(app, 'GET', '/v1/pro/clients/:clientId/horses', {}, async ({ user, params }) => {
    if (!(await myClients(user.id)).some((c) => c.id === params.clientId)) throw notFound();
    return db.horse.findMany({
      where: { people: { some: { userId: params.clientId!, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  });

  route(app, 'GET', '/v1/pro/practice/:code', {}, async ({ params }) => {
    const practice = await db.organization.findFirst({ where: { joinCode: params.code!.toUpperCase(), type: { in: PRO_ORGS } } });
    if (!practice) throw notFound();
    const services = await db.serviceType.findMany({ where: { organizationId: practice.id, active: true } });
    return { name: practice.name, services: services.map((s) => ({ id: s.id, name: s.name })) };
  });
}
