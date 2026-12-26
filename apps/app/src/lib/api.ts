import { publicConfigSchema, type Me } from '@eq/contracts';
import { isMessageKey, t } from '@eq/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authClient, sessionRequestInit } from './auth-client';
import { API_URL } from './config';
import { AppError } from './errors';
import { cacheDrop, cacheGet, cachePut, setOffline } from './offline';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const session = await sessionRequestInit();
  const form = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...session,
      method,
      headers: {
        ...(session.headers as Record<string, string> | undefined),
        ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    setOffline(true);
    const cached = method === 'GET' ? await cacheGet<T>(path) : null;
    if (cached !== null) return cached;
    throw new AppError(t('error.network'), 'NETWORK');
  }
  setOffline(false);
  // Cofnięty dostęp usuwa kopię offline.
  if (method === 'GET' && (response.status === 403 || response.status === 404)) await cacheDrop(path);
  if (response.status === 401) {
    // Sesja unieważniona po stronie serwera – odśwież stan, aby wrócić do logowania.
    void authClient.getSession({ query: { disableCookieCache: true } });
    throw new AppError(t('error.sessionExpired'), 'SESSION');
  }
  const data = (await response.json().catch(() => null)) as
    | (T & { code?: string; fields?: Record<string, string> })
    | null;
  if (!response.ok || data === null) {
    const key = `error.${data?.code}`;
    const field = Object.values(data?.fields ?? {})[0];
    if (field && isMessageKey(field)) throw new AppError(t(field), data?.code, data?.fields);
    throw new AppError(isMessageKey(key) ? t(key) : t('error.generic'), data?.code);
  }
  if (method === 'GET') await cachePut(path, data);
  return data;
}

/** Dane z API; `null` wstrzymuje zapytanie. Klucz zawiera użytkownika, więc cache się nie miesza. */
export function useApi<T>(path: string | null) {
  const { data: session } = authClient.useSession();
  return useQuery({
    queryKey: ['api', session?.user.id, path],
    enabled: Boolean(path && session),
    queryFn: () => api<T>('GET', path!),
  });
}

/** Zapis, po którym odświeżamy wszystkie dane (uprawnienia mogą zmienić cokolwiek). */
export function useAction<V = void, R = unknown>(action: (values: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['api'] }),
  });
}

export const useMe = () => useApi<Me>('/v1/me');

export function usePublicConfig() {
  return useQuery({
    queryKey: ['config'],
    staleTime: 5 * 60_000,
    queryFn: async () => publicConfigSchema.parse(await api('GET', '/v1/config')),
  });
}
