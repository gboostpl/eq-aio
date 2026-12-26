import { timingSafeEqual } from 'node:crypto';
import { billingScopeSchema, changePlanSchema, checkoutSchema, limitKeys, quoteSchema, supportSchema, trialSchema } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { env } from '../env';
import { requireOrg } from '../lib/access';
import { entitlements, isLive, usage, type ScopeRef } from '../lib/entitlements';
import { conflict, HttpError, notFound, route } from '../lib/http';
import { addPeriod, latestVersion, liveSubscriptions, logEvent, promoFor, tidyAfterActivation, usePromo } from '../lib/saas';
import { settings } from '../lib/settings';
import { stripe, stripeConfigured, stripeTestMode, verifySignature } from '../lib/stripe';

async function manage(userId: string, organizationId: string | null | undefined): Promise<ScopeRef> {
  if (!organizationId) return { userId };
  await requireOrg(userId, organizationId, 'org.manage');
  return { organizationId };
}

async function purchasable(scope: ScopeRef, packageId: string) {
  const { pack, version } = await latestVersion(packageId);
  if (!pack.active || pack.kind === 'FREE') throw notFound();
  if ((pack.audience === 'ORGANIZATION') !== Boolean(scope.organizationId)) throw conflict('WRONG_AUDIENCE');
  const live = await liveSubscriptions(scope.organizationId ? { organizationId: scope.organizationId } : { userId: scope.userId! });
  if (live.some((s) => s.version.packageId === pack.id && s.provider !== 'TRIAL')) throw conflict('ALREADY_SUBSCRIBED');
  // Nie pobieramy drugi raz za moduł, który już jest (dodatki zwiększające limity są wyjątkiem).
  if (pack.kind === 'ADDON' && Object.keys(version.limits as object).length === 0) {
    const owned = (await entitlements(scope)).modules;
    if (version.modules.every((m) => owned.has(m))) throw conflict('ALREADY_INCLUDED');
  }
  return { pack, version };
}

async function mine(userId: string, id: string) {
  const sub = await db.saasSubscription.findUnique({ where: { id }, include: { version: { include: { package: true } } } });
  if (!sub) throw notFound();
  if (sub.organizationId) await requireOrg(userId, sub.organizationId, 'org.manage');
  else if (sub.userId !== userId) throw notFound();
  return sub;
}

