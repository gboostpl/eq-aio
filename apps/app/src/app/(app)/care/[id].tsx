import type { CareCard } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { CareItems } from '../../../components/care-plan';
import { Compose } from '../../../components/compose';
import { ActionButton, Expander, Info, Load, Page } from '../../../components/kit';
import { Card, Notice, Text, TextLink } from '../../../components/ui';
import { api, useApi } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';

export default function QuickCare() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { membership, memberships } = useAppContext();
  // Link z powiadomienia może przyjść w kontekście osobistym.
  const org = membership?.permissions.includes('tasks.execute')
    ? membership
    : memberships.find((m) => m.permissions.includes('tasks.execute'));
  const card = useApi<CareCard>(org ? `/v1/orgs/${org.organizationId}/care/${id}` : null);

  if (!org) {
    return (
      <Page title={t('care.card')} back>
        <TextLink href={`/horses/${id}?tab=stay`}>{t('care.openHorse')}</TextLink>
      </Page>
    );
  }
  return (
    <Load query={card}>
      {(data) => (
        <Page title={data.horseName} back>
          {data.away ? <Notice tone="error">{t('care.away')}</Notice> : null}
          <Card>
            <Info name={t('boxes.box')} value={data.boxName} />
            <Info name={t('stays.emergency')} value={data.emergencyInfo} />
            <Info name={t('stays.vet')} value={data.vetContact} />
            {data.ownerContacts.map((c) => (
              <Info key={c.name} name={c.name} value={[c.phone, c.emergencyName, c.emergencyPhone].filter(Boolean).join(' · ')} />
            ))}
          </Card>
          <Card title={data.plan ? t('care.current', { version: data.plan.version }) : t('care.title')}>
            {data.plan ? <CareItems plan={data.plan} /> : <Text muted>{t('care.none')}</Text>}
            {data.plan && !data.plan.acknowledged ? (
              <ActionButton title={t('care.ack')} variant="primary" run={() => api('POST', `/v1/plans/${data.plan!.id}/ack`)} />
            ) : null}
          </Card>
          <TextLink href={`/horses/${data.horseId}`}>{t('care.openHorse')}</TextLink>
          <Expander title={t('messages.thread')}>
            {() => (
              <Card>
                <Compose organizationId={org.organizationId} kind="HORSE" extra={{ horseId: data.horseId }} />
              </Card>
            )}
          </Expander>
        </Page>
      )}
    </Load>
  );
}
