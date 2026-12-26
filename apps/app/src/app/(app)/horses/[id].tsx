import type { HorseDetail, StayRef } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { History } from '../../../components/history';
import { HorseAccessTab } from '../../../components/horse-access';
import { HealthTab } from '../../../components/horse-health';
import { HorseServices } from '../../../components/orders';
import { StayCard } from '../../../components/stay-card';
import { useAppContext } from '../../../lib/context';
import { HorseProfile } from '../../../components/horse-profile';
import { Documents, Timeline } from '../../../components/horse-records';
import { Chips, Load, options, Page } from '../../../components/kit';
import { useApi } from '../../../lib/api';
import { TextLink } from '../../../components/ui';

export default function Horse() {
  const { id, tab: initial } = useLocalSearchParams<{ id: string; tab?: string }>();
  const horse = useApi<HorseDetail>(`/v1/horses/${id}`);
  const [tab, setTab] = useState(initial ?? 'profile');

  const stays = useApi<StayRef[]>(`/v1/horses/${id}/active-stays`);
  const { membership } = useAppContext();
  const staffHere = membership?.permissions.includes('tasks.execute');

  return (
    <Load query={horse}>
      {(data) => {
        const tabs = [
          'profile',
          ...(stays.data?.length ? ['stay'] : []),
          ...(data.read.includes('HEALTH') ? ['health'] : []),
          ...(data.relationship && data.relationship !== 'RIDER' ? ['services'] : []),
          'timeline',
          'documents',
          ...(data.canShare ? ['access'] : []),
          ...(data.isOwner ? ['changes'] : []),
        ];
        return (
          <Page title={data.name} back>
            <Chips scroll items={options('horse.tab', tabs)} value={tab} onChange={setTab} />
            {tab === 'profile' ? <HorseProfile horse={data} /> : null}
            {tab === 'stay'
              ? stays.data?.map((s) => <StayCard key={s.id} stayId={s.id} isOwner={data.isOwner} />)
              : null}
            {tab === 'health' ? <HealthTab horse={data} /> : null}
            {tab === 'services' ? <HorseServices horseId={data.id} /> : null}
            {staffHere && tab === 'profile' ? <TextLink href={`/care/${data.id}`}>{t('care.card')}</TextLink> : null}
            {tab === 'timeline' ? <Timeline horse={data} /> : null}
            {tab === 'documents' ? <Documents horse={data} /> : null}
            {tab === 'access' ? <HorseAccessTab horse={data} /> : null}
            {tab === 'changes' ? <History path={`/v1/horses/${data.id}/history`} /> : null}
          </Page>
        );
      }}
    </Load>
  );
}