export function saasRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/billing/catalog', {}, async () => {
    const [modules, packages] = await Promise.all([
      db.productModule.findMany({ where: { available: true }, orderBy: { id: 'asc' } }),
      db.package.findMany({ where: { active: true }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      modules,
      packages: packages.flatMap(({ versions, ...p }) => (versions[0] ? [{ ...p, ...versions[0], id: p.id }] : [])),
    };
  });

  route(app, 'GET', '/v1/billing/status', { query: billingScopeSchema }, async ({ user, query }) => {
    const organizationId = query.organizationId ?? null;
    let canManage = true;
    let scope: ScopeRef = { userId: user.id };
    if (organizationId) {
      const membership = await requireOrg(user.id, organizationId);
      canManage = membership.permissions.includes('org.manage');
      scope = { organizationId };
    }
    const config = await settings();
    const ent = await entitlements(scope);
    const where = organizationId ? { organizationId } : { userId: user.id };
    // Ceny i historię widzi tylko płatnik; pracownik widzi jedynie, co jest dostępne.
    const rows = canManage ? await db.saasSubscription.findMany({ where: { ...where, status: { not: 'PENDING' } }, include: { version: { include: { package: true } } }, orderBy: { createdAt: 'desc' } }) : [];
    const events = await db.saasSubscriptionEvent.findMany({ where: { subscriptionId: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'desc' }, take: 100 });
    return {
      enforced: config.enforcement,
      canManage,
      isPlatformAdmin: env.PLATFORM_ADMIN_EMAILS.includes(user.email.toLowerCase()),
      payments: { web: stripeConfigured, testMode: stripeTestMode },
      modules: [...ent.modules].sort(),
      limits: await Promise.all(limitKeys.map(async (key) => ({ key, used: await usage(scope, key), limit: ent.limits[key] ?? null }))),
      subscriptions: rows.map((s) => ({
        id: s.id,
        packageId: s.version.packageId,
        name: s.version.package.name,
        kind: s.version.package.kind,
        status: s.status,
        live: isLive(s, config.graceDays),
        provider: s.provider,
        interval: s.interval,
        priceGrosze: s.priceGrosze,
        priceGross: s.version.priceGross,
        periodEnd: s.currentPeriodEnd,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      })),
      history: events.map((e) => ({ id: e.id, name: rows.find((r) => r.id === e.subscriptionId)?.version.package.name ?? '', type: e.type, amountGrosze: e.amountGrosze, detail: e.detail, createdAt: e.createdAt })),
    };
  });

  /** Konfigurator: z wybranych funkcji składa tańsze warianty z zamkniętego katalogu. */
  route(app, 'POST', '/v1/billing/quote', { body: quoteSchema }, async ({ user, body }) => {
    const scope = await manage(user.id, body.organizationId);
    const modules = new Map((await db.productModule.findMany({ where: { available: true } })).map((m) => [m.id, m]));
    const wanted = new Set<string>();
    const add = (id: string) => {
      if (wanted.has(id) || !modules.has(id)) return;
      wanted.add(id);
      modules.get(id)!.requires.forEach(add);
    };
    body.modules.forEach(add);
    const owned = (await entitlements(scope)).modules;
    const missing = [...wanted].filter((m) => !owned.has(m));
    const packages = (await db.package.findMany({ where: { active: true, kind: { not: 'FREE' } }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } }))
      .filter((p) => (p.audience === 'ORGANIZATION') === Boolean(scope.organizationId) && p.versions[0]);
    const price = (p: (typeof packages)[number]) => (body.interval === 'YEAR' ? p.versions[0]!.priceYearly : p.versions[0]!.priceMonthly);
    const item = (p: (typeof packages)[number]) => ({ packageId: p.id, name: p.name, priceGrosze: price(p), priceGross: p.versions[0]!.priceGross });
    const addonsFor = (list: string[]) => {
      const picked = list.map((m) => packages.filter((p) => p.kind === 'ADDON' && p.versions[0]!.modules.length === 1 && p.versions[0]!.modules[0] === m && Object.keys(p.versions[0]!.limits as object).length === 0).sort((a, b) => price(a) - price(b))[0]);
      return picked.every(Boolean) ? (picked as typeof packages) : null;
    };
    const options: (typeof packages)[] = [];
    if (missing.length) {
      const addons = addonsFor(missing);
      if (addons) options.push(addons);
      for (const bundle of packages.filter((p) => p.kind === 'BUNDLE')) {
        const rest = addonsFor(missing.filter((m) => !bundle.versions[0]!.modules.includes(m)));
        if (rest && rest.length < missing.length) options.push([bundle, ...rest]);
      }
    }
    return {
      alreadyOwned: [...wanted].filter((m) => owned.has(m) && m !== 'M00'),
      missing,
      options: options
        .map((list) => ({ items: list.map(item), totalGrosze: list.reduce((n, p) => n + price(p), 0) }))
        .sort((a, b) => a.totalGrosze - b.totalGrosze)
        .slice(0, 4),
    };
  });

  route(app, 'POST', '/v1/billing/trial', { body: trialSchema }, async ({ user, body }) => {
    const scope = await manage(user.id, body.organizationId);
    const { pack, version } = await purchasable(scope, body.packageId);
    const promo = await promoFor(body.promo, pack.id);
    const days = promo?.trialDays || pack.trialDays;
    if (!days) throw conflict('NO_TRIAL');
    const where = scope.organizationId ? { organizationId: scope.organizationId } : { userId: scope.userId! };
    // Jeden okres próbny pakietu na osobę / ośrodek.
    if (await db.saasSubscription.count({ where: { ...where, provider: 'TRIAL' } })) throw conflict('TRIAL_USED');
    if (promo) await usePromo(promo.code);
    const sub = await db.saasSubscription.create({
      data: { ...where, versionId: version.id, interval: 'MONTH', provider: 'TRIAL', status: 'TRIALING', priceGrosze: 0, currentPeriodEnd: new Date(Date.now() + days * 86_400_000), promoCode: promo?.code, createdById: user.id },
    });
    await logEvent(sub.id, 'TRIAL_STARTED', 0, `${days} dni`);
    return { id: sub.id };
  });

  route(app, 'POST', '/v1/billing/checkout', { body: checkoutSchema }, async ({ user, body }) => {
    const scope = await manage(user.id, body.organizationId);
    const { pack, version } = await purchasable(scope, body.packageId);
    if (!stripeConfigured) throw new HttpError(503, 'PAYMENTS_UNAVAILABLE');
    const promo = await promoFor(body.promo, pack.id);
    const list = body.interval === 'YEAR' ? version.priceYearly : version.priceMonthly;
    const amount = Math.round((list * (100 - (promo?.percentOff ?? 0))) / 100);
    if (amount <= 0) throw conflict('PROMO_INVALID');
    const where = scope.organizationId ? { organizationId: scope.organizationId } : { userId: scope.userId! };
    const sub = await db.saasSubscription.create({
      data: { ...where, versionId: version.id, interval: body.interval, provider: 'STRIPE', status: 'PENDING', priceGrosze: amount, promoCode: promo?.code, createdById: user.id },
    });
    const origin = env.WEB_ORIGINS[0];
    const session = await stripe<{ url: string }>(
      'POST',
      '/v1/checkout/sessions',
      {
        mode: 'subscription',
        client_reference_id: sub.id,
        success_url: `${origin}/plans?paid=1`,
        cancel_url: `${origin}/plans`,
        line_items: [{ quantity: 1, price_data: { currency: 'pln', unit_amount: amount, recurring: { interval: body.interval === 'YEAR' ? 'year' : 'month' }, product_data: { name: `EQ-AIO ${pack.name}` } } }],
        subscription_data: { metadata: { eqaio: sub.id } },
      },
      `checkout:${sub.id}`,
    );
    return { url: session.url };
  });

  route(app, 'POST', '/v1/billing/subscriptions/:id/cancel', { body: z.object({ resume: z.boolean().default(false) }) }, async ({ user, params, body }) => {
    const sub = await mine(user.id, params.id!);
    if (sub.provider === 'STORE') throw conflict('MANAGE_IN_STORE');
    if (!['ACTIVE', 'PAST_DUE', 'TRIALING'].includes(sub.status)) throw conflict('NOT_ACTIVE');
    if (sub.provider === 'STRIPE') await stripe('POST', `/v1/subscriptions/${sub.externalId}`, { cancel_at_period_end: !body.resume });
    await db.saasSubscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: !body.resume } });
    await logEvent(sub.id, body.resume ? 'RESUMED' : 'CANCELED');
  });

  route(app, 'POST', '/v1/billing/subscriptions/:id/change', { body: changePlanSchema }, async ({ user, params, body }) => {
    const sub = await mine(user.id, params.id!);
    if (sub.provider !== 'STRIPE' || !sub.externalId || !['ACTIVE', 'PAST_DUE'].includes(sub.status)) throw conflict('NOT_CHANGEABLE');
    const scope: ScopeRef = sub.organizationId ? { organizationId: sub.organizationId } : { userId: sub.userId! };
    const { pack, version } = await purchasable(scope, body.packageId);
    const amount = body.interval === 'YEAR' ? version.priceYearly : version.priceMonthly;
    const current = await stripe<{ items: { data: { id: string }[] } }>('GET', `/v1/subscriptions/${sub.externalId}`);
    const product = await stripe('POST', '/v1/products', { name: `EQ-AIO ${pack.name}` }, `product:${sub.id}:${version.id}`);
    await stripe('POST', `/v1/subscriptions/${sub.externalId}`, {
      cancel_at_period_end: false,
      proration_behavior: 'create_prorations',
      items: [{ id: current.items.data[0]!.id, price_data: { currency: 'pln', unit_amount: amount, recurring: { interval: body.interval === 'YEAR' ? 'year' : 'month' }, product: product.id } }],
    });
    await db.saasSubscription.update({ where: { id: sub.id }, data: { versionId: version.id, interval: body.interval, priceGrosze: amount, cancelAtPeriodEnd: false } });
    await logEvent(sub.id, 'PLAN_CHANGED', amount, `${sub.version.package.name} → ${pack.name}`);
    await tidyAfterActivation(sub.id);
  });

  route(app, 'POST', '/v1/support', { body: supportSchema }, async ({ user, body }) => {
    if ((await db.supportReport.count({ where: { reporterId: user.id, status: 'OPEN' } })) >= 10) throw conflict('TOO_MANY_REPORTS');
    await db.supportReport.create({ data: { ...body, reporterId: user.id } });
  });

  app.register(webhooks);
}

