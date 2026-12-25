import { db } from '../db';
import type { Enrollment, Lesson, LessonType } from '../generated/prisma/client';
import { addCharge } from './billing';
import { allocationKeys, findProblems, lockKeys, type Actor, type Tx } from './booking';
import { conflict, notFound } from './http';
import { addDays, localDate, weekday } from './time';

/** Dostępne wejścia karnetu (rezerwacje już odjęte). */
export async function passLeft(tx: Tx, passId: string) {
  const sum = await tx.passOp.aggregate({ where: { passId }, _sum: { entries: true } });
  return sum._sum.entries ?? 0;
}

const passOp = (tx: Tx, passId: string, type: string, entries: number, key: string, note?: string) =>
  tx.passOp.createMany({ data: [{ passId, type, entries, sourceKey: key, note }], skipDuplicates: true });

/** Wybiera karnet (najwcześniej wygasający) i rezerwuje jedno wejście. Brak karnetu → opłata przy udziale. */
export async function reserveEntry(tx: Tx, enrollment: Pick<Enrollment, 'id' | 'riderId'>, lesson: Lesson, wanted?: string | null) {
  const date = localDate(lesson.startsAt);
  const passes = await tx.pass.findMany({
    where: { riderId: enrollment.riderId, organizationId: lesson.organizationId, validFrom: { lte: date }, validTo: { gte: date }, ...(wanted && { id: wanted }) },
    orderBy: { validTo: 'asc' },
  });
  for (const pass of passes) {
    if (pass.lessonTypeIds.length && !pass.lessonTypeIds.includes(lesson.lessonTypeId)) continue;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pass:${pass.id}`}))`;
    if ((await passLeft(tx, pass.id)) < 1) continue;
    // Licznik w kluczu pozwala ponownie zapisać się po anulowaniu.
    const earlier = await tx.passOp.count({ where: { sourceKey: { startsWith: `reserve:${enrollment.id}:` } } });
    await passOp(tx, pass.id, 'RESERVE', -1, `reserve:${enrollment.id}:${earlier}`);
    await tx.enrollment.update({ where: { id: enrollment.id }, data: { passId: pass.id } });
    return pass.id;
  }
  if (wanted) throw conflict('NO_ENTRIES');
  await tx.enrollment.update({ where: { id: enrollment.id }, data: { passId: null } });
  return null;
}

/** Zamyka rezerwację wejścia: wykorzystanie albo zwrot. Idempotentne. */
export async function settleEntry(tx: Tx, enrollment: Enrollment, lesson: Lesson, type: LessonType, consume: boolean, why: string) {
  if (enrollment.passId) {
    const key = `close:${enrollment.id}:${await tx.passOp.count({ where: { sourceKey: { startsWith: `reserve:${enrollment.id}:` } } })}`;
    await passOp(tx, enrollment.passId, consume ? 'USE' : 'RELEASE', consume ? 0 : 1, key, why);
    return;
  }
  if (!consume) return;
  const rider = await tx.rider.findUniqueOrThrow({ where: { id: enrollment.riderId } });
  await addCharge(tx, {
    organizationId: lesson.organizationId,
    clientId: rider.guardianId,
    horseId: null,
    category: 'TRAINING',
    description: `${type.name} – ${rider.name} (${localDate(lesson.startsAt)})`,
    detail: why,
    amountGrosze: type.priceGrosze,
    sourceKey: `lesson:${enrollment.id}`,
    date: localDate(lesson.startsAt),
  });
}

const horseSlot = (lesson: Lesson, horseId: string) => ({
  organizationId: lesson.organizationId,
  resourceIds: [],
  horseIds: [horseId],
  participantIds: [],
  startsAt: lesson.startsAt,
  endsAt: lesson.endsAt,
  exclusive: false,
  ignoreBookingId: lesson.bookingId,
});

/** Aktor silnika dla czynności systemu: autor zajęć (personel). */
async function systemActor(tx: Tx, lesson: Lesson): Promise<Actor> {
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: lesson.bookingId } });
  return { userId: booking.createdById, role: 'MANAGER', manage: true, staff: true };
}

/** Powód, dla którego koń nie może iść na te zajęcia, albo null. */
export async function horseProblem(tx: Tx, lesson: Lesson, horseId: string, level: number) {
  const horse = await tx.schoolHorse.findUnique({ where: { organizationId_horseId: { organizationId: lesson.organizationId, horseId } } });
  if (!horse) return 'HORSE_NOT_IN_SCHOOL';
  if (horse.lessonTypeIds.length && !horse.lessonTypeIds.includes(lesson.lessonTypeId)) return 'HORSE_WRONG_TYPE';
  if (level > horse.maxLevel) return 'HORSE_LEVEL';
  const day = localDate(lesson.startsAt);
  if (horse.restDays.includes(weekday(day))) return 'HORSE_REST_DAY';
  const same = await tx.enrollment.findMany({
    where: {
      horseId,
      status: { in: ['ENROLLED', 'PRESENT', 'PENDING'] },
      lesson: { organizationId: lesson.organizationId, status: 'PLANNED', startsAt: { gte: new Date(+lesson.startsAt - 36 * 3600_000), lte: new Date(+lesson.startsAt + 36 * 3600_000) } },
    },
    include: { lesson: true },
  });
  if (same.some((e) => e.lessonId === lesson.id)) return 'HORSE_BUSY';
  const today = same.filter((e) => localDate(e.lesson.startsAt) === day);
  const minutes = today.reduce((s, e) => s + (+e.lesson.endsAt - +e.lesson.startsAt) / 60_000, 0);
  if (today.length + 1 > horse.maxLessonsDay || minutes + (+lesson.endsAt - +lesson.startsAt) / 60_000 > horse.maxMinutesDay) return 'HORSE_LIMIT';
  const { problems } = await findProblems(tx, horseSlot(lesson, horseId), await systemActor(tx, lesson));
  return problems.find((p) => p.code !== 'IN_PAST')?.code ?? null;
}

