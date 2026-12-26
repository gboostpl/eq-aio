import {
  createHorseSchema,
  eventSchema,
  grantUpdateSchema,
  horseCategories,
  horseSchema,
  inviteHorseSchema,
  requestStaySchema,
  type HistoryEntry,
  type HorseAccessInfo,
  type HorseCategory,
  type HorseDetail,
  type HorseSummary,
  type RelationshipKind,
  type StayInfo,
  type TimelineEvent,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db';
import {
  activeGrant,
  activeRelation,
  audit,
  canSeeRecord,
  canShare,
  hasOwner,
  horseAccess,
  orgNames,
  orgsWith,
  recordOrgIds,
  requireHorse,
  requireOrg,
  userNames,
  type HorseAccess,
} from '../lib/access';
import { conflict, forbidden, HttpError, notFound, route } from '../lib/http';
import { requireLimit } from '../lib/entitlements';
import { signToken } from '../lib/storage';
import { toUtc } from '../lib/time';
import { createInvitation, startStay } from './invitations';

export const photoUrl = (userId: string, photoId: string | null) =>
  photoId ? `/v1/files/${signToken({ userId, documentId: photoId }, 300)}` : null;

export async function visibleHorseIds(userId: string) {
  const staff = await orgsWith(userId, 'horses.view');
  const [relations, grants] = await Promise.all([
    db.horseRelationship.findMany({
      where: { userId, ...activeRelation() },
      select: { horseId: true },
    }),
    db.sharingGrant.findMany({
      where: { AND: [activeGrant(), { OR: [{ userId }, { organizationId: { in: staff } }] }] },
      select: { horseId: true },
    }),
  ]);
  return [...new Set([...relations, ...grants].map((r) => r.horseId))];
}

export async function listHorses(userId: string, organizationId?: string): Promise<HorseSummary[]> {
  let ids = await visibleHorseIds(userId);
  if (organizationId) {
    await requireOrg(userId, organizationId, 'horses.view');
    const grants = await db.sharingGrant.findMany({
      where: { organizationId, horseId: { in: ids }, ...activeGrant() },
      select: { horseId: true },
    });
    ids = grants.map((g) => g.horseId);
  }
  const horses = await db.horse.findMany({
    where: { id: { in: ids } },
    orderBy: { name: 'asc' },
    include: {
      people: { where: { userId, ...activeRelation() } },
      stays: { where: { status: 'ACTIVE' }, include: { organization: true } },
    },
  });
  return Promise.all(
    horses.map(async (h) => {
      // Szczegóły tylko w zakresie BASIC.
      const access = (await horseAccess(userId, h.id))!;
      const basic = access.read.has('BASIC');
      return {
        id: h.id,
        name: h.name,
        breed: basic ? h.breed : null,
        relationship: (h.people[0]?.kind ?? null) as RelationshipKind | null,
        organizations: h.stays.map((s) => s.organization.name),
        photoUrl: basic ? photoUrl(userId, h.photoId) : null,
      };
    }),
  );
}

async function detail(userId: string, horseId: string): Promise<HorseDetail> {
  const access = await requireHorse(userId, horseId);
  const h = await db.horse.findUniqueOrThrow({
    where: { id: horseId },
    include: { stays: { where: { status: 'ACTIVE' }, include: { organization: true } } },
  });
  const basic = access.read.has('BASIC');
  const identity = access.read.has('IDENTITY');
  return {
    id: h.id,
    name: h.name,
    relationship: access.relationship,
    organizations: h.stays.map((s) => s.organization.name),
    photoUrl: basic ? photoUrl(userId, h.photoId) : null,
    breed: basic ? h.breed : null,
    sex: basic ? (h.sex as HorseDetail['sex']) : null,
    birthDate: basic ? h.birthDate : null,
    color: basic ? h.color : null,
    heightCm: basic ? h.heightCm : null,
    weightKg: basic ? h.weightKg : null,
    ueln: identity ? h.ueln : null,
    chip: identity ? h.chip : null,
    passport: identity ? h.passport : null,
    privateNotes: access.isOwner ? h.privateNotes : null,
    read: [...access.read],
    write: [...access.write],
    isOwner: access.isOwner,
    canShare: await canShare(horseId, access),
    hasOwner: await hasOwner(horseId),
    orgContexts: access.orgs.map(({ id, name }) => ({ id, name })),
  };
}

export function toStay(s: {
  id: string;
  horseId: string;
  organizationId: string;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
  horse: { name: string };
  organization: { name: string };
}): StayInfo {
  return {
    id: s.id,
    horseId: s.horseId,
    horseName: s.horse.name,
    organizationId: s.organizationId,
    organizationName: s.organization.name,
    status: s.status as StayInfo['status'],
    startedAt: s.startedAt?.toISOString() ?? null,
    endedAt: s.endedAt?.toISOString() ?? null,
  };
}

const stayInclude = { horse: true, organization: true } as const;

/** Organizacja, w imieniu której powstaje wpis (lub null = we własnym imieniu). */
export function writeContext(
  access: HorseAccess,
  category: HorseCategory,
  organizationId: string | null | undefined,
) {
  if (organizationId) {
    const org = access.orgs.find((o) => o.id === organizationId);
    if (!org?.write.includes(category)) throw forbidden();
    return organizationId;
  }
  if (!access.personalWrite.has(category)) throw forbidden();
  return null;
}

export async function visibleEvents(userId: string, horseId: string): Promise<TimelineEvent[]> {
  const access = await horseAccess(userId, horseId);
  const staff = await recordOrgIds(userId);
  const rows = await db.horseEvent.findMany({
    where: { horseId },
    orderBy: { occurredAt: 'desc' },
    take: 500,
  });
  const visible = rows.filter((r) => canSeeRecord(r, access, staff));
  if (!access && !visible.length) throw notFound();
  const name = await userNames(visible.map((r) => r.authorId));
  const org = await orgNames(visible.map((r) => r.organizationId));
  return visible.map((r) => ({
    id: r.id,
    category: r.category as HorseCategory,
    title: r.title,
    body: r.body,
    occurredAt: r.occurredAt.toISOString(),
    authorName: name(r.authorId),
    organizationName: org(r.organizationId),
    isPrivate: r.isPrivate,
  }));
}

export function horseRoutes(app: FastifyInstance) {
  route(
    app,
    'GET',
    '/v1/horses',
    { query: z.object({ organizationId: z.string().optional() }) },
    async ({ user, query }) => listHorses(user.id, query.organizationId),
  );

  route(
    app,
    'POST',
    '/v1/horses',
    { body: createHorseSchema, query: z.object({ force: z.string().optional() }) },
    async ({ user, body, query }) => {
      const { organizationId, ...data } = body;
      if (organizationId) await requireOrg(user.id, organizationId, 'horses.manage');
      // Sugestia duplikatu wyłącznie wśród koni już widocznych dla użytkownika; bez auto-merge.
      const ids = [data.ueln && { ueln: data.ueln }, data.chip && { chip: data.chip }].filter(
        (x): x is { ueln: string } | { chip: string } => Boolean(x),
      );
      if (!query.force && ids.length) {
        const duplicate = await db.horse.findFirst({
          where: { id: { in: await visibleHorseIds(user.id) }, OR: ids },
        });
        if (duplicate) throw conflict('POSSIBLE_DUPLICATE');
      }
      const horse = await db.horse.create({
        data: {
          ...data,
          privateNotes: organizationId ? null : data.privateNotes,
          createdById: user.id,
          ...(organizationId
            ? {
                grants: {
                  create: {
                    organizationId,
                    read: [...horseCategories],
                    write: [...horseCategories],
                    createdById: user.id,
                  },
                },
              }
            : { people: { create: { userId: user.id, kind: 'OWNER' } } }),
        },
      });
      await audit(user.id, 'HORSE_CREATED', { horseId: horse.id, organizationId, detail: horse.name });
      return { id: horse.id };
    },
  );

  route(app, 'GET', '/v1/horses/:id', {}, async ({ user, params }) => detail(user.id, params.id!));

  route(app, 'PUT', '/v1/horses/:id', { body: horseSchema }, async ({ user, params, body }) => {
    const access = await requireHorse(user.id, params.id!, { write: 'BASIC' });
    const { ueln, chip, passport, privateNotes, ...basic } = body;
    await db.horse.update({
      where: { id: params.id },
      data: {
        ...basic,
        // Pola poza zakresem zapisu zostają bez zmian.
        ...(access.write.has('IDENTITY') ? { ueln, chip, passport } : {}),
        ...(access.isOwner ? { privateNotes } : {}),
      },
    });
    await audit(user.id, 'HORSE_UPDATED', { horseId: params.id });
  });

  route(app, 'GET', '/v1/horses/:id/access', {}, async ({ user, params }): Promise<HorseAccessInfo> => {
    const horseId = params.id!;
    const access = await requireHorse(user.id, horseId);
    if (!(await canShare(horseId, access))) throw forbidden();
    const [people, grants, stays, invitations] = await Promise.all([
      db.horseRelationship.findMany({
        where: { horseId, ...activeRelation() },
        include: { user: true },
      }),
      db.sharingGrant.findMany({
        where: { horseId, ...activeGrant() },
        include: { user: true, organization: true },
      }),
      db.stay.findMany({ where: { horseId }, include: stayInclude, orderBy: { createdAt: 'desc' } }),
      db.invitation.findMany({ where: { horseId, status: 'PENDING', expiresAt: { gt: new Date() } } }),
    ]);
    return {
      people: people.map((p) => ({
        id: p.id,
        userId: p.userId,
        name: p.user.name,
        kind: p.kind as RelationshipKind,
      })),
      grants: grants.map((g) => ({
        id: g.id,
        name: g.organization?.name ?? g.user?.name ?? '—',
        isOrganization: Boolean(g.organizationId),
        read: g.read as HorseCategory[],
        write: g.write as HorseCategory[],
        expiresAt: g.expiresAt?.toISOString() ?? null,
      })),
      stays: stays.map(toStay),
      invitations: invitations.map((i) => ({
        id: i.id,
        email: i.email,
        kind: i.kind,
        expiresAt: i.expiresAt.toISOString(),
      })),
    };
  });

  async function requireSharing(userId: string, horseId: string) {
    const access = await requireHorse(userId, horseId);
    if (!(await canShare(horseId, access))) throw forbidden();
    return access;
  }

  route(app, 'PUT', '/v1/horses/:id/grants/:grantId', { body: grantUpdateSchema }, async ({ user, params, body }) => {
    await requireSharing(user.id, params.id!);
    const { count } = await db.sharingGrant.updateMany({
      where: { id: params.grantId, horseId: params.id, revokedAt: null },
      data: { read: [...new Set([...body.read, ...body.write])], write: body.write },
    });
    if (!count) throw notFound();
    await audit(user.id, 'ACCESS_CHANGED', {
      horseId: params.id,
      detail: `odczyt: ${body.read.join(', ')}; zapis: ${body.write.join(', ')}`,
    });
  });

  route(app, 'DELETE', '/v1/horses/:id/grants/:grantId', {}, async ({ user, params }) => {
    await requireSharing(user.id, params.id!);
    const grant = await db.sharingGrant.findFirst({
      where: { id: params.grantId, horseId: params.id, revokedAt: null },
    });
    if (!grant) throw notFound();
    // Odebranie dostępu ośrodkowi, w którym koń stoi, oznacza też koniec pobytu.
    if (grant.stayId) await endStay(grant.stayId);
    else await db.sharingGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
    await audit(user.id, 'ACCESS_REVOKED', {
      horseId: params.id,
      organizationId: grant.organizationId,
    });
  });

  route(app, 'DELETE', '/v1/horses/:id/people/:relationId', {}, async ({ user, params }) => {
    const access = await requireHorse(user.id, params.id!);
    const relation = await db.horseRelationship.findFirst({
      where: { id: params.relationId, horseId: params.id, ...activeRelation() },
      include: { user: true },
    });
    if (!relation) throw notFound();
    const self = relation.userId === user.id;
    if (!self && !access.isOwner) throw forbidden();
    if (!self && relation.kind === 'OWNER' && access.relationship !== 'OWNER') throw forbidden();
    if (relation.kind === 'OWNER') {
      const others = await db.horseRelationship.count({
        where: { horseId: params.id, kind: 'OWNER', id: { not: relation.id }, ...activeRelation() },
      });
      if (!others) throw conflict('LAST_OWNER');
    }
    await db.horseRelationship.update({ where: { id: relation.id }, data: { endsAt: new Date() } });
    await audit(user.id, 'PERSON_REMOVED', { horseId: params.id, detail: relation.user.name });
  });

  route(app, 'POST', '/v1/horses/:id/invitations', { body: inviteHorseSchema }, async ({ user, params, body }) => {
    const access = await requireSharing(user.id, params.id!);
    const share = body.relationship === 'SHARE';
    if (!access.isOwner) {
      // Ośrodek może jedynie zaprosić właściciela do profilu roboczego.
      if (body.relationship !== 'OWNER') throw forbidden();
    } else if (body.relationship === 'OWNER' && access.relationship !== 'OWNER') {
      throw forbidden();
    }
    if (share && !body.read.length && !body.write.length) throw new HttpError(400, 'NO_CATEGORIES');
    const accessUntil = body.accessUntil ? toUtc(body.accessUntil) : null;
    if (accessUntil && accessUntil <= new Date()) throw new HttpError(400, 'PAST_DATE');
    return createInvitation(user, {
      kind: share ? 'HORSE_SHARE' : 'HORSE_RELATION',
      email: body.email,
      horseId: params.id,
      relationship: share ? null : body.relationship,
      read: share ? [...new Set([...body.read, ...body.write])] : [],
      write: share ? body.write : [],
      accessUntil,
    });
  });

  // ---- pobyty

  route(app, 'POST', '/v1/horses/:id/stays', { body: requestStaySchema }, async ({ user, params, body }) => {
    await requireSharing(user.id, params.id!);
    const org = await db.organization.findUnique({ where: { joinCode: body.joinCode } });
    if (!org) throw notFound();
    const open = await db.stay.count({
      where: { horseId: params.id, organizationId: org.id, status: { in: ['PENDING', 'ACTIVE'] } },
    });
    if (open) throw conflict('STAY_EXISTS');
    await db.stay.create({
      data: {
        horseId: params.id!,
        organizationId: org.id,
        status: 'PENDING',
        requestedById: user.id,
        requestedRead: [...new Set(['BASIC', ...body.read, ...body.write])],
        requestedWrite: body.write,
      },
    });
    await audit(user.id, 'STAY_REQUESTED', { horseId: params.id, organizationId: org.id });
    return { organizationName: org.name };
  });

  route(app, 'GET', '/v1/orgs/:id/stays', {}, async ({ user, params }): Promise<StayInfo[]> => {
    await requireOrg(user.id, params.id!, 'horses.view');
    const stays = await db.stay.findMany({
      where: { organizationId: params.id },
      include: stayInclude,
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return stays.map(toStay);
  });

  route(app, 'POST', '/v1/stays/:id/decide', { body: z.object({ accept: z.boolean() }) }, async ({ user, params, body }) => {
    const stay = await db.stay.findFirst({ where: { id: params.id, status: 'PENDING' } });
    if (!stay) throw notFound();
    await requireOrg(user.id, stay.organizationId, 'horses.manage');
    if (!body.accept) {
      await db.stay.update({ where: { id: stay.id }, data: { status: 'REJECTED' } });
    } else {
      // Zgoda z chwili wniosku – wnioskujący musi nadal móc udostępniać.
      const requester = await horseAccess(stay.requestedById, stay.horseId);
      if (!requester || !(await canShare(stay.horseId, requester))) {
        throw new HttpError(410, 'INVITATION_OUTDATED');
      }
      await requireLimit({ organizationId: stay.organizationId }, 'horses');
      await db.$transaction((tx) =>
        startStay(tx, {
          horseId: stay.horseId,
          organizationId: stay.organizationId,
          userId: stay.requestedById,
          read: stay.requestedRead,
          write: stay.requestedWrite,
          stayId: stay.id,
        }),
      );
    }
    await audit(user.id, body.accept ? 'STAY_STARTED' : 'STAY_REJECTED', {
      horseId: stay.horseId,
      organizationId: stay.organizationId,
    });
  });

  route(app, 'POST', '/v1/stays/:id/end', {}, async ({ user, params }) => {
    const stay = await db.stay.findFirst({
      where: { id: params.id, status: { in: ['ACTIVE', 'PENDING'] } },
    });
    if (!stay) throw notFound();
    const orgSide = (await orgsWith(user.id, 'horses.manage')).includes(stay.organizationId);
    if (!orgSide) {
      const access = await horseAccess(user.id, stay.horseId);
      if (!access) throw notFound();
      if (!access.isOwner) throw forbidden();
    }
    await endStay(stay.id);
    await audit(user.id, 'STAY_ENDED', {
      horseId: stay.horseId,
      organizationId: stay.organizationId,
    });
  });

  // ---- historia

  route(app, 'GET', '/v1/horses/:id/events', {}, async ({ user, params }) =>
    visibleEvents(user.id, params.id!),
  );

  route(app, 'POST', '/v1/horses/:id/events', { body: eventSchema }, async ({ user, params, body }) => {
    const access = await requireHorse(user.id, params.id!);
    const organizationId = writeContext(access, body.category, body.organizationId);
    await db.horseEvent.create({
      data: {
        horseId: params.id!,
        organizationId,
        authorId: user.id,
        category: body.category,
        title: body.title,
        body: body.body,
        // "Prywatny" ma sens dla właściciela albo jako notatka wewnętrzna ośrodka.
        isPrivate: body.isPrivate && (Boolean(organizationId) || access.isOwner),
        occurredAt: toUtc(body.occurredAt),
      },
    });
  });

  route(app, 'GET', '/v1/horses/:id/history', {}, async ({ user, params }): Promise<HistoryEntry[]> => {
    const access = await requireHorse(user.id, params.id!);
    if (!access.isOwner) throw forbidden();
    const rows = await db.auditEvent.findMany({
      // Po przekazaniu kartoteki nowy właściciel widzi historię dostępu od przejęcia.
      where: { horseId: params.id, createdAt: { gte: (await db.ownershipTransfer.findFirst({ where: { horseId: params.id, toUserId: user.id, status: 'ACCEPTED' }, orderBy: { decidedAt: 'desc' } }))?.decidedAt ?? new Date(0) } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const name = await userNames(rows.map((r) => r.actorId));
    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      actorName: name(r.actorId),
      detail: r.detail,
      createdAt: r.createdAt.toISOString(),
    }));
  });
}

export async function endStay(stayId: string) {
  const now = new Date();
  const stay = await db.stay.findUniqueOrThrow({ where: { id: stayId } });
  await db.$transaction([
    db.stay.update({ where: { id: stayId }, data: { status: 'ENDED', endedAt: now } }),
    db.sharingGrant.updateMany({ where: { stayId, revokedAt: null }, data: { revokedAt: now } }),
    db.boxAssignment.updateMany({ where: { stayId, endsAt: null }, data: { endsAt: now } }),
    db.carePlan.updateMany({ where: { stayId, status: 'APPROVED' }, data: { status: 'SUPERSEDED' } }),
    db.serviceOrder.updateMany({
      where: {
        horseId: stay.horseId,
        organizationId: stay.organizationId,
        status: { in: ['SUBMITTED', 'ACCEPTED'] },
      },
      data: { status: 'CANCELLED' },
    }),
    db.task.updateMany({
      where: { organizationId: stay.organizationId, horseId: stay.horseId, status: 'OPEN' },
      data: { status: 'CANCELLED' },
    }),
  ]);
}
