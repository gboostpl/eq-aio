import {
  healthSchema,
  performSchema,
  type HealthRecordInfo,
  type Reminder,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { audit, canSeeRecord, horseAccess, orgNames, recordOrgIds, requireHorse, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { saveFile } from '../lib/storage';
import { addDays, localDate } from '../lib/time';
import { readUpload } from '../lib/upload';
import { visibleHorseIds, writeContext } from './horses';

const asRecord = <T extends { organizationId: string | null; isPrivate: boolean }>(r: T) => ({
  ...r,
  category: 'HEALTH',
});

async function visibleRecords(userId: string, horseId: string) {
  const access = await horseAccess(userId, horseId);
  const staff = await recordOrgIds(userId);
  const rows = await db.healthRecord.findMany({
    where: { horseId },
    include: { logs: { orderBy: { performedAt: 'desc' } } },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });
  const visible = rows.filter((r) => canSeeRecord(asRecord(r), access, staff));
  if (!access && !visible.length) throw notFound();
  return { access, visible };
}

async function requireRecord(userId: string, recordId: string) {
  const record = await db.healthRecord.findUnique({ where: { id: recordId } });
  if (!record) throw notFound();
  const access = await horseAccess(userId, record.horseId);
  if (!canSeeRecord(asRecord(record), access, await recordOrgIds(userId))) throw notFound();
  if (!access?.write.has('HEALTH')) throw forbidden();
  return { record, access };
}

export function healthRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/horses/:id/health', {}, async ({ user, params }): Promise<HealthRecordInfo[]> => {
    const { access, visible } = await visibleRecords(user.id, params.id!);
    const [name, org, documents] = await Promise.all([
      userNames(visible.flatMap((r) => [r.authorId, ...r.logs.map((l) => l.userId)])),
      orgNames(visible.map((r) => r.organizationId)),
      db.document.findMany({
        where: { healthRecordId: { in: visible.map((r) => r.id) }, deletedAt: null },
      }),
    ]);
    return visible.map((r) => ({
      id: r.id,
      kind: r.kind as HealthRecordInfo['kind'],
      title: r.title,
      date: r.date,
      provider: r.provider,
      description: r.description,
      nextDueDate: r.nextDueDate,
      isPrivate: r.isPrivate,
      authorName: name(r.authorId),
      organizationName: org(r.organizationId),
      superseded: Boolean(r.supersededAt),
      canEdit: Boolean(access?.write.has('HEALTH')) && !r.supersededAt,
      logs: r.logs.map((l) => ({ byName: name(l.userId), note: l.note, at: l.performedAt.toISOString() })),
      documents: documents.filter((d) => d.healthRecordId === r.id).map((d) => ({ id: d.id, title: d.title })),
    }));
  });

  async function create(userId: string, horseId: string, body: ReturnType<typeof healthSchema.parse>, correctsId?: string) {
    const access = await requireHorse(userId, horseId, { write: 'HEALTH' });
    const organizationId = writeContext(access, 'HEALTH', body.organizationId);
    const record = await db.healthRecord.create({
      data: {
        ...body,
        horseId,
        authorId: userId,
        organizationId,
        isPrivate: body.isPrivate && (Boolean(organizationId) || access.isOwner),
        correctsId,
      },
    });
    await audit(userId, 'HEALTH_ADDED', { horseId, organizationId, detail: body.title });
    return { id: record.id };
  }

  route(app, 'POST', '/v1/horses/:id/health', { body: healthSchema }, async ({ user, params, body }) =>
    create(user.id, params.id!, body),
  );

  // Korekta tworzy nową wersję; poprzedni zapis zostaje w historii.
  route(app, 'POST', '/v1/health/:id/correct', { body: healthSchema }, async ({ user, params, body }) => {
    const { record } = await requireRecord(user.id, params.id!);
    if (record.supersededAt) throw conflict('OUTDATED');
    const created = await create(
      user.id,
      record.horseId,
      { ...body, organizationId: record.organizationId },
      record.id,
    );
    await db.healthRecord.update({ where: { id: record.id }, data: { supersededAt: new Date() } });
    return created;
  });

  // Wykonanie zalecenia tylko na wyraźne potwierdzenie osoby.
  route(app, 'POST', '/v1/health/:id/perform', { body: performSchema }, async ({ user, params, body }) => {
    const { record } = await requireRecord(user.id, params.id!);
    await db.recommendationLog.create({ data: { recordId: record.id, userId: user.id, note: body.note } });
  });

  route(app, 'POST', '/v1/health/:id/documents', {}, async ({ user, params, request }) => {
    const { record } = await requireRecord(user.id, params.id!);
    const { file } = await readUpload(request);
    await db.document.create({
      data: {
        horseId: record.horseId,
        healthRecordId: record.id,
        organizationId: record.organizationId,
        isPrivate: record.isPrivate,
        uploadedById: user.id,
        category: 'HEALTH',
        title: record.title,
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
  });

  route(app, 'GET', '/v1/reminders', {}, async ({ user }): Promise<Reminder[]> => {
    const ids = await visibleHorseIds(user.id);
    const staff = await recordOrgIds(user.id);
    const rows = await db.healthRecord.findMany({
      where: {
        horseId: { in: ids },
        supersededAt: null,
        nextDueDate: { not: null, lte: addDays(localDate(), 60) },
      },
      orderBy: { nextDueDate: 'asc' },
      take: 200,
    });
    const horses = await db.horse.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    const access = new Map(
      await Promise.all(
        [...new Set(rows.map((r) => r.horseId))].map(async (id) => [id, await horseAccess(user.id, id)] as const),
      ),
    );
    return rows
      .filter((r) => canSeeRecord(asRecord(r), access.get(r.horseId) ?? null, staff))
      .filter(
        // Nowszy wpis tego samego rodzaju zamyka przypomnienie.
        (r) => !rows.some((n) => n.horseId === r.horseId && n.kind === r.kind && n.date > r.date),
      )
      .map((r) => ({
        horseId: r.horseId,
        horseName: horses.find((h) => h.id === r.horseId)?.name ?? '',
        title: r.title,
        kind: r.kind,
        dueDate: r.nextDueDate!,
      }));
  });
}
