import type { Dashboard, HorseSummary, Reminder, TaskInfo } from '@eq/contracts';
import { locale, t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { Redirect, router, type Href } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { Avatar, Empty, Item, label, Load } from '../../components/kit';
import { plDate, today } from '../../components/money';
import { Card, Icon, Screen, Text, TextLink, type IconName } from '../../components/ui';
import { useApi, useMe } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { fileUrl } from '../../lib/files';
import { useTheme } from '../../lib/theme';

function Hero({ name, context }: { name: string; context: string }) {
  const { colors } = useTheme();
  const raw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Warsaw' }).format(new Date());
  const date = raw.charAt(0).toUpperCase() + raw.slice(1);
  return (
    <View style={{ backgroundColor: colors.hero, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.xs }}>
      <Text variant="label" style={{ color: colors.onHero, opacity: 0.8 }}>{date}</Text>
      <Text variant="title" style={{ color: colors.onHero }}>{t('home.greeting', { name })}</Text>
      <Text style={{ color: colors.onHero, opacity: 0.85 }}>{context}</Text>
    </View>
  );
}

function Stat({ icon, value, name, detail, href, alert }: { icon: IconName; value: number; name: string; detail?: string; href: Href; alert?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${name}: ${value}`}
      onPress={() => router.push(href)}
      style={{ flexGrow: 1, flexBasis: 150, backgroundColor: colors.surface, borderColor: alert ? colors.danger : colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title" style={alert ? { color: colors.danger } : undefined}>{value}</Text>
        <Icon name={icon} size={24} color={alert ? colors.danger : colors.primary} />
      </View>
      <Text variant="label">{name}</Text>
      {detail ? <Text variant="caption" muted>{detail}</Text> : null}
    </Pressable>
  );
}

function Quick({ actions }: { actions: { icon: IconName; title: string; href: Href }[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {actions.map((a) => (
        <Pressable
          key={a.title}
          accessibilityRole="button"
          onPress={() => router.push(a.href)}
          style={{ flexGrow: 1, flexBasis: 150, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.tint, borderRadius: radius.md, paddingHorizontal: spacing.md }}
        >
          <Icon name={a.icon} />
          <Text variant="label" style={{ color: colors.primary, flexShrink: 1 }}>{a.title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function Home() {
  const me = useMe();
  const horses = useApi<HorseSummary[]>('/v1/horses');
  const { membership } = useAppContext();
  const staff = membership?.permissions.some((p) => p === 'tasks.execute' || p === 'tasks.manage' || p === 'stable.manage');
  const dashboard = useApi<Dashboard>(staff ? `/v1/orgs/${membership!.organizationId}/dashboard` : null);
  const tasks = useApi<TaskInfo[]>(staff ? `/v1/orgs/${membership!.organizationId}/tasks?date=${today()}` : null);
  const reminders = useApi<Reminder[]>(membership ? null : '/v1/reminders');
  // Onboarding proponujemy raz na uruchomienie, nie blokujemy nim aplikacji.
  const [offered] = useState(() => !Home.offered);

  return (
    <Load query={me}>
      {(data) => {
        const fresh = !data.intent && !data.memberships.length && horses.data?.length === 0;
        if (fresh && offered) {
          Home.offered = true;
          return <Redirect href="/onboarding" />;
        }
        const d = dashboard.data;
        const open = tasks.data?.filter((x) => x.status === 'OPEN') ?? [];
        const quick: { icon: IconName; title: string; href: Href }[] = [
          ...(staff ? [{ icon: 'checkbox-outline' as const, title: t('home.quickTask'), href: '/tasks' as Href }] : []),
          { icon: 'mic-outline', title: t('ai.quick'), href: '/assistant?tab=capture' },
          { icon: 'time-outline', title: t('home.quickBooking'), href: '/bookings' },
          { icon: 'chatbubbles-outline', title: t('nav.messages'), href: '/messages' },
        ];
        return (
          <Screen>
            <Hero name={data.user.name.split(' ')[0]!} context={membership ? `${membership.organizationName} · ${label('enum.role', membership.role)}` : t('home.personal')} />

            {data.invitations || data.notifications ? (
              <Card list>
                {data.invitations ? <Item icon="mail-outline" title={t('home.invitations', { count: data.invitations })} href="/invitations" /> : null}
                {data.notifications ? <Item icon="notifications-outline" title={t('home.notifications', { count: data.notifications })} href="/notifications" /> : null}
              </Card>
            ) : null}

            <Quick actions={quick} />

            {staff && d ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
                <Stat icon="checkbox-outline" value={d.tasks.open} name={t('home.statTasks')} detail={t('home.statDone', { done: d.tasks.done })} href="/tasks" />
                {d.tasks.overdue || d.tasks.problems ? (
                  <Stat icon="alert-circle-outline" alert value={d.tasks.overdue + d.tasks.problems} name={t('home.statAttention')} detail={t('home.statAttentionDetail', { overdue: d.tasks.overdue, problems: d.tasks.problems })} href="/tasks" />
                ) : null}
                {membership!.permissions.includes('horses.view') ? (
                  <>
                    <Stat icon="paw-outline" value={d.horses} name={t('nav.horses')} detail={t('home.stays', { count: d.pendingStays })} href="/horses" />
                    <Stat icon="grid-outline" value={d.freeBoxes} name={t('home.statBoxes')} href="/stable" />
                  </>
                ) : null}
                {membership!.permissions.includes('stable.manage') && d.pendingOrders ? (
                  <Stat icon="construct-outline" value={d.pendingOrders} name={t('home.statOrders')} href="/services" />
                ) : null}
              </View>
            ) : null}

            {staff ? (
              <Card title={t('home.nextTasks')}>
                <Load query={tasks}>
                  {() =>
                    open.length ? (
                      <>
                        {open.slice(0, 5).map((task) => (
                          <Item
                            key={task.id}
                            icon={task.overdue ? 'alert-circle-outline' : 'ellipse-outline'}
                            title={`${task.time}  ${task.title}`}
                            subtitle={[task.horseName, task.boxName && `${t('boxes.box')} ${task.boxName}`, task.assigneeName].filter(Boolean).join(' · ') || null}
                            badge={task.overdue ? t('tasks.overdue') : null}
                            alert={task.overdue}
                            href="/tasks"
                          />
                        ))}
                        {open.length > 5 ? <TextLink href="/tasks">{t('home.allTasks', { count: open.length })}</TextLink> : null}
                      </>
                    ) : (
                      <Empty text={t('tasks.empty')} />
                    )
                  }
                </Load>
              </Card>
            ) : null}

            {reminders.data?.length ? (
              <Card title={t('home.upcoming')}>
                {reminders.data.slice(0, 5).map((r, i) => (
                  <Item key={i} icon="medkit-outline" title={r.title} subtitle={`${r.horseName} · ${plDate(r.dueDate)}`} href={`/horses/${r.horseId}?tab=health`} />
                ))}
              </Card>
            ) : null}

            {!membership ? (
              <Card title={t('horses.mine')}>
                <Load query={horses}>
                  {(list) =>
                    list.length ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.lg }}>
                        {list.map((h) => (
                          <Pressable key={h.id} accessibilityRole="link" onPress={() => router.push(`/horses/${h.id}`)} style={{ alignItems: 'center', gap: spacing.sm, width: 96 }}>
                            {h.photoUrl ? <Image source={{ uri: fileUrl(h.photoUrl) }} style={{ width: 80, height: 80, borderRadius: 40 }} accessibilityLabel={h.name} /> : <Avatar name={h.name} size={80} />}
                            <Text variant="label" numberOfLines={1}>{h.name}</Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    ) : (
                      <Empty text={t('horses.empty')} />
                    )
                  }
                </Load>
                <TextLink href="/horses?add=1">{t('horses.add')}</TextLink>
              </Card>
            ) : (
              <Card list>
                <Item icon="business-outline" title={membership.organizationName} subtitle={t('home.openOrganization')} href="/organization" />
              </Card>
            )}
          </Screen>
        );
      }}
    </Load>
  );
}
Home.offered = false;
