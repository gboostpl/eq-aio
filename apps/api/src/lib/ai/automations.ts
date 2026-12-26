import { db } from '../../db';
import { membersWith, notify } from '../notify';
import { addDays, localDate, toUtc } from '../time';

/** Reguły bez modelu. Brak wpisu = włączone. */
export const enabled = async (scopeKey: string, kind: string) => (await db.automationRule.findUnique({ where: { scopeKey_kind: { scopeKey, kind } } }))?.enabled ?? true;

export async function automations() {
  const today = localDate();
  const tomorrow = addDays(today, 1);

  const visits = await db.appointment.findMany({ where: { status: 'ACCEPTED', startsAt: { gte: toUtc(`${tomorrow} 00:00`), lt: toUtc(`${addDays(tomorrow, 1)} 00:00`) } } });
  for (const visit of visits) {
    for (const userId of [visit.clientId, visit.providerId]) {
      if (await enabled(`user:${userId}`, 'UPCOMING_VISIT')) await notify([userId], { title: 'Jutro wizyta', body: visit.title, link: '/visits', key: `visit-soon:${visit.id}:${userId}` });
    }
  }

  // Nieobecność bez zastępstwa w dniu, na który była zaplanowana zmiana.
  const leaves = await db.leave.findMany({ where: { status: 'APPROVED', substituteId: null, fromDate: { lte: tomorrow }, toDate: { gte: tomorrow } } });
  for (const leave of leaves) {
    if (!(await db.shift.count({ where: { organizationId: leave.organizationId, userId: leave.userId, date: tomorrow } }))) continue;
    if (!(await enabled(`org:${leave.organizationId}`, 'UNSTAFFED_SHIFT'))) continue;
    await notify(await membersWith(leave.organizationId, 'staff.manage'), { title: 'Jutro nieobsadzona zmiana', body: tomorrow, link: '/staff', key: `unstaffed:${leave.id}:${tomorrow}` });
  }

  // Zakończony trening → propozycja uzupełnienia podsumowania.
  const sessions = await db.trainingSession.findMany({ where: { status: 'DONE', date: today, done: null, note: null, sealed: false }, take: 100 });
  for (const session of sessions) {
    if (session.riderId && await enabled(`user:${session.riderId}`, 'SESSION_SUMMARY')) await notify([session.riderId], { title: 'Uzupełnij podsumowanie treningu', body: today, link: '/assistant?tab=capture', key: `summary:${session.id}` });
  }

  // Pierwszy dzień miesiąca: suma prywatnych wydatków z poprzedniego (policzona, bez AI).
  if (today.endsWith('-01')) {
    const previous = addDays(today, -1).slice(0, 7);
    const sums = await db.personalExpense.groupBy({ by: ['userId'], where: { date: { gte: `${previous}-01`, lte: `${previous}-31` }, planned: false }, _sum: { amountGrosze: true } });
    for (const row of sums) {
      if (await enabled(`user:${row.userId}`, 'MONTH_SUMMARY')) await notify([row.userId], { title: `Wydatki za ${previous}`, body: `${((row._sum.amountGrosze ?? 0) / 100).toFixed(2)} zł dodanych przez Ciebie`, link: '/budget', key: `month:${previous}:${row.userId}` });
    }
  }
}
