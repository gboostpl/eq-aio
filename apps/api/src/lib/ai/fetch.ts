import type { FastifyInstance, FastifyRequest } from 'fastify';
import { HttpError } from '../http';

/**
 * Wywołanie własnej trasy API z sesją użytkownika. Narzędzia asystenta i zatwierdzanie
 * propozycji mają dzięki temu dokładnie te same uprawnienia i walidację co aplikacja.
 */
export async function internal<T>(app: FastifyInstance, request: FastifyRequest, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  for (const name of ['cookie', 'authorization', 'origin', 'expo-origin'] as const) {
    const value = request.headers[name];
    if (typeof value === 'string') headers[name] = value;
  }
  const response = await app.inject({ method, url, headers, remoteAddress: request.ip, ...(body !== undefined && { payload: body as object }) });
  if (response.statusCode >= 400) {
    const error = new HttpError(response.statusCode, (response.json() as { code?: string }).code ?? 'BAD_REQUEST');
    Object.assign(error, { fields: (response.json() as { fields?: unknown }).fields });
    throw error;
  }
  return response.json() as T;
}
