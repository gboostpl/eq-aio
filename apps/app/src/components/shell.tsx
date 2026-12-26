import { t } from '@eq/i18n';
import { radius, spacing, touchTarget } from '@eq/ui';
import { router, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMe } from '../lib/api';
import { useAppContext } from '../lib/context';
import { useLayout, usePersisted } from '../lib/layout';
import { isActive, navigation, roleOf, type Area, type NavItem, type Role } from '../lib/nav';
import { useTheme } from '../lib/theme';
import { DemoSwitch } from './demo-switch';
import { Avatar, Chips, Item } from './kit';
import { OfflineBanner } from './offline-banner';
import { SearchSheet } from './search';
import { Button, Icon, IconButton, Sheet, Text, type IconName, type PressState } from './ui';

const go = (href: string) => router.push(href as Href);

/** Najczęstsze czynności dla roli – jedno kliknięcie z każdego miejsca. */
function quickActions(role: Role, can: (p: string) => boolean, inOrg: boolean) {
  const actions: { icon: IconName; title: string; href: string; show: boolean }[] = [
    { icon: 'checkbox-outline', title: t('quick.task'), href: '/tasks?new=1', show: can('tasks.manage') },
    { icon: 'checkmark-done-outline', title: t('quick.doTasks'), href: '/tasks', show: can('tasks.execute') },
    { icon: 'time-outline', title: t('quick.booking'), href: '/bookings?new=1', show: role !== 'specialist' },
    { icon: 'mic-outline', title: t('ai.quick'), href: '/assistant?tab=capture', show: true },
    { icon: 'paw-outline', title: t('horses.add'), href: '/horses?add=1', show: !inOrg || can('horses.manage') },
    { icon: 'wallet-outline', title: t('quick.expense'), href: inOrg ? '/billing?tab=expenses' : '/budget?new=1', show: !inOrg || can('finance.manage') },
    { icon: 'chatbubble-outline', title: t('messages.new'), href: '/messages?new=1', show: true },
  ];
  return actions.filter((a) => a.show);
}

