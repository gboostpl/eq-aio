import { t } from '@eq/i18n';
import { fonts, radius, spacing } from '@eq/ui';
import type { ReactNode } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DEMO } from '../lib/demo';
import { useLayout } from '../lib/layout';
import { useTheme } from '../lib/theme';
import { DemoEntry } from './demo-entry';
import { Text, TextLink } from './ui';

/** Logowanie i rejestracja: na komputerze panel marki obok formularza. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}>
        {desktop ? (
          <View style={{ width: '42%', maxWidth: 560, backgroundColor: colors.hero, padding: spacing.xxxl, justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Image source={require('../../assets/icon.png')} style={{ width: 36, height: 36, borderRadius: radius.md }} />
              <Text variant="title" style={{ color: colors.onHero }}>EQ-AIO</Text>
            </View>
            <View style={{ gap: spacing.lg }}>
              <Text style={{ color: colors.onHero, fontFamily: fonts.display, fontSize: 40, lineHeight: 48 }}>{t('auth.pitch.title')}</Text>
              <Text style={{ color: colors.onHero, opacity: 0.8, fontSize: 16, lineHeight: 24 }}>{t('auth.pitch.body')}</Text>
            </View>
            <View style={{ gap: spacing.md }}>
              {(['auth.pitch.one', 'auth.pitch.two', 'auth.pitch.three'] as const).map((key) => (
                <View key={key} style={{ borderTopWidth: 1, borderColor: 'rgba(243, 239, 228, 0.18)', paddingTop: spacing.md }}>
                  <Text style={{ color: colors.onHero }}>{t(key)}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl }}>
          <View style={{ width: '100%', maxWidth: 380, gap: spacing.lg }}>
            {desktop ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Image source={require('../../assets/icon.png')} style={{ width: 32, height: 32, borderRadius: radius.sm }} />
                <Text variant="title" style={{ color: colors.primary, fontSize: 20 }}>EQ-AIO</Text>
              </View>
            )}
            <View style={{ gap: spacing.xs }}>
              <Text variant="title">{title}</Text>
              {subtitle ? <Text muted>{subtitle}</Text> : null}
            </View>
            {DEMO ? <DemoEntry /> : null}
            {children}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, paddingTop: spacing.lg, borderTopWidth: 1, borderColor: colors.border }}>
              <TextLink href="/legal/terms">{t('legal.terms')}</TextLink>
              <TextLink href="/legal/privacy">{t('legal.privacy')}</TextLink>
              <TextLink href="/legal/support">{t('area.help')}</TextLink>
            </View>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
