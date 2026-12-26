import { budgetSchema, ownerCategories, personalExpenseSchema, settlementSchema, shareRuleSchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { horseAccess, userNames } from '../lib/access';
import { settle } from '../lib/billing';
import { csv, zl } from '../lib/export';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { notify } from '../lib/notify';
import { saveFile } from '../lib/storage';
import { localDate } from '../lib/time';
import { readUpload } from '../lib/upload';

type Share = { userId: string; pct: number };

/** Osoby, z którymi można dzielić koszty konia. */
async function partners(horseId: string) {
  const rows = await db.horseRelationship.findMany({
    where: { horseId, kind: { in: ['OWNER', 'CO_OWNER', 'LESSEE'] }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    include: { user: true },
  });
  return [...new Map(rows.map((r) => [r.userId, { userId: r.userId, name: r.user.name }])).values()];
}

async function owned(userId: string, horseId: string) {
  if (!(await horseAccess(userId, horseId))) throw notFound();
  if (!(await partners(horseId)).some((p) => p.userId === userId)) throw forbidden();
}

/** Wpisy cykliczne rozwijane do bieżącego roku (bez zapisywania kopii). */
function occurrences(date: string, repeat: string, year: string, endsOn?: string | null): string[] {
  if (endsOn) return occurrences(date, repeat, year).filter((d) => d <= endsOn);
  if (repeat === 'NONE') return date.startsWith(year) ? [date] : [];
  if (repeat === 'YEARLY') return date.slice(0, 4) <= year ? [`${year}${date.slice(4)}`] : [];
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-${String(Math.min(28, Number(date.slice(8)))).padStart(2, '0')}`).filter(
    (d) => d.slice(0, 7) >= date.slice(0, 7),
  );
}

export async function personalBudget(userId: string, year: string) {
  const [own, charges, payments, budgets, settlements, relations] = await Promise.all([
    db.personalExpense.findMany({ where: { memberIds: { has: userId } }, orderBy: { date: 'desc' } }),
    db.charge.findMany({ where: { clientId: userId } }),
    db.payment.findMany({ where: { clientId: userId } }),
    db.budget.findMany({ where: { userId } }),
    db.settlement.findMany({ where: { OR: [{ fromUserId: userId }, { toUserId: userId }] }, orderBy: { createdAt: 'desc' } }),
    db.horseRelationship.findMany({ where: { userId, kind: { in: ['OWNER', 'CO_OWNER', 'LESSEE'] } }, include: { horse: true } }),
  ]);
  const today = localDate();
  const documents = await db.document.findMany({ where: { expenseId: { in: own.map((e) => e.id) }, deletedAt: null } });
  const name = await userNames([...own.flatMap((e) => e.memberIds), ...settlements.flatMap((s) => [s.fromUserId, s.toUserId])]);

  const entries = own.flatMap((e) => {
    const share = (e.shares as Share[]).find((s) => s.userId === userId)?.pct ?? 0;
    return occurrences(e.date, e.repeat, year, e.endsOn).map((date) => ({
      id: e.id,
      date,
      category: e.category,
      description: e.description,
      amountGrosze: Math.round((e.amountGrosze * share) / 100),
      totalGrosze: e.amountGrosze,
      share,
      horseIds: e.horseIds,
      planned: e.planned || date > today,
      paidByName: name(e.paidById),
      fromStable: false,
      editable: e.userId === userId,
      documents: documents.filter((d) => d.expenseId === e.id).map((d) => ({ id: d.id, title: d.fileName })),
    }));
  });
  // Rozliczenia stajni wchodzą wprost z należności — nie da się ich policzyć dwa razy.
  const orgs = await db.organization.findMany({ where: { id: { in: charges.map((c) => c.organizationId) } } });
  const stable = charges
    .filter((c) => c.status === 'OPEN' && c.period.startsWith(year))
    .map((c) => ({
      id: c.id,
      date: `${c.period}-01`,
      category: c.category,
      description: `${orgs.find((o) => o.id === c.organizationId)?.name ?? ''}: ${c.description}`,
      amountGrosze: c.amountGrosze,
      totalGrosze: c.amountGrosze,
      share: 100,
      horseIds: c.horseId ? [c.horseId] : [],
      planned: false,
      paidByName: '',
      fromStable: true,
      editable: false,
      documents: [],
    }));
  const all = [...entries, ...stable].sort((a, b) => b.date.localeCompare(a.date));
  const spent = all.filter((e) => !e.planned);

  // Kto komu jest winien: udział uczestnika należy się płacącemu, minus potwierdzone rozliczenia.
  const debt = new Map<string, number>();
  const add = (other: string, amount: number) => debt.set(other, (debt.get(other) ?? 0) + amount);
  for (const e of own.filter((e) => !e.planned)) {
    const times = e.repeat === 'NONE' ? 1 : occurrences(e.date, e.repeat, year, e.endsOn).filter((d) => d <= today).length;
    for (const s of e.shares as Share[]) {
      const value = Math.round((e.amountGrosze * s.pct) / 100) * times;
      if (e.paidById === userId && s.userId !== userId) add(s.userId, value); // należy mi się
      if (e.paidById !== userId && s.userId === userId) add(e.paidById, -value); // jestem winien
    }
  }
  for (const s of settlements.filter((s) => s.confirmedAt)) {
    if (s.fromUserId === userId) add(s.toUserId, s.amountGrosze);
    else add(s.fromUserId, -s.amountGrosze);
  }
  const people = await userNames([...debt.keys()]);
  const account = settle(charges, payments.reduce((s, p) => s + p.amountGrosze, 0));

  const by = (key: (e: (typeof spent)[number]) => string) =>
    [...spent.reduce((m, e) => m.set(key(e), (m.get(key(e)) ?? 0) + e.amountGrosze), new Map<string, number>())].map(([name, value]) => ({ name, value }));
  const horses = [...new Map(relations.map((r) => [r.horseId, r.horse.name]))].map(([id, horseName]) => ({
    id,
    name: horseName,
    // Koszt wielu koni dzielony po równo.
    total: Math.round(spent.filter((e) => e.horseIds.includes(id)).reduce((s, e) => s + e.amountGrosze / e.horseIds.length, 0)),
  }));
  return {
    year,
    entries: all,
    months: Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      return { period: month, value: spent.filter((e) => e.date.startsWith(month)).reduce((s, e) => s + e.amountGrosze, 0) };
    }),
    categories: by((e) => e.category).sort((a, b) => b.value - a.value),
    horses,
    budgets: budgets.map((b) => ({
      category: b.category,
      monthlyGrosze: b.monthlyGrosze,
      spentGrosze: spent
        .filter((e) => e.date.startsWith(today.slice(0, 7)) && (b.category === 'ALL' || e.category === b.category))
        .reduce((s, e) => s + e.amountGrosze, 0),
    })),
    upcoming: [
      ...all.filter((e) => e.planned && e.date >= today).map((e) => ({ date: e.date, description: e.description, amountGrosze: e.amountGrosze })),
      ...account.items.filter((i) => i.restGrosze > 0).map((i) => ({ date: i.dueOn, description: i.description, amountGrosze: i.restGrosze })),
    ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10),
    balances: [...debt].filter(([, v]) => v !== 0).map(([id, value]) => ({ userId: id, name: people(id), value })),
    settlements: settlements.map((s) => ({
      id: s.id,
      from: name(s.fromUserId),
      to: name(s.toUserId),
      amountGrosze: s.amountGrosze,
      date: s.date,
      confirmed: Boolean(s.confirmedAt),
      canConfirm: s.toUserId === userId && !s.confirmedAt,
    })),
    stableBalance: account.balance,
  };
}

export function budgetRoutes(app: FastifyInstance) {
  const year = z.object({ year: z.string().regex(/^\d{4}$/).optional() });
  route(app, 'GET', '/v1/budget', { query: year }, async ({ user, query }) => personalBudget(user.id, query.year ?? localDate().slice(0, 4)));

  route(app, 'POST', '/v1/budget/expenses', { body: personalExpenseSchema }, async ({ user, body }) => {
    const { amount, split, paidById, ...data } = body;
    for (const horseId of data.horseIds) await owned(user.id, horseId);
    let shares: Share[] = [{ userId: user.id, pct: 100 }];
    if (split) {
      if (data.horseIds.length !== 1) throw conflict('SPLIT_ONE_HORSE');
      const rules = await db.shareRule.findMany({ where: { horseId: data.horseIds[0], category: { in: [data.category, 'ALL'] } } });
      const rule = rules.find((r) => r.category === data.category) ?? rules.find((r) => r.category === 'ALL');
      if (!rule) throw conflict('NO_SHARE_RULE');
      const current = new Set((await partners(data.horseIds[0]!)).map((p) => p.userId));
      shares = (rule.shares as Share[]).filter((s) => s.pct > 0);
      if (shares.some((s) => !current.has(s.userId))) throw conflict('NO_SHARE_RULE');
    }
    const payer = paidById ?? user.id;
    const members = [...new Set([user.id, payer, ...shares.map((s) => s.userId)])];
    if (payer !== user.id && !shares.some((s) => s.userId === payer)) throw forbidden();
    const expense = await db.personalExpense.create({
      data: { ...data, amountGrosze: amount, userId: user.id, paidById: payer, shares, memberIds: members },
    });
    await notify(members.filter((id) => id !== user.id), { title: 'Nowy wspólny koszt', body: `${data.description}: ${zl(amount)}`, link: '/budget', key: `expense:${expense.id}` });
    return { id: expense.id };
  });
  route(app, 'DELETE', '/v1/budget/expenses/:id', {}, async ({ user, params }) => {
    const { count } = await db.personalExpense.deleteMany({ where: { id: params.id, userId: user.id } });
    if (!count) throw notFound();
  });
  route(app, 'POST', '/v1/budget/expenses/:id/documents', {}, async ({ user, params, request }) => {
    const expense = await db.personalExpense.findFirst({ where: { id: params.id, userId: user.id } });
    if (!expense) throw notFound();
    const { file } = await readUpload(request);
    await db.document.create({
      data: {
        expenseId: expense.id,
        uploadedById: user.id,
        category: 'DOCUMENTS',
        title: file.fileName,
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
  });

  route(app, 'PUT', '/v1/budget/limits', { body: budgetSchema }, async ({ user, body }) => {
    if (body.category !== 'ALL' && !(ownerCategories as readonly string[]).includes(body.category)) throw notFound();
    await db.budget.upsert({
      where: { userId_category: { userId: user.id, category: body.category } },
      create: { userId: user.id, category: body.category, monthlyGrosze: body.monthly },
      update: { monthlyGrosze: body.monthly },
    });
  });

  route(app, 'GET', '/v1/horses/:id/shares', {}, async ({ user, params }) => {
    await owned(user.id, params.id!);
    return { partners: await partners(params.id!), rules: await db.shareRule.findMany({ where: { horseId: params.id } }) };
  });
  // Zasady podziału ustala właściciel konia.
  route(app, 'PUT', '/v1/horses/:id/shares', { body: shareRuleSchema }, async ({ user, params, body }) => {
    const horseId = params.id!;
    const access = await horseAccess(user.id, horseId);
    if (!access) throw notFound();
    if (access.relationship !== 'OWNER') throw forbidden();
    const allowed = new Set((await partners(horseId)).map((p) => p.userId));
    const shares = body.shares.filter((s) => s.pct > 0);
    if (shares.some((s) => !allowed.has(s.userId)) || shares.reduce((s, x) => s + x.pct, 0) !== 100) throw conflict('BAD_SHARES');
    await db.shareRule.upsert({
      where: { horseId_category: { horseId, category: body.category } },
      create: { horseId, category: body.category, shares },
      update: { shares },
    });
  });

  route(app, 'POST', '/v1/budget/settlements', { body: settlementSchema }, async ({ user, body }) => {
    const shared = await db.personalExpense.count({ where: { memberIds: { hasEvery: [user.id, body.toUserId] } } });
    if (!shared || body.toUserId === user.id) throw notFound();
    const row = await db.settlement.create({ data: { fromUserId: user.id, toUserId: body.toUserId, amountGrosze: body.amount, date: body.date } });
    await notify([body.toUserId], { title: 'Potwierdź rozliczenie', body: zl(body.amount), link: '/budget', key: `settlement:${row.id}` });
  });
  route(app, 'POST', '/v1/budget/settlements/:id/confirm', {}, async ({ user, params }) => {
    const { count } = await db.settlement.updateMany({ where: { id: params.id, toUserId: user.id, confirmedAt: null }, data: { confirmedAt: new Date() } });
    if (!count) throw notFound();
  });

  route(app, 'GET', '/v1/budget/export', { query: year }, async ({ user, query }) => {
    const data = await personalBudget(user.id, query.year ?? localDate().slice(0, 4));
    return {
      csv: csv([
        ['Data', 'Kategoria', 'Opis', 'Mój udział', 'Kwota całkowita', 'Planowany'],
        ...data.entries.map((e) => [e.date, e.category, e.description, zl(e.amountGrosze), zl(e.totalGrosze), e.planned ? 'tak' : 'nie']),
      ]),
    };
  });
}
