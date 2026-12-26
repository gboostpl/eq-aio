import type { Prisma } from '../generated/prisma/client';
import { db } from '../db';
import { isLive } from './entitlements';
import { conflict, notFound } from './http';
import { settings } from './settings';
import { stripe } from './stripe';

type Tx = Prisma.TransactionClient;

export const addPeriod = (from: Date, interval: string) => {
  const end = new Date(from);
  if (interval === 'YEAR') end.setUTCFullYear(end.getUTCFullYear() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  return end;
};

export const logEvent = (subscriptionId: string, type: string, amountGrosze?: number | null, detail?: string | null, tx: Tx = db) =>
  tx.saasSubscriptionEvent.create({ data: { subscriptionId, type, amountGrosze, detail } });

export async function latestVersion(packageId: string) {
  const pack = await db.package.findUnique({ where: { id: packageId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
  if (!pack?.versions[0]) throw notFound();
  return { pack, version: pack.versions[0] };
}

export async function liveSubscriptions(scope: { userId: string } | { organizationId: string }) {
  const { graceDays } = await settings();
  const rows = await db.saasSubscription.findMany({ where: scope, include: { version: { include: { package: true } } } });
  return rows.filter((s) => isLive(s, graceDays));
}

export async function promoFor(code: string | undefined, packageId: string) {
  if (!code) return null;
  const promo = await db.promoCode.findUnique({ where: { code: code.trim().toUpperCase() } });
  const usable =
    promo?.active &&
    (!promo.packageId || promo.packageId === packageId) &&
    (!promo.validUntil || promo.validUntil > new Date()) &&
    (promo.maxUses === null || promo.uses < promo.maxUses);
  if (!usable) throw conflict('PROMO_INVALID');
  return promo;
}

/** Zużycie kodu atomowo, żeby limit użyć nie został przekroczony równoległymi żądaniami. */
export async function usePromo(code: string) {
  const changed = await db.$executeRaw`UPDATE "PromoCode" SET "uses" = "uses" + 1 WHERE "code" = ${code} AND ("maxUses" IS NULL OR "uses" < "maxUses")`;
  if (!changed) throw conflict('PROMO_INVALID');
}

/**
 * Zamyka w historii okresy próbne i licencje ręczne po terminie (uprawnienia i tak liczą się z dat).
 * Subskrypcji od dostawców nie ruszamy: o ich końcu informuje webhook, a płatność może dojść z opóźnieniem.
 */
export async function closeExpired() {
  const due = await db.saasSubscription.findMany({
    where: { provider: { in: ['TRIAL', 'MANUAL', 'GRANT'] }, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { lt: new Date() } },
  });
  for (const sub of due) {
    const { count } = await db.saasSubscription.updateMany({ where: { id: sub.id, status: sub.status }, data: { status: 'EXPIRED' } });
    if (count) await logEvent(sub.id, 'EXPIRED');
  }
}

/** Po aktywacji pakietu: kończy okresy próbne i nie nalicza dalej dodatków, które są już w pakiecie. */
export async function tidyAfterActivation(subscriptionId: string) {
  const sub = await db.saasSubscription.findUnique({ where: { id: subscriptionId }, include: { version: { include: { package: true } } } });
  if (!sub || sub.version.package.kind !== 'BUNDLE' || sub.status !== 'ACTIVE') return;
  const scope = sub.organizationId ? { organizationId: sub.organizationId } : { userId: sub.userId! };
  for (const other of await liveSubscriptions(scope)) {
    if (other.id === sub.id) continue;
    if (other.provider === 'TRIAL' && other.version.package.kind === 'BUNDLE') {
      await db.saasSubscription.update({ where: { id: other.id }, data: { status: 'EXPIRED', currentPeriodEnd: new Date() } });
      continue;
    }
    const covered = other.version.package.kind === 'ADDON' && Object.keys(other.version.limits as object).length === 0 && other.version.modules.every((m) => sub.version.modules.includes(m));
    if (!covered || other.cancelAtPeriodEnd) continue;
    if (other.provider === 'STRIPE' && other.externalId) await stripe('POST', `/v1/subscriptions/${other.externalId}`, { cancel_at_period_end: true });
    await db.saasSubscription.update({ where: { id: other.id }, data: { cancelAtPeriodEnd: true } });
    await logEvent(other.id, 'CANCELED', null, 'moduł objęty nowym pakietem');
  }
}
