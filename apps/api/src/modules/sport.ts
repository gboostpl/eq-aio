import { checklistSchema, competitionSchema, costSchema, entrySchema, entryUpdateSchema, templateSchema, tripSchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { horseAccess, requireOrg, userNames } from '../lib/access';
import { allocationKeys, lockKeys, occupying } from '../lib/booking';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { notify } from '../lib/notify';
import { canManageRef, competitionRole, orgStaff, tripRole } from '../lib/refs';
import { saveFile } from '../lib/storage';
import { localDate, toUtc } from '../lib/time';
import { readUpload } from '../lib/upload';
import { insertBooking, release } from './bookings';

/** Czy mogę zgłosić lub przewieźć tego konia: właściciel/użytkownik, stajnia z pobytem albo trener pary. */
async function mayUse(userId: string, horseId: string, organizationId: string | null) {
  if ((await horseAccess(userId, horseId))?.write.has('TRAINING')) return true;
  if ((await db.pair.count({ where: { horseId, trainerId: userId, status: 'ACTIVE' } })) > 0) return true;
  return Boolean(organizationId && (await orgStaff(userId, organizationId)) && (await db.stay.count({ where: { horseId, organizationId, status: 'ACTIVE' } })));
}

const owners = async (horseId: string) =>
  (await db.horseRelationship.findMany({ where: { horseId, kind: { in: ['OWNER', 'CO_OWNER'] }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, orderBy: { startsAt: 'asc' } })).map((r) => r.userId);

/** Konie i uczestnicy zawodów albo wyjazdu – tylko oni mogą dzielić koszt. */
async function scope(refKey: string) {
  const [kind, id = ''] = refKey.split(':');
  if (kind === 'trip') {
    const trip = await db.trip.findUnique({ where: { id } });
    return { horseIds: trip?.horseIds ?? [], people: trip ? [trip.createdById] : [], organizationId: trip?.organizationId ?? null };
  }
  if (kind === 'competition') {
    const c = await db.competition.findUnique({ where: { id }, include: { entries: true } });
    return {
      horseIds: [...new Set(c?.entries.filter((e) => e.status !== 'WITHDRAWN').map((e) => e.horseId) ?? [])],
      people: c ? [c.createdById, ...c.entries.map((e) => e.riderId)] : [],
      organizationId: c?.organizationId ?? null,
    };
  }
  throw notFound();
}

/** Kolizje zobowiązań koni w czasie wyjazdu – pokazujemy, niczego nie anulujemy. */
async function clashes(horseIds: string[], from: Date, to: Date, own: string | null) {
  const [bookings, tasks, sessions] = await Promise.all([
    db.booking.findMany({ where: { horseIds: { hasSome: horseIds }, startsAt: { lt: to }, endsAt: { gt: from }, ...occupying(), ...(own && { id: { not: own } }) } }),
    db.task.findMany({ where: { horseId: { in: horseIds }, status: 'OPEN', dueAt: { gte: from, lte: to } }, take: 50 }),
    db.trainingSession.findMany({ where: { horseId: { in: horseIds }, status: 'PLANNED', date: { gte: localDate(from), lte: localDate(to) } }, take: 50 }),
  ]);
  return [...bookings.map((b) => b.title), ...tasks.map((t) => `${t.title} (${t.date} ${t.time})`), ...sessions.map((s) => `Trening ${s.date}`)];
}

export function sportRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/sport', { query: z.object({ season: z.string().regex(/^\d{4}$/).optional() }) }, async ({ user, query }) => {
    const season = query.season ?? localDate().slice(0, 4);
    const memberships = await db.membership.findMany({ where: { userId: user.id, status: 'ACTIVE' }, include: { organization: true } });
    const staffOrgs = memberships.filter((m) => m.role !== 'CLIENT').map((m) => m.organizationId);
    // Zapytanie zawęża do moich; ostateczne uprawnienie i tak sprawdza rola.
    const linked = (await db.horse.findMany({ where: { OR: [{ people: { some: { userId: user.id } } }, { grants: { some: { userId: user.id, revokedAt: null } } }] }, select: { id: true } })).map((h) => h.id);
    const all = await db.competition.findMany({
      where: {
        startDate: { startsWith: season },
        OR: [{ createdById: user.id }, { organizationId: { in: staffOrgs } }, { entries: { some: { OR: [{ riderId: user.id }, { trainerId: user.id }, { responsibleId: user.id }, { createdById: user.id }, { horseId: { in: linked } }] } } }],
      },
      include: { entries: true },
      orderBy: { startDate: 'asc' },
    });
    const competitions = [];
    for (const c of all) {
      const role = await competitionRole(user.id, c.id);
      if (role) competitions.push({ ...c, manage: role.manage });
    }
    const tripRows = await db.trip.findMany({ where: { status: 'PLANNED', OR: [{ createdById: user.id }, { organizationId: { in: staffOrgs } }, { horseIds: { hasSome: linked } }], departAt: { gte: new Date(`${season}-01-01`), lt: new Date(`${Number(season) + 1}-01-01`) } }, orderBy: { departAt: 'asc' } });
    const trips = [];
    for (const t of tripRows) {
      const role = await tripRole(user.id, t.id);
      if (role) trips.push({ ...t, manage: role.manage, clashes: role.manage ? await clashes(t.horseIds, t.departAt, t.returnAt, t.bookingId) : [] });
    }
    const keys = [...competitions.map((c) => `competition:${c.id}`), ...trips.map((t) => `trip:${t.id}`)];
    const entries = competitions.flatMap((c) => c.entries);
    const [checklist, templates, expenses, documents, horses, vehicles, pairs, people] = await Promise.all([
      db.checklistItem.findMany({ where: { refKey: { in: keys } }, orderBy: [{ due: 'asc' }, { title: 'asc' }] }),
      db.checklistTemplate.findMany({ where: { userId: user.id }, orderBy: { name: 'asc' } }),
      db.personalExpense.findMany({ where: { refKey: { in: keys }, memberIds: { has: user.id } } }),
      db.document.findMany({ where: { refKey: { in: [...keys, ...entries.map((e) => `entry:${e.id}`)] }, deletedAt: null } }),
      db.horse.findMany({
        where: {
          OR: [
            { people: { some: { userId: user.id } } },
            { grants: { some: { userId: user.id, revokedAt: null } } },
            { stays: { some: { organizationId: { in: staffOrgs }, status: 'ACTIVE' } } },
          ],
        },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      db.resource.findMany({ where: { organizationId: { in: staffOrgs }, kind: 'TRAILER', active: true } }),
      db.pair.findMany({ where: { trainerId: user.id, status: 'ACTIVE' } }),
      db.membership.findMany({ where: { organizationId: { in: staffOrgs }, status: 'ACTIVE' }, include: { user: true } }),
    ]);
    const extra = await db.horse.findMany({ where: { id: { in: [...entries.map((e) => e.horseId), ...trips.flatMap((t) => t.horseIds), ...pairs.map((p) => p.horseId)] } }, select: { id: true, name: true } });
    const horseList = [...new Map([...horses, ...extra.filter((h) => pairs.some((p) => p.horseId === h.id))].map((h) => [h.id, h])).values()];
    const horseName = (id: string) => [...horses, ...extra].find((h) => h.id === id)?.name ?? '—';
    const name = await userNames([...entries.flatMap((e) => [e.riderId, e.trainerId, e.responsibleId]), ...checklist.map((c) => c.assigneeId), ...people.map((p) => p.userId)]);
    const riders = [...new Map([{ id: user.id, name: (await userNames([user.id]))(user.id) }, ...people.map((p) => ({ id: p.userId, name: p.user.name })), ...pairs.map((p) => ({ id: p.riderId, name: name(p.riderId) }))].map((r) => [r.id, r])).values()];
    // Wymagania potwierdza człowiek; pokazujemy tylko zapisane terminy szczepień.
    const vaccines = await db.healthRecord.findMany({ where: { horseId: { in: entries.map((e) => e.horseId) }, kind: 'VACCINATION', supersededAt: null, sealed: false, nextDueDate: { not: null } } });
    const readable = new Set<string>();
    for (const id of new Set(vaccines.map((v) => v.horseId))) if ((await horseAccess(user.id, id))?.read.has('HEALTH')) readable.add(id);
    const cost = (key: string) => expenses.filter((e) => e.refKey === key).map((e) => ({ id: e.id, description: e.description, amountGrosze: e.amountGrosze, mine: Math.round((e.amountGrosze * ((e.shares as { userId: string; pct: number }[]).find((s) => s.userId === user.id)?.pct ?? 0)) / 100) }));
    const docs = (key: string) => documents.filter((d) => d.refKey === key).map((d) => ({ id: d.id, title: d.fileName }));
    return {
      season,
      me: user.id,
      horses: horseList,
      riders,
      vehicles: vehicles.map((v) => ({ id: v.id, name: v.name, capacity: v.capacity, organizationId: v.organizationId })),
      organizations: memberships.filter((m) => m.role !== 'CLIENT').map((m) => ({ id: m.organizationId, name: m.organization.name })),
      templates,
      seasonCost: expenses.reduce((s, e) => s + e.amountGrosze, 0),
      competitions: competitions.map((c) => ({
        ...c,
        documents: docs(`competition:${c.id}`),
        costs: cost(`competition:${c.id}`),
        checklist: checklist.filter((i) => i.refKey === `competition:${c.id}`).map((i) => ({ ...i, assignee: i.assigneeId ? name(i.assigneeId) : null })),
        entries: c.entries.map((e) => ({
          ...e,
          horse: horseName(e.horseId),
          rider: name(e.riderId),
          trainer: e.trainerId ? name(e.trainerId) : null,
          responsible: e.responsibleId ? name(e.responsibleId) : null,
          documents: docs(`entry:${e.id}`),
          vaccination: readable.has(e.horseId) ? (vaccines.filter((v) => v.horseId === e.horseId).map((v) => v.nextDueDate!).sort().at(-1) ?? null) : null,
        })),
      })),
      trips: trips.map((t) => ({
        ...t,
        horses: t.horseIds.map(horseName),
        documents: docs(`trip:${t.id}`),
        costs: cost(`trip:${t.id}`),
        checklist: checklist.filter((i) => i.refKey === `trip:${t.id}`).map((i) => ({ ...i, assignee: i.assigneeId ? name(i.assigneeId) : null })),
      })),
    };
  });

  route(app, 'POST', '/v1/competitions', { body: competitionSchema }, async ({ user, body }) => {
    if (body.organizationId) {
      const m = await requireOrg(user.id, body.organizationId);
      if (m.role === 'CLIENT') throw forbidden();
    }
    const c = await db.competition.create({ data: { ...body, endDate: body.endDate ?? body.startDate, createdById: user.id } });
    return { id: c.id };
  });

  route(app, 'POST', '/v1/competitions/:id/entries', { body: entrySchema }, async ({ user, params, body }) => {
    const role = await competitionRole(user.id, params.id!);
    if (!role) throw notFound();
    const riderId = body.riderId ?? user.id;
    if (!(await mayUse(user.id, body.horseId, role.competition.organizationId))) throw notFound();
    if (riderId !== user.id) {
      const known = (await db.pair.count({ where: { horseId: body.horseId, riderId, status: 'ACTIVE' } })) || (await horseAccess(riderId, body.horseId)) || (await orgStaff(user.id, role.competition.organizationId));
      if (!known) throw notFound();
    }
    const entry = await db.competitionEntry.create({ data: { ...body, riderId, competitionId: params.id!, createdById: user.id } });
    await notify([riderId, body.trainerId, body.responsibleId, ...(await owners(body.horseId))].filter((id) => id !== user.id), { title: 'Plan startów', body: `${role.competition.name}: ${body.className}`, link: '/sport', key: `entry:${entry.id}` });
    return { id: entry.id };
  });
  route(app, 'PUT', '/v1/entries/:id', { body: entryUpdateSchema }, async ({ user, params, body }) => {
    if (!(await canManageRef(user.id, `entry:${params.id}`))) throw notFound();
    const entry = await db.competitionEntry.update({ where: { id: params.id }, data: body, include: { competition: true } });
    // Wynik trafia do historii konia – jeden wpis na start, aktualizowany przy poprawce.
    const sourceKey = `entry:${entry.id}`;
    if (entry.status === 'DONE') {
      const data = {
        title: `${entry.competition.name} – ${entry.className}`,
        body: [entry.place ? `Miejsce: ${entry.place}` : null, entry.score === null ? null : `Wynik: ${entry.score}`, entry.result].filter(Boolean).join(' · '),
        occurredAt: new Date(`${entry.competition.startDate}T12:00:00Z`),
      };
      await db.horseEvent.upsert({ where: { sourceKey }, create: { ...data, horseId: entry.horseId, authorId: user.id, category: 'TRAINING', sourceKey }, update: data });
    } else {
      await db.horseEvent.deleteMany({ where: { sourceKey } });
    }
  });

  route(app, 'POST', '/v1/checklist-templates', { body: templateSchema }, async ({ user, body }) => {
    await db.checklistTemplate.create({ data: { ...body, userId: user.id } });
  });
  route(app, 'DELETE', '/v1/checklist-templates/:id', {}, async ({ user, params }) => {
    await db.checklistTemplate.deleteMany({ where: { id: params.id, userId: user.id } });
  });
  route(app, 'POST', '/v1/checklist', { body: checklistSchema }, async ({ user, body }) => {
    if (!(await canManageRef(user.id, body.refKey))) throw notFound();
    const template = body.templateId ? await db.checklistTemplate.findFirst({ where: { id: body.templateId, userId: user.id } }) : null;
    const titles = template ? template.items : body.title ? [body.title] : [];
    if (!titles.length) throw conflict('CHECKLIST_EMPTY');
    const existing = new Set((await db.checklistItem.findMany({ where: { refKey: body.refKey } })).map((i) => i.title));
    await db.checklistItem.createMany({ data: titles.filter((t) => !existing.has(t)).map((title) => ({ refKey: body.refKey, title, due: body.due, assigneeId: body.assigneeId, createdById: user.id })) });
    await notify([body.assigneeId].filter((id) => id !== user.id), { title: 'Zadanie przed wyjazdem', body: titles.join(', ').slice(0, 200), link: '/sport', key: `check:${body.refKey}:${titles[0]}` });
  });
  route(app, 'POST', '/v1/checklist/:id/toggle', {}, async ({ user, params }) => {
    const item = await db.checklistItem.findUnique({ where: { id: params.id } });
    if (!item || !(item.assigneeId === user.id || (await canManageRef(user.id, item.refKey)))) throw notFound();
    await db.checklistItem.update({ where: { id: item.id }, data: { done: !item.done } });
  });

  route(app, 'POST', '/v1/trips', { body: tripSchema }, async ({ user, body }) => {
    const departAt = toUtc(body.departAt);
    const returnAt = toUtc(body.returnAt);
    if (returnAt <= departAt) throw conflict('BAD_RANGE');
    const organizationId = body.organizationId;
    if (organizationId && !(await orgStaff(user.id, organizationId))) throw notFound();
    for (const horseId of body.horseIds) if (!(await mayUse(user.id, horseId, organizationId))) throw notFound();
    if (body.competitionId && !(await competitionRole(user.id, body.competitionId))) throw notFound();
    const vehicle = body.vehicleId ? await db.resource.findFirst({ where: { id: body.vehicleId, kind: 'TRAILER', organizationId: organizationId ?? '' } }) : null;
    if (body.vehicleId && !vehicle) throw notFound();
    if (vehicle && body.horseIds.length > vehicle.capacity) throw conflict('VEHICLE_FULL');
    const trip = await db.$transaction(async (tx) => {
      const trip = await tx.trip.create({ data: { ...body, departAt, returnAt, createdById: user.id } });
      if (!vehicle) return trip;
      // Pojazd zajmuje się w silniku rezerwacji – bez podwójnego użycia.
      const slot = { organizationId: organizationId!, resourceIds: [vehicle.id], horseIds: [], participantIds: [], startsAt: departAt, endsAt: returnAt, exclusive: true };
      await lockKeys(tx, allocationKeys(slot));
      const booking = await insertBooking(tx, slot, { userId: user.id, role: 'MANAGER', manage: true, staff: true }, { title: `Transport: ${body.destination}`, type: 'SERVICE', openForJoin: false, note: null, seriesId: null, requestKey: `trip:${trip.id}` });
      return tx.trip.update({ where: { id: trip.id }, data: { bookingId: booking.id } });
    });
    for (const horseId of body.horseIds) await notify((await owners(horseId)).filter((id) => id !== user.id), { title: 'Zaplanowany transport', body: `${body.destination}, ${body.departAt}`, link: '/sport', key: `trip:${trip.id}` });
    return { id: trip.id, clashes: await clashes(body.horseIds, departAt, returnAt, trip.bookingId) };
  });
  route(app, 'POST', '/v1/trips/:id/cancel', {}, async ({ user, params }) => {
    const role = await tripRole(user.id, params.id!);
    if (!role?.manage) throw notFound();
    await db.trip.update({ where: { id: params.id }, data: { status: 'CANCELLED' } });
    if (role.trip.bookingId) await release(role.trip.bookingId, 'CANCELLED', user.id).catch(() => {});
  });

  // Koszt z podziałem: trafia do budżetów uczestników, więc nie liczymy go drugi raz.
  route(app, 'POST', '/v1/event-costs', { body: costSchema }, async ({ user, body }) => {
    // Obciążać uczestników może tylko organizator zawodów lub wyjazdu.
    if (!(await canManageRef(user.id, body.refKey))) throw notFound();
    const { horseIds, people } = await scope(body.refKey);
    const horseOwners = await Promise.all(horseIds.map(async (id) => (await owners(id))[0] ?? null));
    const allowed = new Set([user.id, ...people, ...(await Promise.all(horseIds.map(owners))).flat()]);
    let shares: { userId: string; pct: number }[];
    if (body.method === 'HORSES') {
      const payers = horseOwners.map((id) => id ?? user.id);
      const count = new Map<string, number>();
      for (const id of payers.length ? payers : [user.id]) count.set(id, (count.get(id) ?? 0) + 1);
      shares = [...count].map(([userId, n]) => ({ userId, pct: (n / Math.max(1, payers.length)) * 100 }));
    } else {
      const users = await db.user.findMany({ where: { id: { in: [...allowed] } } });
      const rows = (body.shares ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
        const [who = '', value = ''] = line.split('=').map((x) => x.trim());
        const found = users.find((u) => u.email === who.toLowerCase() || u.name === who);
        if (!found) throw conflict('BAD_SHARES');
        return { userId: found.id, value: Number(value.replace(',', '.')) };
      });
      const total = rows.reduce((s, r) => s + r.value, 0);
      const expected = body.method === 'PERCENT' ? 100 : body.amount / 100;
      if (!rows.length || Math.abs(total - expected) > 0.001 || rows.some((r) => !(r.value >= 0))) throw conflict('BAD_SHARES');
      shares = rows.map((r) => ({ userId: r.userId, pct: (r.value / expected) * 100 }));
    }
    const members = [...new Set([user.id, ...shares.map((s) => s.userId)])];
    const category = body.kind === 'TRANSPORT' ? 'TRANSPORT' : body.kind === 'TRAINER' ? 'TRAINING' : 'COMPETITION';
    const expense = await db.personalExpense.create({
      data: { userId: user.id, paidById: user.id, category, description: body.description, amountGrosze: body.amount, date: body.date, horseIds, shares, memberIds: members, refKey: body.refKey, planned: body.date > localDate() },
    });
    await notify(members.filter((id) => id !== user.id), { title: 'Udział w kosztach wyjazdu', body: body.description, link: '/budget', key: `expense:${expense.id}` });
  });

  // Dokumenty i materiały zawodów, startów, wyjazdów, sprzedaży i dzierżaw.
  route(app, 'POST', '/v1/refs/:kind/:id/documents', {}, async ({ user, params, request }) => {
    const refKey = `${params.kind}:${params.id}`;
    if (!(await canManageRef(user.id, refKey))) throw notFound();
    const { file } = await readUpload(request);
    await db.document.create({
      data: { refKey, uploadedById: user.id, category: 'DOCUMENTS', title: file.fileName, fileName: file.fileName, mime: file.mime, size: file.data.length, storageKey: await saveFile(file.data) },
    });
  });
}
