import type { Dashboard, HorseSummary, Reminder } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Empty, Item, label, Load, Page } from '../../components/kit';
import { Card, TextLink } from '../../components/ui';
import { useApi, useMe } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Home() {
  const me = useMe();
  const horses = useApi<HorseSummary[]>('/v1/horses');
  const { membership } = useAppContext();
  const staff = membership?.permissions.some((p) => p === 'tasks.execute' || p === 'tasks.manage' || p === 'stable.manage');
  const dashboard = useApi<Dashboard>(staff ? `/v1/orgs/${membership!.organizationId}/dashboard` : null);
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
        return (
          <Page title={t('home.greeting', { name: data.user.name })}>
            {data.invitations ? (
              <Card title={t('nav.invitations')}>
                <Item title={t('home.invitations', { count: data.invitations })} href="/invitations" />
              </Card>
            ) : null}
            {data.notifications ? (
              <Card>
                <Item title={t('home.notifications', { count: data.notifications })} href="/notifications" />
              </Card>
            ) : null}
            {staff && dashboard.data ? (
              <Card title={t('home.today', { date: dashboard.data.today })}>
                <Item title={t('home.tasksOpen', { count: dashboard.data.tasks.open })} subtitle={t('home.tasksDetail', dashboard.data.tasks)} href="/tasks" />
                {membership!.permissions.includes('stable.manage') ? (
                  <Item title={t('home.orders', { count: dashboard.data.pendingOrders })} href="/services" />
                ) : null}
                {membership!.permissions.includes('horses.view') ? (
                  <>
                    <Item title={t('home.horses', { count: dashboard.data.horses })} subtitle={t('home.stays', { count: dashboard.data.pendingStays })} href="/horses" />
                    <Item title={t('home.boxes', { count: dashboard.data.freeBoxes })} href="/stable" />
                  </>
                ) : null}
              </Card>
            ) : null}
            {reminders.data?.length ? (
              <Card title={t('home.upcoming')}>
                {reminders.data.slice(0, 5).map((r, i) => (
                  <Item key={i} title={`${r.dueDate}  ${r.title}`} subtitle={r.horseName} href={`/horses/${r.horseId}?tab=health`} />
                ))}
              </Card>
            ) : null}
            {membership ? (
              <Card title={membership.organizationName}>
                <Item
                  title={label('enum.role', membership.role)}
                  subtitle={t('home.openOrganization')}
                  href="/organization"
                />
              </Card>
            ) : null}
            {membership ? null : (
            <Card title={t('nav.horses')}>
              <Load query={horses}>
                {(list) =>
                  list.length ? (
                    list.slice(0, 5).map((h) => (
                      <Item
                        key={h.id}
                        title={h.name}
                        subtitle={h.organizations.join(', ') || null}
                        href={`/horses/${h.id}`}
                      />
                    ))
                  ) : (
                    <Empty text={t('horses.empty')} />
                  )
                }
              </Load>
              <TextLink href="/horses?add=1">{t('horses.add')}</TextLink>
            </Card>
            )}
          </Page>
        );
      }}
    </Load>
  );
}
Home.offered = false;
