import { db } from '../db';
import type { TrainingSession } from '../generated/prisma/client';
import { horseAccess } from './access';

/** Sesję widzi jej jeździec, trener i autor oraz osoby z prawem do treningów konia. */
export async function canSeeSession(userId: string, s: Pick<TrainingSession, 'riderId' | 'trainerId' | 'createdById' | 'horseId' | 'sealed'>) {
  if (s.riderId === userId || s.trainerId === userId || s.createdById === userId) return true;
  if (!s.horseId || s.sealed) return false;
  return (await horseAccess(userId, s.horseId))?.read.has('TRAINING') ?? false;
}

/** Konie, których historię treningów użytkownik może czytać. */
export async function trainingHorses(userId: string) {
  const [relations, grants] = await Promise.all([
    db.horseRelationship.findMany({ where: { userId, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, select: { horseId: true } }),
    db.sharingGrant.findMany({ where: { userId, revokedAt: null }, select: { horseId: true } }),
  ]);
  const ids = [...new Set([...relations, ...grants].map((r) => r.horseId))];
  const allowed = await Promise.all(ids.map(async (id) => ((await horseAccess(userId, id))?.read.has('TRAINING') ? id : null)));
  return allowed.filter((id): id is string => Boolean(id));
}

/** Wykonana sesja trafia do historii konia (jeden wpis na sesję). */
export async function logHorseEvent(s: TrainingSession, authorId: string, title: string) {
  if (!s.horseId || s.status !== 'DONE') return;
  await db.horseEvent.createMany({
    data: [{ horseId: s.horseId, authorId, category: 'TRAINING', title, body: s.done, occurredAt: new Date(`${s.date}T12:00:00Z`), sourceKey: `session:${s.id}` }],
    skipDuplicates: true,
  });
}
