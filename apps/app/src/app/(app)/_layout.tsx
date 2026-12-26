import { t } from '@eq/i18n';
import { breakpoints, radius, spacing, touchTarget } from '@eq/ui';
import { Link, router, Stack, usePathname } from 'expo-router';
import { Image, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Chips } from '../../components/kit';
import { OfflineBanner } from '../../components/offline-banner';
import { Icon, Text } from '../../components/ui';
import { ContextProvider, useAppContext } from '../../lib/context';
import { navFor, navGroups, type NavEntry } from '../../lib/modules';
import { useTheme } from '../../lib/theme';

const MOBILE_SLOTS = 3;

function NavItem({ href, label, icon, wide }: NavEntry & { wide: boolean }) {
  const { colors } = useTheme();
  const path = usePathname();
  const active = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
  const color = active ? colors.primary : colors.muted;
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ selected: active }}
        style={{
          flex: wide ? undefined : 1,
          minHeight: wide ? 40 : touchTarget,
          borderRadius: radius.md,
          flexDirection: wide ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: wide ? 'flex-start' : 'center',
          gap: wide ? spacing.md : 2,
          paddingHorizontal: wide ? spacing.md : spacing.xs,
          backgroundColor: active ? colors.tint : 'transparent',
        }}
      >
        <Icon name={active ? (icon.replace('-outline', '') as typeof icon) : icon} size={wide ? 18 : 22} color={color} />
        <Text variant={wide ? 'label' : 'caption'} numberOfLines={1} style={{ color, fontWeight: active ? '700' : wide ? '600' : '400' }}>
          {t(label)}
        </Text>
      </Pressable>
    </Link>
  );
}

function ContextSwitcher() {
  const { membership, memberships, select } = useAppContext();
  if (!memberships.length) return null;
  return (
    <Chips
      items={[
        { value: '', label: t('context.personal') },
        ...memberships.map((m) => ({ value: m.organizationId, label: m.organizationName })),
      ]}
      value={membership?.organizationId ?? ''}
      onChange={(value) => {
        select(value || null);
        router.dismissTo('/');
      }}
    />
  );
}

function Brand() {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md }}>
      <Image source={require('../../../assets/icon.png')} style={{ width: 36, height: 36, borderRadius: radius.sm }} />
      <Text variant="title" style={{ color: colors.primary, fontSize: 22 }}>
        EQ-AIO
      </Text>
    </View>
  );
}

/** Desktop: sidebar. Telefon: dolny pasek + „Więcej”. Menu zależy od kontekstu i uprawnień. */
function Shell() {
  const { colors } = useTheme();
  const { membership } = useAppContext();
  const wide = useWindowDimensions().width >= breakpoints.desktop;
  const all = navFor(membership);
  const items: NavEntry[] = [...all.slice(0, MOBILE_SLOTS), { href: '/more', label: 'nav.more', icon: 'menu-outline', group: 'more' }];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
        {wide ? (
          <ScrollView
            role="navigation"
            style={{ flexGrow: 0, width: 248, borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
            contentContainerStyle={{ padding: spacing.lg, gap: spacing.xs }}
          >
            <Brand />
            <ContextSwitcher />
            {navGroups.map((group) => {
              const entries = all.filter((item) => item.group === group);
              return entries.length ? (
                <View key={group} style={{ gap: 2, marginTop: spacing.md }}>
                  <Text variant="caption" muted style={{ paddingHorizontal: spacing.md, textTransform: 'uppercase', letterSpacing: 0.8 }}>
                    {t(`nav.group.${group}`)}
                  </Text>
                  {entries.map((item) => (
                    <NavItem key={item.href} {...item} wide />
                  ))}
                </View>
              ) : null;
            })}
          </ScrollView>
        ) : null}
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <OfflineBanner />
          <Stack screenOptions={{ headerShown: false }} />
        </View>
        {wide ? null : (
          <View
            role="navigation"
            style={{
              flexDirection: 'row',
              padding: spacing.sm,
              gap: spacing.xs,
              borderTopWidth: 1,
              borderColor: colors.border,
            }}
          >
            {items.map((item) => (
              <NavItem key={item.href} {...item} wide={false} />
            ))}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

export default function AppLayout() {
  return (
    <ContextProvider>
      <Shell />
    </ContextProvider>
  );
}
