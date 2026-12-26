import { db } from '../db';
import { emailEnabled, env } from '../env';

type Note = { title: string; body: string; link?: string; key: string };

/** Zapis w skrzynce; e-mail wysyła worker. Ten sam `key` nie powiadomi drugi raz. */
export async function notify(userIds: (string | null | undefined)[], note: Note) {
  const unique = [...new Set(userIds.filter(Boolean) as string[])];
  if (!unique.length) return;
  await db.notification.createMany({
    data: unique.map((userId) => ({
      userId,
      title: note.title,
      body: note.body,
      link: note.link,
      dedupeKey: `${note.key}:${userId}`,
      emailStatus: emailEnabled ? 'PENDING' : 'SKIPPED',
      pushStatus: env.PUSH_ENABLED ? 'PENDING' : 'SKIPPED',
    })),
    skipDuplicates: true,
  });
}

export async function membersWith(organizationId: string, permission: string) {
  const rows = await db.membership.findMany({
    where: { organizationId, status: 'ACTIVE', permissions: { has: permission } },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

/** Właściciele i opiekunowie konia. */
export async function horsePeople(horseId: string) {
  const rows = await db.horseRelationship.findMany({
    where: {
      horseId,
      kind: { in: ['OWNER', 'CO_OWNER', 'LESSEE'] },
      OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
    },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}
