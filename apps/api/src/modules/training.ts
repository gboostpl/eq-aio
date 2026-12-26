import { confirmSessionSchema, goalSchema, pairSchema, sessionSchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { horseAccess, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { notify } from '../lib/notify';
import { saveFile } from '../lib/storage';
import { canSeeSession, logHorseEvent, trainingHorses } from '../lib/training';
import { addDays, localDate } from '../lib/time';
import { readUpload } from '../lib/upload';

/** Klienci trenera: osoby z jego praktyk i szkółek, w których uczy. */
export async function myClients(userId: string) {
  const mine = await db.membership.findMany({ where: { userId, status: 'ACTIVE', role: { in: ['OWNER', 'MANAGER', 'TRAINER', 'SPECIALIST'] } } });
  const rows = await db.membership.findMany({
    where: { organizationId: { in: mine.map((m) => m.organizationId) }, status: 'ACTIVE', role: 'CLIENT' },
    include: { user: true },
  });
  return [...new Map(rows.map((r) => [r.userId, { id: r.userId, name: r.user.name }])).values()];
}

const isClientOf = async (providerId: string, clientId: string) => (await myClients(providerId)).some((c) => c.id === clientId);
const related = async (userId: string, horseId: string) => Boolean((await horseAccess(userId, horseId))?.relationship);
const typeNames: Record<string, string> = { DRESSAGE: 'Ujeżdżenie', JUMPING: 'Skoki', TRAIL: 'Teren', POLES: 'Drągi', CAVALETTI: 'Cavaletti', LUNGE: 'Lonża', GROUNDWORK: 'Praca z ziemi', WALK: 'Spacer', WALKER: 'Karuzela', CONDITIONING: 'Kondycja', REST: 'Odpoczynek', OTHER: 'Trening' };
const typeName = (type: string) => typeNames[type] ?? type;

async function horseNames(ids: (string | null)[]) {
  const rows = await db.horse.findMany({ where: { id: { in: ids.filter((i): i is string => Boolean(i)) } }, select: { id: true, name: true } });
  return (id: string | null) => rows.find((h) => h.id === id)?.name ?? null;
}

export function trainingRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/training', { query: z.object({ horseId: z.string().optional(), riderId: z.string().optional(), from: z.string().optional() }) }, async ({ user, query }) => {
    const today = localDate();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from ?? '') ? query.from! : addDays(today, -90);
    const horses = await trainingHorses(user.id);
    const rows = await db.trainingSession.findMany({
      where: {
        date: { gte: from },
        OR: [{ riderId: user.id }, { trainerId: user.id }, { createdById: user.id }, { horseId: { in: horses }, sealed: false }],
        ...(query.horseId && { horseId: query.horseId }),
        ...(query.riderId && { riderId: query.riderId }),
      },
      orderBy: [{ date: 'desc' }, { time: 'desc' }],
      take: 500,
    });
    const [pairs, goals, clients, documents] = await Promise.all([
      db.pair.findMany({ where: { OR: [{ riderId: user.id }, { trainerId: user.id }, { horseId: { in: horses } }], status: { not: 'ENDED' } } }),
      db.goal.findMany({ where: { OR: [{ userId: user.id }, { createdById: user.id }] }, orderBy: { createdAt: 'desc' } }),
      myClients(user.id),
      db.document.findMany({ where: { sessionId: { in: rows.map((r) => r.id) }, deletedAt: null } }),
    ]);
    const myHorses = await db.horse.findMany({
      where: { id: { in: [...horses, ...pairs.map((p) => p.horseId)] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const horseName = await horseNames([...rows.map((r) => r.horseId), ...pairs.map((p) => p.horseId), ...goals.map((g) => g.horseId)]);
    const name = await userNames([...rows.flatMap((r) => [r.riderId, r.trainerId]), ...pairs.flatMap((p) => [p.riderId, p.trainerId]), ...goals.map((g) => g.userId)]);

    const past = rows.filter((r) => r.date <= today);
    const done = past.filter((r) => r.status === 'DONE');
    const active = done.filter((r) => r.type !== 'REST');
    const planned = past.filter((r) => r.createdAt && (r.status === 'PLANNED' || r.plan));
    const group = <T>(list: T[], key: (r: T) => string, value: (r: T) => number) =>
      [...list.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + value(r)), new Map<string, number>())]
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);
    const weekStart = (date: string) => addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
    return {
      me: user.id,
      from,
      horses: myHorses,
      clients,
      sessions: rows.map((r) => ({
        ...r,
        horse: horseName(r.horseId),
        rider: name(r.riderId),
        trainer: r.trainerId ? name(r.trainerId) : null,
        canConfirm: r.status === 'PLANNED' && (r.riderId === user.id || r.trainerId === user.id || r.createdById === user.id),
        canEdit: r.createdById === user.id,
        media: documents.filter((d) => d.sessionId === r.id).map((d) => ({ id: d.id, title: d.fileName })),
      })),
      pairs: await Promise.all(
        pairs.map(async (p) => ({
          ...p,
          horse: horseName(p.horseId),
          rider: name(p.riderId),
          trainer: p.trainerId ? name(p.trainerId) : null,
          canConfirm: p.status === 'PENDING' && (await related(user.id, p.horseId)),
          canEdit: p.riderId === user.id || p.trainerId === user.id,
        })),
      ),
      goals: goals.map((g) => ({ ...g, horse: horseName(g.horseId), rider: name(g.userId) })),
      stats: {
        sessions: active.length,
        minutes: active.reduce((s, r) => s + r.minutes, 0),
        restDays: new Set(done.filter((r) => r.type === 'REST').map((r) => r.date)).size,
        planned: planned.length,
        plannedDone: planned.filter((r) => r.status === 'DONE').length,
        goalsDone: goals.filter((g) => g.status === 'DONE').length,
        goals: goals.length,
        byType: group(active, (r) => r.type, (r) => r.minutes),
        weeks: group(active, (r) => weekStart(r.date), () => 1).sort((a, b) => a.name.localeCompare(b.name)).slice(-12),
      },
    };
  });

  route(app, 'POST', '/v1/pairs', { body: pairSchema }, async ({ user, body }) => {
    const riderId = body.riderId ?? user.id;
    const trainerId = body.trainerId;
    const mine = await related(user.id, body.horseId);
    // Trener może zaproponować parę dla swojego klienta; właściciel konia ją potwierdza.
    const asTrainer = !mine && riderId !== user.id && (await isClientOf(user.id, riderId)) && (await related(riderId, body.horseId));
    if (!mine && !asTrainer) throw notFound();
    if (mine && riderId !== user.id && !(await isClientOf(user.id, riderId)) && !(await related(riderId, body.horseId))) throw notFound();
    const pair = await db.pair.create({
      data: { ...body, riderId, trainerId: asTrainer ? user.id : trainerId, status: mine ? 'ACTIVE' : 'PENDING', createdById: user.id },
    });
    await notify([riderId, trainerId].filter((id) => id !== user.id), { title: 'Nowa para sportowa', body: '', link: '/training', key: `pair:${pair.id}` });
    return { id: pair.id };
  });
  async function pairFor(userId: string, id: string) {
    const pair = await db.pair.findUnique({ where: { id } });
    if (!pair || (pair.riderId !== userId && pair.trainerId !== userId && !(await related(userId, pair.horseId)))) throw notFound();
    return pair;
  }
  route(app, 'PUT', '/v1/pairs/:id', { body: pairSchema }, async ({ user, params, body }) => {
    const pair = await pairFor(user.id, params.id!);
    const { discipline, level, goals, plan, notes } = body;
    await db.pair.update({ where: { id: pair.id }, data: { discipline, level, goals, plan, notes } });
  });
  route(app, 'POST', '/v1/pairs/:id/confirm', {}, async ({ user, params }) => {
    const pair = await pairFor(user.id, params.id!);
    if (!(await related(user.id, pair.horseId))) throw forbidden();
    await db.pair.update({ where: { id: pair.id }, data: { status: 'ACTIVE' } });
  });
  route(app, 'POST', '/v1/pairs/:id/end', {}, async ({ user, params }) => {
    const pair = await pairFor(user.id, params.id!);
    await db.pair.update({ where: { id: pair.id }, data: { status: 'ENDED' } });
  });

  route(app, 'POST', '/v1/training', { body: sessionSchema }, async ({ user, body }) => {
    const { repeatWeeks, pairId, date, ...data } = body;
    let { horseId, riderId } = data;
    let trainerId: string | null = null;
    if (pairId) {
      const pair = await pairFor(user.id, pairId);
      if (pair.status !== 'ACTIVE') throw conflict('PAIR_INACTIVE');
      ({ horseId, riderId } = pair);
      trainerId = pair.trainerId;
    } else {
      riderId ??= user.id;
      if (riderId !== user.id) {
        // Zadanie dla klienta: tylko od jego trenera.
        if (!(await isClientOf(user.id, riderId))) throw notFound();
        trainerId = user.id;
        if (horseId && !(await related(riderId, horseId))) throw notFound();
      } else if (horseId && !(await horseAccess(user.id, horseId))?.write.has('TRAINING')) {
        throw notFound();
      }
    }
    const rows = [];
    for (let week = 0; week < repeatWeeks; week++) {
      rows.push(
        await db.trainingSession.create({
          data: { ...data, horseId, riderId, trainerId, pairId, date: addDays(date, week * 7), status: week ? 'PLANNED' : data.status, createdById: user.id },
        }),
      );
    }
    await logHorseEvent(rows[0]!, user.id, `${typeName(body.type)} – ${body.minutes} min`);
    if (riderId !== user.id && rows[0]!.status === 'PLANNED') {
      await notify([riderId], { title: 'Nowe zadanie od trenera', body: `${typeName(body.type)}, ${date}`, link: '/training', key: `session:${rows[0]!.id}` });
    }
    return { id: rows[0]!.id };
  });

  async function sessionFor(userId: string, id: string) {
    const session = await db.trainingSession.findUnique({ where: { id } });
    if (!session || !(await canSeeSession(userId, session))) throw notFound();
    const participant = [session.riderId, session.trainerId, session.createdById].includes(userId);
    return { session, participant };
  }
  route(app, 'POST', '/v1/training/:id/confirm', { body: confirmSessionSchema }, async ({ user, params, body }) => {
    const { session, participant } = await sessionFor(user.id, params.id!);
    if (!participant) throw forbidden();
    const { count } = await db.trainingSession.updateMany({
      where: { id: session.id, status: 'PLANNED' },
      data: { status: body.status, done: body.done, note: body.note ?? session.note, intensity: body.intensity, minutes: body.minutes ?? session.minutes },
    });
    if (!count) throw conflict('ALREADY_DONE');
    const updated = await db.trainingSession.findUniqueOrThrow({ where: { id: session.id } });
    await logHorseEvent(updated, user.id, `${typeName(updated.type)} – ${updated.minutes} min`);
    await notify([session.trainerId].filter((id) => id !== user.id), { title: body.status === 'DONE' ? 'Trening wykonany' : 'Trening pominięty', body: `${typeName(session.type)}, ${session.date}`, link: '/training', key: `session-done:${session.id}` });
  });
  route(app, 'DELETE', '/v1/training/:id', {}, async ({ user, params }) => {
    const { count } = await db.trainingSession.deleteMany({ where: { id: params.id, createdById: user.id } });
    if (!count) throw notFound();
    await db.horseEvent.deleteMany({ where: { sourceKey: `session:${params.id}` } });
  });
  route(app, 'POST', '/v1/training/:id/media', {}, async ({ user, params, request }) => {
    const { session, participant } = await sessionFor(user.id, params.id!);
    if (!participant) throw forbidden();
    const { file } = await readUpload(request);
    await db.document.create({
      data: { sessionId: session.id, uploadedById: user.id, category: 'TRAINING', title: file.fileName, fileName: file.fileName, mime: file.mime, size: file.data.length, storageKey: await saveFile(file.data) },
    });
  });

  route(app, 'POST', '/v1/goals', { body: goalSchema }, async ({ user, body }) => {
    const userId = body.userId ?? user.id;
    if (userId !== user.id && !(await isClientOf(user.id, userId))) throw notFound();
    if (body.horseId && !(await horseAccess(userId, body.horseId))) throw notFound();
    await db.goal.create({ data: { ...body, userId, createdById: user.id } });
  });
  route(app, 'POST', '/v1/goals/:id/done', {}, async ({ user, params }) => {
    const { count } = await db.goal.updateMany({ where: { id: params.id, OR: [{ userId: user.id }, { createdById: user.id }] }, data: { status: 'DONE' } });
    if (!count) throw notFound();
  });
}
