import type { CalendarItem, Reminder, TaskInfo } from '@eq/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { locale, t } from '@eq/i18n';
import { fonts, spacing } from '@eq/ui';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApi } from '../../lib/api';
import { useOffline } from '../../lib/offline';
import { useTheme } from '../../lib/theme';
import { Empty, Item, label, Load } from '../kit';
import { localDay, plDate, shiftDate, time, today } from '../money';
import { executeTask } from '../task-card';
import { Button, Card, Icon, Screen, Text, TextLink, type IconName, type PressState } from '../ui';

/** Nagłówek pulpitu: data, powitanie i kontekst – bez dekoracyjnego banera. */
export function Home({ name, context, children }: { name: string; context: string; children: React.ReactNode }) {
  const raw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Warsaw' }).format(new Date());
  return (
    <Screen width="wide">
      <View style={{ gap: 2 }}>
        <Text variant="overline" muted>{raw}</Text>
        <Text variant="display">{t('home.greeting', { name })}</Text>
        <Text muted>{context}</Text>
      </View>
      {children}
    </Screen>
  );
}

export const More = ({ href, children }: { href: Href; children?: string }) => <TextLink href={href}>{children ?? t('home.seeAll')}</TextLink>;

export type Alert = { key: string; icon: IconName; title: string; detail?: string | null; href: Href; urgent?: boolean };

/** Rzeczy wymagające reakcji – jedna lista zamiast rzędu liczników. */
export function Attention({ alerts }: { alerts: Alert[] }) {
  const { colors } = useTheme();
  if (!alerts.length) {
    return (
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Icon name="checkmark-circle" size={18} color={colors.success} />
        <Text muted>{t('home.allClear')}</Text>
      </View>
    );
  }
  return (
    <Card title={t('home.attention')} list>
      {alerts.map((a) => (
        <Item
          key={a.key}
          title={a.title}
          subtitle={a.detail}
          href={a.href}
          left={<View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: a.urgent ? colors.danger : colors.accent }} />}
          right={<Icon name={a.icon} size={16} color={a.urgent ? colors.danger : colors.accent} />}
        />
      ))}
    </Card>
  );
}

const sourceIcon: Record<CalendarItem['source'], IconName> = { BOOKING: 'time-outline', TASK: 'checkbox-outline', EVENT: 'calendar-clear-outline', BLOCK: 'ban-outline', HEALTH: 'medkit-outline' };

/** Oś czasu dnia lub najbliższych dni. */
export function Agenda({ organizationId, days = 0, types, title, empty, limit = 12 }: { organizationId?: string; days?: number; types?: CalendarItem['source'][]; title: string; empty?: string; limit?: number }) {
  const { colors } = useTheme();
  const from = today();
  const query = useApi<CalendarItem[]>(`/v1/calendar?from=${from}&to=${shiftDate(from, days)}${organizationId ? `&organizationId=${organizationId}` : ''}`);
  return (
    <Card title={title} action={<More href="/calendar">{t('nav.calendar')}</More>} list>
      <Load query={query}>
        {(all) => {
          const items = all.filter((i) => !types || types.includes(i.source)).sort((a, b) => a.start.localeCompare(b.start)).slice(0, limit);
          if (!items.length) return <Empty text={empty ?? t('calendar.free')} />;
          return items.map((i) => {
            const past = new Date(i.end) < new Date();
            return (
              <Item
                key={`${i.source}${i.id}`}
                title={i.title}
                subtitle={[...i.horses, ...i.resources].join(' · ') || label('enum.source', i.source)}
                onPress={i.href ? () => router.push(i.href as Href) : undefined}
                left={
                  <View style={{ width: days ? 76 : 44, opacity: past ? 0.5 : 1 }}>
                    <Text style={{ fontFamily: fonts.semibold }}>{time(i.start)}</Text>
                    {days ? <Text variant="caption" muted>{plDate(localDay(i.start))}</Text> : null}
                  </View>
                }
                right={<Icon name={sourceIcon[i.source]} size={15} color={colors.faint} />}
              />
            );
          });
        }}
      </Load>
    </Card>
  );
}

/** Zadanie z potwierdzeniem jednym dotknięciem. */
export function TaskRow({ task, onPress }: { task: TaskInfo; onPress?: () => void }) {
  const { colors } = useTheme();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queued = useOffline().queue.some((q) => q.taskId === task.id && !q.error);
  const done = task.status !== 'OPEN' || queued;
  return (
    <Item
      title={task.title}
      subtitle={[error, task.date !== today() ? plDate(task.date) : null, task.horseName, task.boxName && `${t('boxes.box')} ${task.boxName}`, task.assigneeName ?? t('tasks.unassigned')].filter(Boolean).join(' · ')}
      badge={queued ? t('offline.queued') : !done && task.overdue ? t('tasks.overdue') : done ? label('enum.taskStatus', task.status) : task.problem ? t('tasks.problem') : null}
      alert={!done && (task.overdue || Boolean(task.problem))}
      tone={done ? 'success' : undefined}
      onPress={onPress ?? (() => router.push('/tasks'))}
      left={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: done, busy }}
            accessibilityLabel={`${t('tasks.done')}: ${task.title}`}
            disabled={done || busy}
            hitSlop={10}
            onPress={() => {
              setBusy(true);
              setError(null);
              executeTask(task, { status: 'DONE' }).then(
                () => void client.invalidateQueries({ queryKey: ['api'] }).finally(() => setBusy(false)),
                (e: Error) => {
                  setBusy(false);
                  setError(e.message);
                },
              );
            }}
            style={({ hovered }: PressState) => ({ width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', borderColor: done ? colors.primary : task.overdue ? colors.danger : colors.borderStrong, backgroundColor: done ? colors.primary : hovered ? colors.tint : 'transparent', opacity: busy ? 0.4 : 1 })}
          >
            {done || busy ? <Icon name="checkmark" size={16} color={done ? colors.onPrimary : colors.primary} /> : null}
          </Pressable>
          <Text style={{ width: 40, fontFamily: fonts.semibold }}>{task.time}</Text>
        </View>
      }
      right={<View />}
    />
  );
}

export function TodayTasks({ organizationId, mine, limit = 8, title }: { organizationId: string; mine?: string; limit?: number; title: string }) {
  const tasks = useApi<TaskInfo[]>(`/v1/orgs/${organizationId}/tasks?date=${today()}`);
  return (
    <Card title={title} action={<More href="/tasks">{t('nav.tasks')}</More>} list>
      <Load query={tasks}>
        {(all) => {
          const list = all.filter((x) => x.status === 'OPEN' && (!mine || !x.assigneeId || x.assigneeId === mine));
          if (!list.length) return <Empty text={t('tasks.empty')} />;
          return (
            <>
              {list.slice(0, limit).map((task) => (
                <TaskRow key={task.id} task={task} />
              ))}
              {list.length > limit ? (
                <View style={{ paddingVertical: spacing.sm }}>
                  <Button compact variant="ghost" title={t('home.allTasks', { count: list.length })} onPress={() => router.push('/tasks')} />
                </View>
              ) : null}
            </>
          );
        }}
      </Load>
    </Card>
  );
}

export function Reminders() {
  const reminders = useApi<Reminder[]>('/v1/reminders');
  if (!reminders.data?.length) return null;
  return (
    <Card title={t('home.upcoming')} list>
      {reminders.data.slice(0, 5).map((r, i) => (
        <Item key={i} icon="medkit-outline" title={r.title} subtitle={`${r.horseName} · ${plDate(r.dueDate)}`} href={`/horses/${r.horseId}?tab=health`} />
      ))}
    </Card>
  );
}
