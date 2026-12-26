import { careItemSchema, type CareCard, type EmergencySheet, type CareItemInfo, type CarePlanInfo } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { horsePeople, membersWith, notify } from '../lib/notify';
import { localDate } from '../lib/time';
import { assertProduct } from '../lib/stock';
import { manageStay, ownerContacts, requireStay } from './stable';
import { assertAssignee, materialize } from './tasks';

const include = { items: true, acks: true } as const;

async function toPlans(
  userId: string,
  plans: Awaited<ReturnType<typeof db.carePlan.findMany<{ include: typeof include }>>>,
): Promise<CarePlanInfo[]> {
  const name = await userNames(plans.flatMap((p) => [p.approvedById, ...p.items.map((i) => i.assigneeId)]));
  return plans.map((p) => ({
    id: p.id,
    version: p.version,
    status: p.status as CarePlanInfo['status'],
    approvedByName: p.approvedById ? name(p.approvedById) : null,
    approvedAt: p.approvedAt?.toISOString() ?? null,
    acknowledged: p.acks.some((a) => a.userId === userId),
    items: p.items
      .sort((a, b) => (a.times[0] ?? '').localeCompare(b.times[0] ?? ''))
      .map((i) => ({
        id: i.id,
        type: i.type as CareItemInfo['type'],
        title: i.title,
        instructions: i.instructions,
        times: i.times,
        daysOfWeek: i.daysOfWeek,
        excludedDates: i.excludedDates,
        startDate: i.startDate,
        endDate: i.endDate,
        assigneeName: i.assigneeId ? name(i.assigneeId) : null,
        priority: i.priority as CareItemInfo['priority'],
        productId: i.productId,
        qty: i.qtyMilli === null ? null : i.qtyMilli / 1000,
      })),
  }));
}

async function draftPlan(userId: string, planId: string) {
  const plan = await db.carePlan.findUnique({ where: { id: planId } });
  if (!plan) throw notFound();
  const context = await requireStay(userId, plan.stayId);
  if (!context.permissions.includes('tasks.manage')) throw forbidden();
  if (plan.status !== 'DRAFT') throw conflict('PLAN_NOT_DRAFT');
  return { plan, ...context };
}

