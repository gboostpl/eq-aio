import type { Dashboard, EmergencySheet, Membership } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { View } from 'react-native';
import { useApi } from '../../lib/api';
import { Columns2, Empty, Item, Load, Stats } from '../kit';
import { money, today } from '../money';
import { Card, Progress, Text } from '../ui';
import { Agenda, Attention, More, TodayTasks, type Alert } from './blocks';

type Stock = { id: string; name: string; unit: string; stock: number; min: number; low: boolean; daysLeft: number | null };
type Box = { id: string; occupants: unknown[]; capacity: number; blocked: boolean };
type Fault = { id: string; title: string; target: string | null; status: string; blocksUse: boolean };
type Staff = { shifts: { id: string; name: string; date: string; startTime: string; endTime: string; absent: boolean }[]; unassigned: number; uncovered: string[] };
type Finance = { revenue: number; cost: number; overdue: number; cashIn: number };

export function ManagerHome({ membership }: { membership: Membership }) {
  const id = membership.organizationId;
  const base = `/v1/orgs/${id}`;
  const can = (p: string) => membership.permissions.includes(p as never);
  const dashboard = useApi<Dashboard>(`${base}/dashboard`);
  const stock = useApi<Stock[]>(can('stock.manage') ? `${base}/stock` : null);
  const boxes = useApi<Box[]>(can('horses.view') ? `${base}/boxes` : null);
  const faults = useApi<Fault[]>(`${base}/faults`);
  const staff = useApi<Staff>(`${base}/staff`);
  const finance = useApi<Finance>(can('finance.manage') ? `${base}/finance-report` : null);
  const emergency = useApi<EmergencySheet>(can('tasks.execute') ? `${base}/emergency` : null);

  const places = boxes.data?.filter((b) => !b.blocked).reduce((n, b) => n + b.capacity, 0) ?? 0;
  const taken = boxes.data?.reduce((n, b) => n + b.occupants.length, 0) ?? 0;
  const low = stock.data?.filter((s) => s.low || s.stock < s.min) ?? [];
  const away = emergency.data?.horses.filter((h) => h.away) ?? [];

  return (
    <Load query={dashboard}>
      {(d) => {
        const all = d.tasks.open + d.tasks.done;
        const alerts: Alert[] = [
          ...(d.tasks.overdue ? [{ key: 'overdue', icon: 'alarm-outline' as const, title: t('home.alertOverdue', { count: d.tasks.overdue }), href: '/tasks' as const, urgent: true }] : []),
          ...(d.tasks.problems ? [{ key: 'problems', icon: 'warning-outline' as const, title: t('home.alertProblems', { count: d.tasks.problems }), href: '/tasks' as const, urgent: true }] : []),
          ...(faults.data?.filter((f) => f.status !== 'DONE').slice(0, 3).map((f) => ({ key: f.id, icon: 'construct-outline' as const, title: f.title, detail: [t('home.alertFault'), f.target].filter(Boolean).join(' · '), href: '/infrastructure' as const, urgent: f.blocksUse })) ?? []),
          ...low.map((s) => ({ key: s.id, icon: 'cube-outline' as const, title: t('home.alertStock', { name: s.name }), detail: t('home.stockLevel', { stock: s.stock, min: s.min, unit: s.unit }), href: '/stock' as const })),
          ...(d.pendingStays ? [{ key: 'stays', icon: 'mail-outline' as const, title: t('home.stays', { count: d.pendingStays }), href: '/horses' as const }] : []),
          ...(d.pendingOrders && can('stable.manage') ? [{ key: 'orders', icon: 'clipboard-outline' as const, title: t('home.alertOrders', { count: d.pendingOrders }), href: '/services' as const }] : []),
          ...(finance.data?.overdue ? [{ key: 'money', icon: 'card-outline' as const, title: t('home.alertOverdueMoney', { amount: money(finance.data.overdue) ?? '' }), href: '/billing?tab=clients' as const, urgent: true }] : []),
          ...away.map((h) => ({ key: h.horseId, icon: 'exit-outline' as const, title: t('home.alertAway', { name: h.horseName }), href: `/horses/${h.horseId}` as const })),
        ];
        return (
          <>
            <Stats
              items={[
                { label: t('home.statDoneToday'), value: `${d.tasks.done}/${all}`, progress: [d.tasks.done, all], href: '/tasks' },
                ...(places ? [{ label: t('home.statOccupancy'), value: `${Math.round((taken / places) * 100)}%`, progress: [taken, places] as [number, number], detail: t('home.boxesTaken', { taken, places }), href: '/stable' as const }] : []),
                { label: t('nav.horses'), value: d.horses, href: '/horses' },
                ...(finance.data ? [{ label: t('home.statCashIn'), value: money(finance.data.cashIn) ?? '0', detail: finance.data.overdue ? t('home.overdueAmount', { amount: money(finance.data.overdue) ?? '' }) : t('home.noOverdue'), href: '/billing?tab=report' as const }] : []),
              ]}
            />
            <Columns2
              main={
                <>
                  <Attention alerts={alerts} />
                  <TodayTasks organizationId={id} title={t('home.duties')} limit={6} />
                  <Agenda organizationId={id} title={t('home.schedule')} types={['BOOKING', 'EVENT', 'HEALTH']} />
                </>
              }
              aside={
                <>
                  <Agenda organizationId={id} days={7} types={['BOOKING']} limit={4} title={t('home.nextBookings')} empty={t('booking.empty')} />
                  <Card title={t('home.onShift')} action={<More href="/staff">{t('nav.staff')}</More>} list>
                    {staff.data?.shifts.filter((s) => s.date === today()).map((s) => (
                      <Item key={s.id} title={s.name} badge={s.absent ? t('home.absent') : null} alert={s.absent} right={<Text muted>{`${s.startTime}–${s.endTime}`}</Text>} />
                    ))}
                    {staff.data && !staff.data.shifts.some((s) => s.date === today()) ? <Empty text={t('home.noShift')} /> : null}
                  </Card>
                  {stock.data?.length ? (
                    <Card title={t('nav.stock')} action={<More href="/stock" />}>
                      {stock.data.slice(0, 4).map((s) => (
                        <View key={s.id} style={{ gap: spacing.xs }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <Text variant="strong">{s.name}</Text>
                            <Text muted>{`${s.stock} ${s.unit}`}</Text>
                          </View>
                          <Progress value={s.stock} max={Math.max(s.stock, s.min * 2)} tone={s.stock < s.min ? 'danger' : 'primary'} />
                        </View>
                      ))}
                    </Card>
                  ) : null}
                </>
              }
            />
          </>
        );
      }}
    </Load>
  );
}
