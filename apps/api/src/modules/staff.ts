import {
  handoverSchema,
  leaveDecisionSchema,
  leaveSchema,
  shiftSchema,
  shiftTemplateSchema,
  staffSchema,
  workLogSchema,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { addDays, localDate, weekday } from '../lib/time';
import { materialize } from './tasks';

async function member(organizationId: string, userId: string) {
  const row = await db.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (row?.status !== 'ACTIVE' || row.role === 'CLIENT') throw notFound();
}

async function actor(userId: string, organizationId: string) {
  const my = await requireOrg(userId, organizationId);
  if (my.role === 'CLIENT') throw forbidden();
  return { manage: my.permissions.includes('staff.manage') };
}

export function staffRoutes(app: FastifyInstance) {
  /** Grafik i obraz braków: co nieobsadzone, kto nieobecny, co zaległe. */
  route(app, 'GET', '/v1/orgs/:id/staff', { query: z.object({ from: z.string().optional() }) }, async ({ user, params, query }) => {
    const organizationId = params.id!;
    const { manage } = await actor(user.id, organizationId);
    const today = localDate();
    const from = query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : today;
    const to = addDays(from, 13);
    await materialize(organizationId, today);
    const [members, profiles, shifts, templates, leaves, logs, handovers, tasks, done] = await Promise.all([
      db.membership.findMany({ where: { organizationId, status: 'ACTIVE', role: { not: 'CLIENT' } }, include: { user: true } }),
      db.staffProfile.findMany({ where: { organizationId } }),
      db.shift.findMany({ where: { organizationId, date: { gte: from, lte: to } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] }),
      db.shiftTemplate.findMany({ where: { organizationId, active: true } }),
      db.leave.findMany({ where: { organizationId, toDate: { gte: addDays(today, -7) } }, orderBy: { fromDate: 'asc' } }),
      db.workLog.findMany({ where: { organizationId, date: { gte: addDays(today, -30) }, ...(!manage && { userId: user.id }) }, orderBy: { date: 'desc' } }),
      db.handover.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 10 }),
      db.task.findMany({ where: { organizationId, status: 'OPEN', date: { gte: addDays(today, -7), lte: today } } }),
      db.taskExecution.groupBy({
        by: ['userId'],
        where: { task: { organizationId }, performedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
        _count: true,
      }),
    ]);
    const name = await userNames([...members.map((m) => m.userId), ...handovers.map((h) => h.authorId)]);
    const absent = (userId: string, date: string) =>
      leaves.some((l) => l.userId === userId && l.status === 'APPROVED' && l.fromDate <= date && l.toDate >= date);
    return {
      manage,
      me: user.id,
      people: members.map((m) => {
        const p = profiles.find((x) => x.userId === m.userId);
        const own = manage || m.userId === user.id;
        return {
          userId: m.userId,
          name: m.user.name,
          role: m.role,
          position: p?.position ?? null,
          competencies: p?.competencies ?? null,
          rateGrosze: own ? (p?.rateGrosze ?? null) : null,
          days: p?.days ?? [],
          note: manage ? (p?.note ?? null) : null,
          minutes30: logs.filter((l) => l.userId === m.userId).reduce((s, l) => s + l.minutes, 0),
          done30: done.find((d) => d.userId === m.userId)?._count ?? 0,
          absentToday: absent(m.userId, today),
        };
      }),
      shifts: shifts.map((s) => ({ ...s, name: name(s.userId), absent: absent(s.userId, s.date) })),
      templates: templates.map((t) => ({ ...t, userName: name(t.userId) })),
      // Powód nieobecności to sprawa pracownika i zarządzającego.
      leaves: leaves.map((l) => ({ ...l, name: name(l.userId), substituteName: l.substituteId ? name(l.substituteId) : null, reason: manage || l.userId === user.id ? l.reason : '' })),
      logs: logs.slice(0, 50).map((l) => ({ ...l, name: name(l.userId) })),
      handovers: handovers.map((h) => ({ id: h.id, note: h.note, author: name(h.authorId), at: h.createdAt.toISOString() })),
      unassigned: tasks.filter((t) => !t.assigneeId && t.date === today).length,
      overdue: tasks.filter((t) => t.dueAt < new Date()).length,
      /** Dni bez nikogo w grafiku. */
      uncovered: Array.from({ length: 7 }, (_, i) => addDays(today, i)).filter(
        (d) => !shifts.some((s) => s.date === d && !absent(s.userId, s.date)),
      ),
    };
  });

  route(app, 'PUT', '/v1/orgs/:id/staff-profile', { body: staffSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'staff.manage');
    await member(params.id!, body.userId);
    const { userId, rate, ...rest } = body;
    const data = { ...rest, rateGrosze: rate };
    await db.staffProfile.upsert({
      where: { organizationId_userId: { organizationId: params.id!, userId } },
      create: { ...data, userId, organizationId: params.id! },
      update: data,
    });
  });

  route(app, 'POST', '/v1/orgs/:id/shifts', { body: shiftSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'staff.manage');
    await member(params.id!, body.userId);
    if (body.endTime <= body.startTime) throw conflict('BAD_RANGE');
    await db.shift.createMany({ data: { ...body, organizationId: params.id! }, skipDuplicates: true });
    await notify([body.userId], { title: 'Nowa zmiana w grafiku', body: `${body.date} ${body.startTime}–${body.endTime}`, link: '/staff', key: `shift:${body.userId}:${body.date}:${body.startTime}` });
  });
  route(app, 'DELETE', '/v1/orgs/:id/shifts/:itemId', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'staff.manage');
    await db.shift.deleteMany({ where: { id: params.itemId, organizationId: params.id } });
  });

  route(app, 'POST', '/v1/orgs/:id/shift-templates', { body: shiftTemplateSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'staff.manage');
    await member(params.id!, body.userId);
    if (body.endTime <= body.startTime) throw conflict('BAD_RANGE');
    const { weeks, ...template } = body;
    await db.shiftTemplate.create({ data: { ...template, organizationId: params.id! } });
    const today = localDate();
    const data = Array.from({ length: weeks * 7 }, (_, i) => addDays(today, i))
      .filter((d) => template.days.includes(weekday(d)))
      .map((date) => ({ organizationId: params.id!, userId: template.userId, date, startTime: template.startTime, endTime: template.endTime, note: template.name }));
    await db.shift.createMany({ data, skipDuplicates: true });
  });
  route(app, 'DELETE', '/v1/orgs/:id/shift-templates/:itemId', {}, async ({ user, params }) => {
    await requireOrg(user.id, params.id!, 'staff.manage');
    const t = await db.shiftTemplate.findFirst({ where: { id: params.itemId, organizationId: params.id } });
    if (!t) throw notFound();
    await db.$transaction([
      db.shiftTemplate.update({ where: { id: t.id }, data: { active: false } }),
      db.shift.deleteMany({ where: { organizationId: t.organizationId, userId: t.userId, note: t.name, startTime: t.startTime, date: { gt: localDate() } } }),
    ]);
  });

  route(app, 'POST', '/v1/orgs/:id/leaves', { body: leaveSchema }, async ({ user, params, body }) => {
    const { manage } = await actor(user.id, params.id!);
    const userId = manage && body.userId ? body.userId : user.id;
    await member(params.id!, userId);
    if (body.toDate < body.fromDate) throw conflict('BAD_RANGE');
    const leave = await db.leave.create({
      data: { organizationId: params.id!, userId, fromDate: body.fromDate, toDate: body.toDate, reason: body.reason },
    });
    await notify(await membersWith(params.id!, 'staff.manage'), { title: 'Zgłoszona nieobecność', body: `${body.fromDate} – ${body.toDate}`, link: '/staff', key: `leave:${leave.id}` });
  });

  route(app, 'POST', '/v1/leaves/:id/decide', { body: leaveDecisionSchema }, async ({ user, params, body }) => {
    const leave = await db.leave.findUnique({ where: { id: params.id } });
    if (!leave) throw notFound();
    await requireOrg(user.id, leave.organizationId, 'staff.manage');
    if (body.substituteId) {
      await member(leave.organizationId, body.substituteId);
      if (body.substituteId === leave.userId) throw conflict('BAD_ASSIGNEE');
    }
    const { count } = await db.leave.updateMany({
      where: { id: leave.id, status: 'REQUESTED' },
      data: { status: body.accept ? 'APPROVED' : 'REJECTED', substituteId: body.substituteId },
    });
    if (!count) throw conflict('ALREADY_DONE');
    if (body.accept) {
      // Otwarte zadania z okresu nieobecności przechodzą na zastępcę (albo stają się nieobsadzone).
      await db.task.updateMany({
        where: { organizationId: leave.organizationId, assigneeId: leave.userId, status: 'OPEN', date: { gte: leave.fromDate, lte: leave.toDate } },
        data: { assigneeId: body.substituteId },
      });
    }
    await notify([leave.userId, body.substituteId], {
      title: body.accept ? 'Nieobecność zaakceptowana' : 'Nieobecność odrzucona',
      body: `${leave.fromDate} – ${leave.toDate}`,
      link: '/staff',
      key: `leave-decided:${leave.id}`,
    });
    await audit(user.id, 'LEAVE_DECIDED', { organizationId: leave.organizationId });
  });

  route(app, 'POST', '/v1/orgs/:id/worklogs', { body: workLogSchema }, async ({ user, params, body }) => {
    const { manage } = await actor(user.id, params.id!);
    const userId = manage && body.userId ? body.userId : user.id;
    await member(params.id!, userId);
    const minutes = Math.round((body.hours * 60) / 1000);
    if (minutes > 24 * 60 || body.date > localDate()) throw conflict('BAD_RANGE');
    const profile = await db.staffProfile.findUnique({ where: { organizationId_userId: { organizationId: params.id!, userId } } });
    await db.workLog.create({
      data: { organizationId: params.id!, userId, date: body.date, minutes, note: body.note, rateGrosze: profile?.rateGrosze },
    });
  });

  route(app, 'POST', '/v1/orgs/:id/handovers', { body: handoverSchema }, async ({ user, params, body }) => {
    await actor(user.id, params.id!);
    await db.handover.create({ data: { organizationId: params.id!, authorId: user.id, note: body.note } });
  });
}
