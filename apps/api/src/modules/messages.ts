import {
  messageSchema,
  reportSchema,
  threadSchema,
  type AbuseReportInfo,
  type Contact,
  type NotificationInfo,
  type ThreadDetail,
  type ThreadInfo,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import { activeMemberships, horseAccess, requireOrg, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { horsePeople, membersWith, notify } from '../lib/notify';
import { saveFile } from '../lib/storage';
import { readUpload } from '../lib/upload';

/** Uczestnik, który nadal należy do ośrodka (usunięcie z ośrodka odcina wątki). */
export async function threadParticipant(userId: string, threadId: string) {
  const participant = await db.threadParticipant.findUnique({
    where: { threadId_userId: { threadId, userId } },
    include: { thread: true },
  });
  if (!participant) return null;
  const membership = await db.membership.findUnique({
    where: { organizationId_userId: { organizationId: participant.thread.organizationId, userId } },
  });
  if (membership?.status !== 'ACTIVE') return null;
  const { kind, horseId } = participant.thread;
  // Po odebraniu dostępu do konia klient traci też jego wątek.
  if (kind === 'HORSE' && membership.role === 'CLIENT' && !(await horseAccess(userId, horseId!))) return null;
  return { participant, thread: participant.thread, membership };
}

async function requireThread(userId: string, threadId: string) {
  const context = await threadParticipant(userId, threadId);
  if (!context) throw notFound();
  return context;
}

async function blockedBetween(a: string, b: string) {
  return (
    (await db.userBlock.count({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
    })) > 0
  );
}

async function canReply(userId: string, thread: { id: string; kind: string; createdById: string }) {
  if (thread.kind === 'ANNOUNCEMENT') return thread.createdById === userId;
  if (thread.kind !== 'DIRECT') return true;
  const other = await db.threadParticipant.findFirst({ where: { threadId: thread.id, userId: { not: userId } } });
  return Boolean(other) && !(await blockedBetween(userId, other!.userId));
}

async function post(userId: string, thread: { id: string; title: string }, body: string, documentId?: string) {
  const now = new Date();
  const message = await db.message.create({
    data: { threadId: thread.id, authorId: userId, body, documentId, createdAt: now },
  });
  await db.thread.update({ where: { id: thread.id }, data: { updatedAt: now } });
  await db.threadParticipant.update({
    where: { threadId_userId: { threadId: thread.id, userId } },
    data: { lastReadAt: now },
  });
  const others = await db.threadParticipant.findMany({ where: { threadId: thread.id, userId: { not: userId } } });
  await notify(
    others.map((p) => p.userId),
    { title: thread.title, body: body.slice(0, 140), link: `/messages/${thread.id}`, key: `msg:${message.id}` },
  );
}

async function listThreads(userId: string, threadId?: string): Promise<ThreadInfo[]> {
  const orgs = await activeMemberships(userId);
  const rows = await db.threadParticipant.findMany({
    where: { userId, threadId, thread: { organizationId: { in: orgs.map((m) => m.organizationId) } } },
    include: { thread: { include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } } } },
    orderBy: { thread: { updatedAt: 'desc' } },
    take: 100,
  });
  const visible = [];
  for (const row of rows) {
    if (row.thread.kind !== 'HORSE' || (await threadParticipant(userId, row.threadId))) visible.push(row);
  }
  return visible.map(({ thread, lastReadAt, ackAt }) => ({
    id: thread.id,
    kind: thread.kind,
    title: thread.title,
    organizationName: orgs.find((m) => m.organizationId === thread.organizationId)!.organization.name,
    lastMessage: thread.messages[0]?.hiddenAt ? null : (thread.messages[0]?.body.slice(0, 120) ?? null),
    updatedAt: thread.updatedAt.toISOString(),
    unread: !lastReadAt || lastReadAt < thread.updatedAt,
    needsAck: thread.requiresAck && !ackAt && thread.createdById !== userId,
  }));
}

