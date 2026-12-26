import type { z } from 'zod';
import {
  absenceSchema,
  assignBoxSchema,
  boxSchema,
  catalogSchema,
  contractSchema,
  stayInfoSchema,
  waitlistSchema,
  type BoxInfo,
  type CatalogItem,
  type Dashboard,
  type StayDetail,
  type StayRef,
  type WaitlistItem,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { activeRelation, audit, horseAccess, requireOrg } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { addDays, localDate, toUtc } from '../lib/time';
import { materialize } from './tasks';

/** Pobyt widoczny dla personelu ośrodka albo właściciela/opiekuna konia. */
export async function requireStay(userId: string, stayId: string) {
  const stay = await db.stay.findUnique({
    where: { id: stayId },
    include: { horse: true, organization: true },
  });
  if (!stay) throw notFound();
  const membership = await db.membership.findUnique({
    where: { organizationId_userId: { organizationId: stay.organizationId, userId } },
  });
  const permissions = membership?.status === 'ACTIVE' ? membership.permissions : [];
  const staff = permissions.includes('horses.view') || permissions.includes('tasks.execute');
  const access = await horseAccess(userId, stay.horseId);
  const owner = Boolean(access?.relationship);
  if (!staff && !owner) throw notFound();
  return { stay, staff, owner, isOwner: Boolean(access?.isOwner), permissions };
}

export async function manageStay(userId: string, stayId: string) {
  const context = await requireStay(userId, stayId);
  if (!context.permissions.includes('stable.manage')) throw forbidden();
  if (context.stay.status !== 'ACTIVE') throw conflict('STAY_NOT_ACTIVE');
  return context;
}

/** Kontakty właściciela tylko, gdy ośrodek ma udostępnioną kategorię Kontakty. */
export async function ownerContacts(userId: string, horseId: string) {
  const access = await horseAccess(userId, horseId);
  if (!access?.read.has('CONTACTS')) return [];
  const people = await db.horseRelationship.findMany({
    where: { horseId, kind: { in: ['OWNER', 'CO_OWNER'] }, ...activeRelation() },
    include: { user: { include: { profile: true } } },
  });
  return people.map(({ user }) => ({
    name: user.name,
    phone: user.profile?.phone ?? null,
    emergencyName: user.profile?.emergencyName ?? null,
    emergencyPhone: user.profile?.emergencyPhone ?? null,
  }));
}

const price = <T extends { price: number | null }>({ price: priceGrosze, ...rest }: T) => ({
  ...rest,
  priceGrosze,
});

export function stableRoutes(app: FastifyInstance) {
  // ---- boksy

  route(app, 'GET', '/v1/orgs/:id/boxes', {}, async ({ user, params }): Promise<BoxInfo[]> => {
    await requireOrg(user.id, params.id!, 'horses.view');
    const [boxes, locations] = await Promise.all([
      db.box.findMany({
        where: { organizationId: params.id },
        include: {
          assignments: { where: { endsAt: null }, include: { stay: { include: { horse: true } } } },
        },
        orderBy: [{ building: 'asc' }, { name: 'asc' }],
      }),
      db.location.findMany({ where: { organizationId: params.id } }),
    ]);
    return boxes.map(({ assignments, organizationId: _, ...box }) => ({
      ...box,
      locationName: locations.find((l) => l.id === box.locationId)?.name ?? '',
      occupants: assignments.map((a) => ({ stayId: a.stayId, horseName: a.stay.horse.name })),
    }));
  });

  async function checkLocation(organizationId: string, locationId: string) {
    if (!(await db.location.count({ where: { id: locationId, organizationId } }))) throw notFound();
  }
  const unique = (error: unknown) => {
    if ((error as { code?: string }).code === 'P2002') throw conflict('NAME_TAKEN');
    throw error;
  };

  route(app, 'POST', '/v1/orgs/:id/boxes', { body: boxSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stable.manage');
    await checkLocation(params.id!, body.locationId);
    await db.box.create({ data: { ...body, organizationId: params.id! } }).catch(unique);
  });

  route(app, 'PUT', '/v1/orgs/:id/boxes/:boxId', { body: boxSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stable.manage');
    await checkLocation(params.id!, body.locationId);
    const { count } = await db.box
      .updateMany({ where: { id: params.boxId, organizationId: params.id }, data: body })
      .catch((e) => unique(e) as never);
    if (!count) throw notFound();
  });

  route(app, 'POST', '/v1/stays/:id/box', { body: assignBoxSchema }, async ({ user, params, body }) => {
    const { stay } = await manageStay(user.id, params.id!);
    await db.$transaction(async (tx) => {
      const now = new Date();
      if (body.boxId) {
        // Blokada boksu: równoległe przydziały nie przekroczą pojemności.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`box:${body.boxId}`}))`;
        const box = await tx.box.findFirst({
          where: { id: body.boxId, organizationId: stay.organizationId },
        });
        if (!box) throw notFound();
        if (box.blocked) throw conflict('BOX_BLOCKED');
        const taken = await tx.boxAssignment.count({
          where: { boxId: box.id, endsAt: null, stayId: { not: stay.id } },
        });
        if (taken >= box.capacity) throw conflict('BOX_FULL');
        const same = await tx.boxAssignment.count({
          where: { stayId: stay.id, boxId: box.id, endsAt: null },
        });
        if (same) return;
      }
      await tx.boxAssignment.updateMany({ where: { stayId: stay.id, endsAt: null }, data: { endsAt: now } });
      if (body.boxId) await tx.boxAssignment.create({ data: { stayId: stay.id, boxId: body.boxId, startsAt: now } });
    });
    await audit(user.id, 'BOX_CHANGED', { organizationId: stay.organizationId, horseId: stay.horseId });
  });

  // ---- karta pobytu

  route(app, 'GET', '/v1/horses/:id/active-stays', {}, async ({ user, params }): Promise<StayRef[]> => {
    const rows = await db.stay.findMany({
      where: { horseId: params.id, status: 'ACTIVE' },
      include: { organization: true },
    });
    const visible: StayRef[] = [];
    for (const stay of rows) {
      try {
        await requireStay(user.id, stay.id);
        visible.push({ id: stay.id, organizationId: stay.organizationId, organizationName: stay.organization.name });
      } catch {
        // brak dostępu do tego pobytu
      }
    }
    return visible;
  });

  route(app, 'GET', '/v1/stays/:id', {}, async ({ user, params }): Promise<StayDetail> => {
    const { stay, staff, permissions } = await requireStay(user.id, params.id!);
    const [boxes, contracts, absences] = await Promise.all([
      db.boxAssignment.findMany({ where: { stayId: stay.id }, include: { box: true }, orderBy: { startsAt: 'desc' } }),
      db.contract.findMany({ where: { stayId: stay.id }, orderBy: { version: 'desc' } }),
      db.absence.findMany({ where: { stayId: stay.id }, orderBy: { startsAt: 'desc' }, take: 50 }),
    ]);
    const current = boxes.find((b) => !b.endsAt);
    return {
      id: stay.id,
      horseId: stay.horseId,
      horseName: stay.horse.name,
      organizationId: stay.organizationId,
      organizationName: stay.organization.name,
      status: stay.status,
      startedAt: stay.startedAt?.toISOString() ?? null,
      canManage: permissions.includes('stable.manage') && stay.status === 'ACTIVE',
      emergencyInfo: stay.emergencyInfo,
      vetContact: stay.vetContact,
      farrierContact: stay.farrierContact,
      equipment: stay.equipment,
      ownerContacts: staff ? await ownerContacts(user.id, stay.horseId) : [],
      box: current ? { id: current.boxId, name: current.box.name } : null,
      boxHistory: boxes.map((b) => ({
        name: b.box.name,
        startsAt: b.startsAt.toISOString(),
        endsAt: b.endsAt?.toISOString() ?? null,
      })),
      // Cena i warunki: tylko zarząd ośrodka i właściciele.
      contracts:
        permissions.includes('stable.manage') || !staff
          ? contracts.map(({ id, version, packageName, terms, priceGrosze, validFrom }) => ({
              id,
              version,
              packageName,
              terms,
              priceGrosze,
              validFrom,
            }))
          : [],
      absences: absences.map((a) => ({
        id: a.id,
        startsAt: a.startsAt.toISOString(),
        expectedReturn: a.expectedReturn?.toISOString() ?? null,
        returnedAt: a.returnedAt?.toISOString() ?? null,
        reason: a.reason,
      })),
    };
  });

  route(app, 'PUT', '/v1/stays/:id/info', { body: stayInfoSchema }, async ({ user, params, body }) => {
    await manageStay(user.id, params.id!);
    await db.stay.update({ where: { id: params.id }, data: body });
  });

  route(app, 'POST', '/v1/stays/:id/contracts', { body: contractSchema }, async ({ user, params, body }) => {
    const { stay } = await manageStay(user.id, params.id!);
    const last = await db.contract.findFirst({ where: { stayId: stay.id }, orderBy: { version: 'desc' } });
    await db.contract
      .create({ data: { ...price(body), stayId: stay.id, version: (last?.version ?? 0) + 1, createdById: user.id } })
      .catch(unique);
    await audit(user.id, 'CONTRACT_ADDED', { organizationId: stay.organizationId, horseId: stay.horseId });
  });

  async function stayOrOwner(userId: string, stayId: string) {
    const context = await requireStay(userId, stayId);
    if (!context.isOwner && !context.permissions.includes('stable.manage')) throw forbidden();
    if (context.stay.status !== 'ACTIVE') throw conflict('STAY_NOT_ACTIVE');
    return context;
  }

  route(app, 'POST', '/v1/stays/:id/absences', { body: absenceSchema }, async ({ user, params, body }) => {
    const { stay } = await stayOrOwner(user.id, params.id!);
    const startsAt = toUtc(body.startsAt);
    const expectedReturn = body.expectedReturn ? toUtc(body.expectedReturn) : null;
    if (expectedReturn && expectedReturn <= startsAt) throw conflict('BAD_RANGE');
    await db.absence.create({ data: { stayId: stay.id, startsAt, expectedReturn, reason: body.reason } });
    // Zadania opieki na czas nieobecności znikają (niewykonane); po powrocie powstaną ponownie.
    await db.task.deleteMany({
      where: {
        stayId: stay.id,
        status: 'OPEN',
        dueAt: { gte: startsAt, ...(expectedReturn && { lte: expectedReturn }) },
        serviceOrderId: null,
      },
    });
    await audit(user.id, 'ABSENCE_ADDED', { organizationId: stay.organizationId, horseId: stay.horseId });
  });

  route(app, 'POST', '/v1/absences/:id/return', {}, async ({ user, params }) => {
    const absence = await db.absence.findUnique({ where: { id: params.id } });
    if (!absence || absence.returnedAt) throw notFound();
    const { stay } = await stayOrOwner(user.id, absence.stayId);
    await db.absence.update({ where: { id: absence.id }, data: { returnedAt: new Date() } });
    await materialize(stay.organizationId, localDate());
  });

  // ---- lista oczekujących i katalogi

  route(app, 'GET', '/v1/orgs/:id/waitlist', {}, async ({ user, params }): Promise<WaitlistItem[]> => {
    await requireOrg(user.id, params.id!, 'stable.manage');
    const rows = await db.waitlistEntry.findMany({
      where: { organizationId: params.id },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(({ organizationId: _, createdAt: __, ...row }) => row as WaitlistItem);
  });

  route(app, 'POST', '/v1/orgs/:id/waitlist', { body: waitlistSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stable.manage');
    await db.waitlistEntry.create({ data: { ...body, organizationId: params.id! } });
  });

  route(app, 'PUT', '/v1/orgs/:id/waitlist/:entryId', { body: waitlistSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stable.manage');
    const { count } = await db.waitlistEntry.updateMany({
      where: { id: params.entryId, organizationId: params.id },
      data: body,
    });
    if (!count) throw notFound();
    await audit(user.id, 'WAITLIST_UPDATED', { organizationId: params.id, detail: `${body.horseName}: ${body.status}` });
  });

  for (const [segment, model, readers] of [
    ['packages', 'boardingPackage', 'stable.manage'],
    // Cennik usług widzą wszyscy członkowie ośrodka.
    ['services', 'serviceType', undefined],
  ] as const) {
    const table = db[model] as typeof db.serviceType;
    // Czas trwania ma tylko usługa, pakiet pensjonatowy nie.
    const fields = (body: z.output<typeof catalogSchema>) => {
      const { minutes, ...data } = price(body);
      return segment === 'services' ? { ...data, minutes } : data;
    };
    route(app, 'GET', `/v1/orgs/:id/${segment}`, {}, async ({ user, params }): Promise<CatalogItem[]> => {
      await requireOrg(user.id, params.id!, readers);
      const rows = await table.findMany({ where: { organizationId: params.id }, orderBy: { name: 'asc' } });
      return rows.map(({ organizationId: _, ...row }) => row);
    });
    route(app, 'POST', `/v1/orgs/:id/${segment}`, { body: catalogSchema }, async ({ user, params, body }) => {
      await requireOrg(user.id, params.id!, 'stable.manage');
      await table.create({ data: { ...fields(body), organizationId: params.id! } });
    });
    route(app, 'PUT', `/v1/orgs/:id/${segment}/:itemId`, { body: catalogSchema }, async ({ user, params, body }) => {
      await requireOrg(user.id, params.id!, 'stable.manage');
      const { count } = await table.updateMany({
        where: { id: params.itemId, organizationId: params.id },
        data: fields(body),
      });
      if (!count) throw notFound();
    });
  }

  // ---- centrum „Dzisiaj”

  route(app, 'GET', '/v1/orgs/:id/dashboard', {}, async ({ user, params }): Promise<Dashboard> => {
    const my = await requireOrg(user.id, params.id!);
    const organizationId = params.id!;
    const can = (p: string) => my.permissions.includes(p);
    if (!can('tasks.execute') && !can('tasks.manage') && !can('stable.manage')) throw forbidden();
    const today = localDate();
    await materialize(organizationId, today);
    const tasks = await db.task.findMany({
      where: {
        organizationId,
        status: { not: 'CANCELLED' },
        // Zaległe z ostatnich dni nie mogą zniknąć o północy.
        OR: [{ date: today }, { status: 'OPEN', date: { gte: addDays(today, -7), lt: today } }],
      },
    });
    const now = new Date();
    const [pendingOrders, pendingStays, boxes, horses] = await Promise.all([
      can('stable.manage') ? db.serviceOrder.count({ where: { organizationId, status: 'SUBMITTED' } }) : 0,
      can('horses.manage') ? db.stay.count({ where: { organizationId, status: 'PENDING' } }) : 0,
      db.box.findMany({ where: { organizationId, blocked: false }, include: { assignments: { where: { endsAt: null } } } }),
      db.stay.count({ where: { organizationId, status: 'ACTIVE' } }),
    ]);
    const open = tasks.filter((t) => t.status === 'OPEN');
    return {
      today,
      tasks: {
        open: open.length,
        overdue: open.filter((t) => t.dueAt < now).length,
        done: tasks.filter((t) => t.status !== 'OPEN').length,
        problems: tasks.filter((t) => t.problem).length,
        mine: open.filter((t) => t.assigneeId === user.id).length,
      },
      pendingOrders,
      pendingStays,
      freeBoxes: boxes.reduce((sum, b) => sum + Math.max(0, b.capacity - b.assignments.length), 0),
      horses,
    };
  });
}
