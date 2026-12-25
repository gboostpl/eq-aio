import {
  grantUpdateSchema,
  inviteHorseSchema,
  type HorseAccessInfo,
  type HorseDetail,
} from '@eq/contracts';
import { locale, t } from '@eq/i18n';
import { api, useApi } from '../lib/api';
import { categoryField } from './category-field';
import { ActionButton, Empty, Expander, Form, Item, label, Load, options, Row } from './kit';
import { Card } from './ui';

const names = (list: string[]) => list.map((c) => label('enum.category', c)).join(', ') || '—';

export function HorseAccessTab({ horse }: { horse: HorseDetail }) {
  const base = `/v1/horses/${horse.id}`;
  const access = useApi<HorseAccessInfo>(`${base}/access`);
  const relationships = horse.isOwner
    ? ['SHARE', ...(horse.relationship === 'OWNER' ? ['OWNER'] : []), 'CO_OWNER', 'LESSEE', 'CAREGIVER', 'RIDER']
    : ['OWNER'];
  return (
    <Load query={access}>
      {(data) => (
        <>
          <Expander title={t('access.invite')}>
            {(close) => (
              <Card>
                <Form
                  schema={inviteHorseSchema}
                  initial={{ relationship: relationships[0], read: ['BASIC'] }}
                  fields={[
                    { name: 'email', label: t('field.email'), type: 'email' },
                    { name: 'relationship', label: t('access.as'), type: 'select', options: options('enum.invite', relationships) },
                    ...(horse.isOwner
                      ? [
                          { ...categoryField('read', t('access.read')), hint: t('access.shareOnly') },
                          categoryField('write', t('access.write')),
                          { name: 'accessUntil', label: t('access.until'), placeholder: t('common.dateTimeFormat') },
                        ]
                      : []),
                  ]}
                  submitLabel={t('invitations.send')}
                  submit={(v) => api('POST', `${base}/invitations`, v)}
                  onDone={close}
                />
              </Card>
            )}
          </Expander>
          <Card title={t('access.people')}>
            {data.people.length ? (
              data.people.map((p) => (
                <Item key={p.id} title={p.name} badge={label('enum.relationship', p.kind)}>
                  {horse.isOwner ? (
                    <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `${base}/people/${p.id}`)} />
                  ) : null}
                </Item>
              ))
            ) : (
              <Empty text={t('access.noOwner')} />
            )}
          </Card>
          <Card title={t('access.grants')}>
            {data.grants.length ? (
              data.grants.map((g) => (
                <Item
                  key={g.id}
                  title={g.name}
                  subtitle={`${t('access.read')}: ${names(g.read)}\n${t('access.write')}: ${names(g.write)}`}
                  badge={g.expiresAt ? `${t('access.until')} ${new Date(g.expiresAt).toLocaleDateString(locale)}` : null}
                >
                  <Expander title={t('access.change')}>
                    {(close) => (
                      <Form
                        schema={grantUpdateSchema}
                        initial={g}
                        fields={[categoryField('read', t('access.read')), categoryField('write', t('access.write'))]}
                        submitLabel={t('profile.save')}
                        submit={(v) => api('PUT', `${base}/grants/${g.id}`, v)}
                        onDone={close}
                      />
                    )}
                  </Expander>
                  <ActionButton title={t('access.revoke')} confirm run={() => api('DELETE', `${base}/grants/${g.id}`)} />
                </Item>
              ))
            ) : (
              <Empty text={t('access.noGrants')} />
            )}
          </Card>
          {data.invitations.length ? (
            <Card title={t('access.pending')}>
              {data.invitations.map((i) => (
                <Item key={i.id} title={i.email}>
                  <ActionButton title={t('invitations.revoke')} confirm run={() => api('DELETE', `/v1/invitations/${i.id}`)} />
                </Item>
              ))}
            </Card>
          ) : null}
          <Card title={t('stays.history')}>
            {data.stays.length ? (
              data.stays.map((s) => (
                <Item
                  key={s.id}
                  title={s.organizationName}
                  subtitle={[s.startedAt, s.endedAt].filter(Boolean).map((d) => new Date(d!).toLocaleDateString(locale)).join(' – ')}
                  badge={label('enum.stay', s.status)}
                >
                  {s.status === 'ACTIVE' || s.status === 'PENDING' ? (
                    <Row>
                      <ActionButton title={t('stays.end')} confirm run={() => api('POST', `/v1/stays/${s.id}/end`)} />
                    </Row>
                  ) : null}
                </Item>
              ))
            ) : (
              <Empty text={t('stays.none')} />
            )}
          </Card>
        </>
      )}
    </Load>
  );
}
