import { expoClient } from '@better-auth/expo/client';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

// Native: ciasteczko sesji trzymane w SecureStore (Keychain / Keystore).
export const authClient = createAuthClient({
  baseURL: `${API_URL}/v1/auth`,
  plugins: [expoClient({ scheme: 'eqaio', storagePrefix: 'eqaio', storage: SecureStore })],
});

export const sessionRequestInit = async (): Promise<RequestInit> => ({
  credentials: 'omit',
  headers: { cookie: await authClient.getCookie() },
});
