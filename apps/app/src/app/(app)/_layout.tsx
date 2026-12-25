import { t, type MessageKey } from '@eq/i18n';
import { breakpoints, radius, spacing, touchTarget } from '@eq/ui';
import { Link, Slot, usePathname } from 'expo-router';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '../../components/ui';
import { useTheme } from '../../lib/theme';

const items = [
  { href: '/', label: 'nav.home' },
  { href: '/profile', label: 'nav.profile' },
  { href: '/settings', label: 'nav.settings' },
] as const satisfies readonly { href: string; label: MessageKey }[];

function NavItem({ href, label, wide }: (typeof items)[number] & { wide: boolean }) {
  const { colors } = useTheme();
  const active = usePathname() === href;
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ selected: active }}
        style={{
          flex: wide ? undefined : 1,
          minHeight: touchTarget,
          borderRadius: radius.md,
          alignItems: wide ? 'flex-start' : 'center',
          justifyContent: 'center',
          paddingHorizontal: spacing.md,
          backgroundColor: active ? colors.successSurface : 'transparent',
        }}
      >
        <Text variant="label" style={{ color: active ? colors.success : colors.muted }}>
          {t(label)}
        </Text>
      </Pressable>
    </Link>
  );
}

/** Desktop: sidebar. Telefon: dolny pasek. */
export default function Shell() {
  const { colors } = useTheme();
  const wide = useWindowDimensions().width >= breakpoints.desktop;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column-reverse' }}>
        <View
          role="navigation"
          style={
            wide
              ? {
                  width: 232,
                  padding: spacing.lg,
                  gap: spacing.xs,
                  borderRightWidth: 1,
                  borderColor: colors.border,
                }
              : {
                  flexDirection: 'row',
                  padding: spacing.sm,
                  gap: spacing.xs,
                  borderTopWidth: 1,
                  borderColor: colors.border,
                }
          }
        >
          {wide ? (
            <Text variant="title" style={{ color: colors.primary, marginBottom: spacing.lg }}>
              EQ-AIO
            </Text>
          ) : null}
          {items.map((item) => (
            <NavItem key={item.href} {...item} wide={wide} />
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <Slot />
        </View>
      </View>
    </SafeAreaView>
  );
}