/** Konie możliwe na te zajęcia: najpierw znane jeźdźcowi i instruktorowi, potem najmniej obciążone. */
export async function suggestHorses(tx: Tx, lesson: Lesson, riderId: string) {
  const [rider, school, history] = await Promise.all([
    tx.rider.findUniqueOrThrow({ where: { id: riderId } }),
    tx.schoolHorse.findMany({ where: { organizationId: lesson.organizationId } }),
    tx.enrollment.findMany({ where: { riderId, status: 'PRESENT', horseId: { not: null } } }),
  ]);
  const result: { horseId: string; name: string; known: number; load: number }[] = [];
  for (const horse of school) {
    if (await horseProblem(tx, lesson, horse.horseId, rider.level)) continue;
    const load = await tx.enrollment.count({
      where: { horseId: horse.horseId, status: { in: ['ENROLLED', 'PRESENT'] }, lesson: { status: 'PLANNED', startsAt: { gte: new Date(+lesson.startsAt - 7 * 86_400_000), lte: lesson.startsAt } } },
    });
    const name = (await tx.horse.findUniqueOrThrow({ where: { id: horse.horseId } })).name;
    const known = history.filter((h) => h.horseId === horse.horseId).length + (horse.preferredInstructorId === lesson.instructorId ? 1 : 0);
    result.push({ horseId: horse.horseId, name, known, load });
  }
  return result.sort((a, b) => b.known - a.known || a.load - b.load);
}

/** Przypisanie konia zajmuje go w silniku rezerwacji (ta sama alokacja co przy każdej rezerwacji). */
export async function assignHorse(tx: Tx, lesson: Lesson, enrollment: Enrollment, horseId: string | null, level: number, confirmed: boolean) {
  await lockKeys(tx, allocationKeys({ resourceIds: [], horseIds: [horseId, enrollment.horseId].filter((x): x is string => Boolean(x)), participantIds: [] }));
  if (enrollment.horseId && enrollment.horseId !== horseId) await freeHorse(tx, lesson, enrollment.horseId);
  if (horseId && horseId !== enrollment.horseId) {
    const problem = await horseProblem(tx, lesson, horseId, level);
    if (problem) throw conflict(problem);
    await tx.allocation.create({ data: { bookingId: lesson.bookingId, key: `horse:${horseId}`, startsAt: lesson.startsAt, endsAt: lesson.endsAt } });
    await tx.booking.update({ where: { id: lesson.bookingId }, data: { horseIds: { push: horseId } } });
  }
  await tx.enrollment.update({ where: { id: enrollment.id }, data: { horseId, horseConfirmed: Boolean(horseId) && confirmed } });
}

export async function freeHorse(tx: Tx, lesson: Lesson, horseId: string) {
  await tx.allocation.deleteMany({ where: { bookingId: lesson.bookingId, key: `horse:${horseId}` } });
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: lesson.bookingId } });
  await tx.booking.update({ where: { id: booking.id }, data: { horseIds: booking.horseIds.filter((h) => h !== horseId) } });
}

/** Zapisany uczestnik: rezerwacja wejścia i propozycja konia do zatwierdzenia. */
export async function activate(tx: Tx, lesson: Lesson, type: LessonType, enrollmentId: string, passId?: string | null) {
  const enrollment = await tx.enrollment.update({ where: { id: enrollmentId }, data: { status: 'ENROLLED' } });
  await reserveEntry(tx, enrollment, lesson, passId);
  if (!type.needsHorse) return;
  const rider = await tx.rider.findUnique({ where: { id: enrollment.riderId } });
  if (!rider) throw notFound();
  const [best] = await suggestHorses(tx, lesson, rider.id);
  if (best) await assignHorse(tx, lesson, { ...enrollment, horseId: null }, best.horseId, rider.level, false);
}

export const lessonLock = (tx: Tx, lessonId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lesson:${lessonId}`}))`;

/** Karnety po terminie: wpis „wygaśnięcie” z niewykorzystanymi wejściami. */
export async function expirePasses() {
  const passes = await db.pass.findMany({ where: { validTo: { lt: addDays(localDate(), -1) }, ops: { none: { type: 'EXPIRE' } } }, take: 200 });
  for (const pass of passes) {
    await db.$transaction(async (tx) => {
      await passOp(tx, pass.id, 'EXPIRE', -(await passLeft(tx, pass.id)), `expire:${pass.id}`);
    });
  }
}