export function careRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/stays/:id/plans', {}, async ({ user, params }) => {
    const { permissions } = await requireStay(user.id, params.id!);
    const plans = await db.carePlan.findMany({
      where: {
        stayId: params.id,
        // Szkic widzą tylko osoby, które mogą go edytować.
        ...(permissions.includes('tasks.manage') ? {} : { status: { not: 'DRAFT' } }),
      },
      include,
      orderBy: { version: 'desc' },
      take: 20,
    });
    return toPlans(user.id, plans);
  });

  // Nowa wersja = kopia obowiązującej, którą się edytuje i zatwierdza.
  route(app, 'POST', '/v1/stays/:id/plans', {}, async ({ user, params }) => {
    const { stay, permissions } = await requireStay(user.id, params.id!);
    if (!permissions.includes('tasks.manage')) throw forbidden();
    if (stay.status !== 'ACTIVE') throw conflict('STAY_NOT_ACTIVE');
    if (await db.carePlan.count({ where: { stayId: stay.id, status: 'DRAFT' } })) {
      throw conflict('DRAFT_EXISTS');
    }
    const last = await db.carePlan.findFirst({ where: { stayId: stay.id }, orderBy: { version: 'desc' }, include });
    const current = await db.carePlan.findFirst({ where: { stayId: stay.id, status: 'APPROVED' }, include });
    await db.carePlan.create({
      data: {
        stayId: stay.id,
        organizationId: stay.organizationId,
        horseId: stay.horseId,
        version: (last?.version ?? 0) + 1,
        createdById: user.id,
        items: { create: (current?.items ?? []).map(({ id: _, planId: __, ...item }) => item) },
      },
    });
  });

  route(app, 'POST', '/v1/plans/:id/items', { body: careItemSchema }, async ({ user, params, body }) => {
    const { plan } = await draftPlan(user.id, params.id!);
    await assertAssignee(plan.organizationId, body.assigneeId);
    const { qty, ...item } = body;
    await assertProduct(plan.organizationId, item.productId);
    await db.careItem.create({ data: { ...item, qtyMilli: qty, planId: plan.id, itemKey: crypto.randomUUID() } });
  });

  route(app, 'PUT', '/v1/plans/:id/items/:itemId', { body: careItemSchema }, async ({ user, params, body }) => {
    const { plan } = await draftPlan(user.id, params.id!);
    await assertAssignee(plan.organizationId, body.assigneeId);
    const { qty, ...item } = body;
    await assertProduct(plan.organizationId, item.productId);
    const { count } = await db.careItem.updateMany({
      where: { id: params.itemId, planId: plan.id },
      data: { ...item, qtyMilli: qty },
    });
    if (!count) throw notFound();
  });

  route(app, 'DELETE', '/v1/plans/:id/items/:itemId', {}, async ({ user, params }) => {
    const { plan } = await draftPlan(user.id, params.id!);
    await db.careItem.deleteMany({ where: { id: params.itemId, planId: plan.id } });
  });

  route(app, 'DELETE', '/v1/plans/:id', {}, async ({ user, params }) => {
    const { plan } = await draftPlan(user.id, params.id!);
    await db.carePlan.delete({ where: { id: plan.id } });
  });

  route(app, 'POST', '/v1/plans/:id/approve', {}, async ({ user, params }) => {
    const { plan } = await draftPlan(user.id, params.id!);
    await manageStay(user.id, plan.stayId);
    const approvedAt = new Date();
    await db.$transaction([
      db.carePlan.updateMany({ where: { stayId: plan.stayId, status: 'APPROVED' }, data: { status: 'SUPERSEDED' } }),
      db.carePlan.update({ where: { id: plan.id }, data: { status: 'APPROVED', approvedById: user.id, approvedAt } }),
      // Niewykonane zadania ze starej wersji znikają; wykonane zostają w historii.
      db.task.deleteMany({
        where: { stayId: plan.stayId, status: 'OPEN', planVersion: { not: null }, date: { gte: localDate() } },
      }),
    ]);
    await materialize(plan.organizationId, localDate());
    await audit(user.id, 'CARE_PLAN_APPROVED', {
      organizationId: plan.organizationId,
      horseId: plan.horseId,
      detail: `wersja ${plan.version}`,
    });
    const horse = await db.horse.findUniqueOrThrow({ where: { id: plan.horseId } });
    await notify([...(await membersWith(plan.organizationId, 'tasks.execute')), ...(await horsePeople(plan.horseId))], {
      title: 'Nowa instrukcja opieki',
      body: `${horse.name}: obowiązuje wersja ${plan.version}`,
      link: `/care/${plan.horseId}`,
      key: `plan:${plan.id}`,
    });
  });

  route(app, 'POST', '/v1/plans/:id/ack', {}, async ({ user, params }) => {
    const plan = await db.carePlan.findUnique({ where: { id: params.id } });
    if (!plan || plan.status !== 'APPROVED') throw notFound();
    await requireOrg(user.id, plan.organizationId, 'tasks.execute');
    await db.carePlanAck.upsert({
      where: { planId_userId: { planId: plan.id, userId: user.id } },
      create: { planId: plan.id, userId: user.id },
      update: {},
    });
  });

  /** Szybka karta opieki dla personelu. */
  route(app, 'GET', '/v1/orgs/:id/care/:horseId', {}, async ({ user, params }): Promise<CareCard> => {
    await requireOrg(user.id, params.id!, 'tasks.execute');
    const stay = await db.stay.findFirst({
      where: { organizationId: params.id, horseId: params.horseId, status: 'ACTIVE' },
      include: {
        horse: true,
        absences: { where: { returnedAt: null, startsAt: { lte: new Date() } } },
        boxes: { where: { endsAt: null }, include: { box: true } },
      },
    });
    if (!stay) throw notFound();
    const plan = await db.carePlan.findFirst({ where: { stayId: stay.id, status: 'APPROVED' }, include });
    return {
      horseId: stay.horseId,
      horseName: stay.horse.name,
      stayId: stay.id,
      boxName: stay.boxes[0]?.box.name ?? null,
      away: stay.absences.length > 0,
      emergencyInfo: stay.emergencyInfo,
      vetContact: stay.vetContact,
      ownerContacts: await ownerContacts(user.id, stay.horseId),
      plan: plan ? (await toPlans(user.id, [plan]))[0]! : null,
    };
  });

  /** Arkusz awaryjny do wydruku: konie w ośrodku z boksem i kontaktami (te same prawa co karta opieki). */
  route(app, 'GET', '/v1/orgs/:id/emergency', {}, async ({ user, params }): Promise<EmergencySheet> => {
    await requireOrg(user.id, params.id!, 'tasks.execute');
    const [organization, stays] = await Promise.all([
      db.organization.findUniqueOrThrow({ where: { id: params.id } }),
      db.stay.findMany({
        where: { organizationId: params.id, status: 'ACTIVE' },
        include: {
          horse: true,
          absences: { where: { returnedAt: null, startsAt: { lte: new Date() } } },
          boxes: { where: { endsAt: null }, include: { box: true } },
        },
        orderBy: { horse: { name: 'asc' } },
      }),
    ]);
    return {
      organizationName: organization.name,
      generatedAt: new Date().toISOString(),
      horses: await Promise.all(
        stays.map(async (stay) => ({
          horseId: stay.horseId,
          horseName: stay.horse.name,
          boxName: stay.boxes[0]?.box.name ?? null,
          away: stay.absences.length > 0,
          emergencyInfo: stay.emergencyInfo,
          vetContact: stay.vetContact,
          ownerContacts: await ownerContacts(user.id, stay.horseId),
        })),
      ),
    };
  });
}
