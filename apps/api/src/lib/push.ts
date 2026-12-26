import { db } from '../db';
import { env } from '../env';

type Quiet = { quietFrom: string | null; quietTo: string | null } | null;

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Koniec trwających godzin ciszy (czas obiektu) albo null. Przedział może przechodzić przez północ. */
export function quietUntil(quiet: Quiet, now = new Date()) {
  if (!quiet?.quietFrom || !quiet.quietTo || quiet.quietFrom === quiet.quietTo) return null;
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }).format(now);
  const [at, from, to] = [minutes(local), minutes(quiet.quietFrom), minutes(quiet.quietTo)];
  const inside = from < to ? at >= from && at < to : at >= from || at < to;
  return inside ? new Date(now.getTime() + ((to - at + 1440) % 1440) * 60_000) : null;
}

/** Jedna próba na powiadomienie: push jest dodatkiem do skrzynki w aplikacji, nie jedynym kanałem. */
export async function sendPushes() {
  if (!env.PUSH_ENABLED) return;
  const due = await db.notification.findMany({ where: { pushStatus: 'PENDING' }, take: 50, orderBy: { createdAt: 'asc' } });
  for (const note of due) {
    const profile = await db.profile.findUnique({ where: { userId: note.userId } });
    if (quietUntil(profile)) continue;
    const { count } = await db.notification.updateMany({ where: { id: note.id, pushStatus: 'PENDING' }, data: { pushStatus: 'SENDING' } });
    if (!count) continue;
    const sessions = await db.session.findMany({ where: { userId: note.userId, expiresAt: { gt: new Date() } }, select: { id: true } });
    const tokens =
      profile?.pushNotifications === false
        ? []
        : await db.pushToken.findMany({ where: { userId: note.userId, sessionId: { in: sessions.map((s) => s.id) } } });
    let status = 'SKIPPED';
    if (tokens.length) {
      try {
        const response = await fetch(env.PUSH_API_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          // Na zablokowanym ekranie tylko tytuł – treść może zawierać dane prywatne.
          body: JSON.stringify(tokens.map((t) => ({ to: t.token, title: note.title, data: { link: note.link } }))),
          signal: AbortSignal.timeout(10_000),
        });
        status = response.ok ? 'SENT' : 'FAILED';
      } catch (error) {
        console.error('push', note.id, (error as Error).message);
        status = 'FAILED';
      }
    }
    await db.notification.update({ where: { id: note.id }, data: { pushStatus: status } });
  }
}
