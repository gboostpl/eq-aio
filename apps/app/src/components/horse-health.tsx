import { healthKinds, healthSchema, performSchema, type HealthRecordInfo, type HorseDetail } from '@eq/contracts';
import { t } from '@eq/i18n';
import { api, useApi } from '../lib/api';
import { openFile } from '../lib/files';
import { upload } from './horse-profile';
import { writeTargets } from './horse-records';
import { ActionButton, Empty, Expander, Form, Item, label, Load, options, type FieldSpec } from './kit';
import { dateTime, today } from './money';
import { Card, Notice, Text } from './ui';

export function HealthTab({ horse }: { horse: HorseDetail }) {
  const records = useApi<HealthRecordInfo[]>(`/v1/horses/${horse.id}/health`);
  const canWrite = horse.write.includes('HEALTH');
  const { contexts } = writeTargets(horse);
  const fields: FieldSpec[] = [
    { name: 'kind', label: t('health.kind'), type: 'select', options: options('enum.health', healthKinds) },
    { name: 'title', label: t('records.title') },
    { name: 'date', label: t('tasks.date'), placeholder: t('common.dateFormat') },
    { name: 'provider', label: t('health.provider') },
    { name: 'description', label: t('records.body'), type: 'multiline' },
    { name: 'nextDueDate', label: t('health.nextDue'), placeholder: t('common.dateFormat') },
    ...(contexts.length > 1 ? [{ name: 'organizationId', label: t('records.as'), type: 'select' as const, options: contexts }] : []),
    ...(horse.isOwner || horse.orgContexts.length ? [{ name: 'isPrivate', label: t('records.private'), type: 'switch' as const }] : []),
  ];
  const initial = { kind: 'VET', date: today(), organizationId: horse.relationship ? '' : (horse.orgContexts[0]?.id ?? '') };

  return (
    <>
      <Notice tone="success">{t('health.disclaimer')}</Notice>
      {canWrite ? (
        <Expander title={t('health.add')}>
          {(close) => (
            <Card>
              <Form
                schema={healthSchema}
                initial={initial}
                fields={fields}
                submitLabel={t('profile.save')}
                submit={(v) => api('POST', `/v1/horses/${horse.id}/health`, { ...v, organizationId: v.organizationId ?? (initial.organizationId || null) })}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Load query={records}>
        {(list) =>
          list.length ? (
            list.map((r) => (
              <Card key={r.id} title={`${label('enum.health', r.kind)}: ${r.title}`}>
                <Text muted>
                  {[r.date, r.provider, r.authorName, r.organizationName, r.isPrivate && t('records.privateBadge'), r.superseded && t('health.superseded')]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {r.description ? <Text>{r.description}</Text> : null}
                {r.nextDueDate && !r.superseded ? <Text variant="label">{`${t('health.nextDue')}: ${r.nextDueDate}`}</Text> : null}
                {r.logs.map((l) => (
                  <Text key={l.at} muted>{`✓ ${dateTime(l.at)} · ${l.byName}${l.note ? ` · ${l.note}` : ''}`}</Text>
                ))}
                {r.documents.map((d) => (
                  <ActionButton key={d.id} title={t('documents.open')} run={() => openFile(() => api('GET', `/v1/documents/${d.id}/url`))} />
                ))}
                {r.canEdit ? (
                  <Expander title={t('nav.more')}>
                    {() => (
                      <>
                        <Form
                          schema={performSchema}
                          fields={[{ name: 'note', label: t('health.performNote') }]}
                          submitLabel={t('health.perform')}
                          submit={(v) => api('POST', `/v1/health/${r.id}/perform`, v)}
                        />
                        <ActionButton title={t('health.attach')} run={() => upload(`/v1/health/${r.id}/documents`, 'file')} />
                        <Expander title={t('health.correct')}>
                          {(close) => (
                            <Form
                              schema={healthSchema}
                              initial={r}
                              fields={fields.filter((f) => f.name !== 'organizationId')}
                              submitLabel={t('profile.save')}
                              submit={(v) => api('POST', `/v1/health/${r.id}/correct`, v)}
                              onDone={close}
                            />
                          )}
                        </Expander>
                      </>
                    )}
                  </Expander>
                ) : null}
              </Card>
            ))
          ) : (
            <Empty text={t('health.empty')} />
          )
        }
      </Load>
    </>
  );
}
