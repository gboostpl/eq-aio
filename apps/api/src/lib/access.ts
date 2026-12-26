import {
  horseCategories,
  isOwnerKind,
  type HorseCategory,
  type OrgPermission,
  type RelationshipKind,
} from '@eq/contracts';
import { db } from '../db';
import type { Prisma } from '../generated/prisma/client';
import { forbidden, notFound } from './http';

// Jedyne miejsce rozstrzygające o dostępie. Wszystko liczone z bazy przy każdym żądaniu,
// więc odebranie uprawnień działa natychmiast.

/** Klient transakcji lub zwykły – wewnątrz transakcji zawsze jej klient (bez drugiego połączenia). */
type Client = Prisma.TransactionClient;

export async function activeMemberships(userId: string, client: Client = db) {
  return client.membership.findMany({
    where: { userId, status: 'ACTIVE' },
    include: { organization: true },
  });
}

/** Obcy ośrodek = 404 (nie ujawniamy istnienia); brak uprawnienia = 403. */
export async function requireOrg(userId: string, organizationId: string, permission?: OrgPermission) {
  const membership = await db.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { organization: true },
  });
  if (!membership || membership.status !== 'ACTIVE') throw notFound();
  if (permission && !membership.permissions.includes(permission)) throw forbidden();
  return membership;
}

export async function orgsWith(userId: string, permission: OrgPermission) {
  const rows = await db.membership.findMany({
    where: { userId, status: 'ACTIVE', permissions: { has: permission } },
    select: { organizationId: true },
  });
  return rows.map((r) => r.organizationId);
}

const presets: Record<RelationshipKind, { read: HorseCategory[]; write: HorseCategory[] }> = {
  OWNER: { read: [...horseCategories], write: [...horseCategories] },
  CO_OWNER: { read: [...horseCategories], write: [...horseCategories] },
  LESSEE: { read: ['BASIC', 'HEALTH', 'CARE', 'TRAINING', 'CONTACTS'], write: ['CARE', 'TRAINING'] },
  CAREGIVER: { read: ['BASIC', 'HEALTH', 'CARE', 'CONTACTS'], write: ['CARE'] },
  RIDER: { read: ['BASIC', 'CARE', 'TRAINING'], write: ['TRAINING'] },
};

export const activeRelation = () => ({ OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] });
export const activeGrant = () => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
});

export type HorseAccess = {
  relationship: RelationshipKind | null;
  isOwner: boolean;
  read: Set<HorseCategory>;
  write: Set<HorseCategory>;
  /** Zapisy we własnym imieniu (relacja lub udostępnienie osobie, nie przez ośrodek). */
  personalWrite: Set<HorseCategory>;
  /** Ośrodki, przez które użytkownik ma dostęp, z zakresem udostępnienia. */
  orgs: { id: string; name: string; read: HorseCategory[]; write: HorseCategory[] }[];
};

/** Ośrodki, których rekordy tego konia użytkownik widzi (także po zakończeniu pobytu). */
export async function recordOrgIds(userId: string) {
  return orgsWith(userId, 'horses.view');
}

