import {
  batchSchema,
  countSchema,
  moveSchema,
  offerSchema,
  productSchema,
  purchaseSchema,
  receiveSchema,
  reservationSchema,
  supplierSchema,
  warehouseSchema,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { crud } from '../lib/crud';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { assertAvailable, assertProduct, lockProduct, onHand } from '../lib/stock';
import { addDays, localDate } from '../lib/time';

const DAY = 86_400_000;

function parseUnits(text: string | null) {
  return (text ?? '')
    .split(';')
    .map((part) => part.split('='))
    .filter((p) => p.length === 2)
    .map(([name, factor]) => ({ name: name!.trim(), factorMilli: Math.round(Number(factor!.trim().replace(',', '.')) * 1000) }))
    .filter((u) => u.name && u.factorMilli > 0);
}

/** Stan, zużycie i prognoza liczone deterministycznie z ruchów z ostatnich 30 dni. */
export async function stockOverview(organizationId: string) {
  const since = new Date(Date.now() - 30 * DAY);
  const [products, totals, used, first, reservations, orders, batches, horses] = await Promise.all([
    db.product.findMany({ where: { organizationId }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    db.stockMove.groupBy({ by: ['productId', 'warehouseId'], where: { organizationId }, _sum: { qtyMilli: true } }),
    db.stockMove.groupBy({
      by: ['productId', 'estimated'],
      where: { organizationId, type: { in: ['ISSUE', 'CONSUMPTION'] }, createdAt: { gte: since } },
      _sum: { qtyMilli: true },
    }),
    db.stockMove.groupBy({ by: ['productId'], where: { organizationId }, _min: { createdAt: true } }),
    db.stockReservation.findMany({ where: { organizationId, releasedAt: null } }),
    db.purchaseOrder.findMany({ where: { organizationId, status: { in: ['APPROVED', 'DELIVERED'] } } }),
    db.batch.findMany({ where: { productId: { in: (await db.product.findMany({ where: { organizationId }, select: { id: true } })).map((p) => p.id) } } }),
    db.stay.count({ where: { organizationId, status: 'ACTIVE' } }),
  ]);
  const month = new Date().getMonth();
  return products.map((p) => {
    const stores = totals.filter((t) => t.productId === p.id).map((t) => ({ warehouseId: t.warehouseId, qty: (t._sum.qtyMilli ?? 0) / 1000 }));
    const stock = stores.reduce((s, x) => s + x.qty, 0);
    const reserved = reservations.filter((r) => r.productId === p.id).reduce((s, r) => s + r.qtyMilli, 0) / 1000;
    const usage = used.filter((u) => u.productId === p.id);
    const measured = -(usage.find((u) => !u.estimated)?._sum.qtyMilli ?? 0) / 1000;
    const estimated = -(usage.find((u) => u.estimated)?._sum.qtyMilli ?? 0) / 1000;
    const start = first.find((f) => f.productId === p.id)?._min.createdAt;
    const days = start ? Math.min(30, Math.max(1, Math.ceil((Date.now() - start.getTime()) / DAY))) : 30;
    // Sezonowość: współczynnik ustawiony przez człowieka dla bieżącego miesiąca.
    const daily = ((measured + estimated) / days) * ((p.seasonPct[month] ?? 100) / 100);
    const available = stock - reserved;
    const daysLeft = daily > 0 ? Math.max(0, Math.floor(available / daily)) : null;
    const onOrder = orders
      .flatMap((o) => o.lines as { productId: string; qtyMilli: number }[])
      .filter((l) => l.productId === p.id)
      .reduce((s, l) => s + l.qtyMilli, 0) / 1000;
    const horizon = p.leadDays + p.safetyDays;
    const low = p.active && (available <= p.minMilli / 1000 || (daysLeft !== null && daysLeft <= horizon));
    const need = Math.max(0, Math.max(p.targetMilli / 1000, daily * (horizon + 30)) - available - onOrder);
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      unit: p.unit,
      units: (p.units as { name: string; factorMilli: number }[]).map((u) => ({ name: u.name, factor: u.factorMilli / 1000 })),
      min: p.minMilli / 1000,
      target: p.targetMilli / 1000,
      safetyDays: p.safetyDays,
      leadDays: p.leadDays,
      season: p.seasonPct.join(' '),
      supplierId: p.supplierId,
      ownerHorseId: p.ownerHorseId,
      priceGrosze: p.priceGrosze,
      sellGrosze: p.sellGrosze,
      active: p.active,
      stock,
      reserved,
      onOrder,
      stores,
      daily: Math.round(daily * 1000) / 1000,
      estimatedShare: measured + estimated > 0 ? Math.round((estimated / (measured + estimated)) * 100) : 0,
      dailyPerHorse: horses ? Math.round((daily / horses) * 1000) / 1000 : null,
      horses,
      daysLeft,
      depletion: daysLeft === null ? null : addDays(localDate(), daysLeft),
      low,
      suggested: low ? Math.ceil(need) : 0,
      batches: batches
        .filter((b) => b.productId === p.id)
        .map((b) => ({ id: b.id, code: b.code, expiresOn: b.expiresOn, status: b.status, note: b.note })),
    };
  });
}

/** Raz w tygodniu na produkt przypomina o niskim zapasie i kończących się terminach. */
export async function stockAlerts(organizationId: string) {
  const week = Math.floor(Date.now() / (7 * DAY));
  const overview = await stockOverview(organizationId);
  const soon = addDays(localDate(), 14);
  for (const p of overview) {
    const expiring = p.batches.some((b) => b.expiresOn && b.expiresOn <= soon && b.status === 'OK') && p.stock > 0;
    if (!p.low && !expiring) continue;
    await notify(await membersWith(organizationId, 'stock.manage'), {
      title: p.low ? 'Niski zapas' : 'Kończy się termin przydatności',
      body: p.low ? `${p.name}: ${p.stock} ${p.unit}${p.daysLeft === null ? '' : `, na ${p.daysLeft} dni`}` : p.name,
      link: '/stock',
      key: `stock:${p.id}:${p.low ? 'low' : 'exp'}:${week}`,
    });
  }
}

export function stockRoutes(app: FastifyInstance) {
  crud(app, { path: 'warehouses', model: db.warehouse, schema: warehouseSchema, write: 'stock.manage', orderBy: { name: 'asc' } });
  crud(app, { path: 'suppliers', model: db.supplier, schema: supplierSchema, write: 'stock.manage', orderBy: { name: 'asc' } });

  async function productData(body: ReturnType<typeof productSchema.parse>, organizationId: string) {
    const { units, min, target, season, price, sellPrice, ...data } = body;
    if (data.supplierId && !(await db.supplier.count({ where: { id: data.supplierId, organizationId } }))) throw notFound();
    if (data.ownerHorseId && !(await db.stay.count({ where: { organizationId, horseId: data.ownerHorseId, status: 'ACTIVE' } }))) {
      throw conflict('HORSE_NOT_BOARDED');
    }
    const seasonPct = (season ?? '').split(/[\s;,]+/).filter(Boolean).map(Number).filter((n) => n >= 0 && n <= 500).slice(0, 12);
    return { ...data, units: parseUnits(units), minMilli: min, targetMilli: target, priceGrosze: price, sellGrosze: sellPrice, seasonPct };
  }
  route(app, 'GET', '/v1/orgs/:id/stock', {}, async ({ user, params }) => {
    const my = await requireOrg(user.id, params.id!);
    if (!my.permissions.includes('stock.manage') && !my.permissions.includes('tasks.execute')) throw forbidden();
    const rows = await stockOverview(params.id!);
    // Ceny zakupu widzi tylko zarządzający magazynem.
    return my.permissions.includes('stock.manage') ? rows : rows.map((r) => ({ ...r, priceGrosze: null }));
  });
  route(app, 'POST', '/v1/orgs/:id/products', { body: productSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    const product = await db.product.create({ data: { ...(await productData(body, params.id!)), organizationId: params.id! } });
    return { id: product.id };
  });
  route(app, 'PUT', '/v1/orgs/:id/products/:itemId', { body: productSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    const { count } = await db.product.updateMany({
      where: { id: params.itemId, organizationId: params.id },
      data: await productData(body, params.id!),
    });
    if (!count) throw notFound();
  });

  route(app, 'POST', '/v1/orgs/:id/moves', { body: moveSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    const my = await requireOrg(user.id, organizationId);
    const manage = my.permissions.includes('stock.manage');
    // Pracownik może wydać, zwrócić i zgłosić stratę; reszta dla magazyniera.
    if (!manage && !(my.permissions.includes('tasks.execute') && ['ISSUE', 'RETURN', 'LOSS'].includes(body.type))) throw forbidden();
    const product = await db.product.findFirst({ where: { id: body.productId, organizationId } });
    if (!product) throw notFound();
    for (const id of [body.warehouseId, body.toWarehouseId]) {
      if (id && !(await db.warehouse.count({ where: { id, organizationId } }))) throw notFound();
    }
    if (body.horseId && !(await db.stay.count({ where: { organizationId, horseId: body.horseId, status: 'ACTIVE' } }))) {
      throw conflict('HORSE_NOT_BOARDED');
    }
    const factor = body.unit && body.unit !== product.unit
      ? (product.units as { name: string; factorMilli: number }[]).find((u) => u.name === body.unit)?.factorMilli
      : 1000;
    if (!factor) throw conflict('UNKNOWN_UNIT');
    const qty = Math.round((body.qty * factor) / 1000);
    const outgoing = ['ISSUE', 'LOSS', 'TRANSFER'].includes(body.type) || (body.type === 'CORRECTION' && body.decrease);
    const key = body.requestKey ? `move:${user.id}:${body.requestKey}` : null;

    await db.$transaction(async (tx) => {
      await lockProduct(tx, product.id);
      if (key && (await tx.stockMove.count({ where: { sourceKey: key } }))) return;
      let batchId = body.batchId;
      if (batchId) {
        const batch = await tx.batch.findFirst({ where: { id: batchId, productId: product.id } });
        if (!batch) throw notFound();
        if (batch.status !== 'OK' && body.type === 'ISSUE') throw conflict('BATCH_BLOCKED');
      } else if (body.type === 'RECEIPT' && (body.batchCode || body.expiresOn)) {
        const batch = await tx.batch.create({
          data: { productId: product.id, code: body.batchCode ?? localDate(), expiresOn: body.expiresOn, supplierId: product.supplierId, unitGrosze: body.price },
        });
        batchId = batch.id;
      }
      if (outgoing) await assertAvailable(tx, product.id, body.warehouseId, qty, body.batchId ?? undefined);
      const base = {
        organizationId,
        productId: product.id,
        batchId,
        horseId: body.horseId,
        reason: body.reason,
        estimated: body.estimated,
        unitGrosze: body.price ?? product.priceGrosze,
        authorId: user.id,
        type: body.type,
      };
      await tx.stockMove.create({
        data: { ...base, warehouseId: body.warehouseId, qtyMilli: outgoing ? -qty : qty, sourceKey: key },
      });
      if (body.type === 'TRANSFER') {
        if (!body.toWarehouseId || body.toWarehouseId === body.warehouseId) throw conflict('BAD_RANGE');
        await tx.stockMove.create({ data: { ...base, warehouseId: body.toWarehouseId, qtyMilli: qty } });
      }
      if (body.type === 'RECEIPT' && body.price !== null) {
        await tx.product.update({ where: { id: product.id }, data: { priceGrosze: body.price } });
      }
    });
    await audit(user.id, 'STOCK_MOVE', { organizationId, detail: `${body.type} ${product.name}` });
  });

  route(app, 'POST', '/v1/orgs/:id/counts', { body: countSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    await assertProduct(params.id!, body.productId);
    if (!(await db.warehouse.count({ where: { id: body.warehouseId, organizationId: params.id } }))) throw notFound();
    await db.$transaction(async (tx) => {
      await lockProduct(tx, body.productId);
      const diff = body.counted - (await onHand(tx, body.productId, body.warehouseId));
      if (!diff) return;
      await tx.stockMove.create({
        data: {
          organizationId: params.id!,
          productId: body.productId,
          warehouseId: body.warehouseId,
          qtyMilli: diff,
          type: 'COUNT',
          reason: body.reason,
          authorId: user.id,
        },
      });
    });
  });

  route(app, 'GET', '/v1/orgs/:id/moves', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    const rows = await db.stockMove.findMany({ where: { organizationId: params.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    const [products, warehouses, horses, name] = await Promise.all([
      db.product.findMany({ where: { organizationId: params.id } }),
      db.warehouse.findMany({ where: { organizationId: params.id } }),
      db.horse.findMany({ where: { id: { in: rows.flatMap((r) => (r.horseId ? [r.horseId] : [])) } } }),
      userNames(rows.map((r) => r.authorId)),
    ]);
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      product: products.find((p) => p.id === r.productId)?.name ?? '',
      unit: products.find((p) => p.id === r.productId)?.unit ?? '',
      warehouse: warehouses.find((w) => w.id === r.warehouseId)?.name ?? '',
      horse: horses.find((h) => h.id === r.horseId)?.name ?? null,
      qty: r.qtyMilli / 1000,
      estimated: r.estimated,
      reason: r.reason,
      by: name(r.authorId),
      at: r.createdAt.toISOString(),
    }));
  });

  route(app, 'PUT', '/v1/batches/:id', { body: batchSchema }, async ({ user, params, body }) => {
    const batch = await db.batch.findUnique({ where: { id: params.id } });
    const product = batch && (await db.product.findUnique({ where: { id: batch.productId } }));
    if (!batch || !product) throw notFound();
    await requireOrg(user.id, product.organizationId, 'stock.manage');
    await db.batch.update({ where: { id: batch.id }, data: body });
  });

  route(app, 'POST', '/v1/orgs/:id/reservations', { body: reservationSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    await assertProduct(params.id!, body.productId);
    await db.$transaction(async (tx) => {
      await lockProduct(tx, body.productId);
      const reserved = await tx.stockReservation.aggregate({ where: { productId: body.productId, releasedAt: null }, _sum: { qtyMilli: true } });
      if ((await onHand(tx, body.productId)) - (reserved._sum.qtyMilli ?? 0) < body.qty) throw conflict('NOT_ENOUGH_STOCK');
      await tx.stockReservation.create({ data: { organizationId: params.id!, productId: body.productId, qtyMilli: body.qty, note: body.note } });
    });
  });
  route(app, 'GET', '/v1/orgs/:id/reservations', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    const rows = await db.stockReservation.findMany({ where: { organizationId: params.id, releasedAt: null } });
    const products = await db.product.findMany({ where: { organizationId: params.id } });
    return rows.map((r) => ({ id: r.id, product: products.find((p) => p.id === r.productId)?.name ?? '', qty: r.qtyMilli / 1000, note: r.note }));
  });
  route(app, 'DELETE', '/v1/orgs/:id/reservations/:itemId', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    await db.stockReservation.updateMany({ where: { id: params.itemId, organizationId: params.id }, data: { releasedAt: new Date() } });
  });

  // ---- dostawcy i zamówienia

  crud(app, {
    path: 'offers',
    model: db.supplierOffer,
    schema: offerSchema,
    write: 'stock.manage',
    read: ['stock.manage'],
    orderBy: { createdAt: 'desc' },
    data: async ({ price, ...body }, organizationId) => {
      await assertProduct(organizationId, body.productId);
      if (!(await db.supplier.count({ where: { id: body.supplierId, organizationId } }))) throw notFound();
      return { ...body, priceGrosze: price };
    },
  });

  route(app, 'GET', '/v1/orgs/:id/purchases', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    const [rows, suppliers, products] = await Promise.all([
      db.purchaseOrder.findMany({ where: { organizationId: params.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
      db.supplier.findMany({ where: { organizationId: params.id } }),
      db.product.findMany({ where: { organizationId: params.id } }),
    ]);
    return rows.map((o) => ({
      id: o.id,
      status: o.status,
      supplier: suppliers.find((s) => s.id === o.supplierId)?.name ?? '',
      expectedOn: o.expectedOn,
      totalGrosze: o.totalGrosze,
      note: o.note,
      lines: (o.lines as { productId: string; qtyMilli: number; priceGrosze: number | null }[]).map((l) => ({
        product: products.find((p) => p.id === l.productId)?.name ?? '',
        unit: products.find((p) => p.id === l.productId)?.unit ?? '',
        qty: l.qtyMilli / 1000,
        priceGrosze: l.priceGrosze,
      })),
    }));
  });

  route(app, 'POST', '/v1/orgs/:id/purchases', { body: purchaseSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'stock.manage');
    if (!(await db.supplier.count({ where: { id: body.supplierId, organizationId: params.id } }))) throw notFound();
    for (const line of body.lines) await assertProduct(params.id!, line.productId);
    const lines = body.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qty, priceGrosze: l.price }));
    await db.purchaseOrder.create({
      data: {
        organizationId: params.id!,
        supplierId: body.supplierId,
        expectedOn: body.expectedOn,
        note: body.note,
        lines,
        totalGrosze: lines.reduce((s, l) => s + Math.round(((l.priceGrosze ?? 0) * l.qtyMilli) / 1000), 0),
        createdById: user.id,
      },
    });
  });

  async function order(userId: string, id: string) {
    const row = await db.purchaseOrder.findUnique({ where: { id } });
    if (!row) throw notFound();
    await requireOrg(userId, row.organizationId, 'stock.manage');
    return row;
  }
  const steps = { approve: ['DRAFT', 'APPROVED'], deliver: ['APPROVED', 'DELIVERED'], cancel: ['DRAFT', 'CANCELLED'] } as const;
  for (const [action, [from, to]] of Object.entries(steps)) {
    route(app, 'POST', `/v1/purchases/:id/${action}`, {}, async ({ user, params }) => {
      const row = await order(user.id, params.id!);
      const { count } = await db.purchaseOrder.updateMany({
        where: { id: row.id, status: action === 'cancel' ? { in: ['DRAFT', 'APPROVED'] } : from },
        data: {
          status: to,
          ...(action === 'approve' && { approvedById: user.id }),
          ...(action === 'deliver' && { deliveredAt: new Date() }),
        },
      });
      if (!count) throw conflict('ALREADY_DONE');
    });
  }

  // Kontrola dostawy i przyjęcie: jedno przyjęcie na linię zamówienia.
  route(app, 'POST', '/v1/purchases/:id/receive', { body: receiveSchema }, async ({ user, params, body }) => {
    const row = await order(user.id, params.id!);
    if (!(await db.warehouse.count({ where: { id: body.warehouseId, organizationId: row.organizationId } }))) throw notFound();
    const lines = row.lines as { productId: string; qtyMilli: number; priceGrosze: number | null }[];
    await db.$transaction(async (tx) => {
      const { count } = await tx.purchaseOrder.updateMany({
        where: { id: row.id, status: { in: ['APPROVED', 'DELIVERED'] } },
        data: { status: 'RECEIVED', receivedAt: new Date() },
      });
      if (!count) throw conflict('ALREADY_DONE');
      let total = 0;
      for (const [index, line] of lines.entries()) {
        const check = body.lines[index];
        const qty = check ? check.qty : line.qtyMilli;
        if (!qty) continue;
        await lockProduct(tx, line.productId);
        const batch = await tx.batch.create({
          data: {
            productId: line.productId,
            code: check?.batchCode ?? `${localDate()}/${index + 1}`,
            expiresOn: check?.expiresOn,
            status: check?.status ?? 'OK',
            supplierId: row.supplierId,
            unitGrosze: line.priceGrosze,
          },
        });
        await tx.stockMove.create({
          data: {
            organizationId: row.organizationId,
            productId: line.productId,
            warehouseId: body.warehouseId,
            batchId: batch.id,
            qtyMilli: qty,
            type: 'RECEIPT',
            unitGrosze: line.priceGrosze,
            authorId: user.id,
            sourceKey: `po:${row.id}:${index}`,
          },
        });
        if (line.priceGrosze !== null) {
          await tx.product.update({ where: { id: line.productId }, data: { priceGrosze: line.priceGrosze } });
          total += Math.round((line.priceGrosze * qty) / 1000);
        }
      }
      await tx.domainEvent.create({
        data: {
          type: 'purchase.received',
          organizationId: row.organizationId,
          sourceKey: `po:${row.id}`,
          payload: { purchaseId: row.id, supplierId: row.supplierId, totalGrosze: total },
        },
      });
    });
  });
}
