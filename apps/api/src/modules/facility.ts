import {
  assetSchema,
  faultSchema,
  faultStatusSchema,
  groupSchema,
  maintenanceSchema,
  paddockSchema,
  turnoutSchema,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { occupying } from '../lib/booking';
import { crud } from '../lib/crud';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { membersWith, notify } from '../lib/notify';
import { saveFile } from '../lib/storage';
import { addDays, localDate, toLocal, toUtc } from '../lib/time';
import { readUpload } from '../lib/upload';
import { offerWaitlist } from './bookings';

async function staff(userId: string, organizationId: string) {
  const my = await requireOrg(userId, organizationId);
  if (my.role === 'CLIENT') throw forbidden();
  return my;
}

async function boarded(organizationId: string, horseIds: string[]) {
  const count = await db.stay.count({ where: { organizationId, status: 'ACTIVE', horseId: { in: horseIds } } });
  if (count !== new Set(horseIds).size) throw conflict('HORSE_NOT_BOARDED');
}

export function facilityRoutes(app: FastifyInstance) {
  // ---- pastwiska i grupy

  crud(app, { path: 'paddocks', model: db.paddock, schema: paddockSchema, write: 'facility.manage', orderBy: { name: 'asc' } });

  route(app, 'GET', '/v1/orgs/:id/pastures', {}, async ({ user, params }) => {
    await staff(user.id, params.id!);
    const organizationId = params.id!;
    const [paddocks, groups, stays, history] = await Promise.all([
      db.paddock.findMany({ where: { organizationId }, orderBy: { name: 'asc' } }),
      db.horseGroup.findMany({ where: { organizationId }, orderBy: { name: 'asc' } }),
      db.stay.findMany({ where: { organizationId, status: 'ACTIVE' }, include: { horse: true } }),
      db.paddockStay.findMany({ where: { organizationId }, orderBy: { startsAt: 'desc' }, take: 100 }),
    ]);
    const horses = await db.horse.findMany({ where: { id: { in: [...history.map((h) => h.horseId), ...stays.map((s) => s.horseId)] } } });
    const horseName = (id: string) => horses.find((h) => h.id === id)?.name ?? '';
    const today = localDate();
    return {
      horses: stays.map((s) => ({ id: s.horseId, name: s.horse.name })),
      paddocks: paddocks.map((p) => ({
        ...p,
        // Odpoczynek kończy się sam po podanej dacie.
        status: p.status === 'RESTING' && p.restUntil && p.restUntil < today ? 'OPEN' : p.status,
        occupants: history.filter((h) => h.paddockId === p.id && !h.endsAt).map((h) => ({ id: h.horseId, name: horseName(h.horseId) })),
      })),
      groups: groups.map((g) => ({ id: g.id, name: g.name, note: g.note, horseIds: g.horseIds, horses: g.horseIds.map(horseName).filter(Boolean) })),
      history: history.map((h) => ({
        id: h.id,
        horse: horseName(h.horseId),
        paddock: paddocks.find((p) => p.id === h.paddockId)?.name ?? '',
        from: h.startsAt.toISOString(),
        to: h.endsAt?.toISOString() ?? null,
      })),
    };
  });

  // Skład grupy zawsze zatwierdza człowiek z uprawnieniem; system niczego nie proponuje.
  crud(app, {
    path: 'groups',
    model: db.horseGroup,
    schema: groupSchema,
    write: 'facility.manage',
    remove: true,
    data: async (body, organizationId, userId) => {
      await boarded(organizationId, body.horseIds);
      return { ...body, approvedById: userId };
    },
  });

  /** Wypuszczenie na padok (paddockId) albo sprowadzenie (null). */
  route(app, 'POST', '/v1/orgs/:id/turnout', { body: turnoutSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    const my = await requireOrg(user.id, organizationId);
    if (!my.permissions.includes('facility.manage') && !my.permissions.includes('tasks.execute')) throw forbidden();
    await boarded(organizationId, body.horseIds);
    await db.$transaction(async (tx) => {
      const now = new Date();
      if (body.paddockId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`paddock:${body.paddockId}`}))`;
        const paddock = await tx.paddock.findFirst({ where: { id: body.paddockId, organizationId } });
        if (!paddock) throw notFound();
        const resting = paddock.status === 'RESTING' && (!paddock.restUntil || paddock.restUntil >= localDate());
        if (paddock.status === 'CLOSED' || resting) throw conflict('PADDOCK_CLOSED');
        const staying = await tx.paddockStay.count({ where: { paddockId: paddock.id, endsAt: null, horseId: { notIn: body.horseIds } } });
        if (staying + body.horseIds.length > paddock.capacity) throw conflict('PADDOCK_FULL');
      }
      await tx.paddockStay.updateMany({ where: { organizationId, horseId: { in: body.horseIds }, endsAt: null }, data: { endsAt: now } });
      if (body.paddockId) {
        await tx.paddockStay.createMany({
          data: body.horseIds.map((horseId) => ({ organizationId, paddockId: body.paddockId!, horseId, startsAt: now, approvedById: user.id })),
        });
      }
    });
  });

  // ---- infrastruktura

  crud(app, {
    path: 'assets',
    model: db.asset,
    schema: assetSchema,
    write: 'facility.manage',
    orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    data: async (body, organizationId) => {
      if (body.resourceId && !(await db.resource.count({ where: { id: body.resourceId, organizationId } }))) throw notFound();
      return body;
    },
  });

  async function asset(userId: string, id: string, permission?: 'facility.manage') {
    const row = await db.asset.findUnique({ where: { id } });
    if (!row) throw notFound();
    const my = await staff(userId, row.organizationId);
    if (permission && !my.permissions.includes(permission)) throw forbidden();
    return row;
  }

  route(app, 'GET', '/v1/assets/:id', {}, async ({ user, params }) => {
    const row = await asset(user.id, params.id!);
    const [history, faults, documents] = await Promise.all([
      db.maintenance.findMany({ where: { assetId: row.id }, orderBy: { date: 'desc' } }),
      db.fault.findMany({ where: { assetId: row.id }, orderBy: { createdAt: 'desc' } }),
      db.document.findMany({ where: { assetId: row.id, deletedAt: null } }),
    ]);
    return {
      history,
      faults,
      documents: documents.map((d) => ({ id: d.id, title: d.fileName })),
      totalGrosze: history.reduce((s, h) => s + (h.costGrosze ?? 0), 0),
    };
  });

  route(app, 'POST', '/v1/assets/:id/maintenance', { body: maintenanceSchema }, async ({ user, params, body }) => {
    const row = await asset(user.id, params.id!, 'facility.manage');
    const { cost, ...data } = body;
    await db.maintenance.create({ data: { ...data, costGrosze: cost, assetId: row.id, organizationId: row.organizationId, authorId: user.id } });
    if (body.kind === 'INSPECTION' && row.inspectionDays) {
      await db.asset.update({ where: { id: row.id }, data: { nextInspection: addDays(body.date, row.inspectionDays) } });
    }
  });

  route(app, 'POST', '/v1/assets/:id/documents', {}, async ({ user, params, request }) => {
    const row = await asset(user.id, params.id!, 'facility.manage');
    const { file } = await readUpload(request);
    await db.document.create({
      data: {
        assetId: row.id,
        organizationId: row.organizationId,
        uploadedById: user.id,
        category: 'DOCUMENTS',
        title: file.fileName,
        fileName: file.fileName,
        mime: file.mime,
        size: file.data.length,
        storageKey: await saveFile(file.data),
      },
    });
  });

  route(app, 'GET', '/v1/orgs/:id/faults', {}, async ({ user, params }) => {
    await staff(user.id, params.id!);
    const [faults, assets, paddocks] = await Promise.all([
      db.fault.findMany({ where: { organizationId: params.id }, orderBy: [{ status: 'desc' }, { createdAt: 'desc' }], take: 100 }),
      db.asset.findMany({ where: { organizationId: params.id } }),
      db.paddock.findMany({ where: { organizationId: params.id } }),
    ]);
    const name = await userNames(faults.map((f) => f.reportedById));
    return faults.map((f) => ({
      ...f,
      target: assets.find((a) => a.id === f.assetId)?.name ?? paddocks.find((p) => p.id === f.paddockId)?.name ?? null,
      reportedBy: name(f.reportedById),
    }));
  });

  /** Usterkę zgłasza każdy z personelu; wyłączenie z użytkowania blokuje rezerwacje. */
  route(app, 'POST', '/v1/orgs/:id/faults', { body: faultSchema }, async ({ user, params, body }) => {
    const organizationId = params.id!;
    const my = await staff(user.id, organizationId);
    const target = body.assetId ? await db.asset.findFirst({ where: { id: body.assetId, organizationId } }) : null;
    const paddock = body.paddockId ? await db.paddock.findFirst({ where: { id: body.paddockId, organizationId } }) : null;
    if ((body.assetId && !target) || (body.paddockId && !paddock)) throw notFound();
    const { until, ...data } = body;
    // Blokadę zasobu może nałożyć tylko zarządzający; zgłoszenie pracownika zostaje do decyzji.
    const blocks = body.blocksUse && my.permissions.includes('facility.manage');
    const fault = await db.fault.create({ data: { ...data, blocksUse: blocks, organizationId, reportedById: user.id } });
    if (blocks && target) await db.asset.update({ where: { id: target.id }, data: { condition: 'OUT_OF_SERVICE' } });
    if (blocks && paddock) await db.paddock.update({ where: { id: paddock.id }, data: { status: 'CLOSED' } });
    if (blocks && target?.resourceId) {
      const startsAt = new Date();
      const endsAt = until ? toUtc(`${until} 23:59`) : new Date(startsAt.getTime() + 90 * 86_400_000);
      const block = await db.availabilityBlock.create({
        data: { organizationId, resourceId: target.resourceId, startsAt, endsAt, reason: body.title, createdById: user.id },
      });
      await db.fault.update({ where: { id: fault.id }, data: { blockId: block.id } });
      const clashing = await db.booking.findMany({
        where: {
          ...occupying(),
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
          allocations: { some: { key: `resource:${target.resourceId}` } },
        },
        include: { participants: true },
      });
      for (const booking of clashing) {
        await notify([booking.createdById, ...booking.participants.map((p) => p.userId)], {
          title: 'Obiekt wyłączony z użytkowania',
          body: `${target.name}: sprawdź rezerwację ${toLocal(booking.startsAt)}`,
          link: `/bookings/${booking.id}`,
          key: `fault:${fault.id}:${booking.id}`,
        });
      }
    }
    await notify(await membersWith(organizationId, 'facility.manage'), {
      title: 'Zgłoszona usterka',
      body: `${target?.name ?? paddock?.name ?? ''} ${body.title}`.trim(),
      link: '/infrastructure',
      key: `fault-new:${fault.id}`,
    });
    return { id: fault.id };
  });

  route(app, 'POST', '/v1/faults/:id/status', { body: faultStatusSchema }, async ({ user, params, body }) => {
    const fault = await db.fault.findUnique({ where: { id: params.id } });
    if (!fault) throw notFound();
    await requireOrg(user.id, fault.organizationId, 'facility.manage');
    const done = body.status === 'DONE';
    await db.fault.update({ where: { id: fault.id }, data: { status: body.status, resolvedAt: done ? new Date() : null } });
    if (done && fault.blocksUse) {
      const others = await db.fault.count({
        where: { id: { not: fault.id }, blocksUse: true, status: { not: 'DONE' }, assetId: fault.assetId, paddockId: fault.paddockId },
      });
      if (!others) {
        if (fault.assetId) await db.asset.update({ where: { id: fault.assetId }, data: { condition: 'OK' } });
        if (fault.paddockId) await db.paddock.update({ where: { id: fault.paddockId }, data: { status: 'OPEN' } });
      }
      if (fault.blockId) {
        await db.availabilityBlock.deleteMany({ where: { id: fault.blockId } });
        await offerWaitlist(fault.organizationId);
      }
    }
    await audit(user.id, 'FAULT_STATUS', { organizationId: fault.organizationId, detail: `${fault.title}: ${body.status}` });
  });
}
