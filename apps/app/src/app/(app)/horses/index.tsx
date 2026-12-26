import { createHorseSchema, inviteStaySchema, type HorseSummary, type Reminder, type StayInfo, type TaskInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { TaskRow } from '../../../components/home/blocks';
import { horseFields } from '../../../components/horse-form';
import { ActionButton, Avatar, Expander, Form, Item, label, Load, Page, Row, Table } from '../../../components/kit';
import { plDate, today } from '../../../components/money';
import { Badge, Button, Card, Field, Notice, Sheet, Text } from '../../../components/ui';
import { useLayout } from '../../../lib/layout';
import { api, useApi } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';
import { AppError } from '../../../lib/errors';
import { fileUrl } from '../../../lib/files';

function AddHorse({ organizationId, initiallyOpen }: { organizationId?: string; initiallyOpen: boolean }) {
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
  return (
    <Expander title={organizationId ? t('horses.addForClient') : t('horses.add')} icon="add" variant="primary" initiallyOpen={initiallyOpen}>
      {form}
    </Expander>
  );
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
    </>
  );
}

function Invite({ organizationId }: { organizationId: string }) {
  return (
    <Expander title={t('stays.invite')} icon="mail-outline">
      {() => (
        <Form
          schema={inviteStaySchema}
          fields={[{ name: 'email', label: t('field.email'), type: 'email' }]}
          submitLabel={t('invitations.send')}
          success={t('invitations.sent')}
          submit={(v) => api('POST', `/v1/orgs/${organizationId}/stay-invitations`, v)}
        />
      )}
    </Expander>
  );
}

const photo = (h: { name: string; photoUrl: string | null }, size: number) => <Avatar name={h.name} size={size} uri={h.photoUrl ? fileUrl(h.photoUrl) : null} />;

/** Szybki podgląd bez opuszczania listy. */
function Preview({ horse, organizationId, box }: { horse: HorseSummary; organizationId?: string; box?: string }) {
  const reminders = useApi<Reminder[]>(organizationId ? null : '/v1/reminders');
  const tasks = useApi<TaskInfo[]>(organizationId ? `/v1/orgs/${organizationId}/tasks?date=${today()}` : null);
  const own = tasks.data?.filter((x) => x.horseId === horse.id) ?? [];
  return (
    <>
      <View style={{ flexDirection: 'row', gap: spacing.lg, alignItems: 'center' }}>
        {photo(horse, 72)}
        <View style={{ flex: 1 }}>
          <Text variant="title">{horse.name}</Text>
          <Text muted>{[horse.breed, box && `${t('boxes.box')} ${box}`, ...horse.organizations].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      <Button title={t('horses.open')} icon="arrow-forward" onPress={() => router.push(`/horses/${horse.id}`)} />
      <Row>
        <Button compact variant="secondary" icon="medkit-outline" title={t('horse.tab.health')} onPress={() => router.push(`/horses/${horse.id}?tab=health`)} />
        <Button compact variant="secondary" icon="document-outline" title={t('horse.tab.documents')} onPress={() => router.push(`/horses/${horse.id}?tab=documents`)} />
        <Button compact variant="secondary" icon="time-outline" title={t('horse.tab.timeline')} onPress={() => router.push(`/horses/${horse.id}?tab=timeline`)} />
      </Row>
      {own.length ? (
        <Card title={t('home.duties')} list>
          {own.map((x) => (
            <TaskRow key={x.id} task={x} />
          ))}
        </Card>
      ) : null}
      {reminders.data?.some((r) => r.horseId === horse.id) ? (
        <Card title={t('home.upcoming')} list>
          {reminders.data
            .filter((r) => r.horseId === horse.id)
            .map((r, i) => (
              <Item key={i} icon="medkit-outline" title={r.title} subtitle={plDate(r.dueDate)} />
            ))}
        </Card>
      ) : null}
    </>
  );
}

export default function Horses() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  const { membership } = useAppContext();
  const { desktop } = useLayout();
  const organizationId = membership?.organizationId;
  const manage = Boolean(membership?.permissions.includes('horses.manage'));
  const horses = useApi<HorseSummary[]>(organizationId ? `/v1/horses?organizationId=${organizationId}` : '/v1/horses');
  const boxes = useApi<{ name: string; occupants: { horseName: string }[] }[]>(organizationId ? `/v1/orgs/${organizationId}/boxes` : null);
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const boxOf = (h: HorseSummary) => boxes.data?.find((b) => b.occupants.some((o) => o.horseName === h.name))?.name;
  const fold = (v: string) => v.trim().toLocaleLowerCase('pl');
  const current = horses.data?.find((h) => h.id === preview);
  const open = (h: HorseSummary) => (desktop ? setPreview(h.id) : router.push(`/horses/${h.id}`));

  return (
    <Page
      width="wide"
      title={organizationId ? t('nav.horses') : t('horses.mine')}
      subtitle={horses.data ? t('horses.count', { count: horses.data.length }) : null}
      actions={
        <Row>
          {organizationId && manage ? <Invite organizationId={organizationId} /> : null}
          {!organizationId || manage ? <AddHorse organizationId={organizationId} initiallyOpen={add === '1'} /> : null}
        </Row>
      }
    >
      {organizationId ? <StayRequests organizationId={organizationId} manage={manage} /> : null}
      {(horses.data?.length ?? 0) > 3 ? (
        <View style={{ maxWidth: 320 }}>
          <Field label={t('common.search')} value={search} onChangeText={setSearch} />
        </View>
      ) : null}
      <Load query={horses}>
        {(list) => (
          <Table
            empty={t('horses.empty')}
            selected={preview}
            onRow={open}
            rows={list.filter((h) => fold(`${h.name} ${h.breed ?? ''} ${h.organizations.join(' ')}`).includes(fold(search)))}
            columns={[
              {
                key: 'name',
                title: t('horses.column.name'),
                flex: 2,
                render: (h) => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    {photo(h, 32)}
                    <Text variant="strong">{h.name}</Text>
                  </View>
                ),
              },
              { key: 'breed', title: t('horse.breed'), render: (h) => h.breed ?? '—' },
              ...(organizationId
                ? [{ key: 'box', title: t('boxes.box'), width: 90, render: (h: HorseSummary) => boxOf(h) ?? '—' }]
                : [{ key: 'stable', title: t('horse.stable'), flex: 2, render: (h: HorseSummary) => h.organizations.join(', ') || '—' }]),
              ...(organizationId ? [] : [{ key: 'rel', title: t('horses.column.relation'), render: (h: HorseSummary) => (h.relationship ? <Badge>{label('enum.relationship', h.relationship)}</Badge> : '—') }]),
            ]}
            mobile={(h) => (
              <Item
                key={h.id}
                title={h.name}
                subtitle={[h.breed, boxOf(h) && `${t('boxes.box')} ${boxOf(h)}`, organizationId ? null : h.organizations.join(', ')].filter(Boolean).join(' · ') || null}
                left={photo(h, 44)}
                onPress={() => open(h)}
              />
            )}
          />
        )}
      </Load>
      <Sheet open={Boolean(current)} title={t('horses.preview')} onClose={() => setPreview(null)}>
        {current ? <Preview horse={current} organizationId={membership?.permissions.includes('tasks.execute') ? organizationId : undefined} box={boxOf(current)} /> : null}
      </Sheet>
    </Page>
  );
}
