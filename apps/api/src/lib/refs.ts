import { db } from '../db';
import { horseAccess } from './access';

export async function orgStaff(userId: string, organizationId: string | null) {
  if (!organizationId) return false;
  const m = await db.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  return m?.status === 'ACTIVE' && m.role !== 'CLIENT';
}

const uses = async (userId: string, horseId: string) => Boolean((await horseAccess(userId, horseId))?.relationship);

/** Zawody widzi autor, personel ośrodka i uczestnicy zgłoszeń (także właściciele koni). */
export async function competitionRole(userId: string, id: string) {
  const c = await db.competition.findUnique({ where: { id }, include: { entries: true } });
  if (!c) return null;
  if (c.createdById === userId || (await orgStaff(userId, c.organizationId))) return { competition: c, manage: true };
  for (const e of c.entries) {
    if ([e.riderId, e.trainerId, e.responsibleId, e.createdById].includes(userId) || (await uses(userId, e.horseId))) return { competition: c, manage: false };
  }
  return null;
}

export async function tripRole(userId: string, id: string) {
  const trip = await db.trip.findUnique({ where: { id } });
  if (!trip) return null;
  if (trip.createdById === userId || (await orgStaff(userId, trip.organizationId))) return { trip, manage: true };
  for (const horseId of trip.horseIds) if (await uses(userId, horseId)) return { trip, manage: false };
  return null;
}

export async function canManageRef(userId: string, refKey: string): Promise<boolean> {
  const [kind, id = ''] = refKey.split(':');
  if (kind === 'competition') return Boolean((await competitionRole(userId, id))?.manage);
  if (kind === 'trip') return Boolean((await tripRole(userId, id))?.manage);
  if (kind === 'entry') {
    const e = await db.competitionEntry.findUnique({ where: { id } });
    return Boolean(e && ([e.riderId, e.trainerId, e.createdById].includes(userId) || (await competitionRole(userId, e.competitionId))?.manage));
  }
  if (kind === 'breeding') return Boolean((await horseAccess(userId, id))?.isOwner);
  if (kind === 'sale') return (await db.saleListing.count({ where: { id, sellerId: userId } })) > 0;
  if (kind === 'lease') return (await db.lease.count({ where: { id, OR: [{ ownerId: userId }, { lesseeId: userId }] } })) > 0;
  if (kind === 'ai') return (await db.aiDraft.count({ where: { id, userId } })) > 0;
  return false;
}

export async function canSeeRef(userId: string, refKey: string): Promise<boolean> {
  const [kind, id = ''] = refKey.split(':');
  if (kind === 'competition') return Boolean(await competitionRole(userId, id));
  if (kind === 'trip') return Boolean(await tripRole(userId, id));
  return canManageRef(userId, refKey);
}
