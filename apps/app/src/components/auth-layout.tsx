import { t } from '@eq/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePublicConfig } from '../lib/api';
import { useTheme } from '../lib/theme';
import { Card, Screen, Text } from './ui';

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  const { data } = usePublicConfig();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen narrow>
        <View style={{ alignItems: 'center' }}>
          <Text variant="title" style={{ color: colors.primary }}>
            EQ-AIO
          </Text>
          <Text muted>{t('app.tagline')}</Text>
        </View>
        <Card title={title}>{children}</Card>
        {data?.devInboxUrl ? (
          <Text variant="caption" muted style={{ textAlign: 'center' }}>
            {t('auth.devInbox', { url: data.devInboxUrl })}
          </Text>
        ) : null}
      </Screen>
    </SafeAreaView>
  );
}
