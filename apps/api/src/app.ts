import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import type { PublicConfig } from '@eq/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import Fastify from 'fastify';
import { auth } from './auth';
import { db } from './db';
import { devInboxUrl, emailEnabled, env } from './env';
import { errorHandler } from './lib/http';
import { accountRoutes } from './modules/account';
import { fileRoutes } from './modules/files';
import multipart from '@fastify/multipart';
import { uploadMaxBytes } from '@eq/contracts';
import { bookingRoutes } from './modules/bookings';
import { calendarRoutes } from './modules/calendar';
import { budgetRoutes } from './modules/budget';
import { financeRoutes } from './modules/finance';
import { facilityRoutes } from './modules/facility';
import { trainingRoutes } from './modules/training';
import { aiRoutes } from './modules/ai';
import { adminRoutes } from './modules/admin';
import { saasRoutes } from './modules/saas';
import { ownershipRoutes } from './modules/ownership';
import { sportRoutes } from './modules/sport';
import { rideRoutes } from './modules/rides';
import { visitRoutes } from './modules/visits';
import { schoolRoutes } from './modules/school';
import { staffRoutes } from './modules/staff';
import { stockRoutes } from './modules/stock';
import { careRoutes } from './modules/care';
import { healthRoutes } from './modules/health';
import { messageRoutes } from './modules/messages';
import { serviceRoutes } from './modules/services';
import { stableRoutes } from './modules/stable';
import { taskRoutes } from './modules/tasks';
import { horseRoutes } from './modules/horses';
import { invitationRoutes } from './modules/invitations';
import { orgRoutes } from './modules/orgs';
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
          url: req.url.split('?')[0]?.replace(/(reset-password|files)\/[^/]+/, '$1/[ukryte]'),
        }),
      },
    },
    bodyLimit: 64 * 1024,
    // Podpisane tokeny plików są dłuższe niż domyślny limit parametru.
    routerOptions: { maxParamLength: 512 },
  });

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  await app.register(cors, {
    origin: env.WEB_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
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

  app.get('/v1/config', async (): Promise<PublicConfig> => ({ emailEnabled, devInboxUrl, supportEmail: env.SUPPORT_EMAIL ?? null }));

  app.setErrorHandler(errorHandler);
  // Rejestracja w korzeniu, aby załączniki działały we wszystkich modułach.
  await app.register(multipart, { limits: { fileSize: uploadMaxBytes, files: 1, fields: 10 } });
  fileRoutes(app);
  accountRoutes(app);
  orgRoutes(app);
  horseRoutes(app);
  invitationRoutes(app);
  stableRoutes(app);
  careRoutes(app);
  taskRoutes(app);
  healthRoutes(app);
  serviceRoutes(app);
  messageRoutes(app);
  bookingRoutes(app);
  calendarRoutes(app);
  stockRoutes(app);
  staffRoutes(app);
  facilityRoutes(app);
  financeRoutes(app);
  budgetRoutes(app);
  schoolRoutes(app);
  trainingRoutes(app);
  visitRoutes(app);
  rideRoutes(app);
  sportRoutes(app);
  ownershipRoutes(app);
  aiRoutes(app);
  saasRoutes(app);
  adminRoutes(app);

  return app;
}
