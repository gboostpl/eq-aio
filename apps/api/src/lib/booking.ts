import type { Problem } from '@eq/contracts';
import type { Prisma, Resource } from '../generated/prisma/client';
import { db } from '../db';
import { horseAccess } from './access';
import { localDate, toLocal, weekday } from './time';

// Deterministyczny silnik dostępności. Wszystko liczone w jednej transakcji pod blokadami
// na klucze zasobów, więc równoległe żądania nie przekroczą pojemności.

export type Tx = Prisma.TransactionClient;

export type SlotInput = {
  organizationId: string;
  resourceIds: string[];
  horseIds: string[];
  participantIds: string[];
  startsAt: Date;
  endsAt: Date;
  exclusive: boolean;
  ignoreBookingId?: string;
};

export type Actor = { userId: string; role: string; manage: boolean; staff: boolean };

/** Rezerwacja zajmuje termin: oczekująca, potwierdzona lub niewygasła blokada. */
export const occupying = (now = new Date()) => ({
  status: { in: ['PENDING', 'CONFIRMED'] },
  OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
});

export const allocationKeys = (input: Pick<SlotInput, 'resourceIds' | 'horseIds' | 'participantIds'>) =>
  [
    ...input.resourceIds.map((id) => `resource:${id}`),
    ...input.horseIds.map((id) => `horse:${id}`),
    ...input.participantIds.map((id) => `user:${id}`),
  ].sort();