type StripeObject = {
  id: string;
  client_reference_id?: string;
  subscription?: string;
  customer?: string;
  payment_status?: string;
  amount_paid?: number;
  cancel_at_period_end?: boolean;
  refunded?: boolean;
  amount_refunded?: number;
  lines?: { data: { period?: { end: number } }[] };
  metadata?: { eqaio?: string };
  subscription_details?: { metadata?: { eqaio?: string } };
  parent?: { subscription_details?: { subscription?: string; metadata?: { eqaio?: string } } };
};

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const duplicate = (error: unknown) => (error as { code?: string }).code === 'P2002';

/** Webhooki nie mają sesji – o autentyczności decyduje podpis / sekret, a powtórki odsiewa WebhookEvent. */
async function webhooks(app: FastifyInstance) {
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  app.post('/v1/webhooks/stripe', async (request, reply) => {
    const body = request.body as Buffer;
    if (!env.STRIPE_WEBHOOK_SECRET || !verifySignature(body, request.headers['stripe-signature'] as string, env.STRIPE_WEBHOOK_SECRET)) {
      return reply.status(400).send({ code: 'BAD_SIGNATURE' });
    }
    const event = JSON.parse(body.toString()) as { id: string; type: string; data: { object: StripeObject } };
    const o = event.data.object;
    const { graceDays } = await settings();
    let activated: string | null = null;
    let cancelAtProvider: string | null = null;
    try {
      await db.$transaction(async (tx) => {
        await tx.webhookEvent.create({ data: { id: `stripe:${event.id}` } });
        const external = event.type.startsWith('customer.subscription.') ? o.id : (o.subscription ?? o.parent?.subscription_details?.subscription);
        const local = o.client_reference_id ?? o.metadata?.eqaio ?? o.subscription_details?.metadata?.eqaio ?? o.parent?.subscription_details?.metadata?.eqaio;
        const sub = await tx.saasSubscription.findFirst({
          where: event.type === 'charge.refunded' ? { provider: 'STRIPE', customerId: o.customer ?? '-' } : { provider: 'STRIPE', OR: [{ externalId: external ?? '-' }, { id: local ?? '-' }] },
        });
        if (!sub) return;
        // Zakończonej zwrotem lub usunięciem subskrypcji spóźnione zdarzenie nie wskrzesza.
        if (['REFUNDED', 'REVOKED', 'EXPIRED'].includes(sub.status)) return;
        const update = (data: object) => tx.saasSubscription.update({ where: { id: sub.id }, data });
        if (event.type === 'checkout.session.completed' && o.payment_status !== 'unpaid') {
          await update({ status: 'ACTIVE', externalId: o.subscription, customerId: o.customer, currentPeriodEnd: sub.currentPeriodEnd ?? addPeriod(new Date(), sub.interval) });
          if (sub.promoCode && sub.status === 'PENDING') await tx.promoCode.update({ where: { code: sub.promoCode }, data: { uses: { increment: 1 } } });
          await logEvent(sub.id, 'ACTIVATED', null, null, tx);
          activated = sub.id;
        } else if (event.type === 'invoice.paid') {
          const end = Math.max(0, ...(o.lines?.data ?? []).map((l) => l.period?.end ?? 0));
          await update({ status: 'ACTIVE', externalId: external, customerId: o.customer, graceUntil: null, ...(end && { currentPeriodEnd: new Date(end * 1000) }) });
          await logEvent(sub.id, 'PAYMENT', o.amount_paid ?? null, null, tx);
          activated = sub.id;
        } else if (event.type === 'invoice.payment_failed' && sub.status !== 'PENDING') {
          await update({ status: 'PAST_DUE', graceUntil: new Date(Date.now() + graceDays * 86_400_000) });
          await logEvent(sub.id, 'PAYMENT_FAILED', null, null, tx);
        } else if (event.type === 'customer.subscription.updated') {
          await update({ cancelAtPeriodEnd: Boolean(o.cancel_at_period_end) });
        } else if (event.type === 'customer.subscription.deleted') {
          await update({ status: 'EXPIRED', currentPeriodEnd: new Date() });
          await logEvent(sub.id, 'EXPIRED', null, null, tx);
        } else if (event.type === 'charge.refunded' && o.refunded) {
          await update({ status: 'REFUNDED' });
          await logEvent(sub.id, 'REFUNDED', o.amount_refunded ?? null, null, tx);
          cancelAtProvider = sub.externalId;
        }
      });
    } catch (error) {
      if (duplicate(error)) return { duplicate: true };
      throw error;
    }
    if (activated) await tidyAfterActivation(activated).catch((e) => request.log.error(e));
    if (cancelAtProvider) await stripe('DELETE', `/v1/subscriptions/${cancelAtProvider}`).catch((e) => request.log.error(e));
    return { received: true };
  });

  // Apple IAP i Google Play przez RevenueCat: paragon weryfikuje RevenueCat, my ufamy tylko jego webhookowi.
  app.post('/v1/webhooks/revenuecat', async (request, reply) => {
    const secret = env.REVENUECAT_WEBHOOK_AUTH;
    if (!secret || !same(String(request.headers.authorization ?? ''), secret)) return reply.status(401).send({ code: 'UNAUTHORIZED' });
    const { event } = JSON.parse((request.body as Buffer).toString()) as {
      event: { id: string; type: string; app_user_id: string; product_id: string; original_transaction_id: string; expiration_at_ms?: number; cancel_reason?: string; environment?: string };
    };
    if (env.NODE_ENV === 'production' && event.environment === 'SANDBOX') return { ignored: 'sandbox' };
    const { graceDays } = await settings();
    let activated: string | null = null;
    try {
      await db.$transaction(async (tx) => {
        await tx.webhookEvent.create({ data: { id: `revenuecat:${event.id}` } });
        const version = await tx.packageVersion.findFirst({ where: { storeSku: event.product_id }, orderBy: { version: 'desc' } });
        const user = await tx.user.findUnique({ where: { id: event.app_user_id } });
        if (!version || !user) return;
        const externalId = `store:${event.original_transaction_id}`;
        const existing = await tx.saasSubscription.findUnique({ where: { externalId } });
        // Zakup zostaje przy koncie, które go zrobiło.
        if (existing && existing.userId !== user.id) return;
        const end = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;
        const renew = ['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE'].includes(event.type);
        if (renew) {
          if (existing?.status === 'REFUNDED') return;
          const interval = end && end.getTime() - Date.now() > 40 * 86_400_000 ? 'YEAR' : 'MONTH';
          const data = { versionId: version.id, status: 'ACTIVE', currentPeriodEnd: end, graceUntil: null, cancelAtPeriodEnd: false };
          const sub = await tx.saasSubscription.upsert({
            where: { externalId },
            update: data,
            create: { ...data, externalId, userId: user.id, provider: 'STORE', interval, priceGrosze: interval === 'YEAR' ? version.priceYearly : version.priceMonthly },
          });
          await logEvent(sub.id, event.type, null, null, tx);
          activated = sub.id;
          return;
        }
        if (!existing) return;
        const refunded = event.type === 'CANCELLATION' && event.cancel_reason === 'CUSTOMER_SUPPORT';
        const data = refunded
          ? { status: 'REFUNDED' }
          : event.type === 'CANCELLATION'
            ? { cancelAtPeriodEnd: true }
            : event.type === 'EXPIRATION'
              ? { status: 'EXPIRED' }
              : event.type === 'BILLING_ISSUE'
                ? { status: 'PAST_DUE', graceUntil: new Date(Date.now() + graceDays * 86_400_000) }
                : null;
        if (!data) return;
        await tx.saasSubscription.update({ where: { id: existing.id }, data });
        await logEvent(existing.id, refunded ? 'REFUNDED' : event.type, null, null, tx);
      });
    } catch (error) {
      if (duplicate(error)) return { duplicate: true };
      throw error;
    }
    if (activated) await tidyAfterActivation(activated).catch((e) => request.log.error(e));
    return { received: true };
  });
}