export async function horseAccess(userId: string, horseId: string, client: Client = db): Promise<HorseAccess | null> {
  const memberships = await activeMemberships(userId, client);
  const staffOrgs = memberships.filter((m) => m.permissions.includes('horses.view'));
  const [relations, grants] = await Promise.all([
    client.horseRelationship.findMany({ where: { horseId, userId, ...activeRelation() } }),
    client.sharingGrant.findMany({
      where: {
        horseId,
        AND: [
          activeGrant(),
          { OR: [{ userId }, { organizationId: { in: staffOrgs.map((m) => m.organizationId) } }] },
        ],
      },
    }),
  ]);
  if (!relations.length && !grants.length) return null;

  const access: HorseAccess = {
    relationship: null,
    isOwner: false,
    read: new Set(),
    write: new Set(),
    personalWrite: new Set(),
    orgs: [],
  };
  const order = Object.keys(presets) as RelationshipKind[];
  for (const kind of order) {
    const mine = relations.filter((r) => r.kind === kind);
    if (!mine.length) continue;
    access.relationship ??= kind;
    access.isOwner ||= isOwnerKind(kind);
    // Dzierżawa może zawęzić zakres do uzgodnionego.
    const agreed = mine.every((r) => r.read.length);
    const read = agreed ? (mine.flatMap((r) => r.read) as HorseCategory[]) : presets[kind].read;
    const write = agreed ? (mine.flatMap((r) => r.write) as HorseCategory[]) : presets[kind].write;
    read.forEach((c) => access.read.add(c));
    write.forEach((c) => {
      access.write.add(c);
      access.personalWrite.add(c);
    });
  }
  for (const grant of grants) {
    const read = grant.read as HorseCategory[];
    let write = grant.write as HorseCategory[];
    if (grant.organizationId) {
      const m = staffOrgs.find((s) => s.organizationId === grant.organizationId)!;
      if (!m.permissions.includes('horses.manage')) write = [];
      access.orgs.push({ id: m.organizationId, name: m.organization.name, read, write });
    } else {
      write.forEach((c) => access.personalWrite.add(c));
    }
    read.forEach((c) => access.read.add(c));
    write.forEach((c) => access.write.add(c));
  }
  return access;
}

export async function requireHorse(
  userId: string,
  horseId: string,
  need?: { read?: HorseCategory; write?: HorseCategory },
) {
  const access = await horseAccess(userId, horseId);
  if (!access) throw notFound();
  if (need?.read && !access.read.has(need.read)) throw forbidden();
  if (need?.write && !access.write.has(need.write)) throw forbidden();
  return access;
}

export async function hasOwner(horseId: string) {
  return (
    (await db.horseRelationship.count({
      where: { horseId, kind: { in: ['OWNER', 'CO_OWNER'] }, ...activeRelation() },
    })) > 0
  );
}

/** Właściciel dzieli się danymi; ośrodek tylko profilem, który sam założył i nie ma właściciela. */
export async function canShare(horseId: string, access: HorseAccess) {
  if (access.isOwner) return true;
  return access.orgs.some((o) => o.write.includes('BASIC')) && !(await hasOwner(horseId));
}

type Record_ = { organizationId: string | null; category: string; isPrivate: boolean; sealed?: boolean };

/**
 * Widoczność wpisów i dokumentów:
 * - strony właściciela: prywatne tylko właściciele, reszta wg kategorii,
 * - ośrodka: jego personel zawsze; inni tylko udostępnione (isPrivate=false) i z prawem do
 *   kategorii wynikającym z relacji z koniem (nie z grantu innego ośrodka).
 */
export function canSeeRecord(
  record: Record_,
  access: HorseAccess | null,
  staffOrgIds: string[],
): boolean {
  if (record.organizationId && staffOrgIds.includes(record.organizationId)) return true;
  // Zapisy poprzedniego właściciela, których nie przekazał.
  if (record.sealed || !access) return false;
  const category = record.category as HorseCategory;
  if (record.organizationId) {
    if (record.isPrivate || !access.read.has(category)) return false;
    return access.relationship !== null;
  }
  if (record.isPrivate) return access.isOwner;
  return access.read.has(category);
}

export async function audit(
  actorId: string,
  action: string,
  ref: { organizationId?: string | null; horseId?: string | null; detail?: string | null },
) {
  await db.auditEvent.create({ data: { actorId, action, ...ref } });
}

export async function userNames(ids: (string | null | undefined)[]) {
  const rows = await db.user.findMany({
    where: { id: { in: [...new Set(ids.filter(Boolean) as string[])] } },
    select: { id: true, name: true },
  });
  const map = new Map(rows.map((r) => [r.id, r.name]));
  return (id: string | null | undefined) => (id ? (map.get(id) ?? '—') : '—');
}

export async function orgNames(ids: (string | null | undefined)[]) {
  const rows = await db.organization.findMany({
    where: { id: { in: [...new Set(ids.filter(Boolean) as string[])] } },
    select: { id: true, name: true },
  });
  const map = new Map(rows.map((r) => [r.id, r.name]));
  return (id: string | null | undefined) => (id ? (map.get(id) ?? null) : null);
}