function ContextSwitcher({ compact }: { compact?: boolean }) {
  const { colors } = useTheme();
  const { membership, memberships, select } = useAppContext();
  const [open, setOpen] = useState(false);
  const current = membership?.organizationName ?? t('context.personalSpace');
  const choose = (id: string | null) => {
    setOpen(false);
    select(id);
    router.dismissTo('/');
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('context.title')}: ${current}`}
        onPress={() => setOpen(true)}
        style={({ hovered }: PressState) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          minHeight: compact ? touchTarget : 44,
          paddingHorizontal: compact ? 0 : spacing.sm,
          borderRadius: radius.md,
          borderWidth: compact ? 0 : 1,
          borderColor: colors.border,
          backgroundColor: hovered ? colors.subtle : 'transparent',
          flexShrink: 1,
        })}
      >
        <Avatar name={current} size={26} />
        <View style={{ flexShrink: 1, flex: compact ? undefined : 1 }}>
          <Text variant="label" numberOfLines={1}>{current}</Text>
          <Text variant="caption" muted numberOfLines={1}>{membership ? t(`enum.role.${membership.role}`) : t('context.personal')}</Text>
        </View>
        <Icon name="chevron-expand" size={14} />
      </Pressable>
      <Sheet open={open} title={t('context.title')} onClose={() => setOpen(false)}>
        <View>
          <Item title={t('context.personalSpace')} subtitle={t('home.personal')} left={<Avatar name={t('context.personalSpace')} size={32} />} selected={!membership} onPress={() => choose(null)} />
          {memberships.map((m) => (
            <Item key={m.organizationId} title={m.organizationName} subtitle={t(`enum.role.${m.role}`)} left={<Avatar name={m.organizationName} size={32} />} selected={membership?.organizationId === m.organizationId} onPress={() => choose(m.organizationId)} />
          ))}
        </View>
        <Button variant="secondary" icon="add" title={t('context.add')} onPress={() => { setOpen(false); go('/orgs'); }} />
      </Sheet>
    </>
  );
}

function SideLink({ icon, label, active, collapsed, onPress }: { icon: IconName; label: string; active: boolean; collapsed: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ hovered }: PressState) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        height: 36,
        paddingHorizontal: 10,
        justifyContent: collapsed ? 'center' : 'flex-start',
        borderRadius: radius.md,
        backgroundColor: active ? colors.tint : hovered ? colors.subtle : 'transparent',
      })}
    >
      <Icon name={active ? (icon.replace('-outline', '') as IconName) : icon} size={17} color={active ? colors.primary : colors.muted} />
      {collapsed ? null : (
        <Text variant="label" numberOfLines={1} style={{ color: active ? colors.primary : colors.text, fontWeight: active ? '600' : '500' }}>{label}</Text>
      )}
    </Pressable>
  );
}

/** Desktop: zwijany panel i pasek roboczy. Telefon: pasek górny i dolne zakładki. */
export function Shell({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const { membership } = useAppContext();
  const me = useMe();
  const path = usePathname();
  const { tab } = useGlobalSearchParams<{ tab?: string }>();
  const [collapsed, setCollapsed] = usePersisted<'0' | '1'>('sidebar', '0');
  const [sheet, setSheet] = useState<'search' | 'add' | 'more' | null>(null);
  const role = roleOf(membership, me.data?.intent);
  const { areas, secondary, rest } = navigation(role, membership);
  const current = areas.find((a) => a.items.some((i) => isActive(i.href, path, tab)));
  const can = (p: string) => Boolean(membership?.permissions.includes(p as never));
  const small = collapsed === '1';
  const count = me.data?.notifications ?? 0;
  const everyScreen = [...areas.flatMap((a) => a.items), ...rest, ...secondary].filter((item, i, all) => all.findIndex((x) => x.href === item.href) === i);

  // Skrót „/” otwiera wyszukiwanie.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        setSheet('search');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openArea = (a: Area) => go(a.items[0]!.href);
  // Dolne zakładki: cztery obszary najważniejsze dla roli, reszta pod „Więcej”.
  const preferred: Record<Role, string[]> = {
    manager: ['home', 'horses', 'organization', 'calendar'],
    staff: ['home', 'tasks', 'horses', 'messages'],
    trainer: ['home', 'training', 'calendar', 'messages'],
    rider: ['home', 'calendar', 'lessons', 'messages'],
    specialist: ['home', 'visits', 'calendar', 'messages'],
    owner: ['home', 'horses', 'calendar', 'finance'],
  };
  const tabs = preferred[role].map((key) => areas.find((a) => a.key === key)).filter((a): a is Area => Boolean(a));

  const subnav = current && current.items.length > 1 && !/^\/(horses|bookings|messages|care)\/./.test(path) ? current : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}>
        {desktop ? (
          <View role="navigation" style={{ width: small ? 60 : 236, borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 56, paddingHorizontal: small ? 12 : spacing.lg }}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('nav.toggle')} onPress={() => setCollapsed(small ? '0' : '1')}>
                <Image source={require('../../assets/icon.png')} style={{ width: 28, height: 28, borderRadius: radius.sm }} />
              </Pressable>
              {small ? null : (
                <>
                  <Text variant="title" style={{ flex: 1, fontSize: 19, color: colors.primary }}>EQ-AIO</Text>
                  <IconButton icon="chevron-back" label={t('nav.toggle')} onPress={() => setCollapsed('1')} />
                </>
              )}
            </View>
            {small ? null : (
              <View style={{ paddingHorizontal: spacing.md, paddingBottom: spacing.sm }}>
                <ContextSwitcher />
              </View>
            )}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.md, gap: 2 }}>
              {areas.map((a) => (
                <SideLink key={a.key} icon={a.icon} label={t(a.label)} active={a === current} collapsed={small} onPress={() => openArea(a)} />
              ))}
              {rest.length ? (
                <SideLink icon="ellipsis-horizontal" label={t('nav.more')} active={rest.some((i) => isActive(i.href, path, tab))} collapsed={small} onPress={() => setSheet('more')} />
              ) : null}
            </ScrollView>
            <View style={{ padding: spacing.md, gap: 2, borderTopWidth: 1, borderColor: colors.border }}>
              <SideLink icon="settings-outline" label={t('nav.settings')} active={path === '/settings'} collapsed={small} onPress={() => go('/settings')} />
              <SideLink icon="help-circle-outline" label={t('area.help')} active={false} collapsed={small} onPress={() => go('/legal/support')} />
              <SideLink icon="person-circle-outline" label={t('nav.profile')} active={path === '/profile'} collapsed={small} onPress={() => go('/profile')} />
            </View>
          </View>
        ) : null}

        <View style={{ flex: 1, minWidth: 0, backgroundColor: colors.background }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, height: desktop ? 56 : 52, paddingHorizontal: desktop ? spacing.xl : spacing.md, backgroundColor: colors.surface, borderBottomWidth: 1, borderColor: colors.border }}>
            {desktop ? (
              <>
                <Pressable
                  accessibilityRole="search"
                  accessibilityLabel={t('common.search')}
                  onPress={() => setSheet('search')}
                  style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: 320, height: 34, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: hovered ? colors.border : colors.subtle })}
                >
                  <Icon name="search" size={15} />
                  <Text muted style={{ flex: 1 }}>{t('search.placeholder')}</Text>
                  <Text variant="caption" muted>/</Text>
                </Pressable>
                <View style={{ flex: 1 }} />
              </>
            ) : (
              <View style={{ flex: 1, flexDirection: 'row' }}>
                <ContextSwitcher compact />
              </View>
            )}
            <DemoSwitch />
            {desktop ? (
              <>
                <Button compact block icon="add" title={t('common.add')} onPress={() => setSheet('add')} />
                <IconButton icon="sparkles-outline" label={t('nav.assistant')} onPress={() => go('/assistant')} />
              </>
            ) : (
              <IconButton icon="search" label={t('common.search')} onPress={() => setSheet('search')} />
            )}
            <IconButton icon="notifications-outline" label={t('nav.notifications')} badge={count} onPress={() => go('/notifications')} />
            {desktop && me.data ? (
              <Pressable accessibilityRole="link" accessibilityLabel={t('nav.profile')} onPress={() => go('/profile')} style={{ marginLeft: spacing.xs }}>
                <Avatar name={me.data.user.name} size={30} />
              </Pressable>
            ) : null}
          </View>
          {subnav ? (
            <View style={{ paddingHorizontal: desktop ? spacing.xxl : spacing.lg, backgroundColor: colors.surface, borderBottomWidth: 1, borderColor: colors.border }}>
              <Chips
                tabs
                flush
                items={subnav.items.map((i: NavItem) => ({ value: i.href, label: t(i.label) }))}
                value={subnav.items.find((i) => isActive(i.href, path, tab))?.href ?? null}
                onChange={(href) => router.navigate(href as Href)}
              />
            </View>
          ) : null}
          <OfflineBanner />
          {children}
          {desktop ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('quick.title')}
              onPress={() => setSheet('add')}
              style={({ pressed }) => ({ position: 'absolute', right: spacing.lg, bottom: spacing.lg, width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1, boxShadow: '0 6px 18px rgba(20, 40, 30, 0.28)' })}
            >
              <Icon name="add" size={28} color={colors.onPrimary} />
            </Pressable>
          )}
        </View>

        {desktop ? null : (
          <View role="navigation" style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
            {[...tabs.map((a) => ({ key: a.key, icon: a.icon, label: t(a.label), active: a === current, press: () => openArea(a) })), { key: 'more', icon: 'menu-outline' as IconName, label: t('nav.more'), active: Boolean(current && !tabs.includes(current)), press: () => setSheet('more') }].map((x) => (
              <Pressable key={x.key} accessibilityRole="link" accessibilityLabel={x.label} accessibilityState={{ selected: x.active }} onPress={x.press} style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                <Icon name={x.active ? (x.icon.replace('-outline', '') as IconName) : x.icon} size={22} color={x.active ? colors.primary : colors.muted} />
                <Text variant="caption" numberOfLines={1} style={{ color: x.active ? colors.primary : colors.muted, fontWeight: x.active ? '600' : '400' }}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <SearchSheet open={sheet === 'search'} onClose={() => setSheet(null)} screens={everyScreen} />
      <Sheet open={sheet === 'add'} title={t('quick.title')} onClose={() => setSheet(null)}>
        <View>
          {quickActions(role, can, Boolean(membership)).map((a) => (
            <Item key={a.href} icon={a.icon} title={a.title} onPress={() => { setSheet(null); go(a.href); }} />
          ))}
        </View>
      </Sheet>
      <Sheet open={sheet === 'more'} title={t('nav.more')} onClose={() => setSheet(null)}>
        {areas.filter((a) => a.key !== 'home').map((a) => (
          <View key={a.key}>
            <Text variant="overline" muted style={{ paddingBottom: spacing.xs }}>{t(a.label)}</Text>
            {a.items.map((i) => (
              <Item key={i.href} title={t(i.label)} onPress={() => { setSheet(null); go(i.href); }} />
            ))}
          </View>
        ))}
        <View>
          <Text variant="overline" muted style={{ paddingBottom: spacing.xs }}>{t('area.account')}</Text>
          {[...rest, ...secondary].map((i) => (
            <Item key={i.href} title={t(i.label)} onPress={() => { setSheet(null); go(i.href); }} />
          ))}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}
