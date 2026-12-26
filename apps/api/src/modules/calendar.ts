import { calendarEventSchema, type CalendarItem } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { activeMemberships, canSeeRecord, horseAccess, recordOrgIds, requireOrg } from '../lib/access';
import { occupying } from '../lib/booking';
import { conflict, forbidden, notFound, route, sessionUser } from '../lib/http';
import { signToken, verifyToken } from '../lib/storage';
import { toUtc } from '../lib/time';
import { visibleHorseIds } from './horses';

export const calendarQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  organizationId: z.string().optional(),
  horseId: z.string().optional(),
  userId: z.string().optional(),
  resourceId: z.string().optional(),
  locationId: z.string().optional(),
  type: z.enum(['BOOKING', 'TASK', 'EVENT', 'BLOCK', 'HEALTH']).optional(),
});

type Filters = z.output<typeof calendarQuery>;

/** Wszystkie źródła w jednym widoku. Cudze szczegóły są maskowane na serwerze. */
export async function calendarItems(userId: string, filters: Filters): Promise<CalendarItem[]> {
  const from = toUtc(`${filters.from} 00:00`);
  const to = toUtc(`${filters.to} 23:59`);
  if (to < from || to.getTime() - from.getTime() > 200 * 86_400_000) throw conflict('BAD_RANGE');
  const overlap = { startsAt: { lt: to }, endsAt: { gt: from } };

  const memberships = (await activeMemberships(userId)).filter(
    (m) => !filters.organizationId || m.organizationId === filters.organizationId,
  );
  const orgIds = memberships.map((m) => m.organizationId);
  const orgName = (id: string | null) => memberships.find((m) => m.organizationId === id)?.organization.name ?? null;
  const withPermission = (p: string) => memberships.filter((m) => m.permissions.includes(p)).map((m) => m.organizationId);
  const manages = new Set(withPermission('bookings.manage'));
  const staffOrgs = withPermission('tasks.execute');

  const horseIds = await visibleHorseIds(userId);
  const horses = await db.horse.findMany({ where: { id: { in: horseIds } }, select: { id: true, name: true } });
  const access = new Map(await Promise.all(horseIds.map(async (id) => [id, await horseAccess(userId, id)] as const)));
  const own = horseIds.filter((id) => access.get(id)?.relationship);

  const resources = await db.resource.findMany({ where: { organizationId: { in: orgIds } } });
  const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? '';
  const horseName = (id: string) => horses.find((h) => h.id === id)?.name;

  const items: (CalendarItem & { horseIds: string[]; userIds: string[]; organizationId: string | null })[] = [];

  const bookings = await db.booking.findMany({
    where: {
      ...overlap,
      OR: [
        { organizationId: { in: orgIds }, ...occupying() },
        { organizationId: { in: orgIds }, status: { in: ['COMPLETED', 'NO_SHOW'] } },
        { horseIds: { hasSome: own } },
      ],
      status: { notIn: ['CANCELLED', 'REJECTED'] },
    },
    include: { allocations: true, participants: true },
    take: 1000,
  });
  for (const b of bookings) {
    const ids = b.allocations.filter((a) => a.key.startsWith('resource:')).map((a) => a.key.slice(9));
    const mine = b.createdById === userId || b.participants.some((p) => p.userId === userId);
    const related = mine || b.horseIds.some((id) => own.includes(id));
    const open = related || manages.has(b.organizationId) || b.openForJoin;
    // Cudzej rezerwacji konia spoza własnej organizacji nie pokazujemy wcale.
    if (!orgIds.includes(b.organizationId) && !related) continue;
    items.push({
      id: b.id,
      source: 'BOOKING',
      title: open ? b.title : 'Zajęte',
      start: b.startsAt.toISOString(),
      end: b.endsAt.toISOString(),
      status: b.status,
      organizationName: orgName(b.organizationId),
      organizationId: b.organizationId,
      resourceIds: ids,
      resources: ids.map(resourceName).filter(Boolean),
      horses: open ? b.horseIds.flatMap((id) => horseName(id) ?? []) : [],
      horseIds: open ? b.horseIds : [],
      userIds: open ? b.participants.map((p) => p.userId) : [],
      href: open ? `/bookings/${b.id}` : null,
      mine: related,
      masked: !open,
    });
  }

  const blocks = await db.availabilityBlock.findMany({
    where: {
      ...overlap,
      OR: [{ resourceId: { in: resources.map((r) => r.id) } }, { horseId: { in: horseIds } }],
    },
  });
  for (const block of blocks) {
    const resource = resources.find((r) => r.id === block.resourceId);
    const reveal =
      block.createdById === userId || (block.organizationId ? manages.has(block.organizationId) : own.includes(block.horseId ?? ''));
    items.push({
      id: block.id,
      source: 'BLOCK',
      title: reveal && block.reason ? `${block.publicLabel}: ${block.reason}` : block.publicLabel,
      start: block.startsAt.toISOString(),
      end: block.endsAt.toISOString(),
      status: null,
      organizationName: orgName(resource?.organizationId ?? block.organizationId),
      organizationId: resource?.organizationId ?? block.organizationId,
      resourceIds: resource ? [resource.id] : [],
      resources: resource ? [resource.name] : [],
      horses: block.horseId ? [horseName(block.horseId) ?? ''] : [],
      horseIds: block.horseId ? [block.horseId] : [],
      userIds: [],
      href: null,
      mine: block.createdById === userId,
      masked: !reveal,
    });
  }

  const tasks = await db.task.findMany({
    where: {
      status: { not: 'CANCELLED' },
      dueAt: { gte: from, lte: to },
      OR: [{ organizationId: { in: staffOrgs } }, { horseId: { in: own } }],
    },
    take: 1000,
  });
  for (const t of tasks) {
    const staff = staffOrgs.includes(t.organizationId);
    items.push({
      id: t.id,
      source: 'TASK',
      title: t.title,
      start: t.dueAt.toISOString(),
      end: new Date(t.dueAt.getTime() + 15 * 60_000).toISOString(),
      status: t.status,
      organizationName: orgName(t.organizationId),
      organizationId: t.organizationId,
      resourceIds: [],
      resources: [],
      horses: t.horseId ? [horseName(t.horseId) ?? ''] : [],
      horseIds: t.horseId ? [t.horseId] : [],
      userIds: t.assigneeId ? [t.assigneeId] : [],
      href: staff ? '/tasks' : `/horses/${t.horseId}?tab=timeline`,
      mine: t.assigneeId === userId,
      masked: false,
    });
  }

  // Zaplanowane treningi z dziennika (wizyty i zajęcia są już rezerwacjami).
  const sessions = await db.trainingSession.findMany({
    where: {
      status: 'PLANNED',
      date: { gte: filters.from, lte: filters.to },
      time: { not: null },
      OR: [{ riderId: userId }, { trainerId: userId }, { horseId: { in: horseIds.filter((id) => access.get(id)?.read.has('TRAINING')) }, sealed: false }],
    },
    take: 500,
  });
  for (const s of sessions) {
    const start = toUtc(`${s.date} ${s.time}`);
    items.push({
      id: s.id,
      source: 'EVENT',
      title: s.plan ?? 'Trening',
      start: start.toISOString(),
      end: new Date(start.getTime() + s.minutes * 60_000).toISOString(),
      status: 'HORSE',
      organizationName: null,
      organizationId: null,
      resourceIds: [],
      resources: [],
      horses: s.horseId ? [horseName(s.horseId) ?? ''] : [],
      horseIds: s.horseId ? [s.horseId] : [],
      userIds: [s.riderId, ...(s.trainerId ? [s.trainerId] : [])],
      href: '/training',
      mine: s.riderId === userId || s.trainerId === userId,
      masked: false,
    });
  }

  const ridePlans = await db.ridePlan.findMany({
    where: { status: { not: 'CANCELLED' }, departAt: { lt: to }, returnAt: { gt: from }, OR: [{ userId }, { horseId: { in: own } }] },
    take: 200,
  });
  for (const p of ridePlans) {
    items.push({
      id: p.id,
      source: 'EVENT',
      title: `Wyjazd w teren: ${p.startPlace}`,
      start: p.departAt.toISOString(),
      end: p.returnAt.toISOString(),
      status: 'HORSE',
      organizationName: null,
      organizationId: null,
      resourceIds: [],
      resources: [],
      horses: p.horseId ? [horseName(p.horseId) ?? ''] : [],
      horseIds: p.horseId ? [p.horseId] : [],
      userIds: [p.userId],
      href: '/rides',
      mine: p.userId === userId,
      masked: false,
    });
  }

  // Zawody, wyjazdy (nieobecność koni, także dla stajni) i dni dzierżawy.
  const plain = (id: string, title: string, start: Date, end: Date, href: string, horseIdsOf: string[], mine: boolean) => ({
    id, source: 'EVENT' as const, title, start: start.toISOString(), end: end.toISOString(), status: 'HORSE', organizationName: null, organizationId: null,
    resourceIds: [], resources: [], horses: horseIdsOf.map((h) => horseName(h) ?? '').filter(Boolean), horseIds: horseIdsOf, userIds: [], href, mine, masked: false,
  });
  const entries = await db.competitionEntry.findMany({
    where: { status: { not: 'WITHDRAWN' }, OR: [{ riderId: userId }, { trainerId: userId }, { horseId: { in: own } }] },
    include: { competition: true },
    take: 300,
  });
  for (const e of entries) {
    const start = toUtc(`${e.competition.startDate} 08:00`);
    if (start < from || start > to) continue;
    items.push(plain(e.id, `Zawody: ${e.competition.name} (${e.className})`, start, toUtc(`${e.competition.endDate} 18:00`), '/sport', [e.horseId], e.riderId === userId));
  }
  const trips = await db.trip.findMany({ where: { status: 'PLANNED', departAt: { lt: to }, returnAt: { gt: from }, OR: [{ createdById: userId }, { horseIds: { hasSome: horseIds } }] }, take: 200 });
  for (const trip of trips) items.push(plain(trip.id, `Wyjazd: ${trip.destination} (koń poza stajnią)`, trip.departAt, trip.returnAt, '/sport', trip.horseIds, trip.createdById === userId));
  const leases = await db.lease.findMany({ where: { status: 'ACTIVE', OR: [{ lesseeId: userId }, { horseId: { in: own } }] } });
  for (const lease of leases) {
    if (!lease.days.length) continue;
    for (let at = new Date(`${filters.from}T12:00:00Z`); at <= to; at = new Date(at.getTime() + 86_400_000)) {
      const day = at.toISOString().slice(0, 10);
      if (day < lease.startsOn || (lease.endsOn && day > lease.endsOn) || !lease.days.includes(((at.getUTCDay() + 6) % 7) + 1)) continue;
      items.push(plain(`${lease.id}:${day}`, 'Dzień dzierżawcy', toUtc(`${day} 00:00`), toUtc(`${day} 23:59`), '/ownership', [lease.horseId], lease.lesseeId === userId));
    }
  }

  const events = await db.calendarEvent.findMany({
    where: {
      ...overlap,
      OR: [
        { createdById: userId },
        { type: 'STABLE', organizationId: { in: orgIds } },
        { type: { in: ['HORSE', 'VISIT'] }, horseId: { in: horseIds.filter((id) => access.get(id)?.read.has('CARE')) } },
      ],
    },
  });
  for (const e of events) {
    items.push({
      id: e.id,
      source: 'EVENT',
      title: e.title,
      start: e.startsAt.toISOString(),
      end: e.endsAt.toISOString(),
      status: e.type,
      organizationName: orgName(e.organizationId),
      organizationId: e.organizationId,
      resourceIds: [],
      resources: [],
      horses: e.horseId ? [horseName(e.horseId) ?? ''] : [],
      horseIds: e.horseId ? [e.horseId] : [],
      userIds: [e.createdById],
      href: null,
      mine: e.createdById === userId,
      masked: false,
    });
  }

  const staffRecords = await recordOrgIds(userId);
  const records = await db.healthRecord.findMany({
    where: { horseId: { in: horseIds }, supersededAt: null, nextDueDate: { gte: filters.from, lte: filters.to } },
  });
  for (const r of records) {
    if (!canSeeRecord({ ...r, category: 'HEALTH' }, access.get(r.horseId) ?? null, staffRecords)) continue;
    const start = toUtc(`${r.nextDueDate} 09:00`);
    items.push({
      id: r.id,
      source: 'HEALTH',
      title: r.title,
      start: start.toISOString(),
      end: new Date(start.getTime() + 30 * 60_000).toISOString(),
      status: null,
      organizationName: orgName(r.organizationId),
      organizationId: r.organizationId,
      resourceIds: [],
      resources: [],
      horses: [horseName(r.horseId) ?? ''],
      horseIds: [r.horseId],
      userIds: [],
      href: `/horses/${r.horseId}?tab=health`,
      mine: own.includes(r.horseId),
      masked: false,
    });
  }

  const locations = filters.locationId
    ? resources.filter((r) => r.locationId === filters.locationId).map((r) => r.id)
    : null;
  return items
    .filter(
      (i) =>
        (!filters.type || i.source === filters.type) &&
        (!filters.organizationId || i.organizationId === filters.organizationId) &&
        (!filters.horseId || i.horseIds.includes(filters.horseId)) &&
        (!filters.userId || i.userIds.includes(filters.userId)) &&
        (!filters.resourceId || i.resourceIds.includes(filters.resourceId)) &&
        (!locations || i.resourceIds.some((id) => locations.includes(id))),
    )
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(({ horseIds: _, userIds: __, organizationId: ___, ...item }) => item);
}

