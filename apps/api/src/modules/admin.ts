import { grantSchema, infraCostSchema, moduleUpdateSchema, packageSchema, promoSchema, resolveReportSchema, settingsSchema, versionSchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { env } from '../env';
import { isLive } from '../lib/entitlements';
import { conflict, notFound, route, type User } from '../lib/http';
import { addPeriod, latestVersion, logEvent, tidyAfterActivation } from '../lib/saas';
import { settings } from '../lib/settings';

// Panel operatora platformy. Celowo NIE ma tu tras do koni, dokumentów, wiadomości ani finansów klientów.

/** Spoza listy operatorów panel „nie istnieje”. Z pocztą adres jest potwierdzony (sessionUser). */
function operator(user: User) {
  if (!env.PLATFORM_ADMIN_EMAILS.includes(user.email.toLowerCase())) throw notFound();
}

const audit = (user: User, action: string, target?: string, detail?: object) => db.adminAudit.create({ data: { adminId: user.id, action, target, detail } });

const q = z.object({ q: z.string().max(100).optional() });
const DAY = 86_400_000;

async function analytics() {
  const since = new Date(Date.now() - 30 * DAY);
  const { graceDays } = await settings();
  const [users, newUsers, orgs, newOrgs, subs, ai, costs] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: since } } }),
    db.organization.count(),
    db.organization.count({ where: { createdAt: { gte: since } } }),
    db.saasSubscription.findMany({ where: { status: { not: 'PENDING' } }, include: { version: { include: { package: true } } } }),
    db.aiUsage.aggregate({ where: { createdAt: { gte: since } }, _sum: { costMicroUsd: true }, _count: true }),
    db.infraCost.findMany({ orderBy: [{ period: 'desc' }, { name: 'asc' }], take: 50 }),
  ]);
  const live = subs.filter((s) => isLive(s, graceDays));
  // Przychód cykliczny: tylko płatne abonamenty EQ-AIO. Rozliczenia stajni z klientami nigdy tu nie trafiają.
  const paid = live.filter((s) => s.status !== 'TRIALING' && s.priceGrosze > 0);
  const monthly = (s: (typeof subs)[number]) => (s.interval === 'YEAR' ? Math.round(s.priceGrosze / 12) : s.priceGrosze);
  const sum = (list: typeof subs) => list.reduce((n, s) => n + monthly(s), 0);
  const key = (s: (typeof subs)[number]) => s.organizationId ?? s.userId;
  const payers = new Set(paid.map(key));
  const everPaid = new Set(subs.filter((s) => s.priceGrosze > 0).map(key));
  const lost = new Set(subs.filter((s) => s.priceGrosze > 0 && !isLive(s, graceDays) && (s.currentPeriodEnd ?? s.createdAt) >= since && !payers.has(key(s))).map(key));
  const endedTrials = subs.filter((s) => s.provider === 'TRIAL' && !isLive(s, graceDays));
  const count = (values: string[]) => Object.entries(values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  return {
    users,
    newUsers30d: newUsers,
    organizations: orgs,
    newOrganizations30d: newOrgs,
    activeSubscriptions: live.length,
    trials: live.filter((s) => s.status === 'TRIALING').length,
    mrrNetGrosze: sum(paid.filter((s) => !s.version.priceGross)),
    mrrGrossGrosze: sum(paid.filter((s) => s.version.priceGross)),
    payers: payers.size,
    newPayers30d: new Set(subs.filter((s) => s.priceGrosze > 0 && s.createdAt >= since).map(key)).size,
    churned30d: lost.size,
    // Brak danych = null, nie zero.
    trialConversion: endedTrials.length ? endedTrials.filter((t) => everPaid.has(key(t))).length / endedTrials.length : null,
    modules: count(live.flatMap((s) => s.version.modules.filter((m) => m !== 'M00'))),
    packages: count(live.map((s) => s.version.package.name)),
    aiCalls30d: ai._count,
    aiCostUsd30d: (ai._sum.costMicroUsd ?? 0) / 1_000_000,
    infraCosts: costs,
  };
}

