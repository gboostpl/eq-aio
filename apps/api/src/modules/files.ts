import {
  documentMetaSchema,
  type DocumentInfo,
  type HorseCategory,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { canSeeRef } from '../lib/refs';
import { canSeeSession } from '../lib/training';
import {
  audit,
  canSeeRecord,
  horseAccess,
  orgNames,
  recordOrgIds,
  requireHorse,
} from '../lib/access';
import { notFound, route } from '../lib/http';
import { loadFile, saveFile, signToken, verifyToken } from '../lib/storage';
import { readUpload } from '../lib/upload';
import { writeContext } from './horses';
import { threadParticipant } from './messages';

type Doc = NonNullable<Awaited<ReturnType<typeof db.document.findUnique>>>;

/** Zdjęcie profilowe należy do BASIC; reszta wg reguł rekordów. */
export async function canReadDocument(userId: string, doc: Doc) {
  if (doc.deletedAt) return false;
  if (doc.refKey) return canSeeRef(userId, doc.refKey);
  if (doc.threadId) return Boolean(await threadParticipant(userId, doc.threadId));
  if (doc.taskId && doc.organizationId) {
    const staff = await db.membership.count({
      where: {
        userId,
        organizationId: doc.organizationId,
        status: 'ACTIVE',
        permissions: { hasSome: ['tasks.execute', 'tasks.manage'] },
      },
    });
    if (staff) return true;
  }
  if (doc.assetId && doc.organizationId) {
    return (
      (await db.membership.count({
        where: { userId, organizationId: doc.organizationId, status: 'ACTIVE', role: { not: 'CLIENT' } },
      })) > 0
    );
  }
  if (doc.expenseId) {
    return (await db.personalExpense.count({ where: { id: doc.expenseId, memberIds: { has: userId } } })) > 0;
  }
  if (doc.sessionId) {
    const session = await db.trainingSession.findUnique({ where: { id: doc.sessionId } });
    return Boolean(session && (await canSeeSession(userId, session)));
  }
  if (doc.appointmentId) {
    return (
      (await db.appointment.count({ where: { id: doc.appointmentId, OR: [{ clientId: userId }, { providerId: userId }] } })) > 0
    );
  }
  if (!doc.horseId) return false;
  const access = await horseAccess(userId, doc.horseId);
  const horse = await db.horse.findUnique({
    where: { id: doc.horseId },
    select: { photoId: true },
  });
  if (horse?.photoId === doc.id) return Boolean(access?.read.has('BASIC'));
  return canSeeRecord(doc, access, await recordOrgIds(userId));
}

export async function visibleDocuments(userId: string, horseId: string): Promise<DocumentInfo[]> {
  const access = await horseAccess(userId, horseId);
  const staff = await recordOrgIds(userId);
  const horse = await db.horse.findUnique({ where: { id: horseId }, select: { photoId: true } });
  const rows = await db.document.findMany({
    where: { horseId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  const visible = rows.filter((d) => d.id !== horse?.photoId && canSeeRecord(d, access, staff));
  if (!access && !visible.length) throw notFound();
  const org = await orgNames(visible.map((d) => d.organizationId));
  return visible.map((d) => ({
    id: d.id,
    title: d.title,
    category: d.category as HorseCategory,
    fileName: d.fileName,
    mime: d.mime,
    size: d.size,
    createdAt: d.createdAt.toISOString(),
    organizationName: org(d.organizationId),
    isPrivate: d.isPrivate,
    canDelete: d.uploadedById === userId || Boolean(access?.isOwner && !d.organizationId),
  }));
}

export function fileRoutes(app: FastifyInstance) {

  route(app, 'GET', '/v1/horses/:id/documents', {}, async ({ user, params }) =>
    visibleDocuments(user.id, params.id!),
  );

  route(app, 'POST', '/v1/horses/:id/documents', {}, async ({ user, params, request }) => {
    const access = await requireHorse(user.id, params.id!);
    const { file, fields } = await readUpload(request);
    const meta = documentMetaSchema.parse({
      ...fields,
      isPrivate: fields.isPrivate === 'true',
      organizationId: fields.organizationId || null,
    });
    const organizationId = writeContext(access, meta.category, meta.organizationId);
    const doc = await db.document.create({
      data: {
        horseId: params.id,
        organizationId,
        uploadedById: user.id,
        category: meta.category,
        title: meta.title,
        isPrivate: meta.isPrivate && (Boolean(organizationId) || access.isOwner),
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
    await audit(user.id, 'DOCUMENT_ADDED', { horseId: params.id, organizationId, detail: meta.title });
    return { id: doc.id };
  });

  route(app, 'POST', '/v1/horses/:id/photo', {}, async ({ user, params, request }) => {
    await requireHorse(user.id, params.id!, { write: 'BASIC' });
    const { file } = await readUpload(request);
    if (!file.mime.startsWith('image/')) throw notFound();
    const doc = await db.document.create({
      data: {
        horseId: params.id,
        uploadedById: user.id,
        category: 'BASIC',
        title: 'Zdjęcie',
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
    await db.horse.update({ where: { id: params.id }, data: { photoId: doc.id } });
    await audit(user.id, 'PHOTO_CHANGED', { horseId: params.id });
  });

  route(app, 'DELETE', '/v1/documents/:id', {}, async ({ user, params }) => {
    const doc = await db.document.findUnique({ where: { id: params.id } });
    if (!doc || !(await canReadDocument(user.id, doc))) throw notFound();
    const access = doc.horseId ? await horseAccess(user.id, doc.horseId) : null;
    if (doc.uploadedById !== user.id && !(access?.isOwner && !doc.organizationId)) throw notFound();
    await db.document.update({ where: { id: doc.id }, data: { deletedAt: new Date() } });
    await audit(user.id, 'DOCUMENT_DELETED', { horseId: doc.horseId, detail: doc.title });
  });

  route(app, 'GET', '/v1/documents/:id/url', {}, async ({ user, params }) => {
    const doc = await db.document.findUnique({ where: { id: params.id } });
    if (!doc || !(await canReadDocument(user.id, doc))) throw notFound();
    return { url: `/v1/files/${signToken({ userId: user.id, documentId: doc.id })}` };
  });

  // Bez sesji (przeglądarka/<Image>): ważny podpis ORAZ nadal aktualne uprawnienie.
  app.get<{ Params: { token: string } }>('/v1/files/:token', async (request, reply) => {
    const data = verifyToken<{ userId: string; documentId: string }>(request.params.token);
    const doc = data && (await db.document.findUnique({ where: { id: data.documentId } }));
    if (!data || !doc || !(await canReadDocument(data.userId, doc))) {
      return reply.status(404).send({ code: 'NOT_FOUND' });
    }
    return reply
      .type(doc.mime)
      .header('cache-control', 'private, no-store')
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`)
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('content-security-policy', "default-src 'none'; frame-ancestors 'none'")
      .send(await loadFile(doc.storageKey));
  });
}
