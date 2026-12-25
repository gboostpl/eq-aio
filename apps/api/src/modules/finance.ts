import {
  allocationMethods,
  chargeSchema,
  chargeUpdateSchema,
  endSubscriptionSchema,
  expenseSchema,
  paymentSchema,
  priceRuleSchema,
  runBillingSchema,
  subscriptionSchema,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { periodRange, runBilling, settle } from '../lib/billing';
import { crud } from '../lib/crud';
import { csv, pdf, zl } from '../lib/export';
import { conflict, notFound, route } from '../lib/http';
import { notify } from '../lib/notify';
import { signToken, verifyToken } from '../lib/storage';
import { addDays, localDate } from '../lib/time';

const sum = <T>(rows: T[], of: (row: T) => number) => rows.reduce((s, r) => s + of(r), 0);

async function clientAccount(organizationId: string, clientId: string) {
  const [charges, payments] = await Promise.all([
    db.charge.findMany({ where: { organizationId, clientId }, orderBy: { createdAt: 'desc' } }),
    db.payment.findMany({ where: { organizationId, clientId }, orderBy: { paidOn: 'desc' } }),
  ]);
  return { ...settle(charges, sum(payments, (p) => p.amountGrosze)), payments };
}

async function overview(organizationId: string) {
  const [charges, payments, horses, members] = await Promise.all([
    db.charge.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' } }),
    db.payment.findMany({ where: { organizationId } }),
    db.stay.findMany({ where: { organizationId, status: 'ACTIVE' }, include: { horse: true } }),
    db.membership.findMany({ where: { organizationId, status: 'ACTIVE' }, include: { user: true } }),
  ]);
  const ids = [...new Set([...charges.map((c) => c.clientId), ...members.filter((m) => m.role === 'CLIENT').map((m) => m.userId)])];
  const name = await userNames(ids);
  const horseName = new Map(
    (await db.horse.findMany({ where: { id: { in: charges.flatMap((c) => (c.horseId ? [c.horseId] : [])) } } })).map((h) => [h.id, h.name]),
  );
  const clients = ids.map((id) => {
    const account = settle(charges.filter((c) => c.clientId === id), sum(payments.filter((p) => p.clientId === id), (p) => p.amountGrosze));
    return {
      id,
      name: name(id),
      balance: account.balance,
      overdue: account.overdue,
      items: account.items.map((i) => ({ ...i, horseName: i.horseId ? (horseName.get(i.horseId) ?? '') : '' })),
    };
  });
  return {
    clients: clients.sort((a, b) => b.balance - a.balance),
    drafts: charges.filter((c) => c.status === 'DRAFT').length,
    horses: horses.map((s) => ({ id: s.horseId, name: s.horse.name, clientId: s.requestedById })),
    members: members.map((m) => ({ id: m.userId, name: m.user.name, role: m.role })),
  };
}

/** Koszty z modułów źródłowych — nic nie jest przepisywane, więc nic się nie dubluje. */
async function costs(organizationId: string, period: string) {
  const { from, to, start, end } = periodRange(period);
  const [receipts, consumption, maintenance, work, manual, recurring, products] = await Promise.all([
    db.stockMove.findMany({ where: { organizationId, type: 'RECEIPT', createdAt: { gte: start, lt: end } } }),
    db.stockMove.findMany({ where: { organizationId, type: { in: ['ISSUE', 'CONSUMPTION', 'LOSS'] }, createdAt: { gte: start, lt: end } } }),
    db.maintenance.findMany({ where: { organizationId, date: { gte: from, lte: to } } }),
    db.workLog.findMany({ where: { organizationId, date: { gte: from, lte: to } } }),
    db.expense.findMany({ where: { organizationId, monthly: false, date: { gte: from, lte: to } } }),
    db.expense.findMany({ where: { organizationId, monthly: true, date: { lte: to } } }),
    db.product.findMany({ where: { organizationId } }),
  ]);
  const category = (productId: string) => {
    const c = products.find((p) => p.id === productId)?.category ?? 'OTHER';
    return ['HAY', 'HAYLAGE', 'FEED', 'SUPPLEMENT'].includes(c) ? 'FEED' : ['STRAW', 'BEDDING'].includes(c) ? 'BEDDING' : 'EQUIPMENT';
  };
  const rows: { category: string; amount: number; horseId: string | null; estimated: boolean }[] = [
    ...receipts.map((m) => ({ category: category(m.productId), amount: Math.round(((m.unitGrosze ?? 0) * m.qtyMilli) / 1000), horseId: null, estimated: false })),
    ...maintenance.map((m) => ({ category: 'REPAIR', amount: m.costGrosze ?? 0, horseId: null, estimated: false })),
    ...work.map((w) => ({ category: 'LABOUR', amount: Math.round(((w.rateGrosze ?? 0) * w.minutes) / 60), horseId: null, estimated: false })),
    ...[...manual, ...recurring].map((e) => ({ category: e.category, amount: e.amountGrosze, horseId: e.horseId, estimated: e.estimated })),
  ];
  const used = consumption.map((m) => ({
    category: category(m.productId),
    amount: Math.round(((m.unitGrosze ?? 0) * Math.abs(m.qtyMilli)) / 1000),
    horseId: m.horseId,
    estimated: m.estimated,
  }));
  return { rows: rows.filter((r) => r.amount), used };
}

export async function report(organizationId: string, period: string, method: (typeof allocationMethods)[number]) {
  const { start, end, days, to } = periodRange(period);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(`${period}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - (5 - i));
    return d.toISOString().slice(0, 7);
  });
  const [charges, payments, stays, subs, recurring] = await Promise.all([
    db.charge.findMany({ where: { organizationId, status: 'OPEN' } }),
    db.payment.findMany({ where: { organizationId } }),
    db.stay.findMany({ where: { organizationId, startedAt: { lt: end }, OR: [{ endedAt: null }, { endedAt: { gte: start } }] }, include: { horse: true } }),
    db.subscription.findMany({ where: { organizationId, OR: [{ endsOn: null }, { endsOn: { gt: to } }] } }),
    db.expense.findMany({ where: { organizationId, monthly: true } }),
  ]);
  const trend = await Promise.all(
    months.map(async (month) => ({
      period: month,
      revenue: sum(charges.filter((c) => c.period === month), (c) => c.amountGrosze),
      cost: sum((await costs(organizationId, month)).rows, (r) => r.amount),
      cashIn: sum(payments.filter((p) => p.paidOn.startsWith(month)), (p) => p.amountGrosze),
    })),
  );
  const current = await costs(organizationId, period);
  const revenue = charges.filter((c) => c.period === period);
  const total = sum(current.rows, (r) => r.amount);

  // Koszt konia: bezpośrednie + udział w kosztach wspólnych. Zużycie przypisane zastępuje zakup w tej części.
  const stayDays = new Map<string, { name: string; days: number }>();
  for (const s of stays) {
    const first = Math.max(+s.startedAt!, +start);
    const last = Math.min(+(s.endedAt ?? end), +end);
    const n = Math.min(days, Math.max(1, Math.ceil((last - first) / 86_400_000)));
    const row = stayDays.get(s.horseId) ?? { name: s.horse.name, days: 0 };
    stayDays.set(s.horseId, { name: row.name, days: row.days + n });
  }
  const direct = [...current.used.filter((u) => u.horseId), ...current.rows.filter((r) => r.horseId)];
  const shared = Math.max(0, total - sum(direct, (d) => d.amount));
  const allDays = sum([...stayDays.values()], (s) => s.days);
  const perHorse = [...stayDays].map(([id, s]) => {
    const own = sum(direct.filter((d) => d.horseId === id), (d) => d.amount);
    const part = Math.round(method === 'DAYS' ? (shared * s.days) / (allDays || 1) : shared / stayDays.size);
    const income = sum(revenue.filter((c) => c.horseId === id), (c) => c.amountGrosze);
    return { id, name: s.name, direct: own, shared: part, cost: own + part, revenue: income, profit: income - own - part };
  });
  const group = <T>(rows: T[], key: (r: T) => string, amount: (r: T) => number) =>
    [...rows.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + amount(r)), new Map<string, number>())]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  const packages = subs.map((s) => {
    const horse = perHorse.find((h) => h.id === s.horseId);
    return { name: s.name, horse: horse?.name ?? '', revenue: horse?.revenue ?? 0, cost: horse?.cost ?? 0 };
  });

  return {
    period,
    revenue: sum(revenue, (c) => c.amountGrosze),
    cost: total,
    estimatedCost: sum(current.rows.filter((r) => r.estimated), (r) => r.amount),
    hayAndBedding: sum(current.used.filter((u) => u.category === 'FEED' || u.category === 'BEDDING'), (u) => u.amount),
    cashIn: sum(payments.filter((p) => p.paidOn.startsWith(period)), (p) => p.amountGrosze),
    cashOut: total,
    overdue: sum(
      [...new Set(charges.map((c) => c.clientId))],
      (id) => settle(charges.filter((c) => c.clientId === id), sum(payments.filter((p) => p.clientId === id), (p) => p.amountGrosze)).overdue,
    ),
    forecast: {
      revenue: sum(subs, (s) => Math.round((s.amountGrosze * (s.unit === 'DAY' ? 30 : 1) * (100 - s.discountPct)) / 100)),
      cost: sum(recurring, (e) => e.amountGrosze),
    },
    trend,
    costByCategory: group(current.rows, (r) => r.category, (r) => r.amount),
    services: group(revenue.filter((c) => c.sourceKey.startsWith('task:')), (c) => c.description.replace(/ \(.*\)$/, ''), (c) => c.amountGrosze),
    packages,
    horses: perHorse,
  };
}

export function financeRoutes(app: FastifyInstance) {
  crud(app, {
    path: 'expenses',
    model: db.expense,
    schema: expenseSchema,
    write: 'finance.manage',
    read: ['finance.manage'],
    orderBy: { date: 'desc' },
    remove: true,
    data: async ({ amount, ...body }, organizationId, userId) => {
      if (body.horseId && !(await db.stay.count({ where: { organizationId, horseId: body.horseId, status: 'ACTIVE' } }))) {
        throw conflict('HORSE_NOT_BOARDED');
      }
      return { ...body, amountGrosze: amount, createdById: userId };
    },
  });

  const manager = (userId: string, organizationId: string) => requireOrg(userId, organizationId, 'finance.manage');
  const assertClient = async (organizationId: string, clientId: string) => {
    if (!(await db.membership.count({ where: { organizationId, userId: clientId } }))) throw notFound();
  };

  route(app, 'GET', '/v1/orgs/:id/billing', {}, async ({ user, params }) => {
    await manager(user.id, params.id!);
    return overview(params.id!);
  });
  route(app, 'POST', '/v1/orgs/:id/billing/run', { body: runBillingSchema }, async ({ user, params, body }) => {
    await manager(user.id, params.id!);
    const created = await runBilling(params.id!, body.period);
    await audit(user.id, 'BILLING_RUN', { organizationId: params.id, detail: `${body.period}: ${created}` });
    return { created };
  });
  route(app, 'POST', '/v1/orgs/:id/billing/remind', {}, async ({ user, params }) => {
    await manager(user.id, params.id!);
    const { clients } = await overview(params.id!);
    const late = clients.filter((c) => c.overdue > 0);
    for (const c of late) {
      await notify([c.id], { title: 'Przypomnienie o płatności', body: `Zaległość: ${zl(c.overdue)}`, link: '/billing', key: `dunning:${params.id}:${c.id}:${localDate()}` });
    }
    return { sent: late.length };
  });

  route(app, 'GET', '/v1/orgs/:id/subscriptions', {}, async ({ user, params }) => {
    await manager(user.id, params.id!);
    const rows = await db.subscription.findMany({ where: { organizationId: params.id }, orderBy: { createdAt: 'desc' } });
    const horses = await db.horse.findMany({ where: { id: { in: rows.map((r) => r.horseId) } } });
    const name = await userNames(rows.map((r) => r.clientId));
    return rows.map((r) => ({ ...r, horseName: horses.find((h) => h.id === r.horseId)?.name ?? '', clientName: name(r.clientId) }));
  });
  route(app, 'POST', '/v1/orgs/:id/subscriptions', { body: subscriptionSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    await manager(user.id, organizationId);
    await assertClient(organizationId, body.clientId);
    if (!(await db.stay.count({ where: { organizationId, horseId: body.horseId, status: 'ACTIVE' } }))) throw conflict('HORSE_NOT_BOARDED');
    const overlap = await db.subscription.count({
      where: { organizationId, horseId: body.horseId, OR: [{ endsOn: null }, { endsOn: { gte: body.startsOn } }], ...(body.endsOn && { startsOn: { lte: body.endsOn } }) },
    });
    if (overlap) throw conflict('SUBSCRIPTION_OVERLAP');
    const { amount, ...data } = body;
    await db.subscription.create({ data: { ...data, amountGrosze: amount, organizationId, createdById: user.id } });
  });
  route(app, 'POST', '/v1/subscriptions/:id/end', { body: endSubscriptionSchema }, async ({ user, params, body }) => {
    const sub = await db.subscription.findUnique({ where: { id: params.id } });
    if (!sub) throw notFound();
    await manager(user.id, sub.organizationId);
    await db.subscription.update({ where: { id: sub.id }, data: { endsOn: body.endsOn } });
  });

  route(app, 'GET', '/v1/orgs/:id/price-rules', {}, async ({ user, params }) => {
    await manager(user.id, params.id!);
    const rows = await db.priceRule.findMany({ where: { organizationId: params.id }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] });
    const services = await db.serviceType.findMany({ where: { organizationId: params.id } });
    const name = await userNames(rows.flatMap((r) => (r.clientId ? [r.clientId] : [])));
    return {
      services: services.map((s) => ({ id: s.id, name: s.name })),
      rules: rows.map((r) => ({ id: r.id, service: services.find((s) => s.id === r.serviceTypeId)?.name ?? '', client: r.clientId ? name(r.clientId) : null, priceGrosze: r.priceGrosze, validFrom: r.validFrom })),
    };
  });
  route(app, 'POST', '/v1/orgs/:id/price-rules', { body: priceRuleSchema }, async ({ user, params, body }) => {
    await manager(user.id, params.id!);
    if (!(await db.serviceType.count({ where: { id: body.serviceTypeId, organizationId: params.id } }))) throw notFound();
    if (body.clientId) await assertClient(params.id!, body.clientId);
    const { price, ...data } = body;
    await db.priceRule.create({ data: { ...data, priceGrosze: price, organizationId: params.id! } });
  });

  // Korekta ręczna (dodatnia lub ujemna).
  route(app, 'POST', '/v1/orgs/:id/charges', { body: chargeSchema }, async ({ user, params, body }) => {
    await manager(user.id, params.id!);
    await assertClient(params.id!, body.clientId);
    const { amount, dueOn, ...data } = body;
    await db.charge.create({
      data: {
        ...data,
        organizationId: params.id!,
        amountGrosze: amount,
        period: localDate().slice(0, 7),
        dueOn: dueOn ?? addDays(localDate(), 14),
        sourceKey: `manual:${crypto.randomUUID()}`,
        createdById: user.id,
      },
    });
    await notify([body.clientId], { title: amount > 0 ? 'Nowa należność' : 'Uznanie na koncie', body: `${body.description}: ${zl(amount)}`, link: '/billing', key: `charge:${crypto.randomUUID()}` });
  });
  /** Wycena szkicu albo unieważnienie. Kwoty zatwierdzonej należności się nie nadpisuje. */
  route(app, 'PUT', '/v1/charges/:id', { body: chargeUpdateSchema }, async ({ user, params, body }) => {
    const charge = await db.charge.findUnique({ where: { id: params.id } });
    if (!charge) throw notFound();
    await manager(user.id, charge.organizationId);
    if (charge.status === 'VOID') throw conflict('ALREADY_DONE');
    if (!body.void && charge.status !== 'DRAFT') throw conflict('ALREADY_DONE');
    if (!body.void && body.amount === undefined) throw conflict('AMOUNT_REQUIRED');
    await db.charge.update({
      where: { id: charge.id },
      data: body.void ? { status: 'VOID', detail: body.reason ?? charge.detail } : { status: 'OPEN', amountGrosze: body.amount },
    });
    await audit(user.id, body.void ? 'CHARGE_VOIDED' : 'CHARGE_PRICED', { organizationId: charge.organizationId, detail: `${charge.description}: ${zl(body.amount ?? charge.amountGrosze)}` });
  });

  route(app, 'POST', '/v1/orgs/:id/payments', { body: paymentSchema }, async ({ user, params, body }) => {
    await manager(user.id, params.id!);
    await assertClient(params.id!, body.clientId);
    const { amount, requestKey, ...data } = body;
    const { count } = await db.payment.createMany({
      data: [{ ...data, organizationId: params.id!, amountGrosze: amount, requestKey: requestKey ? `${params.id}:${requestKey}` : null, createdById: user.id }],
      skipDuplicates: true,
    });
    if (count) {
      await audit(user.id, 'PAYMENT_RECORDED', { organizationId: params.id, detail: zl(amount) });
      await notify([body.clientId], { title: amount > 0 ? 'Zarejestrowano wpłatę' : 'Zarejestrowano zwrot', body: zl(Math.abs(amount)), link: '/billing', key: `payment:${crypto.randomUUID()}` });
    }
  });

  route(app, 'GET', '/v1/orgs/:id/finance-report', { query: z.object({ period: z.string().optional(), method: z.enum(allocationMethods).default('HORSES') }) }, async ({ user, params, query }) => {
    await manager(user.id, params.id!);
    const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.period ?? '') ? query.period! : localDate().slice(0, 7);
    return report(params.id!, period, query.method);
  });

  /** Klient widzi wyłącznie swoje należności i wpłaty. */
  route(app, 'GET', '/v1/billing', {}, async ({ user }) => {
    const rows = await db.charge.findMany({ where: { clientId: user.id }, select: { organizationId: true }, distinct: ['organizationId'] });
    const paid = await db.payment.findMany({ where: { clientId: user.id }, select: { organizationId: true }, distinct: ['organizationId'] });
    const orgs = await db.organization.findMany({ where: { id: { in: [...rows, ...paid].map((r) => r.organizationId) } } });
    return Promise.all(
      orgs.map(async (o) => {
        const account = await clientAccount(o.id, user.id);
        return {
          organizationId: o.id,
          organizationName: o.name,
          balance: account.balance,
          overdue: account.overdue,
          items: account.items.filter((i) => i.state !== 'DRAFT' && i.state !== 'VOID'),
          payments: account.payments.map((p) => ({ id: p.id, amountGrosze: p.amountGrosze, paidOn: p.paidOn, method: p.method })),
        };
      }),
    );
  });

  // ---- eksport: podpisany, krótkotrwały link

  const exportQuery = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/), format: z.enum(['pdf', 'csv']), clientId: z.string().optional() });
  route(app, 'GET', '/v1/orgs/:id/statement-link', { query: exportQuery }, async ({ user, params, query }) => {
    let clientId = query.clientId;
    const my = await requireOrg(user.id, params.id!);
    if (!my.permissions.includes('finance.manage')) clientId = user.id;
    const token = signToken({ statement: { organizationId: params.id!, period: query.period, format: query.format, clientId: clientId ?? null } }, 120);
    return { url: `/v1/statement?token=${encodeURIComponent(token)}` };
  });
  app.get<{ Querystring: { token?: string } }>('/v1/statement', async (request, reply) => {
    const token = verifyToken<{ statement?: { organizationId: string; period: string; format: 'pdf' | 'csv'; clientId: string | null } }>(request.query.token ?? '');
    if (!token?.statement) throw notFound();
    const { organizationId, period, format, clientId } = token.statement;
    const org = await db.organization.findUnique({ where: { id: organizationId } });
    const data = await overview(organizationId);
    const clients = data.clients
      .filter((c) => !clientId || c.id === clientId)
      .map((c) => ({ ...c, items: c.items.filter((i) => i.period === period && i.state !== 'DRAFT' && i.state !== 'VOID') }))
      .filter((c) => c.items.length);
    reply.header('content-disposition', `attachment; filename="rozliczenie-${period}.${format}"`);
    if (format === 'csv') {
      reply.type('text/csv; charset=utf-8');
      return csv([
        ['Klient', 'Koń', 'Pozycja', 'Szczegóły', 'Kwota', 'Do zapłaty', 'Termin'],
        ...clients.flatMap((c) => c.items.map((i) => [c.name, i.horseName, i.description, i.detail ?? '', zl(i.amountGrosze), zl(i.restGrosze), i.dueOn])),
      ]);
    }
    reply.type('application/pdf');
    return reply.send(
      await pdf(
        `${org?.name ?? ''} – rozliczenie ${period}`,
        clients.map((c) => ({
          heading: c.name,
          rows: c.items.map((i): [string, string] => [[i.description, i.horseName, i.detail].filter(Boolean).join(' · '), zl(i.amountGrosze)]),
          total: `Razem za okres: ${zl(sum(c.items, (i) => i.amountGrosze))} · saldo konta: ${zl(c.balance)}`,
        })),
      ),
    );
  });
}
