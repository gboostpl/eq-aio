import { t } from '@eq/i18n';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../lib/theme';
import { Button, Card, Screen, Text } from './ui';

/** Strona dostępna bez logowania (wymagania sklepów: polityka, regulamin, pomoc, usunięcie konta). */
export function PublicPage({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen>
        <Text variant="title">{title}</Text>
        <Card>{children}</Card>
        <Button variant="secondary" title={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </Screen>
    </SafeAreaView>
  );
}
