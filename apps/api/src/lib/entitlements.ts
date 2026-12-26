import { limitKeys, monthlyLimits, type LimitKey } from '@eq/contracts';
import { db } from '../db';
import { requireOrg } from './access';
import { HttpError } from './http';
import { settings } from './settings';

// Entitlement = czy funkcja jest dostępna. NIE daje dostępu do żadnych danych – to robi ACL.

export type ScopeRef = { userId: string; organizationId?: null } | { organizationId: string; userId?: null };
export const scopeKey = (scope: ScopeRef) => (scope.organizationId ? `org:${scope.organizationId}` : `user:${scope.userId}`);
const where = (scope: ScopeRef) => (scope.organizationId ? { organizationId: scope.organizationId } : { userId: scope.userId! });

const DAY = 86_400_000;
type Sub = { status: string; provider: string; currentPeriodEnd: Date | null; graceUntil: Date | null };

/** Czy subskrypcja daje dziś uprawnienia. Liczone z dat, więc wygaśnięcie nie czeka na workera. */
export function isLive(sub: Sub, graceDays: number, now = Date.now()) {
  if (!['TRIALING', 'ACTIVE', 'PAST_DUE'].includes(sub.status)) return false;
  if (!sub.currentPeriodEnd || sub.currentPeriodEnd.getTime() > now) return true;
  if (sub.status === 'PAST_DUE') return Boolean(sub.graceUntil && sub.graceUntil.getTime() > now);
  // Spóźnione zdarzenie odnowienia od dostawcy nie odcina od razu.
  return sub.status === 'ACTIVE' && ['STRIPE', 'STORE'].includes(sub.provider) && sub.currentPeriodEnd.getTime() + graceDays * DAY > now;
}

export type Entitlements = {
  modules: Set<string>;
  limits: Partial<Record<LimitKey, number>>; // brak klucza = bez limitu
};

export async function entitlements(scope: ScopeRef): Promise<Entitlements> {
  const { graceDays } = await settings();
  const rows = await db.saasSubscription.findMany({ where: where(scope), include: { version: { include: { package: true } } } });
  const live = rows.filter((s) => isLive(s, graceDays));
  const free = await db.package.findUnique({
    where: { code: scope.organizationId ? 'ORG_FREE' : 'FREE' },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
  });
  const bundles = live.filter((s) => s.version.package.kind === 'BUNDLE');
  const base = bundles.length
    ? bundles.map((s) => ({ ...(s.version.limits as object), ...(s.limits as object | null) }) as Record<string, number>)
    : [(free?.versions[0]?.limits ?? {}) as Record<string, number>];
  const limits: Entitlements['limits'] = {};
  for (const key of limitKeys) {
    const values = base.map((l) => l[key]);
    if (values.some((v) => v === undefined)) continue;
    let total = Math.max(...(values as number[]));
    for (const s of live.filter((s) => s.version.package.kind !== 'BUNDLE')) {
      total += ({ ...(s.version.limits as object), ...(s.limits as object | null) } as Record<string, number>)[key] ?? 0;
    }
    limits[key] = total;
  }
  const catalog = new Map((await db.productModule.findMany()).map((m) => [m.id, m]));
  const modules = new Set<string>();
  const add = (id: string) => {
    if (modules.has(id) || catalog.get(id)?.available === false) return;
    modules.add(id);
    catalog.get(id)?.requires.forEach(add);
  };
  ['M00', ...(free?.versions[0]?.modules ?? []), ...live.flatMap((s) => s.version.modules)].forEach(add);
  return { modules, limits };
}

export const moduleRequired = () => new HttpError(402, 'MODULE_REQUIRED');
export const limitReached = () => new HttpError(402, 'LIMIT_REACHED');

async function disabled(module: string) {
  return (await db.productModule.count({ where: { id: module, available: false } })) > 0;
}

/** Moduł ośrodka: liczy się licencja ośrodka (pracownik nie kupuje własnej). */
export async function requireOrgModule(userId: string, organizationId: string, ...anyOf: string[]) {
  await requireOrg(userId, organizationId);
  if ((await Promise.all(anyOf.map(disabled))).every(Boolean)) throw new HttpError(403, 'FEATURE_DISABLED');
  if (!(await settings()).enforcement) return;
  const { modules } = await entitlements({ organizationId });
  if (!anyOf.some((m) => modules.has(m))) throw moduleRequired();
}

/** Moduł osobisty: własna licencja albo licencja ośrodka, w którym ktoś pracuje. */
export async function requireUserModule(userId: string, ...anyOf: string[]) {
  if ((await Promise.all(anyOf.map(disabled))).every(Boolean)) throw new HttpError(403, 'FEATURE_DISABLED');
  if (!(await settings()).enforcement) return;
  const own = await entitlements({ userId });
  if (anyOf.some((m) => own.modules.has(m))) return;
  const staff = await db.membership.findMany({ where: { userId, status: 'ACTIVE', role: { not: 'CLIENT' } }, select: { organizationId: true } });
  for (const { organizationId } of staff) {
    const org = await entitlements({ organizationId });
    if (anyOf.some((m) => org.modules.has(m))) return;
  }
  throw moduleRequired();
}

const monthStart = () => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));

export async function usage(scope: ScopeRef, key: LimitKey): Promise<number> {
  const orgId = scope.organizationId ?? undefined;
  if (monthlyLimits.includes(key)) {
    const sum = await db.usageEvent.aggregate({ where: { scopeKey: scopeKey(scope), metric: key, createdAt: { gte: monthStart() } }, _sum: { qty: true } });
    return sum._sum.qty ?? 0;
  }
  switch (key) {
    case 'horses':
      return orgId
        ? db.stay.count({ where: { organizationId: orgId, status: 'ACTIVE' } })
        : db.horseRelationship.count({ where: { userId: scope.userId!, kind: 'OWNER', OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } });
    case 'organizations':
      return orgId ? 0 : db.membership.count({ where: { userId: scope.userId!, role: 'OWNER', status: 'ACTIVE' } });
    case 'locations':
      return orgId ? db.location.count({ where: { organizationId: orgId } }) : 0;
    case 'students':
      return orgId ? db.rider.count({ where: { organizationId: orgId } }) : 0;
    case 'storageMb': {
      const sum = await db.document.aggregate({ where: { deletedAt: null, ...(orgId ? { organizationId: orgId } : { uploadedById: scope.userId!, organizationId: null }) }, _sum: { size: true } });
      return Math.ceil((sum._sum.size ?? 0) / 1_048_576);
    }
    default:
      return 0;
  }
}

/** Odmowa, gdy dodanie `qty` przekroczyłoby limit. Nigdy nie usuwa istniejących danych. */
export async function requireLimit(scope: ScopeRef, key: LimitKey, qty = 1) {
  if (!(await settings()).enforcement) return;
  const limit = (await entitlements(scope)).limits[key];
  if (limit !== undefined && (await usage(scope, key)) + qty > limit) throw limitReached();
}

export const record = (scope: ScopeRef, metric: LimitKey, qty = 1) => db.usageEvent.create({ data: { scopeKey: scopeKey(scope), metric, qty } });
