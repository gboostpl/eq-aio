import { acceptInvitationSchema, type HorseSummary, type InvitationInfo } from '@eq/contracts';
import { locale, t } from '@eq/i18n';
import { router } from 'expo-router';
import { categoryField } from '../../components/category-field';
import { ActionButton, Empty, Form, label, Load, Page } from '../../components/kit';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';

const names = (list: string[]) => list.map((c) => label('enum.category', c)).join(', ');

function Invitation({ invitation: i }: { invitation: InvitationInfo }) {
  const horses = useApi<HorseSummary[]>(i.kind === 'STAY' ? '/v1/horses' : null);
  const own = horses.data?.filter((h) => h.relationship === 'OWNER' || h.relationship === 'CO_OWNER') ?? [];
  const done = (result: unknown) => {
    const { horseId } = result as { horseId: string | null };
    if (horseId) router.push(`/horses/${horseId}`);
    else router.push('/orgs');
  };
  const accept = (values: unknown) => api('POST', `/v1/invitations/${i.id}/accept`, values);
  return (
    <Card title={label('invitations.kind', i.kind)}>
      <Text>
        {[i.fromName, i.organizationName, i.horseName].filter(Boolean).join(' · ')}
      </Text>
      {i.role ? <Text muted>{label('enum.role', i.role)}</Text> : null}
      {i.relationship ? <Text muted>{label('enum.relationship', i.relationship)}</Text> : null}
      {i.read.length ? <Text muted>{`${t('access.read')}: ${names(i.read)}`}</Text> : null}
      {i.write.length ? <Text muted>{`${t('access.write')}: ${names(i.write)}`}</Text> : null}
      <Text variant="caption" muted>
        {t('invitations.validUntil', { date: new Date(i.expiresAt).toLocaleDateString(locale) })}
      </Text>
      {i.kind === 'STAY' ? (
        <Form
          schema={acceptInvitationSchema}
          initial={{ read: ['BASIC', 'CARE', 'HEALTH', 'CONTACTS'], write: ['CARE', 'HEALTH'] }}
          fields={[
            ...(own.length
              ? [{ name: 'horseId', label: t('invitations.chooseHorse'), type: 'select' as const, options: own.map((h) => ({ value: h.id, label: h.name })) }]
              : []),
            { name: 'newHorseName', label: t('invitations.newHorse') },
            categoryField('read', t('access.read')),
            categoryField('write', t('access.write')),
          ]}
          submitLabel={t('common.accept')}
          submit={accept}
          onDone={done}
        />
      ) : (
        <ActionButton
          title={t('common.accept')}
          variant="primary"
          run={async () => done(await accept({}))}
        />
      )}
      <ActionButton title={t('common.reject')} confirm run={() => api('POST', `/v1/invitations/${i.id}/decline`)} />
    </Card>
  );
}

export default function Invitations() {
  const invitations = useApi<InvitationInfo[]>('/v1/invitations');
  return (
    <Page title={t('nav.invitations')}>
      <Load query={invitations}>
        {(list) =>
          list.length ? (
            list.map((i) => <Invitation key={i.id} invitation={i} />)
          ) : (
            <Empty text={t('invitations.empty')} />
          )
        }
      </Load>
    </Page>
  );
}
