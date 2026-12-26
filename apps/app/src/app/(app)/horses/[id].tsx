import type { HealthRecordInfo, HorseDetail, StayRef, TimelineEvent } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { History } from '../../../components/history';
import { HorseAccessTab } from '../../../components/horse-access';
import { HealthTab } from '../../../components/horse-health';
import { HorseServices } from '../../../components/orders';
import { StayCard } from '../../../components/stay-card';
import { useAppContext } from '../../../lib/context';
import { HorseProfile } from '../../../components/horse-profile';
import { Documents, Timeline } from '../../../components/horse-records';
import { Avatar, Chips, Columns2, Item, label, Load, options, Page, Row } from '../../../components/kit';
import { useApi } from '../../../lib/api';
import { dateTime, plDate } from '../../../components/money';
import { Badge, Button, Card, Text } from '../../../components/ui';
import { fileUrl } from '../../../lib/files';

/** Skrót obok profilu: najbliższe terminy i ostatnie wpisy z historii konia. */
function Overview({ horse }: { horse: HorseDetail }) {
  const health = useApi<HealthRecordInfo[]>(horse.read.includes('HEALTH') ? `/v1/horses/${horse.id}/health` : null);
  const events = useApi<TimelineEvent[]>(`/v1/horses/${horse.id}/events`);
  const due = (health.data ?? []).filter((r) => r.nextDueDate && !r.superseded).sort((a, b) => a.nextDueDate!.localeCompare(b.nextDueDate!));
  return (
    <>
      {due.length ? (
        <Card title={t('home.upcoming')} list>
          {due.slice(0, 4).map((r) => (
            <Item key={r.id} icon="medkit-outline" title={r.title} subtitle={plDate(r.nextDueDate!)} />
          ))}
        </Card>
      ) : null}
      {events.data?.length ? (
        <Card title={t('horses.recent')} list>
          {events.data.slice(0, 5).map((e) => (
            <Item key={e.id} title={e.title} subtitle={`${dateTime(e.occurredAt)} · ${e.authorName}`} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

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
        const age = data.birthDate ? Math.floor((Date.now() - Date.parse(data.birthDate)) / 31_557_600_000) : null;
        const facts = [data.breed, data.sex ? label('enum.sex', data.sex) : null, age !== null ? t('horses.age', { count: age }) : null, data.color].filter(Boolean).join(' · ');
        return (
          <Page title={data.name} back width="default">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.lg }}>
              <Avatar name={data.name} size={88} uri={data.photoUrl ? fileUrl(data.photoUrl) : null} />
              <View style={{ flex: 1, minWidth: 200, gap: spacing.xs }}>
                <Text muted>{facts}</Text>
                <Row>
                  {data.relationship ? <Badge tone="primary">{label('enum.relationship', data.relationship)}</Badge> : null}
                  {data.organizations.map((o) => <Badge key={o}>{o}</Badge>)}
                </Row>
              </View>
              <Row>
                {staffHere ? <Button compact icon="clipboard-outline" title={t('care.card')} onPress={() => router.push(`/care/${data.id}`)} /> : null}
                <Button compact variant="secondary" icon="barbell-outline" title={t('nav.training')} onPress={() => router.push('/training')} />
                <Button compact variant="secondary" icon="time-outline" title={t('quick.booking')} onPress={() => router.push('/bookings?new=1')} />
              </Row>
            </View>
            <Chips tabs items={options('horse.tab', tabs)} value={tab} onChange={setTab} />
            {tab === 'profile' ? <Columns2 main={<HorseProfile horse={data} />} aside={<Overview horse={data} />} /> : null}
            {tab === 'stay'
              ? stays.data?.map((s) => <StayCard key={s.id} stayId={s.id} isOwner={data.isOwner} />)
              : null}
            {tab === 'health' ? <HealthTab horse={data} /> : null}
            {tab === 'services' ? <HorseServices horseId={data.id} /> : null}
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