export async function lockKeys(tx: Tx, keys: string[]) {
  // Stała kolejność blokad wyklucza zakleszczenia.
  for (const key of [...new Set(keys)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }
}

const minutes = (m: number) => m * 60_000;

/** Największa liczba jednocześnie trwających rezerwacji w przedziale. */
function peak(intervals: { startsAt: Date; endsAt: Date }[], from: number, to: number) {
  const points = intervals
    .flatMap((i) => [
      [Math.max(i.startsAt.getTime(), from), 1],
      [Math.min(i.endsAt.getTime(), to), -1],
    ])
    .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
  let current = 0;
  let max = 0;
  for (const [, delta] of points) max = Math.max(max, (current += delta!));
  return max;
}

function outsideHours(resource: Resource, startsAt: Date, endsAt: Date) {
  const [startDate, startTime] = toLocal(startsAt).split(' ') as [string, string];
  const [endDate, endTime] = toLocal(endsAt).split(' ') as [string, string];
  return (
    startDate !== endDate ||
    (resource.openDays.length > 0 && !resource.openDays.includes(weekday(startDate))) ||
    startTime < resource.openFrom ||
    endTime > resource.openTo
  );
}

export async function findProblems(tx: Tx, input: SlotInput, actor: Actor) {
  const { startsAt, endsAt, organizationId } = input;
  const problems: Problem[] = [];
  const warnings: string[] = [];
  const add = (code: string, name: string) => problems.push({ code, name });
  const duration = (endsAt.getTime() - startsAt.getTime()) / 60_000;

  const resources = await tx.resource.findMany({
    where: { id: { in: input.resourceIds }, organizationId, active: true },
  });
  if (resources.length !== new Set(input.resourceIds).size) add('RESOURCE_MISSING', '');
  if (startsAt < new Date()) add('IN_PAST', '');

  const overlapping = (key: string, buffer = 0) =>
    tx.allocation.findMany({
      where: {
        key,
        startsAt: { lt: new Date(endsAt.getTime() + buffer) },
        endsAt: { gt: new Date(startsAt.getTime() - buffer) },
        booking: {
          ...occupying(),
          ...(input.ignoreBookingId && { id: { not: input.ignoreBookingId } }),
        },
      },
      include: { booking: true },
    });
  const blocked = (where: { resourceId?: string; horseId?: string }, buffer = 0) =>
    tx.availabilityBlock.count({
      where: {
        ...where,
        startsAt: { lt: new Date(endsAt.getTime() + buffer) },
        endsAt: { gt: new Date(startsAt.getTime() - buffer) },
      },
    });

  for (const resource of resources) {
    const buffer = minutes(resource.bufferMinutes);
    if (!actor.manage) {
      if (resource.allowedRoles.length && !resource.allowedRoles.includes(actor.role)) {
        add('NOT_ALLOWED', resource.name);
      }
      if (duration < resource.minMinutes || duration > resource.maxMinutes) add('BAD_DURATION', resource.name);
    }
    if (outsideHours(resource, startsAt, endsAt)) add('OUTSIDE_HOURS', resource.name);
    if (await blocked({ resourceId: resource.id }, buffer)) add('RESOURCE_BLOCKED', resource.name);
    const others = await overlapping(`resource:${resource.id}`, buffer);
    if (!others.length) {
      if (input.participantIds.length + 1 > resource.capacity && resource.shareable && input.participantIds.length) {
        add('SLOT_TAKEN', resource.name);
      }
      continue;
    }
    if (input.exclusive || !resource.shareable || others.some((o) => o.booking.exclusive)) {
      add('SLOT_TAKEN', resource.name);
      continue;
    }
    const used = peak(
      others.map((o) => ({
        startsAt: new Date(o.startsAt.getTime() - buffer),
        endsAt: new Date(o.endsAt.getTime() + buffer),
      })),
      startsAt.getTime(),
      endsAt.getTime(),
    );
    if (used + 1 > resource.capacity) add('SLOT_TAKEN', resource.name);
  }

  for (const horseId of input.horseIds) {
    // Dzierżawca rezerwuje konia tylko w uzgodnione dni.
    if (!actor.manage) {
      const leases = await tx.lease.findMany({ where: { horseId, lesseeId: actor.userId, status: 'ACTIVE' } });
      const owns = await tx.horseRelationship.count({ where: { horseId, userId: actor.userId, kind: { in: ['OWNER', 'CO_OWNER'] } } });
      const day = localDate(startsAt);
      if (leases.length && !owns && !leases.some((l) => l.canBook && l.startsOn <= day && (!l.endsOn || l.endsOn >= day) && (!l.days.length || l.days.includes(weekday(day))))) {
        add('NOT_LEASE_DAY', '');
      }
    }
    const horse = await tx.horse.findUnique({ where: { id: horseId } });
    const access = horse && (await horseAccess(actor.userId, horseId, tx));
    if (!horse || !access || !(access.relationship || access.orgs.some((o) => o.id === organizationId))) {
      add('HORSE_NOT_ALLOWED', '');
      continue;
    }
    if (await blocked({ horseId })) add('HORSE_UNAVAILABLE', horse.name);
    const away = await tx.absence.count({
      where: {
        stay: { horseId },
        returnedAt: null,
        startsAt: { lt: endsAt },
        OR: [{ expectedReturn: null }, { expectedReturn: { gt: startsAt } }],
      },
    });
    if (away) add('HORSE_UNAVAILABLE', horse.name);
    if ((await overlapping(`horse:${horseId}`)).length) add('HORSE_BUSY', horse.name);
    const tasks = await tx.task.findMany({
      where: { horseId, status: 'OPEN', dueAt: { gte: startsAt, lt: endsAt } },
    });
    warnings.push(...tasks.map((t) => `${horse.name}: ${t.title} (${t.time})`));
    const injuries = await tx.healthRecord.count({
      where: { horseId, kind: 'INJURY', supersededAt: null, nextDueDate: { gte: localDate(startsAt) } },
    });
    if (injuries) add('HORSE_UNAVAILABLE', horse.name);
  }

  for (const userId of input.participantIds) {
    if ((await overlapping(`user:${userId}`)).length) {
      const user = await tx.user.findUnique({ where: { id: userId } });
      add('USER_BUSY', user?.name ?? '');
    }
  }

  const hours = duration / 60;
  const priced = resources.filter((r) => r.priceGrosze !== null);
  return {
    problems,
    warnings,
    priceGrosze: priced.length ? Math.round(priced.reduce((sum, r) => sum + r.priceGrosze! * hours, 0)) : null,
    needsApproval: !actor.manage && resources.some((r) => r.requiresApproval),
    resources,
  };
}

/** Kolejne wolne terminy co 30 minut, maksymalnie 14 dni naprzód. */
export async function nextSlots(input: SlotInput, actor: Actor, count = 5) {
  const length = input.endsAt.getTime() - input.startsAt.getTime();
  const found: string[] = [];
  const resources = await db.resource.findMany({ where: { id: { in: input.resourceIds } } });
  let start = Math.max(input.startsAt.getTime(), Math.ceil(Date.now() / minutes(30)) * minutes(30));
  const limit = start + 14 * 86_400_000;
  while (found.length < count && start < limit) {
    start += minutes(30);
    const startsAt = new Date(start);
    const endsAt = new Date(start + length);
    // Tanie odrzucenie godzin zamknięcia, zanim zapytamy bazę.
    if (resources.some((r) => outsideHours(r, startsAt, endsAt))) continue;
    const { problems } = await findProblems(db, { ...input, startsAt, endsAt }, actor);
    if (!problems.length) found.push(startsAt.toISOString());
  }
  return found;
}

export async function alternatives(input: SlotInput, actor: Actor) {
  const chosen = await db.resource.findMany({ where: { id: { in: input.resourceIds } } });
  const result: { id: string; name: string }[] = [];
  for (const resource of chosen) {
    const similar = await db.resource.findMany({
      where: {
        organizationId: input.organizationId,
        kind: resource.kind,
        active: true,
        id: { notIn: input.resourceIds },
      },
      take: 10,
    });
    for (const other of similar) {
      const resourceIds = input.resourceIds.map((id) => (id === resource.id ? other.id : id));
      const { problems } = await findProblems(db, { ...input, resourceIds }, actor);
      if (!problems.length) result.push({ id: other.id, name: other.name });
    }
  }
  return result;
}
