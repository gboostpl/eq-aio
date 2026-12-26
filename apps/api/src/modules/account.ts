import { contactSchema, onboardingSchema, preferencesSchema, pushTokenSchema, type Me, type Preferences } from '@eq/contracts';
import type { FastifyInstance } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../auth';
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

  const upsert = (userId: string, data: Record<string, string | boolean | null>) =>
    db.profile.upsert({ where: { userId }, create: { userId, ...data }, update: data });

  route(app, 'PUT', '/v1/me/onboarding', { body: onboardingSchema }, async ({ user, body }) => {
    await upsert(user.id, body);
  });
  route(app, 'PUT', '/v1/me/contact', { body: contactSchema }, async ({ user, body }) => {
    await upsert(user.id, body);
  });

  route(app, 'GET', '/v1/me/preferences', {}, async ({ user }): Promise<Preferences> => {
    const p = await db.profile.findUnique({ where: { userId: user.id } });
    return {
      emailNotifications: p?.emailNotifications ?? true,
      pushNotifications: p?.pushNotifications ?? true,
      quietFrom: p?.quietFrom ?? null,
      quietTo: p?.quietTo ?? null,
    };
  });
  route(app, 'PUT', '/v1/me/preferences', { body: preferencesSchema }, async ({ user, body }) => {
    await upsert(user.id, body);
  });
  // Token urządzenia należy do ostatnio zalogowanego na nim użytkownika.
  route(app, 'PUT', '/v1/me/push-token', { body: pushTokenSchema }, async ({ user, body, request }) => {
    const sessionId = (await auth.api.getSession({ headers: fromNodeHeaders(request.headers) }))!.session.id;
    const data = { userId: user.id, sessionId };
    await db.pushToken.upsert({ where: { token: body.token }, create: { token: body.token, ...data }, update: data });
  });
  route(app, 'DELETE', '/v1/me/push-token', { body: pushTokenSchema }, async ({ user, body }) => {
    await db.pushToken.deleteMany({ where: { token: body.token, userId: user.id } });
  });

  // Żądanie usunięcia konta trafia do operatora; realizacja uwzględnia dane, które trzeba zachować.
  const openRequest = (userId: string) => db.supportReport.findFirst({ where: { reporterId: userId, kind: 'DELETION', status: 'OPEN' } });
  route(app, 'GET', '/v1/me/deletion-request', {}, async ({ user }) => ({ requestedAt: (await openRequest(user.id))?.createdAt.toISOString() ?? null }));
  route(app, 'POST', '/v1/me/deletion-request', {}, async ({ user }) => {
    if (await openRequest(user.id)) return;
    await db.supportReport.create({ data: { reporterId: user.id, kind: 'DELETION', message: `Prośba o usunięcie konta: ${user.email}` } });
  });
  route(app, 'DELETE', '/v1/me/deletion-request', {}, async ({ user }) => {
    await db.supportReport.updateMany({
      where: { reporterId: user.id, kind: 'DELETION', status: 'OPEN' },
      data: { status: 'CLOSED', resolution: 'Wycofane przez użytkownika', resolvedAt: new Date() },
    });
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
    const [profile, memberships, expenses, messages, notifications, reports] = await Promise.all([
      db.profile.findUnique({ where: { userId: user.id } }),
      db.membership.findMany({ where: { userId: user.id }, select: { role: true, status: true, createdAt: true, organization: { select: { name: true } } } }),
      db.personalExpense.findMany({ where: { userId: user.id } }),
      db.message.findMany({ where: { authorId: user.id }, select: { body: true, createdAt: true } }),
      db.notification.findMany({ where: { userId: user.id }, select: { title: true, body: true, createdAt: true } }),
      db.supportReport.findMany({ where: { reporterId: user.id }, select: { kind: true, message: true, status: true, createdAt: true } }),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      user: { name: user.name, email: user.email },
      profile,
      memberships,
      horses,
      personalExpenses: expenses,
      messages,
      notifications,
      reports,
    };
  });
}
