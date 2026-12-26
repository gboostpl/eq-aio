import type { HorseSummary } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Home } from '../../components/home/blocks';
import { ManagerHome } from '../../components/home/manager';
import { OwnerHome, RiderHome, SpecialistHome, StaffHome, TrainerHome } from '../../components/home/roles';
import { Item, label, Load } from '../../components/kit';
import { Card } from '../../components/ui';
import { useApi, useMe } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { roleOf } from '../../lib/nav';

export default function Dashboard() {
  const me = useMe();
  const horses = useApi<HorseSummary[]>('/v1/horses');
  const { membership } = useAppContext();
  // Onboarding proponujemy raz na uruchomienie, nie blokujemy nim aplikacji.
  const [offered] = useState(() => !Dashboard.offered);

  return (
    <Load query={me}>
      {(data) => {
        const fresh = !data.intent && !data.memberships.length && horses.data?.length === 0;
        if (fresh && offered) {
          Dashboard.offered = true;
          return <Redirect href="/onboarding" />;
        }
        const role = roleOf(membership, data.intent);
        return (
          <Home
            key={membership?.organizationId ?? 'personal'}
            name={data.user.name.split(' ')[0]!}
            context={membership ? `${membership.organizationName} · ${label('enum.role', membership.role)}` : t('home.personal')}
          >
            {data.invitations ? (
              <Card list>
                <Item icon="mail-outline" title={t('home.invitations', { count: data.invitations })} href="/invitations" />
              </Card>
            ) : null}
            {role === 'specialist' ? <SpecialistHome membership={membership} /> : null}
            {role !== 'specialist' && !membership ? <OwnerHome /> : null}
            {membership && role === 'manager' ? <ManagerHome membership={membership} /> : null}
            {membership && role === 'staff' ? <StaffHome membership={membership} /> : null}
            {membership && role === 'trainer' ? <TrainerHome membership={membership} /> : null}
            {membership && role === 'rider' ? <RiderHome membership={membership} /> : null}
          </Home>
        );
      }}
    </Load>
  );
}
Dashboard.offered = false;
