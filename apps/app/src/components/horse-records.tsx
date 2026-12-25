import {
  documentMetaSchema,
  eventSchema,
  type DocumentInfo,
  type HorseCategory,
  type HorseDetail,
  type TimelineEvent,
} from '@eq/contracts';
import { locale, t } from '@eq/i18n';
import { useState } from 'react';
import { api, useApi } from '../lib/api';
import { hasCamera, openFile } from '../lib/files';
import { categoryField } from './category-field';
import { upload } from './horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Item, label, Load, options, Row, type FieldSpec } from './kit';
import { Card, Field, Notice, Text } from './ui';

const now = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
};

/** Kategorie, w których wolno dodawać wpisy, we własnym imieniu lub jako ośrodek. */
export function writeTargets(horse: HorseDetail) {
  const contexts: { value: string; label: string }[] = [
    ...(horse.relationship || !horse.orgContexts.length ? [{ value: '', label: t('context.personal') }] : []),
    ...horse.orgContexts.map((o) => ({ value: o.id, label: o.name })),
  ];
  return { categories: horse.write as HorseCategory[], contexts };
}

function contextFields(horse: HorseDetail): FieldSpec[] {
  const { categories, contexts } = writeTargets(horse);
  return [
    categoryField('category', t('records.category'), categories),
    ...(contexts.length > 1
      ? [{ name: 'organizationId', label: t('records.as'), type: 'select' as const, options: contexts }]
      : []),
    ...(horse.isOwner || horse.orgContexts.length
      ? [{ name: 'isPrivate', label: t('records.private'), type: 'switch' as const }]
      : []),
  ].map((f) => (f.name === 'category' ? { ...f, type: 'select' as const } : f));
}

const defaults = (horse: HorseDetail) => ({
  category: horse.write[0] ?? '',
  organizationId: horse.relationship ? '' : (horse.orgContexts[0]?.id ?? ''),
});

export function Timeline({ horse }: { horse: HorseDetail }) {
  const events = useApi<TimelineEvent[]>(`/v1/horses/${horse.id}/events`);
  const [filter, setFilter] = useState<string>('');
  return (
    <>
      {horse.write.length ? (
        <Expander title={t('records.addEntry')}>
          {(close) => (
            <Card>
              <Form
                schema={eventSchema}
                initial={{ ...defaults(horse), occurredAt: now() }}
                fields={[
                  { name: 'title', label: t('records.title') },
                  { name: 'body', label: t('records.body'), type: 'multiline' },
                  { name: 'occurredAt', label: t('records.when'), placeholder: t('common.dateTimeFormat') },
                  ...contextFields(horse),
                ]}
                submitLabel={t('profile.save')}
                submit={(v) =>
                  api('POST', `/v1/horses/${horse.id}/events`, { ...v, organizationId: v.organizationId ?? (defaults(horse).organizationId || null) })
                }
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Chips
        items={[{ value: '', label: t('common.all') }, ...options('enum.category', horse.read)]}
        value={filter}
        onChange={setFilter}
      />
      <Card>
        <Load query={events}>
          {(list) => {
            const shown = list.filter((e) => !filter || e.category === filter);
            return shown.length ? (
              shown.map((e) => (
                <Item
                  key={e.id}
                  title={e.title}
                  subtitle={[
                    new Date(e.occurredAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }),
                    e.authorName,
                    e.organizationName,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  badge={e.isPrivate ? t('records.privateBadge') : label('enum.category', e.category)}
                >
                  {e.body ? <Text>{e.body}</Text> : null}
                </Item>
              ))
            ) : (
              <Empty text={t('records.empty')} />
            );
          }}
        </Load>
      </Card>
    </>
  );
}

function AddDocument({ horse, close }: { horse: HorseDetail; close: () => void }) {
  const initial = defaults(horse);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(horse.write.includes('DOCUMENTS') ? 'DOCUMENTS' : initial.category);
  const [organizationId, setOrganization] = useState(initial.organizationId);
  const [isPrivate, setPrivate] = useState('');
  const { categories, contexts } = writeTargets(horse);
  const meta = { title: title.trim(), category, organizationId, isPrivate: String(isPrivate === '1') };
  const send = async (source: 'file' | 'camera') => {
    if (!documentMetaSchema.safeParse({ ...meta, isPrivate: false, organizationId: organizationId || null }).success) {
      throw new Error(t('documents.titleRequired'));
    }
    if (await upload(`/v1/horses/${horse.id}/documents`, source, meta)) close();
  };
  return (
    <Card>
      <Field label={t('records.title')} value={title} onChangeText={setTitle} />
      <Chips items={options('enum.category', categories)} value={category} onChange={setCategory} />
      {contexts.length > 1 ? <Chips items={contexts} value={organizationId} onChange={setOrganization} /> : null}
      {horse.isOwner || horse.orgContexts.length ? (
        <Chips
          items={[{ value: '1', label: t('records.private') }]}
          value={isPrivate}
          onChange={(v) => setPrivate(isPrivate ? '' : v)}
        />
      ) : null}
      <Notice tone="success">{t('documents.allowed')}</Notice>
      <Row>
        <ActionButton title={t('documents.pick')} variant="primary" run={() => send('file')} />
        {hasCamera ? <ActionButton title={t('files.camera')} run={() => send('camera')} /> : null}
      </Row>
    </Card>
  );
}

export function Documents({ horse }: { horse: HorseDetail }) {
  const documents = useApi<DocumentInfo[]>(`/v1/horses/${horse.id}/documents`);
  return (
    <>
      {horse.write.length ? (
        <Expander title={t('documents.add')}>{(close) => <AddDocument horse={horse} close={close} />}</Expander>
      ) : null}
      <Card>
        <Load query={documents}>
          {(list) =>
            list.length ? (
              list.map((d) => (
                <Item
                  key={d.id}
                  title={d.title}
                  subtitle={[d.fileName, `${Math.ceil(d.size / 1024)} kB`, d.organizationName].filter(Boolean).join(' · ')}
                  badge={d.isPrivate ? t('records.privateBadge') : label('enum.category', d.category)}
                >
                  <Row>
                    <ActionButton
                      title={t('documents.open')}
                      run={() => openFile(() => api('GET', `/v1/documents/${d.id}/url`))}
                    />
                    {d.canDelete ? (
                      <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/documents/${d.id}`)} />
                    ) : null}
                  </Row>
                </Item>
              ))
            ) : (
              <Empty text={t('documents.empty')} />
            )
          }
        </Load>
      </Card>
    </>
  );
}
