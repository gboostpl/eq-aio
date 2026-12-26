import { t } from '@eq/i18n';
import type { ReactNode } from 'react';
import { Image, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePublicConfig } from '../lib/api';
import { useTheme } from '../lib/theme';
import { Card, Screen, Text, TextLink } from './ui';

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  const { data } = usePublicConfig();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen narrow>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Image source={require('../../assets/icon.png')} style={{ width: 72, height: 72, borderRadius: 18 }} />
          <Text variant="title" style={{ color: colors.primary }}>
            EQ-AIO
          </Text>
          <Text muted>{t('app.tagline')}</Text>
        </View>
        <Card title={title}>{children}</Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16 }}>
          <TextLink href="/legal/privacy">{t('legal.privacy')}</TextLink>
          <TextLink href="/legal/terms">{t('legal.terms')}</TextLink>
          <TextLink href="/legal/support">{t('legal.support')}</TextLink>
        </View>
        {data?.devInboxUrl ? (
          <Text variant="caption" muted style={{ textAlign: 'center' }}>
            {t('auth.devInbox', { url: data.devInboxUrl })}
          </Text>
        ) : null}
      </Screen>
    </SafeAreaView>
  );
}
