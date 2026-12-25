import { t } from '@eq/i18n';
import { breakpoints, radius, spacing, touchTarget } from '@eq/ui';
import { Link, router, Stack, usePathname } from 'expo-router';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Chips } from '../../components/kit';
import { Text } from '../../components/ui';
import { ContextProvider, useAppContext } from '../../lib/context';
import { navFor, type NavEntry } from '../../lib/modules';
import { useTheme } from '../../lib/theme';

const MOBILE_SLOTS = 3;

function NavItem({ href, label, wide }: NavEntry & { wide: boolean }) {
  const { colors } = useTheme();
  const path = usePathname();
  const active = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ selected: active }}
        style={{
          flex: wide ? undefined : 1,
          minHeight: wide ? 40 : touchTarget,
          borderRadius: radius.md,
          alignItems: wide ? 'flex-start' : 'center',
          justifyContent: 'center',
          paddingHorizontal: wide ? spacing.md : spacing.xs,
          backgroundColor: active ? colors.successSurface : 'transparent',
        }}
      >
        <Text variant="label" numberOfLines={1} style={{ color: active ? colors.success : colors.muted }}>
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

/** Desktop: sidebar. Telefon: dolny pasek + „Więcej”. Menu zależy od kontekstu i uprawnień. */
function Shell() {
  const { colors } = useTheme();
  const { membership } = useAppContext();
  const wide = useWindowDimensions().width >= breakpoints.desktop;
  const all = navFor(membership);
  const items: NavEntry[] = wide
    ? all
    : [...all.slice(0, MOBILE_SLOTS), { href: '/more', label: 'nav.more' }];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
        {wide ? (
          <ScrollView
            role="navigation"
            style={{ flexGrow: 0, width: 232, borderRightWidth: 1, borderColor: colors.border }}
            contentContainerStyle={{ padding: spacing.lg, gap: spacing.xs }}
          >
            <Text variant="title" style={{ color: colors.primary, marginBottom: spacing.md }}>
              EQ-AIO
            </Text>
            <ContextSwitcher />
            <View style={{ height: spacing.sm }} />
            {items.map((item) => (
              <NavItem key={item.href} {...item} wide />
            ))}
          </ScrollView>
        ) : null}
        <View style={{ flex: 1 }}>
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
