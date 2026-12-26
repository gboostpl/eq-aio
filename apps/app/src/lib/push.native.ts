import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { api } from './api';

/** Wymaga projektu EAS (identyfikator w konfiguracji) i kluczy APNs/FCM. */
export async function registerPush(): Promise<'ok' | 'denied' | 'unavailable'> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return 'unavailable';
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return 'denied';
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api('PUT', '/v1/me/push-token', { token: data });
  return 'ok';
}

/** Dotknięcie powiadomienia otwiera wskazany ekran (tylko ścieżki wewnętrzne). */
export function listenPushLinks(open: (link: string) => void) {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const link = response.notification.request.content.data?.link;
    if (typeof link === 'string' && link.startsWith('/')) open(link);
  });
  return () => subscription.remove();
}
