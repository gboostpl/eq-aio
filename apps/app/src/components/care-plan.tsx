import { careItemSchema, careTypes, priorities, weekdays, type CareItemInfo, type CarePlanInfo, type Member } from '@eq/contracts';
import { t } from '@eq/i18n';
import { api, useApi } from '../lib/api';
import { ActionButton, Empty, Expander, Form, Item, label, Load, options, type FieldSpec } from './kit';
import { dateTime } from './money';
import { Card, Notice, Text } from './ui';

export const describeItem = (i: CareItemInfo) =>
  [
    i.times.join(', '),
    i.daysOfWeek.length === 7 ? t('care.daily') : i.daysOfWeek.map((d) => label('enum.weekday', String(d))).join(' '),
    i.startDate || i.endDate ? `${i.startDate ?? ''} – ${i.endDate ?? ''}` : null,
    i.excludedDates.length ? `${t('care.excluded')}: ${i.excludedDates.join(', ')}` : null,
    i.assigneeName,
  ]
    .filter(Boolean)
    .join(' · ');

export function CareItems({ plan }: { plan: CarePlanInfo }) {
  return plan.items.length ? (
    <>
      {plan.items.map((i) => (
        <Item key={i.id} title={`${label('enum.care', i.type)}: ${i.title}`} subtitle={describeItem(i)}>
          {i.instructions ? <Text>{i.instructions}</Text> : null}
        </Item>
      ))}
    </>
  ) : (
    <Empty text={t('care.noItems')} />
  );
}

/** Instrukcje opieki z wersjami: szkic → zatwierdzenie → obowiązująca. */
export function CarePlans({ stayId, organizationId, edit }: { stayId: string; organizationId: string; edit: boolean }) {
  const plans = useApi<CarePlanInfo[]>(`/v1/stays/${stayId}/plans`);
  const members = useApi<Member[]>(edit ? `/v1/orgs/${organizationId}/members` : null);
  const stock = useApi<{ id: string; name: string; unit: string }[]>(edit ? `/v1/orgs/${organizationId}/stock` : null);
  const workers = members.data?.filter((m) => m.permissions.includes('tasks.execute')) ?? [];
  const fields: FieldSpec[] = [
    { name: 'type', label: t('care.type'), type: 'select', options: options('enum.care', careTypes) },
    { name: 'title', label: t('records.title') },
    { name: 'instructions', label: t('care.instructions'), type: 'multiline', hint: t('care.noAdvice') },
    { name: 'times', label: t('care.times'), placeholder: '07:00, 18:00' },
    { name: 'daysOfWeek', label: t('care.days'), type: 'multi', options: options('enum.weekday', weekdays), hint: t('care.daysHint') },
    { name: 'excludedDates', label: t('care.excluded'), placeholder: t('common.dateFormat') },
    { name: 'startDate', label: t('care.startDate'), placeholder: t('common.dateFormat') },
    { name: 'endDate', label: t('care.endDate'), placeholder: t('common.dateFormat') },
    { name: 'assigneeId', label: t('tasks.assignee'), type: 'select', options: workers.map((m) => ({ value: m.userId, label: m.name })) },
    { name: 'priority', label: t('tasks.priority'), type: 'select', options: options('enum.priority', priorities) },
    { name: 'productId', label: t('stock.consumes'), type: 'select', options: stock.data?.map((p) => ({ value: p.id, label: `${p.name} (${p.unit})` })) ?? [] },
    { name: 'qty', label: t('stock.perExecution'), type: 'number' },
  ];

  return (
    <Load query={plans}>
      {(list) => {
        const draft = list.find((p) => p.status === 'DRAFT');
        const current = list.find((p) => p.status === 'APPROVED');
        return (
          <>
            <Card title={current ? t('care.current', { version: current.version }) : t('care.title')}>
              {current ? (
                <>
                  <Text muted>{[current.approvedByName, current.approvedAt && dateTime(current.approvedAt)].filter(Boolean).join(' · ')}</Text>
                  <CareItems plan={current} />
                </>
              ) : (
                <Empty text={t('care.none')} />
              )}
              {edit && !draft ? (
                <ActionButton title={current ? t('care.newVersion') : t('care.create')} run={() => api('POST', `/v1/stays/${stayId}/plans`)} />
              ) : null}
            </Card>
            {edit && draft ? (
              <Card title={t('care.draft', { version: draft.version })}>
                <Notice tone="success">{t('care.draftHint')}</Notice>
                {draft.items.map((i) => (
                  <Item key={i.id} title={`${label('enum.care', i.type)}: ${i.title}`} subtitle={describeItem(i)}>
                    <Expander title={t('org.editLocation')}>
                      {(close) => (
                        <Form
                          schema={careItemSchema}
                          initial={{
                            ...i,
                            times: i.times.join(', '),
                            excludedDates: i.excludedDates.join(', '),
                            daysOfWeek: i.daysOfWeek.map(String),
                            qty: i.qty ?? '',
                            assigneeId: workers.find((m) => m.name === i.assigneeName)?.userId ?? '',
                          }}
                          fields={fields}
                          submitLabel={t('profile.save')}
                          raw
                          submit={(v) => api('PUT', `/v1/plans/${draft.id}/items/${i.id}`, v)}
                          onDone={close}
                        />
                      )}
                    </Expander>
                    <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/plans/${draft.id}/items/${i.id}`)} />
                  </Item>
                ))}
                <Expander title={t('care.addItem')}>
                  {(close) => (
                    <Form
                      schema={careItemSchema}
                      initial={{ type: 'FEED', priority: 'NORMAL' }}
                      fields={fields}
                      submitLabel={t('care.addItem')}
                      raw
                      submit={(v) => api('POST', `/v1/plans/${draft.id}/items`, v)}
                      onDone={close}
                    />
                  )}
                </Expander>
                <ActionButton title={t('care.approve')} variant="primary" confirm run={() => api('POST', `/v1/plans/${draft.id}/approve`)} />
                <ActionButton title={t('care.discard')} confirm run={() => api('DELETE', `/v1/plans/${draft.id}`)} />
              </Card>
            ) : null}
          </>
        );
      }}
    </Load>
  );
}
