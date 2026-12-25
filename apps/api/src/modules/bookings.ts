import {
  attendanceSchema,
  blockSchema,
  bookingSchema,
  rescheduleSchema,
  resourceSchema,
  slotSchema,
  type BlockInfo,
  type BookingInfo,
  type CheckResult,
  type ResourceInfo,
  type Utilization,
  type WaitlistBooking,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { audit, horseAccess, requireOrg, userNames } from '../lib/access';
import {
  allocationKeys,
  alternatives,
  findProblems,
  lockKeys,
  nextSlots,
  occupying,
  type Actor,
  type SlotInput,
  type Tx,
} from '../lib/booking';
import { conflict, forbidden, HttpError, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { toLocal, toUtc } from '../lib/time';

const HOLD_MINUTES = 120;
const defaultTitles: Record<string, string> = {
  RIDE: 'Jazda',
  TRAINING: 'Trening',
  GROUP_TRAINING: 'Trening grupowy',
  COMPETITION: 'Zawody',
  SERVICE: 'Usługa',
  OTHER: 'Rezerwacja',
};

export async function actorFor(userId: string, organizationId: string): Promise<Actor> {
  const my = await requireOrg(userId, organizationId);
  return {
    userId,
    role: my.role,
    manage: my.permissions.includes('bookings.manage'),
    staff: my.role !== 'CLIENT',
  };
}

type SlotBody = z.output<typeof slotSchema>;

function toSlot(organizationId: string, userId: string, body: SlotBody): SlotInput {
  const startsAt = toUtc(body.start);
  return {
    organizationId,
    resourceIds: [...new Set(body.resourceIds)],
    horseIds: [...new Set(body.horseIds)],
    participantIds: [...new Set([userId, ...body.participantIds])],
    startsAt,
    endsAt: new Date(startsAt.getTime() + body.minutes * 60_000),
    exclusive: body.exclusive,
  };
}

async function checkRules(actor: Actor, body: { exclusive: boolean; openForJoin?: boolean; participantIds: string[] }, organizationId: string) {
  // Wyłączność, grupy i dopisywanie innych osób tylko dla personelu.
  if (!actor.staff && (body.exclusive || body.openForJoin || body.participantIds.some((id) => id !== actor.userId))) {
    throw forbidden();
  }
  const members = await db.membership.count({
    where: { organizationId, status: 'ACTIVE', userId: { in: body.participantIds } },
  });
  if (members !== new Set(body.participantIds).size) throw conflict('BAD_RECIPIENT');
}

const problemError = (code: string) => new HttpError(409, code);

const event = (tx: Tx, type: string, booking: { id: string; organizationId: string }, payload: object) =>
  tx.domainEvent.upsert({
    where: { sourceKey: `booking:${booking.id}:${type}` },
    create: {
      type: `booking.${type}`,
      organizationId: booking.organizationId,
      sourceKey: `booking:${booking.id}:${type}`,
      payload: { bookingId: booking.id, ...payload },
    },
    update: {},
  });

export const log = (tx: Tx, bookingId: string, userId: string | null, action: string, detail?: string) =>
  tx.bookingLog.create({ data: { bookingId, userId, action, detail } });

type Details = {
  title: string;
  type: string;
  openForJoin: boolean;
  note: string | null;
  seriesId: string | null;
  requestKey: string | null;
  holdExpiresAt?: Date;
};

/** Sprawdza i zapisuje jedną rezerwację. Wywoływać pod blokadami kluczy. */
export async function insertBooking(tx: Tx, slot: SlotInput, actor: Actor, details: Details) {
  const result = await findProblems(tx, slot, actor);
  if (result.problems.length) throw problemError(result.problems[0]!.code);
  const status = details.holdExpiresAt || result.needsApproval ? 'PENDING' : 'CONFIRMED';
  const booking = await tx.booking.create({
    data: {
      ...details,
      organizationId: slot.organizationId,
      status,
      exclusive: slot.exclusive,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      horseIds: slot.horseIds,
      priceGrosze: result.priceGrosze,
      createdById: actor.userId,
      participants: { create: slot.participantIds.map((userId) => ({ userId })) },
      // Zasoby, konie i uczestnicy w jednej transakcji – nigdy częściowo.
      allocations: {
        create: allocationKeys(slot).map((key) => ({ key, startsAt: slot.startsAt, endsAt: slot.endsAt })),
      },
    },
  });
  await log(tx, booking.id, actor.userId, 'CREATED', status);
  if (status === 'CONFIRMED') await event(tx, 'confirmed', booking, { priceGrosze: booking.priceGrosze });
  return booking;
}

async function toBookings(userId: string, ids: string[], full = false): Promise<BookingInfo[]> {
  const rows = await db.booking.findMany({
    where: { id: { in: ids } },
    include: { allocations: true, participants: true, logs: { orderBy: { createdAt: 'asc' } } },
    orderBy: { startsAt: 'asc' },
  });
  const resourceIds = rows.flatMap((b) => b.allocations.filter((a) => a.key.startsWith('resource:')).map((a) => a.key.slice(9)));
  const [resources, horses, memberships, name] = await Promise.all([
    db.resource.findMany({ where: { id: { in: resourceIds } } }),
    db.horse.findMany({ where: { id: { in: rows.flatMap((b) => b.horseIds) } } }),
    db.membership.findMany({ where: { userId, status: 'ACTIVE' } }),
    userNames(rows.flatMap((b) => [b.createdById, ...b.participants.map((p) => p.userId), ...b.logs.map((l) => l.userId)])),
  ]);
  return rows.map((b) => {
    const my = memberships.find((m) => m.organizationId === b.organizationId);
    const manage = Boolean(my?.permissions.includes('bookings.manage'));
    const joined = b.participants.some((p) => p.userId === userId);
    const mine = b.createdById === userId;
    const active = b.status === 'PENDING' || b.status === 'CONFIRMED';
    const details = mine || manage;
    return {
      id: b.id,
      organizationId: b.organizationId,
      title: b.title,
      type: b.type as BookingInfo['type'],
      status: b.status as BookingInfo['status'],
      exclusive: b.exclusive,
      openForJoin: b.openForJoin,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      resources: resources
        .filter((r) => b.allocations.some((a) => a.key === `resource:${r.id}`))
        .map((r) => ({ id: r.id, name: r.name })),
      horses: horses.filter((h) => b.horseIds.includes(h.id)).map((h) => ({ id: h.id, name: h.name })),
      participants: b.participants
        .filter((p) => details || p.userId === userId)
        .map((p) => ({ userId: p.userId, name: name(p.userId), attendance: p.attendance })),
      note: details || joined ? b.note : null,
      priceGrosze: details ? b.priceGrosze : null,
      seriesId: b.seriesId,
      holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
      createdByName: name(b.createdById),
      canCancel: active && details && !b.holdExpiresAt,
      canManage: manage,
      canJoin: active && b.openForJoin && !joined && Boolean(my),
      joined,
      logs: full && details ? b.logs.map((l) => ({ at: l.createdAt.toISOString(), byName: l.userId ? name(l.userId) : 'system', action: l.action, detail: l.detail })) : [],
    };
  });
}

async function requireBooking(userId: string, bookingId: string) {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: { participants: true, allocations: true },
  });
  if (!booking) throw notFound();
  const actor = await actorFor(userId, booking.organizationId);
  const joined = booking.participants.some((p) => p.userId === userId);
  const horseRelated = (
    await Promise.all(booking.horseIds.map((id) => horseAccess(userId, id)))
  ).some((a) => a?.relationship);
  const mine = booking.createdById === userId;
  if (!mine && !joined && !horseRelated && !actor.manage && !booking.openForJoin) throw notFound();
  return { booking, actor, mine, joined };
}