const icsDate = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');

export function toIcs(items: CalendarItem[]) {
  const stamp = icsDate(new Date().toISOString());
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//EQ-AIO//PL',
    ...items.flatMap((i) => [
      'BEGIN:VEVENT',
      `UID:${i.source}-${i.id}@eq-aio`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(i.start)}`,
      `DTEND:${icsDate(i.end)}`,
      `SUMMARY:${icsText([i.title, ...i.horses].join(' · '))}`,
      `LOCATION:${icsText([i.organizationName, ...i.resources].filter(Boolean).join(', '))}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function calendarRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/calendar', { query: calendarQuery }, async ({ user, query }) => calendarItems(user.id, query));

  route(app, 'POST', '/v1/calendar/events', { body: calendarEventSchema }, async ({ user, body }) => {
    const startsAt = toUtc(body.start);
    const endsAt = toUtc(body.end);
    if (endsAt <= startsAt) throw conflict('BAD_RANGE');
    if (body.type === 'STABLE') {
      if (!body.organizationId) throw conflict('BAD_RANGE');
      await requireOrg(user.id, body.organizationId, 'bookings.manage');
    } else if (body.organizationId) {
      await requireOrg(user.id, body.organizationId);
    }
    if (body.type === 'HORSE' || body.type === 'VISIT' || body.horseId) {
      const access = body.horseId ? await horseAccess(user.id, body.horseId) : null;
      if (!access) throw notFound();
      if (!access.write.has('CARE') && !access.write.has('HEALTH')) throw forbidden();
    }
    const { start: _, end: __, ...data } = body;
    await db.calendarEvent.create({ data: { ...data, startsAt, endsAt, createdById: user.id } });
  });

  route(app, 'DELETE', '/v1/calendar/events/:id', {}, async ({ user, params }) => {
    const { count } = await db.calendarEvent.deleteMany({ where: { id: params.id, createdById: user.id } });
    if (!count) throw notFound();
  });

  route(app, 'GET', '/v1/calendar-export', {}, async ({ user }) => ({
    url: `/v1/calendar.ics?token=${signToken({ userId: user.id, kind: 'ics' })}`,
  }));

  app.get<{ Querystring: { token?: string } }>('/v1/calendar.ics', async (request, reply) => {
    const data = verifyToken<{ userId: string; kind: string }>(request.query.token ?? '');
    const userId = data?.kind === 'ics' ? data.userId : (await sessionUser(request)).id;
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const items = await calendarItems(userId, { from: day(-30), to: day(160) });
    return reply
      .type('text/calendar; charset=utf-8')
      .header('cache-control', 'private, no-store')
      .header('content-disposition', 'attachment; filename="eq-aio.ics"')
      .send(toIcs(items.filter((i) => !i.masked)));
  });
}