export function adminRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/admin/analytics', {}, async ({ user }) => {
    operator(user);
    return analytics();
  });

  route(app, 'GET', '/v1/admin/users', { query: q }, async ({ user, query }) => {
    operator(user);
    return db.user.findMany({
      where: query.q ? { OR: [{ email: { contains: query.q, mode: 'insensitive' } }, { name: { contains: query.q, mode: 'insensitive' } }] } : {},
      select: { id: true, name: true, email: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  });

  route(app, 'GET', '/v1/admin/organizations', { query: q }, async ({ user, query }) => {
    operator(user);
    const rows = await db.organization.findMany({
      where: query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {},
      select: { id: true, name: true, type: true, createdAt: true, _count: { select: { memberships: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map(({ _count, ...o }) => ({ ...o, members: _count.memberships }));
  });

  route(app, 'GET', '/v1/admin/subscriptions', {}, async ({ user }) => {
    operator(user);
    const { graceDays } = await settings();
    const rows = await db.saasSubscription.findMany({ where: { status: { not: 'PENDING' } }, include: { version: { include: { package: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
    const users = new Map((await db.user.findMany({ where: { id: { in: rows.flatMap((r) => r.userId ?? []) } } })).map((u) => [u.id, u.email]));
    const orgs = new Map((await db.organization.findMany({ where: { id: { in: rows.flatMap((r) => r.organizationId ?? []) } } })).map((o) => [o.id, o.name]));
    return rows.map((s) => ({
      id: s.id,
      owner: s.organizationId ? (orgs.get(s.organizationId) ?? s.organizationId) : (users.get(s.userId!) ?? s.userId),
      package: s.version.package.name,
      version: s.version.version,
      provider: s.provider,
      status: s.status,
      live: isLive(s, graceDays),
      priceGrosze: s.priceGrosze,
      interval: s.interval,
      periodEnd: s.currentPeriodEnd,
      note: s.note,
    }));
  });

  // Ręczna licencja: pilotaż, dostęp bezpłatny, indywidualne warunki, przelew poza systemem.
  route(app, 'POST', '/v1/admin/grants', { body: grantSchema }, async ({ user, body }) => {
    operator(user);
    const { pack, version } = await latestVersion(body.packageId);
    const forOrg = pack.audience === 'ORGANIZATION';
    let scope: { userId: string } | { organizationId: string };
    if (forOrg) {
      if (!body.organizationId || !(await db.organization.count({ where: { id: body.organizationId } }))) throw conflict('WRONG_AUDIENCE');
      scope = { organizationId: body.organizationId };
    } else {
      const target = body.email ? await db.user.findUnique({ where: { email: body.email.toLowerCase() } }) : null;
      if (!target) throw conflict('WRONG_AUDIENCE');
      scope = { userId: target.id };
    }
    const sub = await db.saasSubscription.create({
      data: {
        ...scope,
        versionId: version.id,
        interval: body.interval,
        provider: body.priceGrosze ? 'MANUAL' : 'GRANT',
        status: 'ACTIVE',
        priceGrosze: body.priceGrosze,
        limits: body.limits,
        currentPeriodEnd: body.until ? new Date(`${body.until}T23:59:59Z`) : body.priceGrosze ? addPeriod(new Date(), body.interval) : null,
        note: body.note,
        createdById: user.id,
      },
    });
    await logEvent(sub.id, 'GRANTED', body.priceGrosze, body.note);
    await audit(user, 'grant', sub.id, { package: pack.code, ...scope, until: body.until ?? null, priceGrosze: body.priceGrosze });
    await tidyAfterActivation(sub.id);
    return { id: sub.id };
  });

  route(app, 'POST', '/v1/admin/subscriptions/:id/revoke', {}, async ({ user, params }) => {
    operator(user);
    const sub = await db.saasSubscription.findUnique({ where: { id: params.id! } });
    if (!sub) throw notFound();
    // Płatną subskrypcję u dostawcy anuluje się u dostawcy, inaczej dalej pobierałby opłaty.
    if (sub.provider === 'STRIPE' || sub.provider === 'STORE') throw conflict('MANAGE_IN_PROVIDER');
    await db.saasSubscription.update({ where: { id: sub.id }, data: { status: 'REVOKED' } });
    await logEvent(sub.id, 'REVOKED');
    await audit(user, 'revoke', sub.id);
  });

  route(app, 'GET', '/v1/admin/catalog', {}, async ({ user }) => {
    operator(user);
    const [modules, packages, promos] = await Promise.all([
      db.productModule.findMany({ orderBy: { id: 'asc' } }),
      db.package.findMany({ include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { createdAt: 'asc' } }),
      db.promoCode.findMany({ orderBy: { code: 'asc' } }),
    ]);
    return { modules, packages: packages.map(({ versions, ...p }) => ({ ...p, current: versions[0] ?? null })), promos };
  });

  route(app, 'PUT', '/v1/admin/modules/:id', { body: moduleUpdateSchema }, async ({ user, params, body }) => {
    operator(user);
    if (params.id === 'M00' && !body.available) throw conflict('CORE_REQUIRED');
    if (!(await db.productModule.count({ where: { id: params.id! } }))) throw notFound();
    await db.productModule.update({ where: { id: params.id! }, data: body });
    await audit(user, 'module.update', params.id, body);
  });

  route(app, 'POST', '/v1/admin/packages', { body: packageSchema }, async ({ user, body }) => {
    operator(user);
    if (await db.package.count({ where: { code: body.code } })) throw conflict('CODE_TAKEN');
    const pack = await db.package.create({ data: body });
    await audit(user, 'package.create', pack.id, body);
    return { id: pack.id };
  });

  route(app, 'PUT', '/v1/admin/packages/:id', { body: packageSchema }, async ({ user, params, body }) => {
    operator(user);
    const { count } = await db.package.updateMany({ where: { id: params.id! }, data: body });
    if (!count) throw notFound();
    await audit(user, 'package.update', params.id, body);
  });

  // Nowa cena/zakres = nowa wersja. Trwające subskrypcje zostają przy swojej.
  route(app, 'POST', '/v1/admin/packages/:id/versions', { body: versionSchema }, async ({ user, params, body }) => {
    operator(user);
    if (!(await db.package.count({ where: { id: params.id! } }))) throw notFound();
    if ((await db.productModule.count({ where: { id: { in: body.modules } } })) !== new Set(body.modules).size) throw conflict('UNKNOWN_MODULE');
    const last = await db.packageVersion.findFirst({ where: { packageId: params.id! }, orderBy: { version: 'desc' } });
    const version = await db.packageVersion.create({ data: { ...body, packageId: params.id!, version: (last?.version ?? 0) + 1 } });
    await audit(user, 'package.version', params.id, { version: version.version, ...body });
    return { id: version.id, version: version.version };
  });

  route(app, 'POST', '/v1/admin/promos', { body: promoSchema }, async ({ user, body }) => {
    operator(user);
    const { code, validUntil, ...rest } = body;
    const data = { ...rest, validUntil: validUntil ? new Date(`${validUntil}T23:59:59Z`) : null };
    await db.promoCode.upsert({ where: { code }, create: { code, ...data }, update: data });
    await audit(user, 'promo.save', code, body);
  });

  route(app, 'GET', '/v1/admin/payments', {}, async ({ user }) => {
    operator(user);
    return db.saasSubscriptionEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  });

  route(app, 'GET', '/v1/admin/ai-usage', {}, async ({ user }) => {
    operator(user);
    const rows = await db.aiUsage.groupBy({ by: ['model', 'feature'], where: { createdAt: { gte: new Date(Date.now() - 30 * DAY) } }, _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true }, _count: true });
    return rows.map((r) => ({ model: r.model, feature: r.feature, calls: r._count, tokens: (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0), usd: (r._sum.costMicroUsd ?? 0) / 1_000_000 }));
  });

  route(app, 'POST', '/v1/admin/infra-costs', { body: infraCostSchema }, async ({ user, body }) => {
    operator(user);
    await db.infraCost.create({ data: body });
    await audit(user, 'infra.cost', body.period, body);
  });

  route(app, 'GET', '/v1/admin/settings', {}, async ({ user }) => {
    operator(user);
    return settings();
  });

  route(app, 'PUT', '/v1/admin/settings', { body: settingsSchema }, async ({ user, body }) => {
    operator(user);
    await db.$transaction(Object.entries(body).map(([key, value]) => db.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } })));
    await audit(user, 'settings', undefined, body);
  });

  route(app, 'GET', '/v1/admin/reports', {}, async ({ user }) => {
    operator(user);
    const rows = await db.supportReport.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100 });
    const users = new Map((await db.user.findMany({ where: { id: { in: rows.map((r) => r.reporterId) } } })).map((u) => [u.id, u.email]));
    return rows.map((r) => ({ ...r, reporter: users.get(r.reporterId) ?? '—' }));
  });

  route(app, 'POST', '/v1/admin/reports/:id/resolve', { body: resolveReportSchema }, async ({ user, params, body }) => {
    operator(user);
    const { count } = await db.supportReport.updateMany({ where: { id: params.id!, status: 'OPEN' }, data: { status: 'CLOSED', resolution: body.resolution, resolvedAt: new Date() } });
    if (!count) throw notFound();
    await audit(user, 'report.resolve', params.id);
  });

  route(app, 'GET', '/v1/admin/audit', {}, async ({ user }) => {
    operator(user);
    const rows = await db.adminAudit.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    const users = new Map((await db.user.findMany({ where: { id: { in: rows.map((r) => r.adminId) } } })).map((u) => [u.id, u.email]));
    return rows.map((r) => ({ ...r, admin: users.get(r.adminId) ?? r.adminId }));
  });
}