export function messageRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/orgs/:id/contacts', {}, async ({ user, params }): Promise<Contact[]> => {
    const my = await requireOrg(user.id, params.id!);
    const rows = await db.membership.findMany({
      where: {
        organizationId: params.id,
        status: 'ACTIVE',
        userId: { not: user.id },
        // Klienci nie widzą listy innych klientów.
        ...(my.role === 'CLIENT' && { role: { not: 'CLIENT' } }),
      },
      include: { user: true },
    });
    const blocks = await db.userBlock.findMany({ where: { blockerId: user.id } });
    return rows.map((r) => ({
      userId: r.userId,
      name: r.user.name,
      role: r.role,
      blocked: blocks.some((b) => b.blockedId === r.userId),
    }));
  });

  route(app, 'PUT', '/v1/blocks/:userId', { body: z.object({ blocked: z.boolean() }) }, async ({ user, params, body }) => {
    const data = { blockerId: user.id, blockedId: params.userId! };
    if (body.blocked) await db.userBlock.createMany({ data, skipDuplicates: true });
    else await db.userBlock.deleteMany({ where: data });
  });

  route(app, 'GET', '/v1/threads', {}, async ({ user }) => listThreads(user.id));

  route(app, 'POST', '/v1/threads', { body: threadSchema }, async ({ user, body }) => {
    const { organizationId, kind } = body;
    const my = await requireOrg(user.id, organizationId);
    const client = my.role === 'CLIENT';
    const members = await db.membership.findMany({ where: { organizationId, status: 'ACTIVE' } });
    const chosen = () => {
      const list = body.userIds.map((id) => members.find((m) => m.userId === id));
      if (!list.length || list.some((m) => !m)) throw conflict('BAD_RECIPIENT');
      if (client && list.some((m) => m!.role === 'CLIENT')) throw forbidden();
      return body.userIds;
    };

    let participants: string[] = [];
    let title = body.title ?? '';
    const context: { horseId?: string; taskId?: string; orderId?: string; requiresAck?: boolean } = {};

    if (kind === 'DIRECT') {
      participants = chosen().slice(0, 1);
      if (await blockedBetween(user.id, participants[0]!)) throw forbidden();
      const names = await userNames([user.id, ...participants]);
      title ||= `${names(user.id)} – ${names(participants[0]!)}`;
    } else if (kind === 'GROUP') {
      if (client) throw forbidden();
      participants = chosen();
    } else if (kind === 'ANNOUNCEMENT') {
      if (!my.permissions.includes('messages.announce')) throw forbidden();
      participants = members
        .filter((m) => body.audience === 'ALL' || (body.audience === 'CLIENTS') === (m.role === 'CLIENT'))
        .map((m) => m.userId);
      context.requiresAck = body.requiresAck;
    } else if (kind === 'HORSE') {
      const horseId = body.horseId;
      const stay = horseId && (await db.stay.findFirst({ where: { organizationId, horseId, status: 'ACTIVE' } }));
      if (!stay) throw notFound();
      // Personel z dostępem do zadań albo klient związany z tym koniem.
      if (client ? !(await horseAccess(user.id, horseId!))?.relationship : !my.permissions.includes('horses.view')) {
        throw notFound();
      }
      const existing = await db.thread.findFirst({ where: { organizationId, kind, horseId: horseId! } });
      const staff = await membersWith(organizationId, 'tasks.execute');
      const people = (await horsePeople(horseId!)).filter((id) => members.some((m) => m.userId === id));
      participants = [...staff, ...people];
      if (existing) {
        await db.threadParticipant.createMany({
          data: [...new Set([user.id, ...participants])].map((userId) => ({ threadId: existing.id, userId })),
          skipDuplicates: true,
        });
        await post(user.id, existing, body.body);
        return { id: existing.id };
      }
      context.horseId = horseId!;
      title ||= (await db.horse.findUniqueOrThrow({ where: { id: horseId! } })).name;
    } else if (kind === 'TASK') {
      const task = body.taskId && (await db.task.findFirst({ where: { id: body.taskId, organizationId } }));
      if (!task || !(my.permissions.includes('tasks.execute') || my.permissions.includes('tasks.manage'))) throw notFound();
      participants = [...(await membersWith(organizationId, 'tasks.manage')), ...(task.assigneeId ? [task.assigneeId] : [])];
      context.taskId = task.id;
      title ||= task.title;
    } else {
      const order = body.orderId && (await db.serviceOrder.findFirst({ where: { id: body.orderId, organizationId } }));
      if (!order || (order.requestedById !== user.id && !my.permissions.includes('stable.manage'))) throw notFound();
      participants = [order.requestedById, ...(await membersWith(organizationId, 'stable.manage'))];
      context.orderId = order.id;
      title ||= order.name;
    }
    if (!title) throw conflict('TITLE_REQUIRED');
    const thread = await db.thread.create({
      data: {
        organizationId,
        kind,
        title,
        ...context,
        createdById: user.id,
        participants: { create: [...new Set([user.id, ...participants])].map((userId) => ({ userId })) },
      },
    });
    await post(user.id, thread, body.body);
    return { id: thread.id };
  });

  route(app, 'GET', '/v1/threads/:id', {}, async ({ user, params }): Promise<ThreadDetail> => {
    const { thread, membership } = await requireThread(user.id, params.id!);
    const [messages, participants] = await Promise.all([
      db.message.findMany({ where: { threadId: thread.id }, orderBy: { createdAt: 'desc' }, take: 200 }),
      db.threadParticipant.findMany({ where: { threadId: thread.id } }),
    ]);
    const name = await userNames([...messages.map((m) => m.authorId), ...participants.map((p) => p.userId)]);
    await db.threadParticipant.update({
      where: { threadId_userId: { threadId: thread.id, userId: user.id } },
      data: { lastReadAt: new Date() },
    });
    await db.notification.updateMany({
      where: { userId: user.id, link: `/messages/${thread.id}`, readAt: null },
      data: { readAt: new Date() },
    });
    const [info] = await listThreads(user.id, thread.id);
    // Potwierdzenia i skład ogłoszeń widzi tylko autor i moderatorzy.
    const showAll =
      thread.kind !== 'ANNOUNCEMENT' || thread.createdById === user.id || membership.permissions.includes('messages.announce');
    return {
      ...info!,
      participants: participants
        .filter((p) => showAll || p.userId === user.id || p.userId === thread.createdById)
        .map((p) => ({ userId: p.userId, name: name(p.userId), acknowledged: Boolean(p.ackAt) })),
      canReply: await canReply(user.id, thread),
      messages: messages.reverse().map((m) => ({
        id: m.id,
        authorId: m.authorId,
        authorName: name(m.authorId),
        body: m.hiddenAt ? '' : m.body,
        hidden: Boolean(m.hiddenAt),
        documentId: m.hiddenAt ? null : m.documentId,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  });

  route(app, 'POST', '/v1/threads/:id/messages', { body: messageSchema }, async ({ user, params, body }) => {
    const { thread } = await requireThread(user.id, params.id!);
    if (!(await canReply(user.id, thread))) throw forbidden();
    await post(user.id, thread, body.body);
  });

  route(app, 'POST', '/v1/threads/:id/attachments', {}, async ({ user, params, request }) => {
    const { thread } = await requireThread(user.id, params.id!);
    if (!(await canReply(user.id, thread))) throw forbidden();
    const { file } = await readUpload(request);
    const doc = await db.document.create({
      data: {
        threadId: thread.id,
        organizationId: thread.organizationId,
        uploadedById: user.id,
        category: 'DOCUMENTS',
        title: file.fileName,
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
    await post(user.id, thread, file.fileName, doc.id);
  });

  route(app, 'POST', '/v1/threads/:id/ack', {}, async ({ user, params }) => {
    const { thread } = await requireThread(user.id, params.id!);
    await db.threadParticipant.update({
      where: { threadId_userId: { threadId: thread.id, userId: user.id } },
      data: { ackAt: new Date() },
    });
  });

  route(app, 'POST', '/v1/messages/:id/report', { body: reportSchema }, async ({ user, params, body }) => {
    const message = await db.message.findUnique({ where: { id: params.id } });
    if (!message) throw notFound();
    const { thread } = await requireThread(user.id, message.threadId);
    await db.abuseReport.createMany({
      data: {
        organizationId: thread.organizationId,
        messageId: message.id,
        reporterId: user.id,
        reason: body.reason,
      },
      skipDuplicates: true,
    });
    await notify(await membersWith(thread.organizationId, 'messages.moderate'), {
      title: 'Zgłoszenie nadużycia',
      body: body.reason.slice(0, 140),
      link: '/moderation',
      key: `abuse:${message.id}:${user.id}`,
    });
  });

  route(app, 'GET', '/v1/orgs/:id/reports', {}, async ({ user, params }): Promise<AbuseReportInfo[]> => {
    await requireOrg(user.id, params.id!, 'messages.moderate');
    const reports = await db.abuseReport.findMany({ where: { organizationId: params.id, status: 'OPEN' } });
    // Moderator widzi tylko zgłoszoną wiadomość, nie cały prywatny wątek.
    const messages = await db.message.findMany({ where: { id: { in: reports.map((r) => r.messageId) } } });
    const name = await userNames([...reports.map((r) => r.reporterId), ...messages.map((m) => m.authorId)]);
    return reports.map((r) => {
      const message = messages.find((m) => m.id === r.messageId);
      return {
        id: r.id,
        reason: r.reason,
        body: message?.body ?? '',
        authorName: message ? name(message.authorId) : '',
        reporterName: name(r.reporterId),
        createdAt: r.createdAt.toISOString(),
      };
    });
  });

  route(app, 'POST', '/v1/reports/:id/resolve', { body: z.object({ hide: z.boolean() }) }, async ({ user, params, body }) => {
    const report = await db.abuseReport.findUnique({ where: { id: params.id } });
    if (!report) throw notFound();
    await requireOrg(user.id, report.organizationId, 'messages.moderate');
    if (body.hide) await db.message.update({ where: { id: report.messageId }, data: { hiddenAt: new Date() } });
    await db.abuseReport.update({
      where: { id: report.id },
      data: { status: body.hide ? 'HIDDEN' : 'DISMISSED', resolvedById: user.id },
    });
  });

  route(app, 'GET', '/v1/notifications', {}, async ({ user }): Promise<NotificationInfo[]> => {
    const rows = await db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      link: n.link,
      read: Boolean(n.readAt),
      createdAt: n.createdAt.toISOString(),
      emailStatus: n.emailStatus,
      pushStatus: n.pushStatus,
    }));
  });

  route(app, 'POST', '/v1/notifications/read', {}, async ({ user }) => {
    await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  });
}
