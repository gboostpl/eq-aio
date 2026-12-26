import { automations, enabled } from './lib/ai/automations';
import { processQueue } from './lib/ai/extract';
import { db } from './db';
import { emailEnabled, env } from './env';
import { horsePeople, membersWith, notify } from './lib/notify';
import { sendPushes, quietUntil } from './lib/push';
import { addDays, localDate } from './lib/time';
import { sendMail } from './mail';
import { expireHolds } from './modules/bookings';
import { rideWatch } from './lib/rides';
import { expirePasses } from './lib/school';
import { closeExpired } from './lib/saas';
import { stockAlerts } from './modules/stock';
import { materialize } from './modules/tasks';

const MAX_ATTEMPTS = 5;

async function sendEmails() {
  if (!emailEnabled) return;
  const due = await db.notification.findMany({
    where: { emailStatus: 'PENDING', nextAttemptAt: { lte: new Date() } },
    take: 20,
  });
  for (const note of due) {
    const attempts = note.attempts + 1;
    // Rezerwacja przed wysyłką: drugi worker nie wyśle tego samego.
    const { count } = await db.notification.updateMany({
      where: { id: note.id, attempts: note.attempts, emailStatus: 'PENDING' },
      data: { attempts, nextAttemptAt: new Date(Date.now() + 60_000 * 2 ** attempts) },
    });
    if (!count) continue;
    const profile = await db.profile.findUnique({ where: { userId: note.userId } });
    if (profile && !profile.emailNotifications) {
      await db.notification.update({ where: { id: note.id }, data: { emailStatus: 'SKIPPED' } });
      continue;
    }
    const later = quietUntil(profile);
    if (later) {
      // Godziny ciszy: wysyłka po ich końcu, bez zużywania próby.
      await db.notification.update({ where: { id: note.id }, data: { attempts: note.attempts, nextAttemptAt: later } });
      continue;
    }
    const user = await db.user.findUnique({ where: { id: note.userId } });
    try {
      if (!user) throw new Error('brak odbiorcy');
      await sendMail(user.email, `EQ-AIO: ${note.title}`, note.body, `${env.WEB_ORIGINS[0]}${note.link ?? ''}`);
      await db.notification.update({ where: { id: note.id }, data: { emailStatus: 'SENT' } });
    } catch (error) {
      console.error('e-mail', note.id, (error as Error).message);
      if (attempts >= MAX_ATTEMPTS) {
        await db.notification.update({ where: { id: note.id }, data: { emailStatus: 'FAILED' } });
      }
    }
  }
}

/** Zadania dnia powstają także, gdy nikt nie otworzył aplikacji; zaległe są eskalowane. */
async function tasks() {
  const orgs = await db.organization.findMany({ select: { id: true } });
  for (const { id } of orgs) await materialize(id, localDate());

  const overdue = await db.task.findMany({
    where: { status: 'OPEN', escalatedAt: null, dueAt: { lt: new Date(Date.now() - 15 * 60_000) } },
    take: 200,
  });
  for (const task of overdue) {
    const grace = task.priority === 'CRITICAL' ? 15 : 60;
    if (Date.now() - task.dueAt.getTime() < grace * 60_000) continue;
    if (!(await enabled(`org:${task.organizationId}`, 'TASK_ESCALATION'))) continue;
    await notify(await membersWith(task.organizationId, 'tasks.manage'), {
      title: 'Zaległe zadanie',
      body: `${task.title} (${task.date} ${task.time})`,
      link: '/tasks',
      key: `overdue:${task.id}`,
    });
    await db.task.update({ where: { id: task.id }, data: { escalatedAt: new Date() } });
  }
}

async function healthReminders() {
  const records = await db.healthRecord.findMany({
    where: { supersededAt: null, sealed: false, nextDueDate: { in: [localDate(), addDays(localDate(), 7)] } },
  });
  for (const record of records) {
    // Prywatne rekordy ośrodka nie trafiają do właściciela.
    const people =
      record.organizationId && record.isPrivate
        ? await membersWith(record.organizationId, 'horses.manage')
        : await horsePeople(record.horseId);
    await notify(people, {
      title: 'Zbliża się termin',
      body: `${record.title}: ${record.nextDueDate}`,
      link: `/horses/${record.horseId}?tab=health`,
      key: `due:${record.id}:${record.nextDueDate}:${localDate()}`,
    });
  }
}

async function breedingReminders() {
  const due = await db.breedingRecord.findMany({ where: { remindOn: { lte: localDate() }, remindedAt: null, sealed: false }, take: 100 });
  for (const record of due) {
    await notify(await horsePeople(record.mareId), { title: 'Przypomnienie hodowlane', body: record.notes ?? record.kind, link: '/ownership', key: `breeding:${record.id}` });
    await db.breedingRecord.update({ where: { id: record.id }, data: { remindedAt: new Date() } });
  }
}

let running = true;
let last = 0;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => (running = false));

console.log('Worker EQ-AIO działa');
while (running) {
  try {
    await expireHolds();
    await rideWatch();
    await processQueue();
    await sendEmails();
    await sendPushes();
    if (Date.now() - last > 5 * 60_000) {
      await tasks();
      await healthReminders();
      await breedingReminders();
      await automations();
      await expirePasses();
      await closeExpired();
      for (const { id } of await db.organization.findMany({ select: { id: true } })) if (await enabled(`org:${id}`, 'LOW_STOCK')) await stockAlerts(id);
      last = Date.now();
    }
  } catch (error) {
    console.error('worker', error);
  }
  await new Promise((resolve) => setTimeout(resolve, 5_000));
}
await db.$disconnect();
