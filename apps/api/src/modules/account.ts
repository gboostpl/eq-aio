import { contactSchema, onboardingSchema, type Me } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { db } from '../db';
import { route } from '../lib/http';
import { horseAccess } from '../lib/access';
import { visibleDocuments } from './files';
import { visibleEvents, visibleHorseIds } from './horses';
import { pendingFor } from './invitations';
import { toMembership } from './orgs';

export function accountRoutes(app: FastifyInstance) {
  route(app, 'GET', '/v1/me', {}, async ({ user }): Promise<Me> => {
    const [activeSessions, profile, memberships, invitations] = await Promise.all([
      db.session.count({ where: { userId: user.id, expiresAt: { gt: new Date() } } }),
      db.profile.findUnique({ where: { userId: user.id } }),
      db.membership.findMany({
        where: { userId: user.id, status: { in: ['ACTIVE', 'PENDING'] } },
        include: { organization: true },
        orderBy: { createdAt: 'asc' },
      }),
      db.invitation.count({ where: pendingFor(user.email) }),
    ]);
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt.toISOString(),
      },
      activeSessions,
      intent: profile?.intent ?? null,
      phone: profile?.phone ?? null,
      emergencyName: profile?.emergencyName ?? null,
      emergencyPhone: profile?.emergencyPhone ?? null,
      memberships: memberships.map(toMembership),
      invitations,
      notifications: await db.notification.count({ where: { userId: user.id, readAt: null } }),
    };
  });

  const upsert = (userId: string, data: Record<string, string | null>) =>
    db.profile.upsert({ where: { userId }, create: { userId, ...data }, update: data });

  route(app, 'PUT', '/v1/me/onboarding', { body: onboardingSchema }, async ({ user, body }) => {
    await upsert(user.id, body);
  });
  route(app, 'PUT', '/v1/me/contact', { body: contactSchema }, async ({ user, body }) => {
    await upsert(user.id, body);
  });

  // Eksport własnych danych: tylko to, co użytkownik i tak widzi.
  route(app, 'GET', '/v1/me/export', {}, async ({ user }) => {
    const ids = await visibleHorseIds(user.id);
    const horses = await Promise.all(
      ids.map(async (id) => {
        const access = (await horseAccess(user.id, id))!;
        const h = await db.horse.findUniqueOrThrow({ where: { id } });
        return {
          id,
          name: h.name,
          ...(access.read.has('BASIC') && {
            breed: h.breed,
            sex: h.sex,
            birthDate: h.birthDate,
            color: h.color,
            heightCm: h.heightCm,
            weightKg: h.weightKg,
          }),
          ...(access.read.has('IDENTITY') && { ueln: h.ueln, chip: h.chip, passport: h.passport }),
          ...(access.isOwner && { privateNotes: h.privateNotes }),
          events: await visibleEvents(user.id, id),
          documents: await visibleDocuments(user.id, id),
        };
      }),
    );
    return {
      exportedAt: new Date().toISOString(),
      user: { name: user.name, email: user.email },
      horses,
    };
  });
}
