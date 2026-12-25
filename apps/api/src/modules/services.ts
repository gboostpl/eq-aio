import {
  decideOrderSchema,
  orderSchema,
  type ServiceOption,
  type ServiceOrderInfo,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { audit, horseAccess, requireOrg, userNames } from '../lib/access';
import { ruledPrice } from '../lib/billing';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { localDate, toUtc } from '../lib/time';

/** Zamawiać może osoba związana z koniem (właściciel, współwłaściciel, dzierżawca, opiekun). */
async function requireClient(userId: string, horseId: string) {
  const access = await horseAccess(userId, horseId);
  if (!access) throw notFound();
  if (!access.relationship || access.relationship === 'RIDER') throw forbidden();
}

async function toOrders(orders: Awaited<ReturnType<typeof db.serviceOrder.findMany>>): Promise<ServiceOrderInfo[]> {
  const [horses, orgs, done, name] = await Promise.all([
    db.horse.findMany({ where: { id: { in: orders.map((o) => o.horseId) } } }),
    db.organization.findMany({ where: { id: { in: orders.map((o) => o.organizationId) } } }),
    db.task.groupBy({
      by: ['serviceOrderId'],
      where: { serviceOrderId: { in: orders.map((o) => o.id) }, status: { in: ['DONE', 'PARTIAL'] } },
      _count: true,
    }),
    userNames(orders.map((o) => o.requestedById)),
  ]);
  return orders.map((o) => ({
    id: o.id,
    horseId: o.horseId,
    horseName: horses.find((h) => h.id === o.horseId)?.name ?? '',
    organizationName: orgs.find((x) => x.id === o.organizationId)?.name ?? '',
    name: o.name,
    priceGrosze: o.priceGrosze,
    dates: o.dates,
    time: o.time,
    note: o.note,
    reply: o.reply,
    status: o.status as ServiceOrderInfo['status'],
    requestedByName: name(o.requestedById),
    done: done.find((d) => d.serviceOrderId === o.id)?._count ?? 0,
  }));
}

export function serviceRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/horses/:id/service-options', {}, async ({ user, params }): Promise<ServiceOption[]> => {
    await requireClient(user.id, params.id!);
    const stays = await db.stay.findMany({
      where: { horseId: params.id, status: 'ACTIVE' },
      include: { organization: true },
    });
    const services = await db.serviceType.findMany({
      where: { organizationId: { in: stays.map((s) => s.organizationId) }, active: true },
      orderBy: { name: 'asc' },
    });
    return stays.map((s) => ({
      organizationId: s.organizationId,
      organizationName: s.organization.name,
      services: services
        .filter((x) => x.organizationId === s.organizationId)
        .map(({ organizationId: _, ...x }) => x),
    }));
  });

  route(app, 'GET', '/v1/horses/:id/orders', {}, async ({ user, params }) => {
    await requireClient(user.id, params.id!);
    return toOrders(
      await db.serviceOrder.findMany({ where: { horseId: params.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    );
  });

  route(app, 'POST', '/v1/horses/:id/orders', { body: orderSchema }, async ({ user, params, body }) => {
    const horseId = params.id!;
    await requireClient(user.id, horseId);
    const { organizationId, serviceTypeId, dates, time, note } = body;
    if (!(await db.stay.count({ where: { horseId, organizationId, status: 'ACTIVE' } }))) {
      throw conflict('HORSE_NOT_BOARDED');
    }
    const type = await db.serviceType.findFirst({ where: { id: serviceTypeId, organizationId, active: true } });
    if (!type) throw notFound();
    if (dates.some((d) => d < localDate())) throw conflict('PAST_DATE');
    const order = await db.serviceOrder.create({
      data: {
        organizationId,
        horseId,
        serviceTypeId,
        name: type.name,
        priceGrosze:
          (await ruledPrice(db, organizationId, type.id, user.id, [...dates].sort()[0]!)) ?? type.priceGrosze,
        dates,
        time,
        note,
        requestedById: user.id,
      },
    });
    await notify(await membersWith(organizationId, 'stable.manage'), {
      title: 'Nowe zamówienie usługi',
      body: `${type.name} (${dates.join(', ')})`,
      link: '/services',
      key: `order:${order.id}`,
    });
    return { id: order.id };
  });

  route(app, 'GET', '/v1/orgs/:id/orders', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'stable.manage');
    return toOrders(
      await db.serviceOrder.findMany({
        where: { organizationId: params.id },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    );
  });

  route(app, 'POST', '/v1/orders/:id/decide', { body: decideOrderSchema }, async ({ user, params, body }) => {
    const order = await db.serviceOrder.findUnique({ where: { id: params.id } });
    if (!order) throw notFound();
    await requireOrg(user.id, order.organizationId, 'stable.manage');
    const stay = await db.stay.findFirst({
      where: { horseId: order.horseId, organizationId: order.organizationId, status: 'ACTIVE' },
    });
    if (body.accept && !stay) throw conflict('HORSE_NOT_BOARDED');
    await db.$transaction(async (tx) => {
      const { count } = await tx.serviceOrder.updateMany({
        where: { id: order.id, status: 'SUBMITTED' },
        data: { status: body.accept ? 'ACCEPTED' : 'REJECTED', reply: body.reply, decidedById: user.id },
      });
      if (!count) throw conflict('ALREADY_DONE');
      if (!body.accept) return;
      await tx.task.createMany({
        data: order.dates.map((date) => ({
          organizationId: order.organizationId,
          horseId: order.horseId,
          stayId: stay!.id,
          serviceOrderId: order.id,
          type: 'OTHER',
          title: order.name,
          instructions: order.note,
          date,
          time: order.time,
          dueAt: toUtc(`${date} ${order.time}`),
          key: `order:${order.id}:${date}`,
        })),
        skipDuplicates: true,
      });
    });
    await audit(user.id, body.accept ? 'ORDER_ACCEPTED' : 'ORDER_REJECTED', {
      organizationId: order.organizationId,
      horseId: order.horseId,
      detail: order.name,
    });
    await notify([order.requestedById], {
      title: body.accept ? 'Zamówienie przyjęte' : 'Zamówienie odrzucone',
      body: [order.name, body.reply].filter(Boolean).join(': '),
      link: `/services`,
      key: `order-decided:${order.id}`,
    });
  });

  route(app, 'POST', '/v1/orders/:id/cancel', {}, async ({ user, params }) => {
    const order = await db.serviceOrder.findUnique({ where: { id: params.id } });
    if (!order) throw notFound();
    if (order.requestedById !== user.id) await requireOrg(user.id, order.organizationId, 'stable.manage');
    else await requireClient(user.id, order.horseId);
    await db.$transaction(async (tx) => {
      const { count } = await tx.serviceOrder.updateMany({
        where: { id: order.id, status: { in: ['SUBMITTED', 'ACCEPTED'] } },
        data: { status: 'CANCELLED' },
      });
      if (!count) throw conflict('ALREADY_DONE');
      await tx.task.updateMany({
        where: { serviceOrderId: order.id, status: 'OPEN' },
        data: { status: 'CANCELLED' },
      });
    });
    await notify([order.requestedById, ...(await membersWith(order.organizationId, 'stable.manage'))].filter((id) => id !== user.id), {
      title: 'Anulowano zamówienie',
      body: order.name,
      link: '/services',
      key: `order-cancelled:${order.id}`,
    });
  });
}
