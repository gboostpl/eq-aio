import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import type { Me, PublicConfig } from '@eq/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import Fastify from 'fastify';
import { auth } from './auth';
import { db } from './db';
import { devInboxUrl, emailEnabled, env } from './env';
import { mailAvailable } from './mail';

// Better Auth wysyła w tle i zgłasza sukces nawet przy awarii poczty – sprawdzamy ją przed.
// Sprawdzenie nie zależy od adresu, więc nie ujawnia, czy konto istnieje.
const needsMail =
  /^\/v1\/auth\/(sign-up\/email|request-password-reset|send-verification-email)(\?|$)/;

export async function buildApp() {
  const app = Fastify({
    logger: {
      // Tokeny z linków e-mail nie mogą trafiać do logów.
      serializers: {
        req: (req) => ({
          method: req.method,
          url: req.url.split('?')[0]?.replace(/(reset-password)\/[^/]+/, '$1/[ukryte]'),
        }),
      },
    },
    bodyLimit: 64 * 1024,
  });

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  await app.register(cors, {
    origin: env.WEB_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  app.route({
    method: ['GET', 'POST'],
    url: '/v1/auth/*',
    async handler(request, reply) {
      if (emailEnabled && needsMail.test(request.url) && !(await mailAvailable())) {
        app.log.error('SMTP niedostępny – żądanie odrzucone');
        return reply.status(503).send({ code: 'EMAIL_UNAVAILABLE' });
      }
      const headers = fromNodeHeaders(request.headers);
      headers.set('x-eq-client-ip', request.ip);
      const response = await auth.handler(
        new Request(new URL(request.url, env.API_URL), {
          method: request.method,
          headers,
          body: request.body === undefined ? undefined : JSON.stringify(request.body),
        }),
      );
      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });

  app.get('/health', async (_request, reply) => {
    try {
      await db.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'ok' };
    } catch (error) {
      app.log.error(error, 'health: baza niedostępna');
      return reply.status(503).send({ status: 'error', database: 'unavailable' });
    }
  });

  app.get('/v1/config', async (): Promise<PublicConfig> => ({ emailEnabled, devInboxUrl }));

  app.get('/v1/me', async (request, reply) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) return reply.status(401).send({ code: 'UNAUTHORIZED' });
    const { user } = session;
    const activeSessions = await db.session.count({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
    });
    const body: Me = {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt.toISOString(),
      },
      activeSessions,
    };
    reply.header('cache-control', 'no-store');
    return body;
  });

  return app;
}
