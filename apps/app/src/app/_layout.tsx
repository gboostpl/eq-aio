import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import { t } from '@eq/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, Stack, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorState, Loading } from '../components/ui';
import { authClient } from '../lib/auth-client';
import { setOfflineUser } from '../lib/offline';
import { listenPushLinks } from '../lib/push';
import { ThemeProvider, useTheme } from '../lib/theme';

const queryClient = new QueryClient({
  // networkMode: o braku sieci decyduje nasza warstwa offline, nie przeglądarka.
  defaultOptions: { queries: { retry: 1, networkMode: 'always' }, mutations: { retry: false, networkMode: 'always' } },
});

function Navigation() {
  const { colors, isDark } = useTheme();
  const { data: session, isPending, error, refetch } = authClient.useSession();
  // Po pierwszym sprawdzeniu nie odmontowujemy nawigacji przy odświeżaniu sesji.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!isPending) setChecked(true);
  }, [isPending]);

  const userId = session?.user.id;
  useEffect(() => {
    // Dane jednego użytkownika nie mogą zostać w cache po wylogowaniu.
    if (checked && !userId) queryClient.removeQueries({ queryKey: ['api'] });
  }, [checked, userId]);

  useEffect(() => listenPushLinks((link) => router.push(link as Href)), []);

  if (checked) void setOfflineUser(userId ?? null);

  if (!checked) return <Loading />;
  if (error && !session) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.background }}>
        <ErrorState message={t('error.network')} onRetry={() => void refetch()} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={Boolean(session)}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="book/[code]" />
        <Stack.Screen name="live/[token]" />
        <Stack.Screen name="sale/[token]" />
        <Stack.Screen name="legal/[doc]" />
        <Stack.Screen name="account-deletion" />
        <Stack.Screen name="+not-found" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  // Błąd wczytania fontów nie blokuje aplikacji – zostaje krój systemowy.
  const [loaded, failed] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Fraunces_600SemiBold });
  if (!loaded && !failed) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <Navigation />
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
