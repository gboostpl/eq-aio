import { careTypes, priorities, taskSchema, weekdays, type HorseSummary, type Member, type TaskInfo, type TemplateInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { AiLinks } from '../../components/ai-links';
import { ActionButton, Chips, Empty, Expander, Form, Item, label, Load, options, Page, Row } from '../../components/kit';
import { shiftDate, today } from '../../components/money';
import { TaskCard } from '../../components/task-card';
import { Button, Card, Text } from '../../components/ui';
import { api, useAction, useApi, useMe } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Tasks() {
  const { membership } = useAppContext();
  if (!membership) return <Redirect href="/" />;
  return <OrgTasks key={membership.organizationId} id={membership.organizationId} manage={membership.permissions.includes('tasks.manage')} />;
}

function OrgTasks({ id, manage }: { id: string; manage: boolean }) {
  const me = useMe();
  const [date, setDate] = useState(today);
  const [filter, setFilter] = useState<'mine' | 'open' | 'all'>(manage ? 'open' : 'all');
  const tasks = useApi<TaskInfo[]>(`/v1/orgs/${id}/tasks?date=${date}`);
  const members = useApi<Member[]>(`/v1/orgs/${id}/members`);
  const horses = useApi<HorseSummary[]>(manage ? `/v1/horses?organizationId=${id}` : null);
  const templates = useApi<TemplateInfo[]>(manage ? `/v1/orgs/${id}/templates` : null);
  const stock = useApi<{ id: string; name: string; unit: string }[]>(manage ? `/v1/orgs/${id}/stock` : null);
  const workers = members.data?.filter((m) => m.permissions.includes('tasks.execute')) ?? [];
  const create = useAction((values: unknown) => api('POST', `/v1/orgs/${id}/tasks`, values));

  return (
    <Page title={t('nav.tasks')}>
      <AiLinks show={['voice', 'analyze']} />
      <Row>
        <Button title="‹" variant="secondary" onPress={() => setDate(shiftDate(date, -1))} />
        <Button title={date === today() ? t('common.today') : date} variant="secondary" onPress={() => setDate(today())} />
        <Button title="›" variant="secondary" onPress={() => setDate(shiftDate(date, 1))} />
      </Row>
      <Chips items={options('tasks.filter', ['all', 'open', 'mine'])} value={filter} onChange={(v) => setFilter(v as typeof filter)} />
      {manage ? (
        <Expander title={t('tasks.add')}>
          {(close) => (
            <Card>
              <Form
                schema={taskSchema}
                initial={{ date, type: 'OTHER', priority: 'NORMAL' }}
                fields={[
                  { name: 'title', label: t('records.title') },
                  { name: 'type', label: t('care.type'), type: 'select', options: options('enum.care', careTypes) },
                  { name: 'instructions', label: t('care.instructions'), type: 'multiline' },
                  { name: 'horseIds', label: t('nav.horses'), type: 'multi', options: horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [] },
                  { name: 'date', label: t('tasks.date'), placeholder: t('common.dateFormat') },
                  { name: 'times', label: t('care.times'), placeholder: '07:00, 18:00' },
                  { name: 'repeatDays', label: t('tasks.repeat'), type: 'multi', options: options('enum.weekday', weekdays) },
                  { name: 'endDate', label: t('care.endDate'), placeholder: t('common.dateFormat') },
                  { name: 'assigneeId', label: t('tasks.assignee'), type: 'select', options: workers.map((m) => ({ value: m.userId, label: m.name })) },
                  { name: 'priority', label: t('tasks.priority'), type: 'select', options: options('enum.priority', priorities) },
                  { name: 'productId', label: t('stock.consumes'), type: 'select', options: stock.data?.map((p) => ({ value: p.id, label: `${p.name} (${p.unit})` })) ?? [] },
                  { name: 'qty', label: t('stock.perExecution'), type: 'number' },
                ]}
                submitLabel={t('tasks.add')}
                raw
                submit={(v) => create.mutateAsync(v)}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Load query={tasks}>
        {(list) => {
          const shown = list.filter((task) =>
            filter === 'mine' ? task.assigneeId === me.data?.user.id : filter === 'open' ? task.status === 'OPEN' : true,
          );
          return shown.length ? (
            <>
              <Text muted>{t('tasks.summary', { done: list.filter((x) => x.status !== 'OPEN').length, all: list.length })}</Text>
              {shown.map((task) => (
                <TaskCard key={task.id} task={task} manage={manage} members={workers} userId={me.data?.user.id ?? ''} />
              ))}
            </>
          ) : (
            <Empty text={t('tasks.empty')} />
          );
        }}
      </Load>
      {templates.data?.length ? (
        <Card title={t('tasks.series')}>
          {templates.data.map((s) => (
            <Item
              key={s.id}
              title={s.title}
              subtitle={`${s.times.join(', ')} · ${s.daysOfWeek.map((d) => label('enum.weekday', String(d))).join(' ')} · ${s.startDate}${s.endDate ? ` – ${s.endDate}` : ''}`}
            >
              <ActionButton title={t('tasks.stopSeries')} confirm run={() => api('DELETE', `/v1/templates/${s.id}`)} />
            </Item>
          ))}
        </Card>
      ) : null}
    </Page>
  );
}
