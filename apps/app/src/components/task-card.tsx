import { executeTaskSchema, problemSchema, type Member, type TaskInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { router } from 'expo-router';
import { View } from 'react-native';
import { api } from '../lib/api';
import { AppError } from '../lib/errors';
import { enqueue, useOffline } from '../lib/offline';
import { hasCamera, openFile } from '../lib/files';
import { upload } from './horse-profile';
import { ActionButton, Chips, Form, label, options, Row } from './kit';
import { dateTime, plDate } from './money';
import { Notice, Text } from './ui';

export async function executeTask(task: TaskInfo, input: object) {
  const path = `/v1/tasks/${task.id}/execute`;
  const body = { planVersion: task.planVersion, ...input };
  try {
    await api('POST', path, body);
  } catch (error) {
    // Bez sieci potwierdzenie czeka na urządzeniu; serwer przyjmie je tylko raz.
    if (!(error instanceof AppError && error.code === 'NETWORK')) throw error;
    await enqueue({ path, body, taskId: task.id, title: task.title });
  }
}

/** Szczegóły zadania w panelu: wynik, problem, zdjęcia, przydział. */
export function TaskCard({
  task,
  userId,
  manage,
  members,
}: {
  task: TaskInfo;
  userId: string;
  manage: boolean;
  members: Member[];
}) {
  const execute = (input: object) => executeTask(task, input);
  const queued = useOffline().queue.some((q) => q.taskId === task.id && !q.error);
  const open = task.status === 'OPEN' && !queued;
  const flags = [
    task.overdue ? t('tasks.overdue') : null,
    task.priority === 'HIGH' || task.priority === 'CRITICAL' ? label('enum.priority', task.priority) : null,
    queued ? t('offline.queued') : null,
    task.status === 'OPEN' ? null : label('enum.taskStatus', task.status),
  ].filter(Boolean);

  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <Text variant="title">{task.title}</Text>
        <Text muted>
          {[task.horseName, task.boxName && `${t('boxes.box')} ${task.boxName}`, task.assigneeName ?? t('tasks.unassigned'), `${plDate(task.date)} ${task.time}`]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {flags.length ? <Text variant="label">{flags.join(' · ')}</Text> : null}
        {task.instructions ? <Text>{task.instructions}</Text> : null}
        {task.problem ? <Notice tone="error">{task.problem}</Notice> : null}
        {task.execution ? (
          <Text muted>
            {[task.execution.byName, dateTime(task.execution.at), task.execution.reason, task.execution.note]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ) : null}
      </View>
      {task.photos.map((photo) => (
        <ActionButton
          key={photo.id}
          title={t('tasks.showPhoto')}
          run={() => openFile(() => api('GET', `/v1/documents/${photo.id}/url`))}
        />
      ))}
      {open ? (
        <ActionButton title={t('tasks.done')} variant="primary" run={() => execute({ status: 'DONE' })} />
      ) : null}
          <View style={{ gap: spacing.md }}>
            {open ? (
              <Form
                schema={executeTaskSchema}
                initial={{ status: 'PARTIAL' }}
                fields={[
                  {
                    name: 'status',
                    label: t('tasks.result'),
                    type: 'select',
                    options: options('enum.taskStatus', ['DONE', 'PARTIAL', 'SKIPPED']),
                  },
                  { name: 'reason', label: t('tasks.reason') },
                  { name: 'usedQty', label: t('stock.used'), type: 'number' },
                  { name: 'note', label: t('tasks.note'), type: 'multiline' },
                ]}
                submitLabel={t('profile.save')}
                raw
                submit={(v) => execute(v)}
              />
            ) : null}
            <Form
              schema={problemSchema}
              fields={[{ name: 'note', label: t('tasks.problem'), type: 'multiline' }]}
              submitLabel={t('tasks.reportProblem')}
              success={t('tasks.problemSent')}
              submit={(v) => api('POST', `/v1/tasks/${task.id}/problem`, v)}
            />
            <Row>
              <ActionButton title={t('tasks.addPhoto')} run={() => upload(`/v1/tasks/${task.id}/photo`, 'image')} />
              {hasCamera ? (
                <ActionButton title={t('files.camera')} run={() => upload(`/v1/tasks/${task.id}/photo`, 'camera')} />
              ) : null}
            </Row>
            {task.horseId ? (
              <ActionButton title={t('care.card')} run={async () => router.push(`/care/${task.horseId}`)} />
            ) : null}
            {manage ? (
              <>
                <Text variant="label">{t('tasks.assignee')}</Text>
                <Chips
                  items={members.map((m) => ({ value: m.userId, label: m.name }))}
                  value={task.assigneeId}
                  onChange={(id) =>
                    void api('PUT', `/v1/tasks/${task.id}/assign`, { assigneeId: id === task.assigneeId ? null : id })
                  }
                />
              </>
            ) : null}
            {open && task.assigneeId !== userId ? (
              <ActionButton
                title={t('tasks.takeOver')}
                run={() => api('PUT', `/v1/tasks/${task.id}/assign`, { assigneeId: userId })}
              />
            ) : null}
            {open && manage ? (
              <ActionButton title={t('tasks.cancel')} confirm run={() => api('DELETE', `/v1/tasks/${task.id}`)} />
            ) : null}
          </View>
    </View>
  );
}
