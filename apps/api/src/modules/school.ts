import {
  assignHorseSchema,
  lessonAttendanceSchema,
  enrollSchema,
  lessonChangeSchema,
  lessonNoteSchema,
  lessonRequestSchema,
  lessonSchema,
  lessonTypeSchema,
  passActionSchema,
  passTypeSchema,
  riderGroupSchema,
  riderSchema,
  schoolHorseSchema,
  schoolSettingsSchema,
  sellPassSchema,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { addCharge } from '../lib/billing';
import { allocationKeys, findProblems, lockKeys, type SlotInput } from '../lib/booking';
import { crud } from '../lib/crud';
import { conflict, forbidden, HttpError, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { activate, assignHorse, freeHorse, horseProblem, lessonLock, passLeft, reserveEntry, settleEntry, suggestHorses } from '../lib/school';
import { addDays, localDate, toLocal, toUtc, weekday } from '../lib/time';
import { insertBooking, release } from './bookings';

async function context(userId: string, organizationId: string) {
  const my = await requireOrg(userId, organizationId);
  return { manage: my.permissions.includes('school.manage'), staff: my.role !== 'CLIENT', trainer: my.role === 'TRAINER' };
}

async function member(organizationId: string, userId: string, staff = false) {
  const row = await db.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (row?.status !== 'ACTIVE' || (staff && row.role === 'CLIENT')) throw notFound();
}

async function loadLesson(userId: string, lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  if (!lesson) throw notFound();
  const my = await context(userId, lesson.organizationId);
  const type = await db.lessonType.findUniqueOrThrow({ where: { id: lesson.lessonTypeId } });
  return { lesson, type, ...my, teach: my.manage || lesson.instructorId === userId };
}

async function loadEnrollment(userId: string, id: string) {
  const enrollment = await db.enrollment.findUnique({ where: { id } });
  if (!enrollment) throw notFound();
  const context_ = await loadLesson(userId, enrollment.lessonId);
  const rider = await db.rider.findUniqueOrThrow({ where: { id: enrollment.riderId } });
  const guardian = rider.guardianId === userId;
  if (!guardian && !context_.teach) throw notFound();
  return { enrollment, rider, guardian, ...context_ };
}

/** Pierwszy z listy rezerwowej wchodzi na zwolnione miejsce. */
async function promote(lessonId: string) {
  const lesson = await db.lesson.findUniqueOrThrow({ where: { id: lessonId } });
  if (lesson.status !== 'PLANNED' || lesson.startsAt <= new Date()) return;
  const type = await db.lessonType.findUniqueOrThrow({ where: { id: lesson.lessonTypeId } });
  const promoted = await db.$transaction(async (tx) => {
    await lessonLock(tx, lessonId);
    const taken = await tx.enrollment.count({ where: { lessonId, status: { in: ['ENROLLED', 'PENDING'] } } });
    if (taken >= lesson.capacity) return null;
    const next = await tx.enrollment.findFirst({ where: { lessonId, status: 'WAITLIST' }, orderBy: { createdAt: 'asc' } });
    if (!next) return null;
    await activate(tx, lesson, type, next.id);
    return next;
  });
  if (promoted) {
    const rider = await db.rider.findUniqueOrThrow({ where: { id: promoted.riderId } });
    await notify([rider.guardianId], { title: 'Zwolniło się miejsce', body: `${rider.name}: ${type.name}, ${toLocal(lesson.startsAt)}`, link: '/school', key: `promoted:${promoted.id}` });
  }
}

async function cancelLesson(lessonId: string, userId: string) {
  const lesson = await db.lesson.findUniqueOrThrow({ where: { id: lessonId } });
  const type = await db.lessonType.findUniqueOrThrow({ where: { id: lesson.lessonTypeId } });
  const riders = await db.$transaction(async (tx) => {
    await lessonLock(tx, lessonId);
    const open = await tx.enrollment.findMany({ where: { lessonId, status: { in: ['ENROLLED', 'PENDING', 'WAITLIST'] } } });
    for (const e of open) {
      if (e.status !== 'WAITLIST') await settleEntry(tx, e, lesson, type, false, 'Zajęcia odwołane');
      await tx.enrollment.update({ where: { id: e.id }, data: { status: 'CANCELLED' } });
    }
    await tx.lesson.update({ where: { id: lessonId }, data: { status: 'CANCELLED' } });
    return tx.rider.findMany({ where: { id: { in: open.map((e) => e.riderId) } } });
  });
  await release(lesson.bookingId, 'CANCELLED', userId, 'Zajęcia odwołane');
  await notify(riders.map((r) => r.guardianId), { title: 'Zajęcia odwołane', body: `${type.name}, ${toLocal(lesson.startsAt)}`, link: '/school', key: `lesson-cancel:${lessonId}` });
}

export function schoolRoutes(app: FastifyInstance) {
  const orderBy = { name: 'asc' } as const;
  crud(app, {
    path: 'lesson-types', model: db.lessonType, schema: lessonTypeSchema, write: 'school.manage', read: [], orderBy,
    data: async ({ price, ...body }, organizationId) => {
      if (body.resourceId && !(await db.resource.count({ where: { id: body.resourceId, organizationId } }))) throw notFound();
      return { ...body, priceGrosze: price };
    },
  });
  crud(app, {
    path: 'pass-types', model: db.passType, schema: passTypeSchema, write: 'school.manage', read: [], orderBy,
    data: ({ price, ...body }) => ({ ...body, priceGrosze: price }),
  });
  crud(app, {
    path: 'school-horses', model: db.schoolHorse, schema: schoolHorseSchema, write: 'school.manage', remove: true,
    data: async (body, organizationId) => {
      // Koń musi być dostępny dla ośrodka (w pensjonacie albo z jego uprawnieniem).
      const known =
        (await db.stay.count({ where: { organizationId, horseId: body.horseId, status: 'ACTIVE' } })) +
        (await db.sharingGrant.count({ where: { organizationId, horseId: body.horseId, revokedAt: null } }));
      if (!known) throw conflict('HORSE_NOT_BOARDED');
      return body;
    },
  });
  crud(app, {
    path: 'rider-groups', model: db.riderGroup, schema: riderGroupSchema, write: 'school.manage', remove: true,
    data: async (body, organizationId) => {
      await member(organizationId, body.instructorId, true);
      if (!(await db.lessonType.count({ where: { id: body.lessonTypeId, organizationId } }))) throw notFound();
      if ((await db.rider.count({ where: { id: { in: body.riderIds }, organizationId } })) !== new Set(body.riderIds).size) throw notFound();
      return body;
    },
  });

  route(app, 'PUT', '/v1/orgs/:id/school-settings', { body: schoolSettingsSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'school.manage');
    await db.schoolSettings.upsert({ where: { organizationId: params.id! }, create: { organizationId: params.id!, ...body }, update: body });
  });

  // ---- jeźdźcy: klient widzi i prowadzi tylko siebie i podopiecznych

  route(app, 'POST', '/v1/orgs/:id/riders', { body: riderSchema }, async ({ user, params, body }) => {
    const { manage } = await context(user.id, params.id!);
    const guardianId = manage && body.guardianId ? body.guardianId : user.id;
    await member(params.id!, guardianId);
    const rider = await db.rider.create({ data: { ...body, guardianId, organizationId: params.id!, level: manage ? body.level : 1 } });
    return { id: rider.id };
  });
  route(app, 'PUT', '/v1/riders/:id', { body: riderSchema }, async ({ user, params, body }) => {
    const rider = await db.rider.findUnique({ where: { id: params.id } });
    if (!rider) throw notFound();
    const { manage } = await context(user.id, rider.organizationId);
    if (!manage && rider.guardianId !== user.id) throw notFound();
    const { guardianId: _, level, ...data } = body;
    await db.rider.update({ where: { id: rider.id }, data: { ...data, ...(manage && { level }) } });
  });

  // ---- wszystko, co ekran szkółki potrzebuje, przycięte do roli

  route(app, 'GET', '/v1/orgs/:id/school', {}, async ({ user, params }) => {
    const organizationId = params.id!;
    const my = await context(user.id, organizationId);
    const riders = await db.rider.findMany({
      where: { organizationId, ...(!my.manage && !my.trainer && { guardianId: user.id }) },
      orderBy: { name: 'asc' },
    });
    const own = new Set(riders.filter((r) => r.guardianId === user.id).map((r) => r.id));
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [types, passTypes, lessons, passes, settings, members, school, groups, resources, requests] = await Promise.all([
      db.lessonType.findMany({ where: { organizationId }, orderBy }),
      db.passType.findMany({ where: { organizationId }, orderBy }),
      db.lesson.findMany({ where: { organizationId, status: 'PLANNED', startsAt: { gte: since } }, include: { enrollments: true }, orderBy: { startsAt: 'asc' }, take: 300 }),
      db.pass.findMany({ where: { organizationId, riderId: { in: riders.map((r) => r.id) } }, include: { ops: { orderBy: { createdAt: 'asc' } } }, orderBy: { validTo: 'desc' } }),
      db.schoolSettings.findUnique({ where: { organizationId } }),
      db.membership.findMany({ where: { organizationId, status: 'ACTIVE' }, include: { user: true } }),
      db.schoolHorse.findMany({ where: { organizationId } }),
      db.riderGroup.findMany({ where: { organizationId }, orderBy }),
      db.resource.findMany({ where: { organizationId, active: true }, orderBy }),
      my.manage ? db.lessonRequest.findMany({ where: { organizationId, handled: false }, orderBy: { createdAt: 'desc' } }) : [],
    ]);
    const horses = await db.horse.findMany({ where: { id: { in: [...school.map((s) => s.horseId), ...lessons.flatMap((l) => l.enrollments.flatMap((e) => (e.horseId ? [e.horseId] : [])))] } } });
    const horseName = (id: string | null) => horses.find((h) => h.id === id)?.name ?? null;
    const name = await userNames(lessons.map((l) => l.instructorId));
    const allRiders = await db.rider.findMany({ where: { organizationId } });
    const riderName = (id: string) => allRiders.find((r) => r.id === id)?.name ?? '';

    return {
      manage: my.manage,
      staff: my.staff,
      me: user.id,
      settings: { publicBooking: settings?.publicBooking ?? false, autoApprove: settings?.autoApprove ?? true },
      types,
      passTypes,
      resources: resources.map((r) => ({ id: r.id, name: r.name, kind: r.kind })),
      instructors: members.filter((m) => m.role !== 'CLIENT').map((m) => ({ id: m.userId, name: m.user.name })),
      clients: my.manage ? members.filter((m) => m.role === 'CLIENT').map((m) => ({ id: m.userId, name: m.user.name })) : [],
      groups: my.staff ? groups : [],
      horses: my.staff
        ? school.map((s) => {
            const worked = lessons.flatMap((l) => l.enrollments.filter((e) => e.horseId === s.horseId && (e.status === 'PRESENT' || e.status === 'ENROLLED')).map(() => l));
            const minutes = (rows: typeof worked) => rows.reduce((sum, l) => sum + (+l.endsAt - +l.startsAt) / 60_000, 0);
            return { ...s, name: horseName(s.horseId) ?? '', doneMinutes: minutes(worked.filter((l) => l.endsAt <= new Date())), plannedMinutes: minutes(worked.filter((l) => l.startsAt > new Date())) };
          })
        : [],
      requests,
      riders: riders.map((r) => ({ ...r, own: r.guardianId === user.id })),
      lessons: lessons.map((l) => {
        const teach = my.manage || l.instructorId === user.id;
        const type = types.find((x) => x.id === l.lessonTypeId)!;
        return {
          id: l.id,
          typeId: l.lessonTypeId,
          title: type.name,
          level: type.level,
          startsAt: l.startsAt.toISOString(),
          endsAt: l.endsAt.toISOString(),
          instructorId: l.instructorId,
          instructor: name(l.instructorId),
          capacity: l.capacity,
          taken: l.enrollments.filter((e) => ['ENROLLED', 'PENDING', 'PRESENT', 'ABSENT'].includes(e.status)).length,
          teach,
          // Klient widzi wyłącznie swoje zapisy – nie listę innych uczestników.
          enrollments: l.enrollments
            .filter((e) => teach || own.has(e.riderId))
            .filter((e) => e.status !== 'CANCELLED')
            .map((e) => ({
              id: e.id, riderId: e.riderId, rider: riderName(e.riderId), status: e.status, horseId: e.horseId, horse: horseName(e.horseId),
              horseConfirmed: e.horseConfirmed, passId: e.passId, topic: e.topic, exercises: e.exercises, skills: e.skills, remarks: e.remarks, nextGoal: e.nextGoal,
              emergencyContact: teach ? (allRiders.find((r) => r.id === e.riderId)?.emergencyContact ?? null) : null,
            })),
        };
      }),
      passes: await Promise.all(
        passes.map(async (p) => ({
          id: p.id, riderId: p.riderId, rider: riderName(p.riderId), name: p.name, validTo: p.validTo, transferable: p.transferable,
          left: p.ops.reduce((s, o) => s + o.entries, 0),
          reserved: p.ops.filter((o) => o.type === 'RESERVE').length - p.ops.filter((o) => o.type === 'USE' || o.type === 'RELEASE').length,
          used: p.ops.filter((o) => o.type === 'USE').length,
          history: p.ops.map((o) => ({ id: o.id, type: o.type, entries: o.entries, note: o.note, at: o.createdAt.toISOString() })),
        })),
      ),
    };
  });

  // ---- zajęcia

  route(app, 'POST', '/v1/orgs/:id/lessons', { body: lessonSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    const my = await context(user.id, organizationId);
    if (!my.manage && !(my.trainer && body.instructorId === user.id)) throw forbidden();
    await member(organizationId, body.instructorId, true);
    const type = await db.lessonType.findFirst({ where: { id: body.lessonTypeId, organizationId, active: true } });
    if (!type) throw notFound();
    const resourceId = body.resourceId ?? type.resourceId;
    const group = body.groupId ? await db.riderGroup.findFirst({ where: { id: body.groupId, organizationId } }) : null;
    const [date, time] = body.start.split(/[ T]/) as [string, string];
    const actor = { userId: user.id, role: 'MANAGER', manage: true, staff: true };

    const created = await db.$transaction(async (tx) => {
      const lessons = [];
      for (let week = 0; week < body.repeatWeeks; week++) {
        const startsAt = toUtc(`${addDays(date, week * 7)} ${time}`);
        const slot: SlotInput = {
          organizationId,
          resourceIds: resourceId ? [resourceId] : [],
          horseIds: [],
          participantIds: [body.instructorId],
          startsAt,
          endsAt: new Date(+startsAt + type.minutes * 60_000),
          exclusive: false,
        };
        await lockKeys(tx, allocationKeys(slot));
        const booking = await insertBooking(tx, slot, actor, { title: type.name, type: type.capacity > 1 ? 'GROUP_TRAINING' : 'TRAINING', openForJoin: false, note: null, seriesId: null, requestKey: null });
        lessons.push(
          await tx.lesson.create({
            data: { organizationId, lessonTypeId: type.id, bookingId: booking.id, instructorId: body.instructorId, groupId: group?.id, capacity: type.capacity, startsAt, endsAt: slot.endsAt },
          }),
        );
      }
      for (const lesson of lessons) {
        for (const riderId of (group?.riderIds ?? []).slice(0, type.capacity)) {
          const row = await tx.enrollment.create({ data: { lessonId: lesson.id, riderId, status: 'ENROLLED' } });
          await activate(tx, lesson, type, row.id);
        }
      }
      return lessons;
    }, { timeout: 30_000 });
    return { id: created[0]!.id, count: created.length };
  });

  route(app, 'PUT', '/v1/lessons/:id', { body: lessonChangeSchema }, async ({ user, params, body }) => {
    const { lesson, type, manage, teach } = await loadLesson(user.id, params.id!);
    if (!teach) throw forbidden();
    if (body.instructorId && body.instructorId !== lesson.instructorId) {
      if (!manage) throw forbidden();
      await member(lesson.organizationId, body.instructorId, true);
    }
    const instructorId = body.instructorId ?? lesson.instructorId;
    const startsAt = body.start ? toUtc(body.start) : lesson.startsAt;
    const endsAt = new Date(+startsAt + (+lesson.endsAt - +lesson.startsAt));
    await db.$transaction(async (tx) => {
      const allocations = await tx.allocation.findMany({ where: { bookingId: lesson.bookingId } });
      const ids = (prefix: string) => allocations.filter((a) => a.key.startsWith(prefix)).map((a) => a.key.slice(prefix.length));
      const slot: SlotInput = { organizationId: lesson.organizationId, resourceIds: ids('resource:'), horseIds: ids('horse:'), participantIds: [instructorId], startsAt, endsAt, exclusive: false, ignoreBookingId: lesson.bookingId };
      await lockKeys(tx, allocationKeys(slot));
      const { problems } = await findProblems(tx, slot, { userId: user.id, role: 'MANAGER', manage: true, staff: true });
      const problem = problems.find((p) => p.code !== 'IN_PAST' || body.start);
      if (problem) throw new HttpError(409, problem.code);
      await tx.allocation.deleteMany({ where: { bookingId: lesson.bookingId } });
      await tx.allocation.createMany({ data: allocationKeys(slot).map((key) => ({ bookingId: lesson.bookingId, key, startsAt, endsAt })) });
      await tx.booking.update({ where: { id: lesson.bookingId }, data: { startsAt, endsAt } });
      await tx.lesson.update({ where: { id: lesson.id }, data: { instructorId, startsAt, endsAt } });
    });
    const enrolled = await db.enrollment.findMany({ where: { lessonId: lesson.id, status: { in: ['ENROLLED', 'PENDING'] } } });
    const riders = await db.rider.findMany({ where: { id: { in: enrolled.map((e) => e.riderId) } } });
    await notify(riders.map((r) => r.guardianId), { title: 'Zmiana w zajęciach', body: `${type.name}: ${toLocal(startsAt)}`, link: '/school', key: `lesson-change:${lesson.id}:${+startsAt}:${instructorId}` });
  });

  route(app, 'POST', '/v1/lessons/:id/cancel', {}, async ({ user, params }) => {
    const { lesson, teach } = await loadLesson(user.id, params.id!);
    if (!teach) throw forbidden();
    if (lesson.status !== 'PLANNED') throw conflict('ALREADY_DONE');
    await cancelLesson(lesson.id, user.id);
  });

  route(app, 'POST', '/v1/lessons/:id/enroll', { body: enrollSchema }, async ({ user, params, body }) => {
    const { lesson, type, manage, teach } = await loadLesson(user.id, params.id!);
    const rider = await db.rider.findFirst({ where: { id: body.riderId, organizationId: lesson.organizationId } });
    if (!rider || (!teach && rider.guardianId !== user.id)) throw notFound();
    if (lesson.status !== 'PLANNED' || lesson.startsAt <= new Date()) throw conflict('IN_PAST');
    if (!manage && !teach && rider.level < type.level) throw conflict('LEVEL_TOO_LOW');
    const settings = await db.schoolSettings.findUnique({ where: { organizationId: lesson.organizationId } });
    const status = await db.$transaction(async (tx) => {
      await lessonLock(tx, lesson.id);
      const existing = await tx.enrollment.findUnique({ where: { lessonId_riderId: { lessonId: lesson.id, riderId: rider.id } } });
      if (existing && !['CANCELLED', 'LATE_CANCEL'].includes(existing.status)) return existing.status;
      const taken = await tx.enrollment.count({ where: { lessonId: lesson.id, status: { in: ['ENROLLED', 'PENDING'] } } });
      const next = taken >= lesson.capacity ? 'WAITLIST' : !teach && settings && !settings.autoApprove ? 'PENDING' : 'ENROLLED';
      const data = { status: next, createdAt: new Date(), horseId: null, passId: null };
      const row = existing
        ? await tx.enrollment.update({ where: { id: existing.id }, data })
        : await tx.enrollment.create({ data: { ...data, lessonId: lesson.id, riderId: rider.id } });
      if (next === 'ENROLLED') await activate(tx, lesson, type, row.id, body.passId);
      return next;
    });
    if (status === 'PENDING') {
      await notify(await membersWith(lesson.organizationId, 'school.manage'), { title: 'Zapis do zatwierdzenia', body: `${rider.name}: ${type.name}`, link: '/school', key: `enroll:${lesson.id}:${rider.id}` });
    }
    return { status };
  });

  route(app, 'POST', '/v1/enrollments/:id/approve', {}, async ({ user, params }) => {
    const { enrollment, lesson, type, teach } = await loadEnrollment(user.id, params.id!);
    if (!teach) throw forbidden();
    await db.$transaction(async (tx) => {
      await lessonLock(tx, lesson.id);
      const current = await tx.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
      if (current.status !== 'PENDING') throw conflict('ALREADY_DONE');
      await activate(tx, lesson, type, enrollment.id);
    });
  });

  route(app, 'POST', '/v1/enrollments/:id/cancel', {}, async ({ user, params }) => {
    const { enrollment, lesson, type, teach } = await loadEnrollment(user.id, params.id!);
    const late = !teach && +lesson.startsAt - Date.now() < type.cancelHours * 3600_000;
    await db.$transaction(async (tx) => {
      await lessonLock(tx, lesson.id);
      const current = await tx.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
      if (!['ENROLLED', 'PENDING', 'WAITLIST'].includes(current.status)) throw conflict('ALREADY_DONE');
      if (current.status === 'ENROLLED') await settleEntry(tx, current, lesson, type, late && type.lateUsesEntry, late ? 'Późne anulowanie' : 'Anulowanie');
      if (current.horseId) await freeHorse(tx, lesson, current.horseId);
      await tx.enrollment.update({ where: { id: current.id }, data: { status: late && current.status === 'ENROLLED' ? 'LATE_CANCEL' : 'CANCELLED', horseId: null } });
    });
    await promote(lesson.id);
    return { late };
  });

  route(app, 'GET', '/v1/enrollments/:id/horses', {}, async ({ user, params }) => {
    const { enrollment, lesson, teach } = await loadEnrollment(user.id, params.id!);
    if (!teach) throw forbidden();
    return suggestHorses(db, lesson, enrollment.riderId);
  });
  // Ostateczne dopasowanie zatwierdza instruktor.
  route(app, 'PUT', '/v1/enrollments/:id/horse', { body: assignHorseSchema }, async ({ user, params, body }) => {
    const { enrollment, rider, lesson, teach } = await loadEnrollment(user.id, params.id!);
    if (!teach) throw forbidden();
    await db.$transaction(async (tx) => {
      await lessonLock(tx, lesson.id);
      const current = await tx.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
      if (!['ENROLLED', 'PENDING'].includes(current.status)) throw conflict('ALREADY_DONE');
      if (body.horseId && body.horseId === current.horseId) {
        const problem = await horseProblem(tx, lesson, body.horseId, rider.level);
        // Własne przypisanie liczy się jako „zajęty” – to nie jest przeszkoda.
        if (problem && problem !== 'HORSE_BUSY') throw conflict(problem);
      }
      await assignHorse(tx, lesson, current, body.horseId, rider.level, true);
    });
  });

  route(app, 'POST', '/v1/enrollments/:id/attendance', { body: lessonAttendanceSchema }, async ({ user, params, body }) => {
    const { enrollment, rider, lesson, type, teach } = await loadEnrollment(user.id, params.id!);
    if (!teach) throw forbidden();
    // Obecność można potwierdzić od godziny przed startem.
    if (+lesson.startsAt - Date.now() > 3600_000) throw conflict('NOT_STARTED');
    const status = body.present ? 'PRESENT' : 'ABSENT';
    await db.$transaction(async (tx) => {
      await lessonLock(tx, lesson.id);
      const current = await tx.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
      if (current.status === status) return;
      if (current.status !== 'ENROLLED') throw conflict('ALREADY_DONE');
      await settleEntry(tx, current, lesson, type, body.present || type.noShowUsesEntry, body.present ? 'Obecność' : 'Nieobecność');
      await tx.enrollment.update({ where: { id: current.id }, data: { status, horseConfirmed: Boolean(current.horseId) } });
      if (body.present && current.horseId) {
        await tx.horseEvent.createMany({
          data: [{ horseId: current.horseId, organizationId: lesson.organizationId, authorId: user.id, category: 'TRAINING', title: type.name, occurredAt: lesson.startsAt, sourceKey: `lesson:${current.id}` }],
          skipDuplicates: true,
        });
      }
    });
  });

  route(app, 'PUT', '/v1/enrollments/:id/note', { body: lessonNoteSchema }, async ({ user, params, body }) => {
    const { enrollment, rider, teach } = await loadEnrollment(user.id, params.id!);
    if (!teach) throw forbidden();
    await db.enrollment.update({ where: { id: enrollment.id }, data: body });
    await notify([rider.guardianId], { title: 'Notatka po treningu', body: rider.name, link: '/school', key: `note:${enrollment.id}` });
  });

  // ---- karnety

  route(app, 'POST', '/v1/orgs/:id/passes', { body: sellPassSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    await requireOrg(user.id, organizationId, 'school.manage');
    const type = await db.passType.findFirst({ where: { id: body.passTypeId, organizationId } });
    const rider = await db.rider.findFirst({ where: { id: body.riderId, organizationId } });
    if (!type || !rider) throw notFound();
    const validFrom = body.validFrom ?? localDate();
    const price = body.price ?? type.priceGrosze;
    const pass = await db.$transaction(async (tx) => {
      const row = await tx.pass.create({
        data: { organizationId, passTypeId: type.id, riderId: rider.id, name: type.name, lessonTypeIds: type.lessonTypeIds, transferable: type.transferable, priceGrosze: price, validFrom, validTo: addDays(validFrom, type.validDays), ops: { create: { type: 'PURCHASE', entries: type.entries } } },
      });
      await addCharge(tx, { organizationId, clientId: rider.guardianId, horseId: null, category: 'TRAINING', description: `Karnet ${type.name} – ${rider.name}`, amountGrosze: price, sourceKey: `pass:${row.id}`, date: localDate() });
      return row;
    });
    await notify([rider.guardianId], { title: 'Nowy karnet', body: `${type.name}: ${type.entries} wejść`, link: '/school', key: `pass:${pass.id}` });
    return { id: pass.id };
  });

  route(app, 'POST', '/v1/passes/:id', { body: passActionSchema }, async ({ user, params, body }) => {
    const pass = await db.pass.findUnique({ where: { id: params.id } });
    if (!pass) throw notFound();
    await requireOrg(user.id, pass.organizationId, 'school.manage');
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pass:${pass.id}`}))`;
      let entries = 0;
      if (body.action === 'ADJUST') {
        entries = body.entries ?? 0;
        if (!entries || (await passLeft(tx, pass.id)) + entries < 0) throw conflict('NO_ENTRIES');
      } else if (body.action === 'TRANSFER') {
        const rider = body.riderId && (await tx.rider.findFirst({ where: { id: body.riderId, organizationId: pass.organizationId } }));
        if (!rider) throw notFound();
        if (!pass.transferable) throw conflict('NOT_TRANSFERABLE');
        await tx.pass.update({ where: { id: pass.id }, data: { riderId: rider.id } });
      } else {
        // Przedłużenie i zamrożenie przesuwają termin o podaną liczbę dni.
        if (!body.days) throw conflict('BAD_RANGE');
        await tx.pass.update({ where: { id: pass.id }, data: { validTo: addDays(pass.validTo, body.days) } });
      }
      await tx.passOp.create({
        data: { passId: pass.id, type: body.action === 'FREEZE' || body.action === 'EXTEND' ? 'EXTEND' : body.action, entries, note: [body.action === 'FREEZE' ? 'Zamrożenie' : null, body.days ? `${body.days} dni` : null, body.note].filter(Boolean).join(', ') || null },
      });
    });
    await audit(user.id, 'PASS_CHANGED', { organizationId: pass.organizationId, detail: `${pass.name}: ${body.action}` });
  });

  // ---- analityka z rzeczywistej historii

  route(app, 'GET', '/v1/orgs/:id/school-report', { query: z.object({ period: z.string().optional() }) }, async ({ user, params, query }) => {
    const organizationId = params.id!;
    await requireOrg(user.id, organizationId, 'school.manage');
    const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.period ?? '') ? query.period! : localDate().slice(0, 7);
    const from = toUtc(`${period}-01 00:00`);
    const to = toUtc(`${addDays(`${period}-28`, 7).slice(0, 7)}-01 00:00`);
    const [types, lessons, charges, work] = await Promise.all([
      db.lessonType.findMany({ where: { organizationId } }),
      db.lesson.findMany({ where: { organizationId, status: 'PLANNED', startsAt: { gte: from, lt: to } }, include: { enrollments: true } }),
      db.charge.findMany({ where: { organizationId, period, status: 'OPEN', category: 'TRAINING' } }),
      db.staffProfile.findMany({ where: { organizationId } }),
    ]);
    const all = lessons.flatMap((l) => l.enrollments.map((e) => ({ ...e, lesson: l })));
    const attended = all.filter((e) => e.status === 'PRESENT');
    const [passes, horses] = await Promise.all([
      db.pass.findMany({ where: { organizationId }, include: { ops: true } }),
      db.horse.findMany({ where: { id: { in: all.flatMap((e) => (e.horseId ? [e.horseId] : [])) } } }),
    ]);
    const name = await userNames(lessons.map((l) => l.instructorId));
    const hours = (l: { startsAt: Date; endsAt: Date }) => (+l.endsAt - +l.startsAt) / 3600_000;
    const group = <T>(rows: T[], key: (r: T) => string, value: (r: T) => number) =>
      [...rows.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + value(r)), new Map<string, number>())]
        .map(([name, value]) => ({ name, value: Math.round(value * 10) / 10 }))
        .sort((a, b) => b.value - a.value);
    // Przychód typu: opłaty za zajęcia + wykorzystane wejścia karnetów po cenie jednostkowej.
    const byType = types.map((type) => {
      const mine = lessons.filter((l) => l.lessonTypeId === type.id);
      const enrollments = mine.flatMap((l) => l.enrollments);
      const direct = enrollments.reduce((s, e) => s + (charges.find((c) => c.sourceKey === `lesson:${e.id}`)?.amountGrosze ?? 0), 0);
      const fromPass = enrollments.reduce((s, e) => {
        const pass = passes.find((p) => p.id === e.passId);
        const used = pass?.ops.some((o) => o.type === 'USE' && o.sourceKey?.startsWith(`close:${e.id}:`));
        const entries = pass?.ops.find((o) => o.type === 'PURCHASE')?.entries ?? 0;
        return s + (pass && used && entries ? Math.round(pass.priceGrosze / entries) : 0);
      }, 0);
      const labour = mine.reduce((s, l) => s + Math.round((work.find((w) => w.userId === l.instructorId)?.rateGrosze ?? 0) * hours(l)), 0);
      const places = mine.reduce((s, l) => s + l.capacity, 0);
      const taken = enrollments.filter((e) => ['PRESENT', 'ENROLLED', 'ABSENT'].includes(e.status)).length;
      return { name: type.name, lessons: mine.length, occupancy: places ? Math.round((taken / places) * 100) : 0, revenue: direct + fromPass, labour };
    });
    const ops = passes.flatMap((p) => p.ops);
    return {
      period,
      activeRiders: new Set(attended.map((e) => e.riderId)).size,
      absences: all.filter((e) => e.status === 'ABSENT').length,
      cancellations: all.filter((e) => e.status === 'CANCELLED' || e.status === 'LATE_CANCEL').length,
      passSales: charges.filter((c) => c.sourceKey.startsWith('pass:')).reduce((s, c) => s + c.amountGrosze, 0),
      entriesSold: ops.filter((o) => o.type === 'PURCHASE').reduce((s, o) => s + o.entries, 0),
      entriesUsed: ops.filter((o) => o.type === 'USE').length,
      types: byType.filter((t) => t.lessons),
      instructors: group(lessons, (l) => name(l.instructorId), hours),
      horses: group(attended.filter((e) => e.horseId), (e) => horses.find((h) => h.id === e.horseId)?.name ?? '', (e) => hours(e.lesson)),
      weekdays: group(lessons, (l) => String(weekday(localDate(l.startsAt))), hours),
    };
  });

  route(app, 'POST', '/v1/lesson-requests/:id/handled', {}, async ({ user, params }) => {
    const row = await db.lessonRequest.findUnique({ where: { id: params.id } });
    if (!row) throw notFound();
    await requireOrg(user.id, row.organizationId, 'school.manage');
    await db.lessonRequest.update({ where: { id: row.id }, data: { handled: true } });
  });

  // ---- publiczny formularz ośrodka (bez konta; tylko gdy ośrodek go włączy)

  const hits = new Map<string, number[]>();
  const limit = (key: string, max: number) => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 3600_000);
    if (recent.length >= max) throw new HttpError(429, 'TOO_MANY');
    hits.set(key, [...recent, now]);
  };
  async function publicSchool(code: string) {
    const org = await db.organization.findFirst({ where: { joinCode: code.toUpperCase() } });
    const settings = org && (await db.schoolSettings.findUnique({ where: { organizationId: org.id } }));
    if (!org || !settings?.publicBooking) throw notFound();
    return org;
  }
  app.get<{ Params: { code: string } }>('/v1/public/schools/:code', async (request) => {
    const org = await publicSchool(request.params.code);
    const [types, lessons] = await Promise.all([
      db.lessonType.findMany({ where: { organizationId: org.id, active: true } }),
      db.lesson.findMany({ where: { organizationId: org.id, status: 'PLANNED', startsAt: { gt: new Date(), lt: new Date(Date.now() + 30 * 86_400_000) } }, include: { enrollments: true }, orderBy: { startsAt: 'asc' } }),
    ]);
    return {
      name: org.name,
      types: types.map((t) => ({ name: t.name, minutes: t.minutes, priceGrosze: t.priceGrosze })),
      // Bez nazwisk instruktorów i uczestników.
      lessons: lessons
        .map((l) => ({ id: l.id, title: types.find((t) => t.id === l.lessonTypeId)?.name ?? '', startsAt: l.startsAt.toISOString(), free: l.capacity - l.enrollments.filter((e) => ['ENROLLED', 'PENDING'].includes(e.status)).length }))
        .filter((l) => l.free > 0),
    };
  });
  app.post<{ Params: { code: string } }>('/v1/public/schools/:code', async (request) => {
    limit(request.ip, 10);
    const org = await publicSchool(request.params.code);
    const parsed = lessonRequestSchema.safeParse(request.body);
    if (!parsed.success) throw new HttpError(400, 'VALIDATION');
    const lessonId = parsed.data.lessonId && (await db.lesson.count({ where: { id: parsed.data.lessonId, organizationId: org.id } })) ? parsed.data.lessonId : null;
    const row = await db.lessonRequest.create({ data: { ...parsed.data, lessonId, organizationId: org.id } });
    await notify(await membersWith(org.id, 'school.manage'), { title: 'Zgłoszenie z formularza', body: parsed.data.name, link: '/school', key: `request:${row.id}` });
    return { ok: true };
  });
}
