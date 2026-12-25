import {
  assignTaskSchema,
  executeTaskSchema,
  problemSchema,
  taskSchema,
  type TaskInfo,
  type TemplateInfo,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { saveFile } from '../lib/storage';
import { addDays, localDate, toUtc, weekday } from '../lib/time';
import { readUpload } from '../lib/upload';
import { chargeForTask } from '../lib/billing';
import { assertProduct, consumeForTask } from '../lib/stock';

const HORIZON_DAYS = 14;

type NewTask = Parameters<typeof db.task.createMany>[0] extends { data: infer D } | undefined
  ? D extends (infer T)[]
    ? T
    : D
  : never;

const occurs = (date: string, days: number[], start?: string | null, end?: string | null) =>
  days.includes(weekday(date)) && (!start || date >= start) && (!end || date <= end);

/**
 * Tworzy zadania dnia z zatwierdzonych planów i serii. Unikalny `key` sprawia, że
 * wielokrotne (także równoległe) wywołanie nie duplikuje zadań. Nie uzupełniamy przeszłości.
 */
export async function materialize(organizationId: string, date: string) {
  const today = localDate();
  if (date < today || date > addDays(today, HORIZON_DAYS)) return;
  const [plans, templates] = await Promise.all([
    db.carePlan.findMany({
      where: { organizationId, status: 'APPROVED', stay: { status: 'ACTIVE' } },
      include: { items: true, stay: { include: { absences: { where: { returnedAt: null } } } } },
    }),
    db.taskTemplate.findMany({ where: { organizationId, active: true } }),
  ]);
  const data: NewTask[] = [];
  for (const plan of plans) {
    for (const item of plan.items) {
      if (!occurs(date, item.daysOfWeek, item.startDate, item.endDate)) continue;
      if (item.excludedDates.includes(date)) continue;
      for (const time of item.times) {
        const dueAt = toUtc(`${date} ${time}`);
        const away = plan.stay.absences.some(
          (a) => dueAt >= a.startsAt && (!a.expectedReturn || dueAt <= a.expectedReturn),
        );
        // Plan zatwierdzony w ciągu dnia nie tworzy od razu zaległych zadań.
        if (away || (plan.approvedAt && dueAt < plan.approvedAt)) continue;
        data.push({
          organizationId,
          horseId: plan.horseId,
          stayId: plan.stayId,
          planVersion: plan.version,
          type: item.type,
          title: item.title,
          instructions: item.instructions,
          date,
          time,
          dueAt,
          assigneeId: item.assigneeId,
          priority: item.priority,
          productId: item.productId,
          qtyMilli: item.qtyMilli,
          key: `care:${plan.stayId}:${item.itemKey}:${date}:${time}`,
        });
      }
    }
  }
  for (const template of templates) {
    if (!occurs(date, template.daysOfWeek, template.startDate, template.endDate)) continue;
    for (const horseId of template.horseIds.length ? template.horseIds : [null]) {
      for (const time of template.times) {
        data.push({
          organizationId,
          horseId,
          templateId: template.id,
          type: template.type,
          title: template.title,
          instructions: template.instructions,
          date,
          time,
          dueAt: toUtc(`${date} ${time}`),
          assigneeId: template.assigneeId,
          priority: template.priority,
          productId: template.productId,
          qtyMilli: template.qtyMilli,
          key: `tpl:${template.id}:${horseId ?? '-'}:${date}:${time}`,
        });
      }
    }
  }
  if (data.length) await db.task.createMany({ data, skipDuplicates: true });
}

async function requireTaskAccess(userId: string, organizationId: string) {
  const my = await requireOrg(userId, organizationId);
  const manage = my.permissions.includes('tasks.manage');
  if (!manage && !my.permissions.includes('tasks.execute')) throw forbidden();
  return { manage };
}

async function requireTask(userId: string, taskId: string) {
  const task = await db.task.findUnique({ where: { id: taskId }, include: { execution: true } });
  if (!task) throw notFound();
  return { task, ...(await requireTaskAccess(userId, task.organizationId)) };
}

export async function assertAssignee(organizationId: string, assigneeId: string | null) {
  if (!assigneeId) return;
  if (!(await membersWith(organizationId, 'tasks.execute')).includes(assigneeId)) {
    throw conflict('BAD_ASSIGNEE');
  }
}

async function toInfo(tasks: Awaited<ReturnType<typeof loadTasks>>): Promise<TaskInfo[]> {
  const horseIds = [...new Set(tasks.flatMap((t) => (t.horseId ? [t.horseId] : [])))];
  const [horses, boxes, photos, name] = await Promise.all([
    db.horse.findMany({ where: { id: { in: horseIds } }, select: { id: true, name: true } }),
    db.boxAssignment.findMany({
      where: { endsAt: null, stay: { horseId: { in: horseIds }, status: 'ACTIVE' } },
      include: { box: true, stay: true },
    }),
    db.document.findMany({ where: { taskId: { in: tasks.map((t) => t.id) }, deletedAt: null } }),
    userNames(tasks.flatMap((t) => [t.assigneeId, t.execution?.userId])),
  ]);
  const now = new Date();
  return tasks.map((t) => ({
    id: t.id,
    horseId: t.horseId,
    horseName: horses.find((h) => h.id === t.horseId)?.name ?? null,
    boxName:
      boxes.find((b) => b.stay.horseId === t.horseId && b.stay.organizationId === t.organizationId)?.box.name ?? null,
    type: t.type as TaskInfo['type'],
    title: t.title,
    instructions: t.instructions,
    date: t.date,
    time: t.time,
    overdue: t.status === 'OPEN' && t.dueAt < now,
    priority: t.priority as TaskInfo['priority'],
    status: t.status as TaskInfo['status'],
    assigneeId: t.assigneeId,
    assigneeName: t.assigneeId ? name(t.assigneeId) : null,
    planVersion: t.planVersion,
    problem: t.problem,
    execution: t.execution && {
      byName: name(t.execution.userId),
      note: t.execution.note,
      reason: t.execution.reason,
      at: t.execution.performedAt.toISOString(),
    },
    photos: photos.filter((p) => p.taskId === t.id).map((p) => ({ id: p.id, title: p.title })),
  }));
}

function loadTasks(where: NonNullable<Parameters<typeof db.task.findMany>[0]>['where']) {
  return db.task.findMany({
    where,
    include: { execution: true },
    orderBy: [{ date: 'asc' }, { time: 'asc' }, { title: 'asc' }],
    take: 500,
  });
}

export function taskRoutes(app: FastifyInstance) {
  route(
    app,
    'GET',
    '/v1/orgs/:id/tasks',
    { query: z.object({ date: z.string().optional(), horseId: z.string().optional() }) },
    async ({ user, params, query }) => {
      await requireTaskAccess(user.id, params.id!);
      const today = localDate();
      const date = query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : today;
      await materialize(params.id!, date);
      return toInfo(
        await loadTasks({
          organizationId: params.id,
          status: { not: 'CANCELLED' },
          horseId: query.horseId,
          OR: [
            { date },
            ...(date === today ? [{ status: 'OPEN', date: { gte: addDays(today, -7), lt: today } }] : []),
          ],
        }),
      );
    },
  );

  route(app, 'POST', '/v1/orgs/:id/tasks', { body: taskSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    await requireOrg(user.id, organizationId, 'tasks.manage');
    await assertAssignee(organizationId, body.assigneeId);
    if (body.horseIds.length) {
      const stays = await db.stay.count({
        where: { organizationId, status: 'ACTIVE', horseId: { in: body.horseIds } },
      });
      if (stays !== new Set(body.horseIds).size) throw conflict('HORSE_NOT_BOARDED');
    }
    const { repeatDays, endDate, date, times, horseIds, qty, ...rest } = body;
    await assertProduct(organizationId, rest.productId);
    const common = { ...rest, qtyMilli: qty };
    if (repeatDays.length) {
      await db.taskTemplate.create({
        data: {
          ...common,
          organizationId,
          horseIds,
          times,
          daysOfWeek: repeatDays.map(Number),
          startDate: date,
          endDate,
          createdById: user.id,
        },
      });
      await materialize(organizationId, date < localDate() ? localDate() : date);
    } else {
      const batch = crypto.randomUUID();
      await db.task.createMany({
        data: (horseIds.length ? horseIds : [null]).flatMap((horseId) =>
          times.map((time) => ({
            ...common,
            organizationId,
            horseId,
            date,
            time,
            dueAt: toUtc(`${date} ${time}`),
            key: `manual:${batch}:${horseId ?? '-'}:${time}`,
          })),
        ),
      });
    }
    await notify([body.assigneeId], {
      title: 'Nowe zadanie',
      body: `${body.title} (${date} ${times.join(', ')})`,
      link: '/tasks',
      key: `task-new:${organizationId}:${Date.now()}`,
    });
  });

  route(app, 'GET', '/v1/orgs/:id/templates', {}, async ({ user, params }): Promise<TemplateInfo[]> => {
    await requireOrg(user.id, params.id!, 'tasks.manage');
    const rows = await db.taskTemplate.findMany({ where: { organizationId: params.id, active: true } });
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      times: r.times,
      daysOfWeek: r.daysOfWeek,
      startDate: r.startDate,
      endDate: r.endDate,
      horses: r.horseIds.length,
    }));
  });

  route(app, 'DELETE', '/v1/templates/:id', {}, async ({ user, params }) => {
    const template = await db.taskTemplate.findUnique({ where: { id: params.id } });
    if (!template) throw notFound();
    await requireOrg(user.id, template.organizationId, 'tasks.manage');
    await db.$transaction([
      db.taskTemplate.update({ where: { id: template.id }, data: { active: false } }),
      db.task.deleteMany({ where: { templateId: template.id, status: 'OPEN', dueAt: { gt: new Date() } } }),
    ]);
  });

  route(app, 'PUT', '/v1/tasks/:id/assign', { body: assignTaskSchema }, async ({ user, params, body }) => {
    const { task } = await requireTask(user.id, params.id!);
    const my = await requireOrg(user.id, task.organizationId);
    // Pracownik może wziąć zadanie na siebie; przydzielanie innym wymaga zarządzania zadaniami.
    if (!my.permissions.includes('tasks.manage') && body.assigneeId !== user.id) throw forbidden();
    await assertAssignee(task.organizationId, body.assigneeId);
    await db.task.update({ where: { id: task.id }, data: { assigneeId: body.assigneeId } });
  });

  route(app, 'DELETE', '/v1/tasks/:id', {}, async ({ user, params }) => {
    const { task, manage } = await requireTask(user.id, params.id!);
    if (!manage) throw forbidden();
    const { count } = await db.task.updateMany({
      where: { id: task.id, status: 'OPEN' },
      data: { status: 'CANCELLED' },
    });
    if (!count) throw conflict('ALREADY_DONE');
    await audit(user.id, 'TASK_CANCELLED', { organizationId: task.organizationId, horseId: task.horseId, detail: task.title });
  });

  route(app, 'POST', '/v1/tasks/:id/execute', { body: executeTaskSchema }, async ({ user, params, body }) => {
    const { task } = await requireTask(user.id, params.id!);
    // Ponowienie tego samego potwierdzenia (słaba sieć, podwójne dotknięcie) jest bezpieczne.
    const repeated = (e: { userId: string; status: string } | null) =>
      e?.userId === user.id && e.status === body.status;
    if (task.execution) {
      if (repeated(task.execution)) return;
      throw conflict('ALREADY_DONE');
    }
    if (task.status !== 'OPEN') throw conflict('ALREADY_DONE');
    if (task.planVersion != null && body.planVersion !== task.planVersion) throw conflict('PLAN_CHANGED');
    const created = await db.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { id: task.id, status: 'OPEN' },
        data: { status: body.status },
      });
      if (!count) return false;
      await tx.taskExecution.create({
        data: { taskId: task.id, userId: user.id, status: body.status, note: body.note, reason: body.reason },
      });
      const sourceKey = `task:${task.id}`;
      if (task.horseId) {
        const suffix = { DONE: 'wykonano', PARTIAL: 'częściowo', SKIPPED: 'pominięto' }[body.status];
        await tx.horseEvent.create({
          data: {
            horseId: task.horseId,
            organizationId: task.organizationId,
            authorId: user.id,
            category: 'CARE',
            title: `${task.title} – ${suffix}`,
            body: [body.reason, body.note].filter(Boolean).join('\n') || null,
            occurredAt: new Date(),
            sourceKey,
          },
        });
      }
      await consumeForTask(tx, task, user.id, body.status, body.usedQty);
      await chargeForTask(tx, task.id, body.status);
      await tx.domainEvent.create({
        data: {
          type: 'task.executed',
          organizationId: task.organizationId,
          horseId: task.horseId,
          sourceKey,
          payload: {
            taskId: task.id,
            status: body.status,
            type: task.type,
            planVersion: task.planVersion,
            serviceOrderId: task.serviceOrderId,
            performedBy: user.id,
          },
        },
      });
      return true;
    });
    if (!created) {
      const current = await db.taskExecution.findUnique({ where: { taskId: task.id } });
      if (repeated(current)) return;
      throw conflict('ALREADY_DONE');
    }
    if (task.serviceOrderId) {
      const open = await db.task.count({ where: { serviceOrderId: task.serviceOrderId, status: 'OPEN' } });
      if (!open) {
        await db.serviceOrder.updateMany({
          where: { id: task.serviceOrderId, status: 'ACCEPTED' },
          data: { status: 'DONE' },
        });
      }
    }
    if (body.status !== 'DONE') {
      await notify(await membersWith(task.organizationId, 'tasks.manage'), {
        title: 'Zadanie niewykonane w całości',
        body: `${task.title}: ${body.reason}`,
        link: '/tasks',
        key: `task-incomplete:${task.id}`,
      });
    }
  });

  route(app, 'POST', '/v1/tasks/:id/problem', { body: problemSchema }, async ({ user, params, body }) => {
    const { task } = await requireTask(user.id, params.id!);
    await db.task.update({ where: { id: task.id }, data: { problem: body.note } });
    if (task.horseId) {
      await db.horseEvent.create({
        data: {
          horseId: task.horseId,
          organizationId: task.organizationId,
          authorId: user.id,
          category: 'CARE',
          title: `Problem: ${task.title}`,
          body: body.note,
          // Zgłoszenia są wewnętrzne; o udostępnieniu decyduje ośrodek (osobny wpis).
          isPrivate: true,
          occurredAt: new Date(),
        },
      });
    }
    await notify(await membersWith(task.organizationId, 'tasks.manage'), {
      title: 'Zgłoszony problem',
      body: `${task.title}: ${body.note}`,
      link: '/tasks',
      key: `task-problem:${task.id}:${Date.now()}`,
    });
  });

  route(app, 'POST', '/v1/tasks/:id/photo', {}, async ({ user, params, request }) => {
    const { task } = await requireTask(user.id, params.id!);
    const { file } = await readUpload(request);
    await db.document.create({
      data: {
        taskId: task.id,
        horseId: task.horseId,
        organizationId: task.organizationId,
        uploadedById: user.id,
        category: 'CARE',
        title: `${task.title} (${task.date})`,
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
  });
}
