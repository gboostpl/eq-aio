import {
  inviteMemberSchema,
  inviteStaySchema,
  joinSchema,
  locationSchema,
  memberUpdateSchema,
  orgSchema,
  rolePermissions,
  type HistoryEntry,
  type Member,
  type OrgDetail,
  type OrgPermission,
  type OrgRole,
} from '@eq/contracts';
import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { audit, requireOrg, userNames } from '../lib/access';
import { conflict, forbidden, notFound, route } from '../lib/http';
import { createInvitation } from './invitations';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const joinCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

export function toMembership(m: {
  id: string;
  organizationId: string;
  role: string;
  permissions: string[];
  status: string;
  organization: { name: string };
}) {
  return {
    id: m.id,
    organizationId: m.organizationId,
    organizationName: m.organization.name,
    role: m.role as OrgRole,
    permissions: m.permissions as OrgPermission[],
    status: m.status as 'PENDING' | 'ACTIVE',
  };
}

async function lastOwner(organizationId: string, membershipId: string) {
  const others = await db.membership.count({
    where: { organizationId, status: 'ACTIVE', role: 'OWNER', id: { not: membershipId } },
  });
  return others === 0;
}

export function orgRoutes(app: FastifyInstance) {
  route(app, 'POST', '/v1/orgs', { body: orgSchema }, async ({ user, body }) => {
    const org = await db.organization.create({
      data: {
        ...body,
        joinCode: joinCode(),
        memberships: {
          create: { userId: user.id, role: 'OWNER', permissions: [...rolePermissions.OWNER] },
        },
        locations: { create: { name: body.name } },
      },
    });
    await audit(user.id, 'ORG_CREATED', { organizationId: org.id, detail: org.name });
    return { id: org.id };
  });

  route(app, 'GET', '/v1/orgs/:id', {}, async ({ user, params }): Promise<OrgDetail> => {
    const my = await requireOrg(user.id, params.id!);
    const locations = await db.location.findMany({
      where: { organizationId: my.organizationId },
      orderBy: { name: 'asc' },
    });
    const { organization: org } = my;
    return {
      id: org.id,
      name: org.name,
      type: org.type as OrgDetail['type'],
      phone: org.phone,
      email: org.email,
      joinCode: my.permissions.includes('members.manage') ? org.joinCode : null,
      my: toMembership(my),
      locations: locations.map(({ id, name, address }) => ({ id, name, address })),
    };
  });

  route(app, 'PUT', '/v1/orgs/:id', { body: orgSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'org.manage');
    await db.organization.update({ where: { id: params.id }, data: body });
    await audit(user.id, 'ORG_UPDATED', { organizationId: params.id });
  });

  route(app, 'POST', '/v1/orgs/:id/locations', { body: locationSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'org.manage');
    await db.location.create({ data: { ...body, organizationId: params.id! } });
    await audit(user.id, 'LOCATION_CREATED', { organizationId: params.id, detail: body.name });
  });

  route(app, 'PUT', '/v1/orgs/:id/locations/:locationId', { body: locationSchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'org.manage');
    const { count } = await db.location.updateMany({
      where: { id: params.locationId, organizationId: params.id },
      data: body,
    });
    if (!count) throw notFound();
    await audit(user.id, 'LOCATION_UPDATED', { organizationId: params.id, detail: body.name });
  });

  route(app, 'POST', '/v1/orgs/join', { body: joinSchema }, async ({ user, body }) => {
    const org = await db.organization.findUnique({ where: { joinCode: body.joinCode } });
    if (!org) throw notFound();
    const key = { organizationId: org.id, userId: user.id };
    const existing = await db.membership.findUnique({ where: { organizationId_userId: key } });
    if (existing && existing.status !== 'ENDED') throw conflict('ALREADY_MEMBER');
    const data = { role: 'CLIENT', permissions: [], status: 'PENDING', endedAt: null };
    await db.membership.upsert({
      where: { organizationId_userId: key },
      create: { ...key, ...data },
      update: data,
    });
    await audit(user.id, 'JOIN_REQUESTED', { organizationId: org.id });
    return { organizationName: org.name };
  });

  route(app, 'GET', '/v1/orgs/:id/members', {}, async ({ user, params }): Promise<Member[]> => {
    const my = await requireOrg(user.id, params.id!);
    const manage = my.permissions.includes('members.manage');
    // Personel potrzebuje nazwisk zespołu; klienci widzą tylko siebie.
    if (!manage && !my.permissions.includes('horses.view')) throw forbidden();
    const rows = await db.membership.findMany({
      where: {
        organizationId: params.id,
        status: manage ? { in: ['ACTIVE', 'PENDING'] } : 'ACTIVE',
      },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((m) => ({
      id: m.id,
      userId: m.userId,
      name: m.user.name,
      email: manage ? m.user.email : '',
      role: m.role as OrgRole,
      permissions: m.permissions as OrgPermission[],
      status: m.status as Member['status'],
    }));
  });

  route(app, 'PUT', '/v1/orgs/:id/members/:memberId', { body: memberUpdateSchema }, async ({ user, params, body }) => {
    const my = await requireOrg(user.id, params.id!, 'members.manage');
    const target = await db.membership.findFirst({
      where: { id: params.memberId, organizationId: params.id, status: { not: 'ENDED' } },
      include: { user: true },
    });
    if (!target) throw notFound();
    const permissions = body.permissions ?? [...rolePermissions[body.role]];
    // Nie można nadać więcej, niż samemu się ma, ani ruszać właściciela bez bycia właścicielem.
    const escalation =
      permissions.some((p) => !my.permissions.includes(p)) ||
      (my.role !== 'OWNER' && (body.role === 'OWNER' || target.role === 'OWNER'));
    if (escalation) throw forbidden();
    if (target.role === 'OWNER' && body.role !== 'OWNER' && (await lastOwner(params.id!, target.id))) {
      throw conflict('LAST_OWNER');
    }
    await db.membership.update({
      where: { id: target.id },
      data: { role: body.role, permissions, status: 'ACTIVE' },
    });
    await audit(user.id, target.status === 'PENDING' ? 'MEMBER_APPROVED' : 'MEMBER_UPDATED', {
      organizationId: params.id,
      detail: `${target.user.name}: ${body.role} [${permissions.join(', ')}]`,
    });
  });

  route(app, 'DELETE', '/v1/orgs/:id/members/:memberId', {}, async ({ user, params }) => {
    const my = await db.membership.findUnique({
      where: { organizationId_userId: { organizationId: params.id!, userId: user.id } },
    });
    const self = my?.id === params.memberId && my.status !== 'ENDED';
    const manager = self ? null : await requireOrg(user.id, params.id!, 'members.manage');
    const target = await db.membership.findFirst({
      where: { id: params.memberId, organizationId: params.id, status: { not: 'ENDED' } },
      include: { user: true },
    });
    if (!target) throw notFound();
    if (target.role === 'OWNER') {
      if (manager && manager.role !== 'OWNER') throw forbidden();
      if (await lastOwner(params.id!, target.id)) throw conflict('LAST_OWNER');
    }
    await db.membership.update({
      where: { id: target.id },
      data: { status: 'ENDED', permissions: [], endedAt: new Date() },
    });
    await audit(user.id, 'MEMBER_REMOVED', { organizationId: params.id, detail: target.user.name });
  });

  route(app, 'POST', '/v1/orgs/:id/invitations', { body: inviteMemberSchema }, async ({ user, params, body }) => {
    const my = await requireOrg(user.id, params.id!, 'members.manage');
    const permissions = rolePermissions[body.role];
    if (body.role === 'OWNER' && my.role !== 'OWNER') throw forbidden();
    if (permissions.some((p) => !my.permissions.includes(p))) throw forbidden();
    return createInvitation(user, {
      kind: 'MEMBER',
      email: body.email,
      organizationId: params.id,
      role: body.role,
    });
  });

  route(app, 'POST', '/v1/orgs/:id/stay-invitations', { body: inviteStaySchema }, async ({ user, params, body }) => {
    await requireOrg(user.id, params.id!, 'horses.manage');
    return createInvitation(user, { kind: 'STAY', email: body.email, organizationId: params.id });
  });

  route(app, 'GET', '/v1/orgs/:id/history', {}, async ({ user, params }): Promise<HistoryEntry[]> => {
    await requireOrg(user.id, params.id!, 'members.manage');
    const rows = await db.auditEvent.findMany({
      where: { organizationId: params.id },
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
