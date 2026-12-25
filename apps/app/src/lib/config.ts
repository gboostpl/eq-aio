import Constants from 'expo-constants';
import { Platform } from 'react-native';

function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, '');
  if (!__DEV__) throw new Error('Brak EXPO_PUBLIC_API_URL w konfiguracji builda');
  // Dev: API działa na tym samym komputerze co serwer Metro / strona.
  const host =
    Platform.OS === 'web'
      ? window.location.hostname
      : (Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost');
  return `http://${host}:3000`;
}

export const API_URL = resolveApiUrl();
