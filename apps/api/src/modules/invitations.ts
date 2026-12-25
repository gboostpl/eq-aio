import {
  acceptInvitationSchema,
  rolePermissions,
  type HorseCategory,
  type InvitationInfo,
  type OrgRole,
} from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { emailEnabled, env } from '../env';
import {
  activeRelation,
  audit,
  canShare,
  horseAccess,
  hasOwner,
  orgNames,
  requireOrg,
  userNames,
} from '../lib/access';
import { conflict, forbidden, HttpError, notFound, route, type User } from '../lib/http';
import { sendMail } from '../mail';

const DAYS_VALID = 14;

type NewInvitation = {
  kind: InvitationInfo['kind'];
  email: string;
  organizationId?: string | null;
  horseId?: string | null;
  role?: string | null;
  relationship?: string | null;
  read?: string[];
  write?: string[];
  accessUntil?: Date | null;
};

/** Zaproszenie dopasowane po potwierdzonym adresie e-mail; e-mail to tylko powiadomienie. */
export async function createInvitation(user: User, data: NewInvitation) {
  const invitation = await db.invitation.create({
    data: {
      read: [],
      write: [],
      ...data,
      createdById: user.id,
      expiresAt: new Date(Date.now() + DAYS_VALID * 86_400_000),
    },
  });
  await audit(user.id, 'INVITED', {
    organizationId: data.organizationId,
    horseId: data.horseId,
    detail: `${data.email} (${data.kind})`,
  });
  let emailSent = false;
  if (emailEnabled) {
    try {
      await sendMail(
        data.email,
        'Zaproszenie do EQ-AIO',
        `${user.name} zaprasza Cię w EQ-AIO. Zaloguj się na ten adres e-mail, aby przyjąć zaproszenie:`,
        `${env.WEB_ORIGINS[0]}/invitations`,
      );
      emailSent = true;
    } catch {
      // Zaproszenie i tak czeka w aplikacji; informujemy, że e-mail nie wyszedł.
    }
  }
  return { id: invitation.id, emailSent };
}

export const pendingFor = (email: string) => ({
  email: email.toLowerCase(),
  status: 'PENDING',
  expiresAt: { gt: new Date() },
});

async function mine(user: User, id: string) {
  const invitation = await db.invitation.findFirst({ where: { id, ...pendingFor(user.email) } });
  if (!invitation) throw notFound();
  return invitation;
}

/** Zapraszający musi nadal mieć prawo, które oferował w chwili wysłania. */
async function assertStillAllowed(invitation: {
  kind: string;
  createdById: string;
  organizationId: string | null;
  horseId: string | null;
}) {
  const gone = new HttpError(410, 'INVITATION_OUTDATED');
  if (invitation.kind === 'MEMBER' || invitation.kind === 'STAY') {
    const permission = invitation.kind === 'MEMBER' ? 'members.manage' : 'horses.manage';
    await requireOrg(invitation.createdById, invitation.organizationId!, permission).catch(() => {
      throw gone;
    });
    return;
  }
  const access = await horseAccess(invitation.createdById, invitation.horseId!);
  if (!access || !(await canShare(invitation.horseId!, access))) throw gone;
}

