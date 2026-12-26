import {
  createHorseSchema,
  inviteStaySchema,
  type HorseSummary,
  type StayInfo,
} from '@eq/contracts';
import { t } from '@eq/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image } from 'react-native';
import { horseFields } from '../../../components/horse-form';
import { ActionButton, Avatar, Empty, Expander, Form, Item, label, Load, Page, Row } from '../../../components/kit';
import { Card, Field, Notice } from '../../../components/ui';
import { api, useApi } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';
import { AppError } from '../../../lib/errors';
import { fileUrl } from '../../../lib/files';

function AddHorse({ organizationId, initiallyOpen }: { organizationId?: string; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [duplicate, setDuplicate] = useState(false);
  const form = (close: () => void) => (
    <>
      {duplicate ? <Notice tone="error">{t('horses.duplicate')}</Notice> : null}
      <Form
        schema={createHorseSchema}
        fields={horseFields({ identity: true, notes: !organizationId })}
        submitLabel={duplicate ? t('horses.addAnyway') : t('horses.add')}
        submit={async (values) => {
          try {
            return await api<{ id: string }>('POST', `/v1/horses${duplicate ? '?force=1' : ''}`, {
              ...values,
              organizationId,
            });
          } catch (error) {
            if (error instanceof AppError && error.code === 'POSSIBLE_DUPLICATE') setDuplicate(true);
            throw error;
          }
        }}
        onDone={(result) => {
          close();
          router.push(`/horses/${(result as { id: string }).id}`);
        }}
      />
    </>
  );
  if (open) return <Card title={t('horses.add')}>{form(() => setOpen(false))}</Card>;
  return <Expander title={organizationId ? t('horses.addForClient') : t('horses.add')}>{form}</Expander>;
}

function StayRequests({ organizationId, manage }: { organizationId: string; manage: boolean }) {
  const stays = useApi<StayInfo[]>(`/v1/orgs/${organizationId}/stays`);
  const pending = stays.data?.filter((s) => s.status === 'PENDING') ?? [];
  if (!manage) return null;
  return (
    <>
      {pending.length ? (
        <Card title={t('stays.requests')}>
          {pending.map((s) => (
            <Item key={s.id} title={s.horseName}>
              <Row>
                <ActionButton
                  title={t('common.accept')}
                  variant="primary"
                  run={() => api('POST', `/v1/stays/${s.id}/decide`, { accept: true })}
                />
                <ActionButton
                  title={t('common.reject')}
                  confirm
                  run={() => api('POST', `/v1/stays/${s.id}/decide`, { accept: false })}
                />
              </Row>
            </Item>
          ))}
        </Card>
      ) : null}
      <Expander title={t('stays.invite')}>
        {() => (
          <Card>
            <Form
              schema={inviteStaySchema}
              fields={[{ name: 'email', label: t('field.email'), type: 'email' }]}
              submitLabel={t('invitations.send')}
              success={t('invitations.sent')}
              submit={(v) => api('POST', `/v1/orgs/${organizationId}/stay-invitations`, v)}
            />
          </Card>
        )}
      </Expander>
    </>
  );
}

export default function Horses() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  const { membership } = useAppContext();
  const organizationId = membership?.organizationId;
  const manage = Boolean(membership?.permissions.includes('horses.manage'));
  const horses = useApi<HorseSummary[]>(
    organizationId ? `/v1/horses?organizationId=${organizationId}` : '/v1/horses',
  );

  const [search, setSearch] = useState('');
  const match = (h: HorseSummary) => `${h.name} ${h.breed ?? ''} ${h.organizations.join(' ')}`.toLocaleLowerCase('pl').includes(search.trim().toLocaleLowerCase('pl'));

  return (
    <Page title={organizationId ? t('nav.horses') : t('horses.mine')}>
      {(horses.data?.length ?? 0) > 3 ? <Field label={t('common.search')} value={search} onChangeText={setSearch} /> : null}
      <Card list>
        <Load query={horses}>
          {(list) =>
            list.length ? (
              list.filter(match).map((h) => (
                <Item
                  key={h.id}
                  title={h.name}
                  subtitle={[h.breed, h.organizations.join(', ')].filter(Boolean).join(' · ') || null}
                  badge={h.relationship ? label('enum.relationship', h.relationship) : null}
                  href={`/horses/${h.id}`}
                  left={
                    h.photoUrl ? (
                      <Image
                        source={{ uri: fileUrl(h.photoUrl) }}
                        style={{ width: 48, height: 48, borderRadius: 24 }}
                        accessibilityLabel={h.name}
                      />
                    ) : (
                      <Avatar name={h.name} />
                    )
                  }
                />
              ))
            ) : (
              <Empty text={t('horses.empty')} />
            )
          }
        </Load>
      </Card>
      {organizationId ? <StayRequests organizationId={organizationId} manage={manage} /> : null}
      {!organizationId || manage ? (
        <AddHorse organizationId={organizationId} initiallyOpen={add === '1'} />
      ) : null}
    </Page>
  );
}
