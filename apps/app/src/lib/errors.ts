import { isMessageKey, t } from '@eq/i18n';

export type AuthError = { code?: string; status?: number; message?: string };

export class AppError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export function errorMessage(error: AuthError | null | undefined): string {
  if (error?.status === 429) return t('error.rateLimit');
  const key = `error.${error?.code}`;
  if (isMessageKey(key)) return t(key);
  return t('error.generic');
}

/** Wykonuje wywołanie Better Auth i zamienia błąd na polski komunikat. */
export async function call<T>(
  request: Promise<{ data: T; error: AuthError | null }>,
): Promise<T> {
  let result: { data: T; error: AuthError | null };
  try {
    result = await request;
  } catch {
    throw new AppError(t('error.network'));
  }
  if (result.error) {
    throw new AppError(result.error.status ? errorMessage(result.error) : t('error.network'));
  }
  return result.data;
}
