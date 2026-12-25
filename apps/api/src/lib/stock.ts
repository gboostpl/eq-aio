import { db } from '../db';
import type { Prisma } from '../generated/prisma/client';
import { conflict, notFound } from './http';

type Tx = Prisma.TransactionClient;

export async function assertProduct(organizationId: string, productId: string | null) {
  if (productId && !(await db.product.count({ where: { id: productId, organizationId } }))) throw notFound();
}

export const lockProduct = (tx: Tx, productId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stock:${productId}`}))`;

export async function onHand(tx: Tx, productId: string, warehouseId?: string, batchId?: string) {
  const sum = await tx.stockMove.aggregate({
    where: { productId, warehouseId, batchId },
    _sum: { qtyMilli: true },
  });
  return sum._sum.qtyMilli ?? 0;
}

/**
 * Zużycie z wykonanego zadania. `sourceKey` per zadanie gwarantuje jedno zużycie
 * niezależnie od ponowień. Bez pomiaru ilość planowana jest oznaczona jako szacunek.
 * Rzeczywistość nie czeka na magazyn: stan może zejść poniżej zera (do wyjaśnienia spisem).
 */
export async function consumeForTask(
  tx: Tx,
  task: { id: string; organizationId: string; productId: string | null; qtyMilli: number | null; horseId: string | null; title: string },
  userId: string,
  status: string,
  usedMilli: number | null,
) {
  if (!task.productId || status === 'SKIPPED') return;
  const qty = usedMilli ?? (status === 'DONE' ? task.qtyMilli : null);
  if (!qty) return;
  const product = await tx.product.findFirst({ where: { id: task.productId, organizationId: task.organizationId } });
  if (!product) return;
  await lockProduct(tx, product.id);
  const stored = await tx.stockMove.groupBy({
    by: ['warehouseId'],
    where: { productId: product.id },
    _sum: { qtyMilli: true },
    orderBy: { _sum: { qtyMilli: 'desc' } },
  });
  const warehouseId =
    stored[0]?.warehouseId ??
    (await tx.warehouse.findFirst({ where: { organizationId: task.organizationId } }))?.id;
  if (!warehouseId) return;
  await tx.stockMove.create({
    data: {
      organizationId: task.organizationId,
      productId: product.id,
      warehouseId,
      qtyMilli: -qty,
      type: 'CONSUMPTION',
      estimated: usedMilli === null,
      horseId: task.horseId,
      taskId: task.id,
      reason: task.title,
      unitGrosze: product.priceGrosze,
      authorId: userId,
      sourceKey: `consumption:task:${task.id}`,
    },
  });
}

/** Ręczne wydanie nie może zabrać więcej niż jest (ani zarezerwowanego). */
export async function assertAvailable(tx: Tx, productId: string, warehouseId: string, qtyMilli: number, batchId?: string) {
  if ((await onHand(tx, productId, warehouseId, batchId)) < qtyMilli) throw conflict('NOT_ENOUGH_STOCK');
  const reserved = await tx.stockReservation.aggregate({
    where: { productId, releasedAt: null },
    _sum: { qtyMilli: true },
  });
  if ((await onHand(tx, productId)) - (reserved._sum.qtyMilli ?? 0) < qtyMilli) throw conflict('STOCK_RESERVED');
}
