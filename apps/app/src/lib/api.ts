import { meSchema, publicConfigSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useQuery } from '@tanstack/react-query';
import { authClient, sessionRequestInit } from './auth-client';
import { API_URL } from './config';
import { AppError } from './errors';

async function get(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new AppError(t('error.network'));
  }
  if (response.status === 401) {
    // Sesja unieważniona po stronie serwera – odśwież stan, aby wrócić do logowania.
    void authClient.getSession({ query: { disableCookieCache: true } });
    throw new AppError(t('error.sessionExpired'));
  }
  if (!response.ok) throw new AppError(t('error.generic'));
  return response.json();
}

export function useMe(userId: string | undefined) {
  return useQuery({
    queryKey: ['me', userId],
    enabled: Boolean(userId),
    queryFn: async () => meSchema.parse(await get('/v1/me', await sessionRequestInit())),
  });
}

export function usePublicConfig() {
  return useQuery({
    queryKey: ['config'],
    staleTime: 5 * 60_000,
    queryFn: async () => publicConfigSchema.parse(await get('/v1/config')),
  });
}
