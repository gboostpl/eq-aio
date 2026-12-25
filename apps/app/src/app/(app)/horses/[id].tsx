import type { HorseDetail } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { History } from '../../../components/history';
import { HorseAccessTab } from '../../../components/horse-access';
import { HorseProfile } from '../../../components/horse-profile';
import { Documents, Timeline } from '../../../components/horse-records';
import { Chips, Load, options, Page } from '../../../components/kit';
import { useApi } from '../../../lib/api';

export default function Horse() {
  const { id, tab: initial } = useLocalSearchParams<{ id: string; tab?: string }>();
  const horse = useApi<HorseDetail>(`/v1/horses/${id}`);
  const [tab, setTab] = useState(initial ?? 'profile');

  return (
    <Load query={horse}>
      {(data) => {
        const tabs = [
          'profile',
          'timeline',
          'documents',
          ...(data.canShare ? ['access'] : []),
          ...(data.isOwner ? ['changes'] : []),
        ];
        return (
          <Page title={data.name} back>
            <Chips items={options('horse.tab', tabs)} value={tab} onChange={setTab} />
            {tab === 'profile' ? <HorseProfile horse={data} /> : null}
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