export function invitationRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/invitations', {}, async ({ user }): Promise<InvitationInfo[]> => {
    const rows = await db.invitation.findMany({
      where: pendingFor(user.email),
      orderBy: { createdAt: 'desc' },
    });
    const name = await userNames(rows.map((r) => r.createdById));
    const org = await orgNames(rows.map((r) => r.organizationId));
    const horses = await db.horse.findMany({
      where: { id: { in: rows.flatMap((r) => (r.horseId ? [r.horseId] : [])) } },
      select: { id: true, name: true },
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as InvitationInfo['kind'],
      fromName: name(r.createdById),
      organizationName: org(r.organizationId),
      horseName: horses.find((h) => h.id === r.horseId)?.name ?? null,
      role: r.role as OrgRole | null,
      relationship: r.relationship as InvitationInfo['relationship'],
      read: r.read as HorseCategory[],
      write: r.write as HorseCategory[],
      expiresAt: r.expiresAt.toISOString(),
    }));
  });

  route(app, 'POST', '/v1/invitations/:id/decline', {}, async ({ user, params }) => {
    const invitation = await mine(user, params.id!);
    await db.invitation.update({ where: { id: invitation.id }, data: { status: 'DECLINED' } });
  });

  route(app, 'DELETE', '/v1/invitations/:id', {}, async ({ user, params }) => {
    const invitation = await db.invitation.findFirst({
      where: { id: params.id, status: 'PENDING' },
    });
    if (!invitation) throw notFound();
    if (invitation.createdById !== user.id) {
      if (invitation.horseId) {
        const access = await horseAccess(user.id, invitation.horseId);
        if (!access || !(await canShare(invitation.horseId, access))) throw notFound();
      } else {
        await requireOrg(user.id, invitation.organizationId!, 'members.manage');
      }
    }
    await db.invitation.update({ where: { id: invitation.id }, data: { status: 'REVOKED' } });
    await audit(user.id, 'INVITATION_REVOKED', {
      organizationId: invitation.organizationId,
      horseId: invitation.horseId,
      detail: invitation.email,
    });
  });

  route(app, 'POST', '/v1/invitations/:id/accept', { body: acceptInvitationSchema }, async ({ user, params, body }) => {
    const invitation = await mine(user, params.id!);
    await assertStillAllowed(invitation);
    const { organizationId, horseId } = invitation;

    let stayHorseId: string | null = null;
    if (invitation.kind === 'STAY') {
      if (body.horseId) {
        const access = await horseAccess(user.id, body.horseId);
        if (!access || !(await canShare(body.horseId, access))) throw forbidden();
        stayHorseId = body.horseId;
      } else if (!body.newHorseName) {
        throw new HttpError(400, 'HORSE_REQUIRED');
      }
    }
    if (invitation.relationship === 'OWNER' && (await hasOwner(horseId!))) {
      throw conflict('HORSE_HAS_OWNER');
    }

    await db.$transaction(async (tx) => {
      // Jednorazowość: tylko jedno żądanie zmieni status.
      const { count } = await tx.invitation.updateMany({
        where: { id: invitation.id, status: 'PENDING' },
        data: { status: 'ACCEPTED' },
      });
      if (!count) throw conflict('INVITATION_USED');

      if (invitation.kind === 'MEMBER') {
        const role = invitation.role as OrgRole;
        const data = {
          role,
          permissions: [...rolePermissions[role]],
          status: 'ACTIVE',
          endedAt: null,
        };
        const key = { organizationId: organizationId!, userId: user.id };
        const existing = await tx.membership.findUnique({ where: { organizationId_userId: key } });
        // Przyjęcie zaproszenia nie degraduje aktywnego członka.
        if (existing?.status !== 'ACTIVE') {
          await tx.membership.upsert({
            where: { organizationId_userId: key },
            create: { ...key, ...data },
            update: data,
          });
        }
      } else if (invitation.kind === 'HORSE_SHARE') {
        await tx.sharingGrant.create({
          data: {
            horseId: horseId!,
            userId: user.id,
            read: invitation.read,
            write: invitation.write,
            expiresAt: invitation.accessUntil,
            createdById: invitation.createdById,
          },
        });
      } else if (invitation.kind === 'HORSE_RELATION') {
        const exists = await tx.horseRelationship.count({
          where: {
            horseId: horseId!,
            userId: user.id,
            kind: invitation.relationship!,
            ...activeRelation(),
          },
        });
        if (!exists) {
          await tx.horseRelationship.create({
            data: {
              horseId: horseId!,
              userId: user.id,
              kind: invitation.relationship!,
              endsAt: invitation.accessUntil,
            },
          });
        }
      } else {
        stayHorseId ??= (
          await tx.horse.create({
            data: {
              name: body.newHorseName!,
              createdById: user.id,
              people: { create: { userId: user.id, kind: 'OWNER' } },
            },
          })
        ).id;
        await startStay(tx, {
          horseId: stayHorseId,
          organizationId: organizationId!,
          userId: user.id,
          read: [...new Set(['BASIC', ...body.read, ...body.write])],
          write: body.write,
        });
      }
      await tx.auditEvent.create({
        data: {
          actorId: user.id,
          action: 'INVITATION_ACCEPTED',
          organizationId,
          horseId: horseId ?? stayHorseId,
          detail: invitation.kind,
        },
      });
    });
    return { horseId: horseId ?? stayHorseId, organizationId };
  });
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** Aktywuje pobyt (istniejący wniosek lub nowy) i udostępnienie dla ośrodka. */
export async function startStay(
  tx: Tx,
  input: {
    horseId: string;
    organizationId: string;
    userId: string;
    read: string[];
    write: string[];
    stayId?: string;
  },
) {
  const { horseId, organizationId, userId, read, write } = input;
  // Blokada na konia: dwa równoległe przyjęcia nie utworzą dwóch aktywnych pobytów.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stay:${horseId}`}))`;
  const active = await tx.stay.count({ where: { horseId, organizationId, status: 'ACTIVE' } });
  if (active) throw conflict('STAY_EXISTS');
  const data = { status: 'ACTIVE', startedAt: new Date() };
  const stay = input.stayId
    ? await tx.stay.update({ where: { id: input.stayId }, data })
    : await tx.stay.create({
        data: {
          ...data,
          horseId,
          organizationId,
          requestedById: userId,
          requestedRead: read,
          requestedWrite: write,
        },
      });
  // Profil roboczy ośrodka miał grant bez pobytu – zastępuje go grant pobytu.
  await tx.sharingGrant.updateMany({
    where: { horseId, organizationId, stayId: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await tx.sharingGrant.create({
    data: { horseId, organizationId, stayId: stay.id, read, write, createdById: userId },
  });
  // Właściciele stają się klientami ośrodka (bez uprawnień), żeby móc pisać i dostawać ogłoszenia.
  const owners = await tx.horseRelationship.findMany({
    where: { horseId, kind: { in: ['OWNER', 'CO_OWNER', 'LESSEE'] } },
    select: { userId: true },
  });
  const ids = owners.map((o) => o.userId);
  await tx.membership.createMany({
    data: ids.map((id) => ({ organizationId, userId: id, role: 'CLIENT', status: 'ACTIVE' })),
    skipDuplicates: true,
  });
  await tx.membership.updateMany({
    where: { organizationId, userId: { in: ids }, status: { not: 'ACTIVE' } },
    data: { role: 'CLIENT', permissions: [], status: 'ACTIVE' },
  });
  return stay;
}
