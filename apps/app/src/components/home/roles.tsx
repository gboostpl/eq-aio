import type { HorseSummary, Membership, TaskInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { router } from 'expo-router';
import { Image, Pressable, View } from 'react-native';
import { useApi, useMe } from '../../lib/api';
import { fileUrl } from '../../lib/files';
import { useTheme } from '../../lib/theme';
import { Avatar, Columns2, Empty, Item, label, Load, Stats } from '../kit';
import { dateTime, money, plDate, today } from '../money';
import { Button, Card, Text, type PressState } from '../ui';
import { Agenda, Attention, More, Reminders, TodayTasks, type Alert } from './blocks';

/** Konie ze zdjęciem lub inicjałem – wejście do karty jednym dotknięciem. */
export function HorseStrip({ organizationId, title }: { organizationId?: string; title: string }) {
  const { colors } = useTheme();
  const horses = useApi<HorseSummary[]>(organizationId ? `/v1/horses?organizationId=${organizationId}` : '/v1/horses');
  return (
    <Card title={title} action={<More href="/horses" />}>
      <Load query={horses}>
        {(list) =>
          list.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
              {list.slice(0, 8).map((h) => (
                <Pressable
                  key={h.id}
                  accessibilityRole="link"
                  onPress={() => router.push(`/horses/${h.id}`)}
                  style={({ hovered }: PressState) => ({ flexGrow: 1, flexBasis: 150, maxWidth: 220, flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: hovered ? colors.borderStrong : colors.border })}
                >
                  {h.photoUrl ? <Image source={{ uri: fileUrl(h.photoUrl) }} style={{ width: 40, height: 40, borderRadius: 20 }} accessibilityLabel={h.name} /> : <Avatar name={h.name} size={40} />}
                  <View style={{ flex: 1 }}>
                    <Text variant="strong" numberOfLines={1}>{h.name}</Text>
                    <Text variant="caption" muted numberOfLines={1}>{h.breed ?? h.organizations[0] ?? ''}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : (
            <Empty text={t('horses.empty')} />
          )
        }
      </Load>
      {!organizationId ? <View style={{ alignSelf: 'flex-start' }}><Button compact variant="secondary" icon="add" title={t('horses.add')} onPress={() => router.push('/horses?add=1')} /></View> : null}
    </Card>
  );
}

type Statement = { organizationName: string; balance: number; overdue: number };
function Bills() {
  const query = useApi<Statement[]>('/v1/billing');
  if (!query.data?.length) return null;
  return (
    <Card title={t('home.payments')} action={<More href="/billing" />} list>
      {query.data.map((s) => (
        <Item key={s.organizationName} title={s.organizationName} subtitle={s.balance > 0 ? t('billing.toPay') : s.balance < 0 ? t('billing.credit') : t('home.settled')} href="/billing" right={<Text variant="strong">{money(Math.abs(s.balance))}</Text>} />
      ))}
    </Card>
  );
}

type Thread = { id: string; title: string; lastMessage: string | null; unread: boolean };
function Messages() {
  const query = useApi<Thread[]>('/v1/threads');
  if (!query.data?.length) return null;
  return (
    <Card title={t('nav.messages')} action={<More href="/messages" />} list>
      {query.data.slice(0, 4).map((x) => (
        <Item key={x.id} title={x.title} subtitle={x.lastMessage} badge={x.unread ? t('messages.unread') : null} tone="primary" href={`/messages/${x.id}`} />
      ))}
    </Card>
  );
}

export function OwnerHome() {
  const budget = useApi<{ months: { period: string; value: number }[] }>('/v1/budget');
  const month = today().slice(0, 7);
  return (
    <Columns2
      main={
        <>
          <HorseStrip title={t('horses.mine')} />
          <Agenda days={14} limit={6} title={t('home.nextDays')} />
        </>
      }
      aside={
        <>
          <Reminders />
          {budget.data ? (
            <Stats items={[{ label: t('home.spentThisMonth'), value: money(budget.data.months.find((m) => m.period === month)?.value ?? 0) ?? '', href: '/budget' }]} />
          ) : null}
          <Bills />
          <Messages />
        </>
      }
    />
  );
}

export function StaffHome({ membership }: { membership: Membership }) {
  const me = useMe();
  const id = membership.organizationId;
  const tasks = useApi<TaskInfo[]>(`/v1/orgs/${id}/tasks?date=${today()}`);
  const staff = useApi<{ me: string; shifts: { id: string; userId: string; date: string; startTime: string; endTime: string }[]; handovers: { id: string; note: string; author: string; at: string }[] }>(`/v1/orgs/${id}/staff`);
  const userId = me.data?.user.id;
  const mine = tasks.data?.filter((x) => !x.assigneeId || x.assigneeId === userId) ?? [];
  const care = mine.filter((x) => x.status === 'OPEN' && x.horseId && (x.type === 'MEDICATION' || x.priority === 'HIGH' || x.priority === 'CRITICAL'));
  const shift = staff.data?.shifts.find((s) => s.userId === userId && s.date >= today());
  const done = mine.filter((x) => x.status !== 'OPEN').length;
  return (
    <>
      <Stats
        items={[
          { label: t('home.myDay'), value: `${done}/${mine.length}`, progress: [done, mine.length], href: '/tasks' },
          { label: t('home.myShift'), value: shift ? `${shift.startTime}–${shift.endTime}` : '—', detail: shift && shift.date !== today() ? plDate(shift.date) : null, href: '/staff' },
        ]}
      />
      <Columns2
        main={userId ? <TodayTasks organizationId={id} mine={userId} title={t('home.duties')} limit={12} /> : null}
        aside={
          <>
            {care.length ? (
              <Card title={t('home.horsesCare')} list>
                {care.map((x) => (
                  <Item key={x.id} title={x.horseName ?? ''} subtitle={`${x.time} · ${x.title}`} left={<Avatar name={x.horseName ?? '?'} size={32} />} href={`/care/${x.horseId}`} />
                ))}
              </Card>
            ) : null}
            {staff.data?.handovers.length ? (
              <Card title={t('home.handover')} list>
                {staff.data.handovers.slice(0, 2).map((h) => (
                  <Item key={h.id} title={h.note} subtitle={`${h.author} · ${dateTime(h.at)}`} />
                ))}
              </Card>
            ) : null}
            <Agenda organizationId={id} title={t('home.schedule')} types={['BOOKING', 'EVENT']} />
            <View style={{ gap: spacing.sm }}>
              <Button variant="secondary" icon="construct-outline" title={t('home.reportFault')} onPress={() => router.push('/infrastructure')} />
              <Button variant="secondary" icon="medical-outline" title={t('emergency.title')} onPress={() => router.push('/emergency')} />
            </View>
          </>
        }
      />
    </>
  );
}

type Training = { pairs: { id: string; horseId: string; horse: string; rider: string; discipline: string | null; level: string | null }[]; sessions: { id: string; date: string; type: string; horse?: string; done: string | null }[] };
export function TrainerHome({ membership }: { membership: Membership }) {
  const training = useApi<Training>('/v1/training');
  return (
    <Columns2
      main={
        <>
          <Agenda organizationId={membership.organizationId} days={3} types={['BOOKING', 'EVENT']} title={t('home.trainingsAhead')} />
          <Card title={t('home.pairs')} action={<More href="/training" />} list>
            <Load query={training}>
              {(d) =>
                d.pairs.length ? (
                  d.pairs.map((p) => (
                    <Item key={p.id} title={`${p.rider} · ${p.horse}`} subtitle={[p.discipline, p.level].filter(Boolean).join(' · ')} left={<Avatar name={p.horse} size={32} />} href={`/horses/${p.horseId}`} />
                  ))
                ) : (
                  <Empty text={t('home.noPairs')} />
                )
              }
            </Load>
          </Card>
        </>
      }
      aside={
        <>
          {membership.permissions.includes('tasks.execute') ? <TodayTasks organizationId={membership.organizationId} title={t('home.duties')} limit={4} /> : null}
          <Messages />
          <Bills />
        </>
      }
    />
  );
}

type School = { passes: { id: string; rider: string; name: string; left: number; validTo: string }[] };
export function RiderHome({ membership }: { membership: Membership }) {
  const school = useApi<School>(`/v1/orgs/${membership.organizationId}/school`);
  return (
    <Columns2
      main={
        <>
          <Agenda organizationId={membership.organizationId} days={14} limit={8} title={t('home.nextDays')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Button icon="time-outline" title={t('quick.booking')} onPress={() => router.push('/bookings?new=1')} />
            <Button variant="secondary" icon="school-outline" title={t('home.lessons')} onPress={() => router.push('/school')} />
          </View>
        </>
      }
      aside={
        <>
          {school.data?.passes.length ? (
            <Card title={t('home.passes')} action={<More href="/school" />} list>
              {school.data.passes.map((p) => (
                <Item key={p.id} title={p.name} subtitle={`${p.rider} · ${t('home.validTo')} ${plDate(p.validTo)}`} right={<Text variant="title">{p.left}</Text>} />
              ))}
            </Card>
          ) : null}
          <Bills />
          <Messages />
        </>
      }
    />
  );
}

type Visits = { appointments: { id: string; title: string; status: string; startsAt: string | null; horse?: string | null }[] };
export function SpecialistHome({ membership }: { membership: Membership | null }) {
  const visits = useApi<Visits>('/v1/visits');
  const open = visits.data?.appointments.filter((a) => a.status === 'REQUESTED' || a.status === 'PROPOSED') ?? [];
  const alerts: Alert[] = open.map((a) => ({ key: a.id, icon: 'mail-outline', title: a.title, detail: label('enum.appointment', a.status), href: '/visits' }));
  return (
    <Columns2
      main={
        <>
          <Attention alerts={alerts} />
          <Card title={t('home.visitsAhead')} action={<More href="/visits" />} list>
            <Load query={visits}>
              {(d) => {
                const next = d.appointments.filter((a) => a.status === 'CONFIRMED');
                return next.length ? (
                  next.map((a) => <Item key={a.id} title={a.title} subtitle={a.startsAt ? dateTime(a.startsAt) : null} href="/visits" />)
                ) : (
                  <Empty text={t('home.noVisits')} />
                );
              }}
            </Load>
          </Card>
          <Agenda organizationId={membership?.organizationId} days={14} title={t('home.nextDays')} />
        </>
      }
      aside={
        <>
          <HorseStrip organizationId={membership?.permissions.includes('horses.view') ? membership.organizationId : undefined} title={t('nav.horses')} />
          <Messages />
        </>
      }
    />
  );
}