/** Po zwolnieniu terminu oferuje go pierwszej osobie z listy oczekujących (blokada 2 h). */
export async function offerWaitlist(organizationId: string) {
  const waiting = await db.bookingWaitlist.findMany({
    where: { organizationId, status: 'WAITING', startsAt: { gt: new Date() } },
    orderBy: { createdAt: 'asc' },
  });
  for (const entry of waiting) {
    const body = bookingSchema.parse(entry.request);
    const slot = toSlot(organizationId, entry.userId, body);
    try {
      const actor = await actorFor(entry.userId, organizationId);
      const booking = await db.$transaction(async (tx) => {
        await lockKeys(tx, allocationKeys(slot));
        const { count } = await tx.bookingWaitlist.updateMany({
          where: { id: entry.id, status: 'WAITING' },
          data: { status: 'OFFERED' },
        });
        if (!count) return null;
        const created = await insertBooking(tx, slot, actor, {
          title: body.title ?? defaultTitles[body.type]!,
          type: body.type,
          openForJoin: body.openForJoin,
          note: body.note,
          seriesId: null,
          requestKey: `waitlist:${entry.id}`,
          holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60_000),
        });
        await tx.bookingWaitlist.update({ where: { id: entry.id }, data: { bookingId: created.id } });
        return created;
      });
      if (booking) {
        await notify([entry.userId], {
          title: 'Zwolnił się termin',
          body: `${toLocal(booking.startsAt)} – potwierdź w ciągu 2 godzin`,
          link: '/bookings',
          key: `offer:${booking.id}`,
        });
      }
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      // Termin nadal zajęty dla tej prośby – czeka dalej.
    }
  }
}

