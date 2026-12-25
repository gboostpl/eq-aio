import { joinSchema, orgSchema, orgTypes } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { Empty, Expander, Form, Item, label, Load, options, Page } from '../../../components/kit';
import { Card } from '../../../components/ui';
import { api, useMe } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';

export default function Organizations() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  const me = useMe();
  const { select } = useAppContext();
  const create = (
    <Form
      schema={orgSchema}
      initial={{ type: 'BOARDING' }}
      fields={[
        { name: 'name', label: t('org.name') },
        { name: 'type', label: t('org.type'), type: 'select', options: options('enum.orgType', orgTypes) },
        { name: 'phone', label: t('org.phone') },
        { name: 'email', label: t('field.email'), type: 'email' },
      ]}
      submitLabel={t('org.create')}
      submit={(v) => api<{ id: string }>('POST', '/v1/orgs', v)}
      onDone={(result) => {
        const { id } = result as { id: string };
        select(id);
        router.push(`/orgs/${id}`);
      }}
    />
  );

  return (
    <Page title={t('nav.orgs')}>
      <Card>
        <Load query={me}>
          {({ memberships }) =>
            memberships.length ? (
              memberships.map((m) => (
                <Item
                  key={m.id}
                  title={m.organizationName}
                  subtitle={label('enum.role', m.role)}
                  badge={m.status === 'PENDING' ? t('org.pending') : null}
                  href={m.status === 'ACTIVE' ? `/orgs/${m.organizationId}` : undefined}
                />
              ))
            ) : (
              <Empty text={t('org.empty')} />
            )
          }
        </Load>
      </Card>
      <Card title={t('org.join')}>
        <Form
          schema={joinSchema}
          fields={[{ name: 'joinCode', label: t('org.joinCode'), hint: t('org.joinHint') }]}
          submitLabel={t('org.joinSubmit')}
          success={t('org.joinSent')}
          submit={(v) => api('POST', '/v1/orgs/join', v)}
        />
      </Card>
      {add === '1' ? (
        <Card title={t('org.create')}>{create}</Card>
      ) : (
        <Expander title={t('org.create')}>{() => <Card>{create}</Card>}</Expander>
      )}
    </Page>
  );
}
