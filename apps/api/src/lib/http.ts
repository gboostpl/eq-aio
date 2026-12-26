import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import { auth } from '../auth';
import { emailEnabled, env } from '../env';
import { gate } from './gate';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
export const notFound = () => new HttpError(404, 'NOT_FOUND');
export const forbidden = () => new HttpError(403, 'FORBIDDEN');
export const conflict = (code: string) => new HttpError(409, code);

export type User = { id: string; name: string; email: string; createdAt: Date; emailVerified: boolean };

type Context<B, Q> = {
  user: User;
  body: B;
  query: Q;
  params: Record<string, string>;
  request: FastifyRequest;
  reply: FastifyReply;
};

type Options<B, Q> = { body?: z.ZodType<B>; query?: z.ZodType<Q> };

export async function sessionUser(request: FastifyRequest): Promise<User> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!session) throw new HttpError(401, 'UNAUTHORIZED');
  // Z włączoną pocztą tylko potwierdzony adres może przyjmować zaproszenia i tworzyć dane.
  if (emailEnabled && !session.user.emailVerified) throw new HttpError(403, 'EMAIL_NOT_VERIFIED');
  return session.user;
}

function parse<T>(schema: z.ZodType<T> | undefined, value: unknown): T {
  if (!schema) return undefined as T;
  return schema.parse(value ?? {});
}

/** Każda trasa wymaga sesji; mutacje z przeglądarki dodatkowo dozwolonego Origin (CSRF). */
export function route<B = undefined, Q = undefined>(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  options: Options<B, Q>,
  handler: (context: Context<B, Q>) => Promise<unknown>,
) {
  app.route({
    method,
    url,
    async handler(request, reply) {
      const { origin } = request.headers;
      if (method !== 'GET' && origin && !env.WEB_ORIGINS.includes(origin)) {
        throw new HttpError(403, 'INVALID_ORIGIN');
      }
      const user = await sessionUser(request);
      reply.header('cache-control', 'no-store');
      const params = request.params as Record<string, string>;
      const body = parse(options.body, request.body);
      // Uprawnienie abonamentowe (funkcja i limit) – dostęp do danych sprawdza dalej sam handler.
      await gate({ method, url, userId: user.id, params });
      const result = await handler({
        user,
        body,
        query: parse(options.query, request.query),
        params,
        request,
        reply,
      });
      return result === undefined ? { ok: true } : result;
    },
  });
}

export function errorHandler(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (error instanceof HttpError) return reply.status(error.status).send({ code: error.code });
  if (error instanceof z.ZodError) {
    const fields = Object.fromEntries(error.issues.map((i) => [i.path.join('.'), i.message]));
    return reply.status(400).send({ code: 'VALIDATION', fields });
  }
  const status = (error as { statusCode?: number }).statusCode;
  if (status && status < 500) return reply.status(status).send({ code: 'BAD_REQUEST' });
  request.log.error(error);
  return reply.status(500).send({ code: 'INTERNAL' });
}