export async function release(bookingId: string, status: string, userId: string | null, detail?: string) {
  const booking = await db.$transaction(async (tx) => {
    const { count } = await tx.booking.updateMany({
      where: { id: bookingId, status: { in: ['PENDING', 'CONFIRMED'] } },
      data: { status, holdExpiresAt: null },
    });
    if (!count) throw conflict('ALREADY_DONE');
    const updated = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    await log(tx, bookingId, userId, status, detail);
    await event(tx, status.toLowerCase(), updated, {});
    return updated;
  });
  return booking;
}

export async function expireHolds() {
  const expired = await db.booking.findMany({
    where: { status: 'PENDING', holdExpiresAt: { lte: new Date() } },
  });
  for (const booking of expired) {
    await release(booking.id, 'CANCELLED', null, 'Oferta wygasła').catch(() => {});
    await db.bookingWaitlist.updateMany({ where: { bookingId: booking.id }, data: { status: 'EXPIRED' } });
    await offerWaitlist(booking.organizationId);
  }
}

export function bookingRoutes(app: FastifyInstance) {
  // ---- zasoby i blokady

  route(app, 'GET', '/v1/orgs/:id/resources', {}, async ({ user, params }): Promise<ResourceInfo[]> => {
    const actor = await actorFor(user.id, params.id!);
    const rows = await db.resource.findMany({
      where: { organizationId: params.id, ...(!actor.manage && { active: true }) },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
    return rows.map(({ organizationId: _, ...r }) => ({
      ...r,
      kind: r.kind as ResourceInfo['kind'],
      canBook: actor.manage || !r.allowedRoles.length || r.allowedRoles.includes(actor.role),
      canBlock: actor.manage || r.userId === user.id,
    }));
  });

  async function resourceData(organizationId: string, body: z.output<typeof resourceSchema>) {
    const { price, openDays, ...data } = body;
    if (data.locationId && !(await db.location.count({ where: { id: data.locationId, organizationId } }))) throw notFound();
    if (data.userId && !(await db.membership.count({ where: { organizationId, userId: data.userId, status: 'ACTIVE' } }))) throw notFound();
    if (data.openTo <= data.openFrom || data.maxMinutes < data.minMinutes) throw conflict('BAD_RANGE');
    return { ...data, priceGrosze: price, openDays: openDays.map(Number).sort() };
  }

  route(app, 'POST', '/v1/orgs/:id/resources', { body: resourceSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'bookings.manage');
    const resource = await db.resource.create({
      data: { ...(await resourceData(params.id!, body)), organizationId: params.id! },
    });
    return { id: resource.id };
  });

  route(app, 'PUT', '/v1/orgs/:id/resources/:resourceId', { body: resourceSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'bookings.manage');
    const { count } = await db.resource.updateMany({
      where: { id: params.resourceId, organizationId: params.id },
      data: await resourceData(params.id!, body),
    });
    if (!count) throw notFound();
    await audit(user.id, 'RESOURCE_UPDATED', { organizationId: params.id, detail: body.name });
  });

  route(app, 'POST', '/v1/blocks', { body: blockSchema }, async ({ user, body }) => {
    const startsAt = toUtc(body.start);
    const endsAt = toUtc(body.end);
    if (endsAt <= startsAt) throw conflict('BAD_RANGE');
    let organizationId: string | null = null;
    if (body.resourceId) {
      const resource = await db.resource.findUnique({ where: { id: body.resourceId } });
      if (!resource) throw notFound();
      const actor = await actorFor(user.id, resource.organizationId);
      if (!actor.manage && resource.userId !== user.id) throw forbidden();
      organizationId = resource.organizationId;
    } else if (body.horseId) {
      // Ograniczenie konia: właściciel/opiekun lub ośrodek z prawem opieki.
      const access = await horseAccess(user.id, body.horseId);
      if (!access) throw notFound();
      if (!access.write.has('CARE')) throw forbidden();
      organizationId = access.relationship ? null : (access.orgs[0]?.id ?? null);
    } else {
      throw conflict('BAD_RANGE');
    }
    await db.availabilityBlock.create({
      data: {
        organizationId,
        resourceId: body.resourceId,
        horseId: body.resourceId ? null : body.horseId,
        startsAt,
        endsAt,
        reason: body.reason,
        createdById: user.id,
      },
    });
  });

  route(app, 'GET', '/v1/orgs/:id/blocks', {}, async ({ user, params }): Promise<BlockInfo[]> => {
    const actor = await actorFor(user.id, params.id!);
    const resources = await db.resource.findMany({ where: { organizationId: params.id } });
    const rows = await db.availabilityBlock.findMany({
      where: {
        endsAt: { gt: new Date() },
        OR: [{ organizationId: params.id }, { resourceId: { in: resources.map((r) => r.id) } }],
        ...(!actor.manage && { createdById: user.id }),
      },
      orderBy: { startsAt: 'asc' },
    });
    const horses = await db.horse.findMany({ where: { id: { in: rows.flatMap((r) => (r.horseId ? [r.horseId] : [])) } } });
    return rows.map((r) => ({
      id: r.id,
      resourceName: resources.find((x) => x.id === r.resourceId)?.name ?? null,
      horseName: horses.find((h) => h.id === r.horseId)?.name ?? null,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      reason: r.reason,
    }));
  });

  route(app, 'DELETE', '/v1/blocks/:id', {}, async ({ user, params }) => {
    const block = await db.availabilityBlock.findUnique({ where: { id: params.id } });
    if (!block) throw notFound();
    if (block.createdById !== user.id) {
      if (!block.organizationId) throw notFound();
      await requireOrg(user.id, block.organizationId, 'bookings.manage');
    }
    await db.availabilityBlock.delete({ where: { id: block.id } });
    if (block.organizationId) await offerWaitlist(block.organizationId);
  });

  // ---- rezerwacje

  route(app, 'POST', '/v1/orgs/:id/bookings/check', { body: slotSchema }, async ({ user, params, body }): Promise<CheckResult> => {
    const actor = await actorFor(user.id, params.id!);
    await checkRules(actor, body, params.id!);
    const slot = toSlot(params.id!, user.id, body);
    const { resources: _, ...result } = await findProblems(db, slot, actor);
    const blocked = result.problems.length > 0;
    return {
      ...result,
      nextSlots: blocked ? await nextSlots(slot, actor) : [],
      alternatives: blocked ? await alternatives(slot, actor) : [],
    };
  });

  route(app, 'POST', '/v1/orgs/:id/bookings', { body: bookingSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    const actor = await actorFor(user.id, organizationId);
    await checkRules(actor, body, organizationId);
    const repeated = async () =>
      body.requestKey
        ? await db.booking.findUnique({ where: { createdById_requestKey: { createdById: user.id, requestKey: body.requestKey } } })
        : null;
    const previous = await repeated();
    if (previous) return { id: previous.id, status: previous.status };

    const first = toSlot(organizationId, user.id, body);
    const [date, time] = body.start.split(' ') as [string, string];
    // Seria co tydzień o tej samej godzinie lokalnej; wszystkie terminy albo żaden.
    const slots = Array.from({ length: body.repeatWeeks }, (_, week) => {
      const day = new Date(Date.parse(`${date}T00:00:00Z`) + week * 7 * 86_400_000).toISOString().slice(0, 10);
      const startsAt = toUtc(`${day} ${time}`);
      return { ...first, startsAt, endsAt: new Date(startsAt.getTime() + body.minutes * 60_000) };
    });
    const seriesId = body.repeatWeeks > 1 ? crypto.randomUUID() : null;
    try {
      const created = await db.$transaction(
        async (tx) => {
          await lockKeys(tx, allocationKeys(first));
          const list = [];
          for (const [index, slot] of slots.entries()) {
            list.push(
              await insertBooking(tx, slot, actor, {
                title: body.title ?? defaultTitles[body.type]!,
                type: body.type,
                openForJoin: body.openForJoin,
                note: body.note,
                seriesId,
                requestKey: index === 0 ? (body.requestKey ?? null) : null,
              }),
            );
          }
          return list;
        },
        { timeout: 20_000 },
      );
      const booking = created[0]!;
      if (booking.status === 'PENDING') {
        await notify(await membersWith(organizationId, 'bookings.manage'), {
          title: 'Rezerwacja do akceptacji',
          body: `${booking.title}: ${body.start}`,
          link: `/bookings/${booking.id}`,
          key: `booking-pending:${booking.id}`,
        });
      }
      await notify(first.participantIds.filter((id) => id !== user.id), {
        title: 'Dopisano Cię do rezerwacji',
        body: `${booking.title}: ${body.start}`,
        link: `/bookings/${booking.id}`,
        key: `booking-added:${booking.id}`,
      });
      return { id: booking.id, status: booking.status };
    } catch (error) {
      // Równoległe ponowienie tego samego żądania.
      if ((error as { code?: string }).code === 'P2002') {
        const other = await repeated();
        if (other) return { id: other.id, status: other.status };
      }
      throw error;
    }
  });

  route(app, 'GET', '/v1/bookings', { query: z.object({ organizationId: z.string().optional() }) }, async ({ user, query }) => {
    const memberships = await db.membership.findMany({ where: { userId: user.id, status: 'ACTIVE' } });
    const orgIds = memberships.map((m) => m.organizationId).filter((id) => !query.organizationId || id === query.organizationId);
    const managed = memberships.filter((m) => m.permissions.includes('bookings.manage')).map((m) => m.organizationId);
    const rows = await db.booking.findMany({
      where: {
        organizationId: { in: orgIds },
        endsAt: { gt: new Date(Date.now() - 7 * 86_400_000) },
        OR: [
          { createdById: user.id },
          { participants: { some: { userId: user.id } } },
          { organizationId: { in: managed }, status: 'PENDING' },
          { openForJoin: true, status: { in: ['CONFIRMED', 'PENDING'] } },
        ],
      },
      select: { id: true },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    return toBookings(user.id, rows.map((r) => r.id));
  });

  route(app, 'GET', '/v1/bookings/:id', {}, async ({ user, params }) => {
    await requireBooking(user.id, params.id!);
    return (await toBookings(user.id, [params.id!], true))[0]!;
  });

  route(app, 'POST', '/v1/bookings/:id/decide', { body: z.object({ accept: z.boolean() }) }, async ({ user, params, body }) => {
    const { booking, actor } = await requireBooking(user.id, params.id!);
    if (!actor.manage) throw forbidden();
    if (booking.status !== 'PENDING' || booking.holdExpiresAt) throw conflict('ALREADY_DONE');
    if (body.accept) {
      await db.$transaction(async (tx) => {
        const { count } = await tx.booking.updateMany({ where: { id: booking.id, status: 'PENDING' }, data: { status: 'CONFIRMED' } });
        if (!count) throw conflict('ALREADY_DONE');
        await log(tx, booking.id, user.id, 'CONFIRMED');
        await event(tx, 'confirmed', booking, { priceGrosze: booking.priceGrosze });
      });
    } else {
      await release(booking.id, 'REJECTED', user.id);
      await offerWaitlist(booking.organizationId);
    }
    await notify([booking.createdById], {
      title: body.accept ? 'Rezerwacja potwierdzona' : 'Rezerwacja odrzucona',
      body: `${booking.title}: ${toLocal(booking.startsAt)}`,
      link: `/bookings/${booking.id}`,
      key: `booking-decided:${booking.id}`,
    });
  });

  route(app, 'POST', '/v1/bookings/:id/cancel', { body: z.object({ series: z.boolean().default(false) }) }, async ({ user, params, body }) => {
    const { booking, actor, mine } = await requireBooking(user.id, params.id!);
    if (!mine && !actor.manage) throw forbidden();
    const targets =
      body.series && booking.seriesId
        ? await db.booking.findMany({
            where: { seriesId: booking.seriesId, startsAt: { gte: booking.startsAt }, status: { in: ['PENDING', 'CONFIRMED'] } },
          })
        : [booking];
    for (const target of targets) await release(target.id, 'CANCELLED', user.id);
    await notify([booking.createdById, ...booking.participants.map((p) => p.userId)].filter((id) => id !== user.id), {
      title: 'Rezerwacja anulowana',
      body: `${booking.title}: ${toLocal(booking.startsAt)}`,
      link: `/bookings/${booking.id}`,
      key: `booking-cancelled:${booking.id}`,
    });
    await offerWaitlist(booking.organizationId);
  });

  route(app, 'POST', '/v1/bookings/:id/reschedule', { body: rescheduleSchema }, async ({ user, params, body }) => {
    const { booking, actor, mine } = await requireBooking(user.id, params.id!);
    if (!mine && !actor.manage) throw forbidden();
    if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED') throw conflict('ALREADY_DONE');
    const ids = (prefix: string) => booking.allocations.filter((a) => a.key.startsWith(prefix)).map((a) => a.key.slice(prefix.length));
    const startsAt = toUtc(body.start);
    const slot: SlotInput = {
      organizationId: booking.organizationId,
      resourceIds: ids('resource:'),
      horseIds: booking.horseIds,
      participantIds: booking.participants.map((p) => p.userId),
      startsAt,
      endsAt: new Date(startsAt.getTime() + body.minutes * 60_000),
      exclusive: booking.exclusive,
      ignoreBookingId: booking.id,
    };
    await db.$transaction(async (tx) => {
      await lockKeys(tx, allocationKeys(slot));
      const result = await findProblems(tx, slot, actor);
      // Nowy termin nie może być gorszy niż brak zmiany: przy konflikcie nic nie ruszamy.
      if (result.problems.length) throw problemError(result.problems[0]!.code);
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          priceGrosze: result.priceGrosze,
          status: result.needsApproval ? 'PENDING' : booking.status,
        },
      });
      await tx.allocation.updateMany({ where: { bookingId: booking.id }, data: { startsAt: slot.startsAt, endsAt: slot.endsAt } });
      await log(tx, booking.id, user.id, 'RESCHEDULED', `${toLocal(booking.startsAt)} → ${body.start}`);
    });
    await notify(booking.participants.map((p) => p.userId).filter((id) => id !== user.id), {
      title: 'Zmieniono termin rezerwacji',
      body: `${booking.title}: ${body.start}`,
      link: `/bookings/${booking.id}`,
      key: `booking-moved:${booking.id}:${slot.startsAt.getTime()}`,
    });
    await offerWaitlist(booking.organizationId);
  });

  route(app, 'POST', '/v1/bookings/:id/join', {}, async ({ user, params }) => {
    const { booking } = await requireBooking(user.id, params.id!);
    if (!booking.openForJoin || (booking.status !== 'CONFIRMED' && booking.status !== 'PENDING')) throw forbidden();
    const keys = booking.allocations.map((a) => a.key);
    await db.$transaction(async (tx) => {
      await lockKeys(tx, [...keys, `user:${user.id}`, `booking:${booking.id}`]);
      const current = await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { participants: true } });
      if (current.participants.some((p) => p.userId === user.id)) return;
      const resources = await tx.resource.findMany({
        where: { id: { in: keys.filter((k) => k.startsWith('resource:')).map((k) => k.slice(9)) } },
      });
      if (current.participants.length + 1 > Math.min(...resources.map((r) => r.capacity))) throw conflict('SLOT_TAKEN');
      const busy = await tx.allocation.count({
        where: { key: `user:${user.id}`, startsAt: { lt: booking.endsAt }, endsAt: { gt: booking.startsAt }, booking: occupying() },
      });
      if (busy) throw conflict('USER_BUSY');
      await tx.bookingParticipant.create({ data: { bookingId: booking.id, userId: user.id } });
      await tx.allocation.create({ data: { bookingId: booking.id, key: `user:${user.id}`, startsAt: booking.startsAt, endsAt: booking.endsAt } });
      await log(tx, booking.id, user.id, 'JOINED');
    });
  });

  route(app, 'POST', '/v1/bookings/:id/leave', {}, async ({ user, params }) => {
    const { booking, joined, mine } = await requireBooking(user.id, params.id!);
    if (!joined || mine) throw forbidden();
    await db.$transaction(async (tx) => {
      await tx.bookingParticipant.delete({ where: { bookingId_userId: { bookingId: booking.id, userId: user.id } } });
      await tx.allocation.deleteMany({ where: { bookingId: booking.id, key: `user:${user.id}` } });
      await log(tx, booking.id, user.id, 'LEFT');
    });
  });

  route(app, 'POST', '/v1/bookings/:id/attendance', { body: attendanceSchema }, async ({ user, params, body }) => {
    const { booking, actor, mine } = await requireBooking(user.id, params.id!);
    // Obecność potwierdza zarządzający, prowadzący (autor z personelu) lub sam uczestnik swoją.
    if (!actor.manage && !(mine && actor.staff) && body.userId !== user.id) throw forbidden();
    const { count } = await db.bookingParticipant.updateMany({
      where: { bookingId: booking.id, userId: body.userId },
      data: { attendance: body.attendance },
    });
    if (!count) throw notFound();
    await db.bookingLog.create({ data: { bookingId: booking.id, userId: user.id, action: 'ATTENDANCE', detail: body.attendance } });
  });

  route(app, 'POST', '/v1/bookings/:id/complete', { body: z.object({ status: z.enum(['COMPLETED', 'NO_SHOW']) }) }, async ({ user, params, body }) => {
    const { booking, actor, mine } = await requireBooking(user.id, params.id!);
    if (!actor.manage && !(mine && actor.staff)) throw forbidden();
    if (booking.startsAt > new Date()) throw conflict('NOT_STARTED');
    await db.$transaction(async (tx) => {
      const { count } = await tx.booking.updateMany({ where: { id: booking.id, status: 'CONFIRMED' }, data: { status: body.status } });
      if (!count) throw conflict('ALREADY_DONE');
      await log(tx, booking.id, user.id, body.status);
      await event(tx, body.status === 'NO_SHOW' ? 'no_show' : 'completed', booking, {
        priceGrosze: booking.priceGrosze,
        participants: booking.participants.map((p) => p.userId),
      });
    });
  });

  // ---- lista oczekujących

  route(app, 'POST', '/v1/orgs/:id/booking-waitlist', { body: bookingSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    const actor = await actorFor(user.id, organizationId);
    await checkRules(actor, body, organizationId);
    const startsAt = toUtc(body.start);
    if (startsAt < new Date()) throw conflict('IN_PAST');
    await db.bookingWaitlist.create({
      data: { organizationId, userId: user.id, startsAt, request: { ...body, repeatWeeks: 1, requestKey: null } },
    });
    await offerWaitlist(organizationId);
  });

  route(app, 'GET', '/v1/orgs/:id/booking-waitlist', {}, async ({ user, params }): Promise<WaitlistBooking[]> => {
    const actor = await actorFor(user.id, params.id!);
    const rows = await db.bookingWaitlist.findMany({
      where: {
        organizationId: params.id,
        status: { in: ['WAITING', 'OFFERED'] },
        startsAt: { gt: new Date() },
        ...(!actor.manage && { userId: user.id }),
      },
      orderBy: { createdAt: 'asc' },
    });
    const resources = await db.resource.findMany({ where: { organizationId: params.id } });
    const name = await userNames(rows.map((r) => r.userId));
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      startsAt: r.startsAt.toISOString(),
      resources: (r.request as { resourceIds: string[] }).resourceIds.map((id) => resources.find((x) => x.id === id)?.name ?? ''),
      userName: name(r.userId),
      bookingId: r.bookingId,
      mine: r.userId === user.id,
    }));
  });

  route(app, 'POST', '/v1/booking-waitlist/:id/accept', {}, async ({ user, params }) => {
    const entry = await db.bookingWaitlist.findUnique({ where: { id: params.id } });
    if (!entry || entry.userId !== user.id) throw notFound();
    await db.$transaction(async (tx) => {
      const booking = entry.bookingId ? await tx.booking.findUnique({ where: { id: entry.bookingId } }) : null;
      if (entry.status !== 'OFFERED' || !booking?.holdExpiresAt || booking.holdExpiresAt < new Date()) {
        throw conflict('OFFER_EXPIRED');
      }
      const resources = await tx.resource.findMany({
        where: { id: { in: (entry.request as { resourceIds: string[] }).resourceIds } },
      });
      const status = resources.some((r) => r.requiresApproval) ? 'PENDING' : 'CONFIRMED';
      const { count } = await tx.booking.updateMany({
        where: { id: booking.id, status: 'PENDING', holdExpiresAt: { gt: new Date() } },
        data: { status, holdExpiresAt: null },
      });
      if (!count) throw conflict('OFFER_EXPIRED');
      await tx.bookingWaitlist.update({ where: { id: entry.id }, data: { status: 'ACCEPTED' } });
      await log(tx, booking.id, user.id, status);
      if (status === 'CONFIRMED') await event(tx, 'confirmed', booking, { priceGrosze: booking.priceGrosze });
    });
  });

  route(app, 'DELETE', '/v1/booking-waitlist/:id', {}, async ({ user, params }) => {
    const entry = await db.bookingWaitlist.findUnique({ where: { id: params.id } });
    if (!entry) throw notFound();
    if (entry.userId !== user.id) await requireOrg(user.id, entry.organizationId, 'bookings.manage');
    await db.bookingWaitlist.update({ where: { id: entry.id }, data: { status: 'CANCELLED' } });
    if (entry.status === 'OFFERED' && entry.bookingId) {
      await release(entry.bookingId, 'CANCELLED', user.id).catch(() => {});
      await offerWaitlist(entry.organizationId);
    }
  });

  route(app, 'GET', '/v1/orgs/:id/utilization', {}, async ({ user, params }): Promise<Utilization[]> => {
    await requireOrg(user.id, params.id!, 'bookings.manage');
    const resources = await db.resource.findMany({ where: { organizationId: params.id, active: true } });
    const allocations = await db.allocation.findMany({
      where: {
        key: { in: resources.map((r) => `resource:${r.id}`) },
        startsAt: { gte: new Date(), lt: new Date(Date.now() + 7 * 86_400_000) },
        booking: occupying(),
      },
    });
    return resources.map((r) => {
      const own = allocations.filter((a) => a.key === `resource:${r.id}`);
      const hours = own.reduce((sum, a) => sum + (a.endsAt.getTime() - a.startsAt.getTime()) / 3_600_000, 0);
      return { resourceId: r.id, name: r.name, hours: Math.round(hours * 10) / 10, bookings: own.length };
    });
  });
}
