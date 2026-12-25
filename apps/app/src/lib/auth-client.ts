import { createAuthClient } from 'better-auth/react';
import { API_URL } from './config';

// Web: sesja w ciasteczku HttpOnly ustawianym przez API.
export const authClient = createAuthClient({
  baseURL: `${API_URL}/v1/auth`,
  fetchOptions: { credentials: 'include' },
});

export const sessionRequestInit = async (): Promise<RequestInit> => ({ credentials: 'include' });
