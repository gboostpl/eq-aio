import { db } from '../db';
import type { Prisma } from '../generated/prisma/client';
import { addDays, localDate, toUtc } from './time';

type Tx = Prisma.TransactionClient;
const PAYMENT_DAYS = 14;

export const periodRange = (period: string) => {
  const from = `${period}-01`;
  const next = new Date(`${from}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const to = addDays(next.toISOString().slice(0, 10), -1);
  return { from, to, start: toUtc(`${from} 00:00`), end: toUtc(`${addDays(to, 1)} 00:00`), days: Number(to.slice(8)) };
};

export async function activeSubscription(tx: Tx, organizationId: string, horseId: string, date: string) {
  return tx.subscription.findFirst({
    where: { organizationId, horseId, startsOn: { lte: date }, OR: [{ endsOn: null }, { endsOn: { gte: date } }] },
    orderBy: { startsOn: 'desc' },
  });
}

/** Cena z cennika na dzień: indywidualna przed ogólną. */
export async function ruledPrice(tx: Tx, organizationId: string, serviceTypeId: string, clientId: string, date: string) {
  const rules = await tx.priceRule.findMany({
    where: { organizationId, serviceTypeId, validFrom: { lte: date }, OR: [{ clientId }, { clientId: null }] },
    orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
  });
  return (rules.find((r) => r.clientId === clientId) ?? rules.find((r) => !r.clientId))?.priceGrosze ?? null;
}

type NewCharge = Omit<Prisma.ChargeUncheckedCreateInput, 'dueOn' | 'period'> & { date: string; dueOn?: string };

/** Idempotentne: drugi raz ten sam `sourceKey` nic nie robi. */
export async function addCharge(tx: Tx, { date, dueOn, ...data }: NewCharge) {
  const { count } = await tx.charge.createMany({
    data: [{ ...data, period: date.slice(0, 7), dueOn: dueOn ?? addDays(localDate(), PAYMENT_DAYS) }],
    skipDuplicates: true,
  });
  return count;
}

/** Opłata za wykonanie zamówionej usługi. Cena to migawka z chwili zamówienia. */
export async function chargeForTask(tx: Tx, taskId: string, status: string) {
  const task = await tx.task.findUnique({ where: { id: taskId } });
  if (!task?.serviceOrderId || !task.horseId || status === 'SKIPPED') return 0;
  const order = await tx.serviceOrder.findUnique({ where: { id: task.serviceOrderId } });
  if (!order) return 0;
  const sub = await activeSubscription(tx, order.organizationId, order.horseId, task.date);
  const included = sub?.includedServiceIds.includes(order.serviceTypeId) ?? false;
  const price = included ? 0 : order.priceGrosze;
  // Częściowe wykonanie i brak ceny wymagają decyzji człowieka.
  const draft = !included && (status === 'PARTIAL' || price === null);
  return addCharge(tx, {
    organizationId: order.organizationId,
    clientId: order.requestedById,
    horseId: order.horseId,
    category: 'BOARDING',
    description: `${order.name} (${task.date})`,
    detail: included ? 'W pakiecie' : status === 'PARTIAL' ? 'Wykonano częściowo' : null,
    amountGrosze: price ?? 0,
    status: draft ? 'DRAFT' : 'OPEN',
    sourceKey: `task:${task.id}`,
    date: task.date,
  });
}

/** Zamknięcie okresu: abonamenty, usługi, rezerwacje klientów, produkty. Można powtarzać. */
export async function runBilling(organizationId: string, period: string) {
  const { from, to, start, end, days } = periodRange(period);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${organizationId}`}))`;
    let created = 0;
    const subs = await tx.subscription.findMany({
      where: { organizationId, startsOn: { lte: to }, OR: [{ endsOn: null }, { endsOn: { gte: from } }] },
    });
    for (const sub of subs) {
      const stays = await tx.stay.findMany({
        where: { organizationId, horseId: sub.horseId, startedAt: { lt: end }, OR: [{ endedAt: null }, { endedAt: { gte: start } }] },
        include: { absences: true },
      });
      let present = 0;
      let absent = 0;
      for (let i = 0; i < days; i++) {
        const day = addDays(from, i);
        if (day < sub.startsOn || (sub.endsOn && day > sub.endsOn) || day > localDate()) continue;
        const stay = stays.find((s) => localDate(s.startedAt!) <= day && (!s.endedAt || localDate(s.endedAt) >= day));
        if (!stay) continue;
        present++;
        if (stay.absences.some((a) => localDate(a.startsAt) < day && (!a.returnedAt || localDate(a.returnedAt) > day))) absent++;
      }
      const billable = present - (absent * sub.absenceDiscountPct) / 100;
      const full = sub.unit === 'DAY' ? sub.amountGrosze * billable : (sub.amountGrosze * billable) / days;
      // Naliczamy do dziś; późniejsze zamknięcie dopisuje tylko różnicę (unieważnione też się liczą).
      const key = `sub:${sub.id}:${period}`;
      const earlier = await tx.charge.findMany({ where: { sourceKey: { startsWith: key } } });
      const amount = Math.round((full * (100 - sub.discountPct)) / 100) - earlier.reduce((s, c) => s + c.amountGrosze, 0);
      if (!amount) continue;
      created += await addCharge(tx, {
        organizationId,
        clientId: sub.clientId,
        horseId: sub.horseId,
        category: 'BOARDING',
        description: `${sub.name} ${period}${earlier.length ? ' – wyrównanie' : ''}`,
        detail: `dni: ${present}/${days}${absent ? `, nieobecność: ${absent}` : ''}${sub.discountPct ? `, rabat ${sub.discountPct}%` : ''}`,
        amountGrosze: amount,
        sourceKey: earlier.length ? `${key}:${earlier.length}` : key,
        date: from,
      });
    }
    const tasks = await tx.task.findMany({
      where: { organizationId, serviceOrderId: { not: null }, status: { in: ['DONE', 'PARTIAL'] }, date: { gte: from, lte: to } },
    });
    for (const task of tasks) created += await chargeForTask(tx, task.id, task.status);

    const clients = (await tx.membership.findMany({ where: { organizationId, role: 'CLIENT' }, select: { userId: true } })).map((m) => m.userId);
    const bookings = await tx.booking.findMany({
      where: {
        organizationId,
        createdById: { in: clients },
        status: { in: ['CONFIRMED', 'COMPLETED', 'NO_SHOW'] },
        startsAt: { gte: start, lt: end },
        endsAt: { lt: new Date() },
        priceGrosze: { gt: 0 },
      },
    });
    for (const b of bookings) {
      created += await addCharge(tx, {
        organizationId,
        clientId: b.createdById,
        horseId: b.horseIds[0] ?? null,
        category: 'TRAINING',
        description: `${b.title} (${localDate(b.startsAt)})`,
        detail: b.status === 'NO_SHOW' ? 'Nieobecność' : null,
        amountGrosze: b.priceGrosze!,
        sourceKey: `booking:${b.id}`,
        date: localDate(b.startsAt),
      });
    }
    const products = await tx.product.findMany({ where: { organizationId, sellGrosze: { gt: 0 }, ownerHorseId: null } });
    const moves = await tx.stockMove.findMany({
      where: { organizationId, productId: { in: products.map((p) => p.id) }, horseId: { not: null }, type: { in: ['ISSUE', 'CONSUMPTION'] }, createdAt: { gte: start, lt: end } },
    });
    for (const move of moves) {
      const product = products.find((p) => p.id === move.productId)!;
      const stay = await tx.stay.findFirst({ where: { organizationId, horseId: move.horseId!, status: 'ACTIVE' } });
      if (!stay) continue;
      created += await addCharge(tx, {
        organizationId,
        clientId: stay.requestedById,
        horseId: move.horseId,
        category: 'FEED',
        description: `${product.name}: ${-move.qtyMilli / 1000} ${product.unit} (${localDate(move.createdAt)})`,
        detail: move.estimated ? 'Ilość szacowana' : null,
        amountGrosze: Math.round((product.sellGrosze! * -move.qtyMilli) / 1000),
        sourceKey: `move:${move.id}`,
        date: localDate(move.createdAt),
      });
    }
    return created;
  });
}

export type ChargeRow = Awaited<ReturnType<typeof db.charge.findMany>>[number];

/** Saldo i status należności: wpłaty rozliczają najstarsze pozycje, nadwyżka to zaliczka. */
export function settle(charges: ChargeRow[], paidGrosze: number) {
  const open = charges.filter((c) => c.status === 'OPEN');
  // Uznania (ujemne) działają jak wpłaty.
  let left = paidGrosze - open.filter((c) => c.amountGrosze < 0).reduce((s, c) => s + c.amountGrosze, 0);
  const today = localDate();
  const paid = new Map<string, number>();
  for (const c of [...open].filter((c) => c.amountGrosze > 0).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || +a.createdAt - +b.createdAt)) {
    const part = Math.max(0, Math.min(left, c.amountGrosze));
    paid.set(c.id, part);
    left -= part;
  }
  const balance = open.reduce((s, c) => s + c.amountGrosze, 0) - paidGrosze;
  let overdue = 0;
  const items = charges.map((c) => {
    const done = paid.get(c.id) ?? 0;
    const rest = c.status === 'OPEN' && c.amountGrosze > 0 ? c.amountGrosze - done : 0;
    const late = rest > 0 && c.dueOn < today;
    if (late) overdue += rest;
    const state = c.status !== 'OPEN' ? c.status : rest === 0 ? 'PAID' : late ? 'OVERDUE' : done ? 'PARTIAL' : 'DUE';
    return { id: c.id, clientId: c.clientId, horseId: c.horseId, period: c.period, category: c.category, description: c.description, detail: c.detail, amountGrosze: c.amountGrosze, restGrosze: rest, dueOn: c.dueOn, state };
  });
  return { balance, overdue, items };
}
