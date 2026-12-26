import { db } from '../db';
import { env, emailEnabled } from '../env';
import { sendMail } from '../mail';
import { notify } from './notify';
import { toLocal } from './time';

/** Konto powiązane z kontaktem (po zweryfikowanym adresie); nie ujawniamy tego właścicielowi. */
export async function accountFor(email: string | null) {
  if (!email) return null;
  return db.user.findFirst({ where: { email: email.toLowerCase(), emailVerified: true }, select: { id: true } });
}

/** Wiadomość do kontaktu: powiadomienie w aplikacji i e-mail. */
export async function tellContact(contactId: string, subject: string, body: string, path: string, key: string) {
  const contact = await db.emergencyContact.findUnique({ where: { id: contactId } });
  if (!contact) return 'NO_CHANNEL';
  const account = await accountFor(contact.email);
  if (account) await notify([account.id], { title: subject, body, link: path, key });
  if (contact.email && !account && emailEnabled) {
    try {
      await sendMail(contact.email, `EQ-AIO: ${subject}`, body, `${env.WEB_ORIGINS[0]}${path}`);
    } catch {
      return 'FAILED';
    }
    return 'SENT';
  }
  return account ? 'SENT' : 'NO_CHANNEL';
}

/** Przypomnienia o powrocie, alarm po terminie i retencja śladów (worker). */
export async function rideWatch() {
  const now = new Date();
  const soon = await db.ridePlan.findMany({ where: { status: 'STARTED', remindedAt: null, returnAt: { lte: new Date(now.getTime() + 10 * 60_000), gt: now } } });
  for (const plan of soon) {
    await notify([plan.userId], { title: 'Potwierdź powrót', body: `Planowany powrót: ${toLocal(plan.returnAt)}`, link: '/rides', key: `ride-remind:${plan.id}` });
    await db.ridePlan.update({ where: { id: plan.id }, data: { remindedAt: now } });
  }
  const overdue = await db.ridePlan.findMany({ where: { status: 'STARTED', alertedAt: null, returnAt: { lt: now } }, take: 100 });
  for (const plan of overdue) {
    // Rezerwacja przed wysyłką: drugi worker nie wyśle tego samego.
    const { count } = await db.ridePlan.updateMany({ where: { id: plan.id, alertedAt: null, status: 'STARTED' }, data: { alertedAt: now } });
    if (!count) continue;
    const user = await db.user.findUnique({ where: { id: plan.userId } });
    const body = `${user?.name ?? 'Jeździec'} nie potwierdził(a) powrotu do ${toLocal(plan.returnAt)}. Start: ${plan.startPlace}. Spróbuj się skontaktować; w razie zagrożenia dzwoń 112.`;
    const alertStatus = plan.contactId ? await tellContact(plan.contactId, 'Brak potwierdzenia powrotu z jazdy', body, '/notifications', `ride-overdue:${plan.id}`) : 'NO_CHANNEL';
    await db.ridePlan.update({ where: { id: plan.id }, data: { alertStatus } });
    await notify([plan.userId], { title: 'Minął czas powrotu', body: 'Potwierdź, że jesteś bezpieczny(a).', link: '/rides', key: `ride-overdue-self:${plan.id}` });
  }
  for (const setting of await db.rideSetting.findMany({ where: { retentionDays: { not: null } } })) {
    const before = new Date(now.getTime() - setting.retentionDays! * 86_400_000);
    await db.ridePoint.deleteMany({ where: { ride: { userId: setting.userId, startedAt: { lt: before } } } });
  }
}
