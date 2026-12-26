import { useQueryClient } from '@tanstack/react-query';
import { careTypes, priorities, taskSchema, weekdays, type HorseSummary, type Member, type TaskInfo, type TemplateInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { spacing } from '@eq/ui';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AiLinks } from '../../components/ai-links';
import { ActionButton, Chips, Empty, Expander, Form, Item, label, Load, options, Page, Row } from '../../components/kit';
import { dayLabel, shiftDate, today } from '../../components/money';
import { TaskRow } from '../../components/home/blocks';
import { executeTask, TaskCard } from '../../components/task-card';
import { Button, Card, Icon, IconButton, Notice, Progress, Sheet, Text, type PressState } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { api, useAction, useApi, useMe } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Tasks() {
  const { membership } = useAppContext();
  if (!membership) return <Redirect href="/" />;
  return <OrgTasks key={membership.organizationId} id={membership.organizationId} manage={membership.permissions.includes('tasks.manage')} />;
}

function OrgTasks({ id, manage }: { id: string; manage: boolean }) {
  const me = useMe();
  const { colors } = useTheme();
  const client = useQueryClient();
  const { new: create_ } = useLocalSearchParams<{ new?: string }>();
  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [filter, setFilter] = useState<'mine' | 'open' | 'all'>(manage ? 'open' : 'all');
  const tasks = useApi<TaskInfo[]>(`/v1/orgs/${id}/tasks?date=${date}`);
  const members = useApi<Member[]>(`/v1/orgs/${id}/members`);
  const horses = useApi<HorseSummary[]>(manage ? `/v1/horses?organizationId=${id}` : null);
  const templates = useApi<TemplateInfo[]>(manage ? `/v1/orgs/${id}/templates` : null);
  const stock = useApi<{ id: string; name: string; unit: string }[]>(manage ? `/v1/orgs/${id}/stock` : null);
  const workers = members.data?.filter((m) => m.permissions.includes('tasks.execute')) ?? [];
  const create = useAction((values: unknown) => api('POST', `/v1/orgs/${id}/tasks`, values));

  const list = tasks.data ?? [];
  const shown = list.filter((task) => (filter === 'mine' ? task.assigneeId === me.data?.user.id : filter === 'open' ? task.status === 'OPEN' : true));
  const openShown = shown.filter((x) => x.status === 'OPEN');
  const current = list.find((x) => x.id === open);
  const done = list.filter((x) => x.status !== 'OPEN').length;
  const bulk = async (run: (task: TaskInfo) => Promise<unknown>) => {
    setBulkError(null);
    for (const task of list.filter((x) => selected.includes(x.id))) {
      await run(task).catch((e: Error) => setBulkError(`${task.title}: ${e.message}`));
    }
    setSelected([]);
    void client.invalidateQueries({ queryKey: ['api'] });
  };

  return (
    <Page
      title={t('nav.tasks')}
      subtitle={date === today() ? `${t('common.today')}, ${dayLabel(date)}` : dayLabel(date)}
      actions={
        <Row>
          <AiLinks show={['voice', 'analyze']} />
          {manage ? (
            <Expander title={t('tasks.add')} icon="add" variant="primary" initiallyOpen={create_ === '1'}>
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
        </Row>
      }
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton icon="chevron-back" label={t('common.previous')} onPress={() => setDate(shiftDate(date, -1))} />
          <Button compact variant="secondary" title={t('common.today')} onPress={() => setDate(today())} />
          <IconButton icon="chevron-forward" label={t('common.next')} onPress={() => setDate(shiftDate(date, 1))} />
        </View>
        <Chips items={options('tasks.filter', ['all', 'open', 'mine'])} value={filter} onChange={(v) => setFilter(v as typeof filter)} />
        <View style={{ flexGrow: 1, minWidth: 160, gap: 4 }}>
          <Text variant="caption" muted>{t('tasks.summary', { done, all: list.length })}</Text>
          <Progress value={done} max={list.length} />
        </View>
      </View>
      {selected.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center', backgroundColor: colors.tint, padding: spacing.md, borderRadius: 8 }}>
          <Text variant="strong" style={{ flexGrow: 1 }}>{t('tasks.selected', { count: selected.length })}</Text>
          <Button compact icon="checkmark" title={t('tasks.done')} onPress={() => void bulk((task) => executeTask(task, { status: 'DONE' }))} />
          {manage && me.data ? <Button compact variant="secondary" title={t('tasks.takeOver')} onPress={() => void bulk((task) => api('PUT', `/v1/tasks/${task.id}/assign`, { assigneeId: me.data.user.id }))} /> : null}
          <Button compact variant="ghost" title={t('common.cancel')} onPress={() => setSelected([])} />
        </View>
      ) : null}
      {bulkError ? <Notice tone="error">{bulkError}</Notice> : null}
      <Load query={tasks}>
        {() =>
          shown.length ? (
            <Card list>
              {shown.map((task) => (
                <View key={task.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View style={{ flex: 1 }}>
                    <TaskRow task={task} onPress={() => setOpen(task.id)} />
                  </View>
                  {openShown.length > 1 && task.status === 'OPEN' ? (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${t('tasks.select')}: ${task.title}`}
                      accessibilityState={{ checked: selected.includes(task.id) }}
                      onPress={() => setSelected(selected.includes(task.id) ? selected.filter((x) => x !== task.id) : [...selected, task.id])}
                      style={({ hovered }: PressState) => ({ padding: spacing.sm, borderRadius: 6, backgroundColor: hovered ? colors.subtle : 'transparent' })}
                    >
                      <Icon name={selected.includes(task.id) ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={selected.includes(task.id) ? colors.primary : colors.faint} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </Card>
          ) : (
            <Card>
              <Empty text={t('tasks.empty')} />
            </Card>
          )
        }
      </Load>
      <Sheet open={Boolean(current)} title={t('tasks.details')} onClose={() => setOpen(null)}>
        {current ? <TaskCard key={current.id} task={current} manage={manage} members={workers} userId={me.data?.user.id ?? ''} /> : null}
      </Sheet>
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
