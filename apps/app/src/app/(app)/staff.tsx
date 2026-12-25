import { handoverSchema, leaveSchema, shiftSchema, shiftTemplateSchema, staffSchema, weekdays, workLogSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, type FieldSpec } from '../../components/kit';
import { dateTime, dayLabel, today } from '../../components/money';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

type Data = {
  manage: boolean;
  me: string;
  people: { userId: string; name: string; role: string; position: string | null; competencies: string | null; rateGrosze: number | null; days: number[]; note: string | null; minutes30: number; done30: number; absentToday: boolean }[];
  shifts: { id: string; name: string; date: string; startTime: string; endTime: string; note: string | null; absent: boolean }[];
  templates: { id: string; name: string; userName: string; days: number[]; startTime: string; endTime: string }[];
  leaves: { id: string; userId: string; name: string; fromDate: string; toDate: string; reason: string; status: string; substituteName: string | null }[];
  logs: { id: string; name: string; date: string; minutes: number; note: string | null }[];
  handovers: { id: string; note: string; author: string; at: string }[];
  unassigned: number;
  overdue: number;
  uncovered: string[];
};

export default function Staff() {
  const { membership } = useAppContext();
  if (!membership || membership.role === 'CLIENT') return <Redirect href="/" />;
  return <OrgStaff key={membership.organizationId} id={membership.organizationId} />;
}

function OrgStaff({ id }: { id: string }) {
  const [tab, setTab] = useState('schedule');
  const data = useApi<Data>(`/v1/orgs/${id}/staff`);
  return (
    <Page title={t('nav.staff')}>
      <Chips items={options('staff', ['schedule', 'people', 'leaves', 'hours', 'handover'])} value={tab} onChange={setTab} />
      <Load query={data}>{(d) => <Tab id={id} tab={tab} d={d} />}</Load>
    </Page>
  );
}

function Tab({ id, tab, d }: { id: string; tab: string; d: Data }) {
  const base = `/v1/orgs/${id}`;
  const worker: FieldSpec = { name: 'userId', label: t('staff.worker'), type: 'select', options: d.people.map((p) => ({ value: p.userId, label: p.name })) };
  const time: FieldSpec[] = [
    { name: 'startTime', label: t('staff.start'), placeholder: '07:00' },
    { name: 'endTime', label: t('staff.end'), placeholder: '15:00' },
  ];
  const days: FieldSpec = { name: 'days', label: t('staff.days'), type: 'multi', options: options('enum.weekday', weekdays) };

  if (tab === 'schedule') {
    const dates = [...new Set(d.shifts.map((s) => s.date))];
    return (
      <>
        <Card>
          <Info name={t('staff.unassigned')} value={d.unassigned} />
          <Info name={t('staff.overdue')} value={d.overdue} />
          <Info name={t('staff.uncovered')} value={d.uncovered.length ? d.uncovered.map(dayLabel).join(', ') : '0'} />
          <ActionButton title={t('nav.tasks')} run={async () => router.push('/tasks')} />
        </Card>
        {d.manage ? (
          <Row>
            <View style={{ gap: spacing.sm, flex: 1 }}>
              <Expander title={t('staff.addShift')}>
                {(close) => (
                  <Card>
                    <Form raw schema={shiftSchema} initial={{ date: today(), startTime: '07:00', endTime: '15:00' }} fields={[worker, { name: 'date', label: t('tasks.date') }, ...time]} submitLabel={t('staff.addShift')} submit={(v) => api('POST', `${base}/shifts`, v)} onDone={close} />
                  </Card>
                )}
              </Expander>
              <Expander title={t('staff.template')}>
                {(close) => (
                  <Card>
                    <Form raw schema={shiftTemplateSchema} initial={{ startTime: '07:00', endTime: '15:00', weeks: 4 }} fields={[{ name: 'name', label: t('staff.templateName') }, worker, days, ...time, { name: 'weeks', label: t('staff.weeks'), type: 'number' }]} submitLabel={t('common.add')} submit={(v) => api('POST', `${base}/shift-templates`, v)} onDone={close} />
                    {d.templates.map((tpl) => (
                      <Item key={tpl.id} title={`${tpl.name} · ${tpl.userName}`} subtitle={`${tpl.days.map((x) => label('enum.weekday', String(x))).join(' ')} ${tpl.startTime}–${tpl.endTime}`}>
                        <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `${base}/shift-templates/${tpl.id}`)} />
                      </Item>
                    ))}
                  </Card>
                )}
              </Expander>
            </View>
          </Row>
        ) : null}
        {dates.length === 0 ? <Empty text={t('staff.noShifts')} /> : null}
        {dates.map((date) => (
          <Card key={date} title={dayLabel(date)}>
            {d.shifts.filter((s) => s.date === date).map((s) => (
              <Item key={s.id} title={`${s.startTime}–${s.endTime}  ${s.name}`} subtitle={s.note} badge={s.absent ? t('staff.absent') : null}>
                {d.manage ? <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `${base}/shifts/${s.id}`)} /> : null}
              </Item>
            ))}
          </Card>
        ))}
      </>
    );
  }
  if (tab === 'people') {
    return (
      <Card>
        {d.people.map((p) => (
          <Item key={p.userId} title={p.name} badge={p.absentToday ? t('staff.absent') : null} subtitle={[p.position ?? label('enum.role', p.role), p.competencies].filter(Boolean).join(' · ')}>
            <Text muted>{`${t('staff.done30', { count: p.done30 })} · ${t('staff.hours30', { hours: Math.round(p.minutes30 / 6) / 10 })}`}</Text>
            {p.days.length ? <Info name={t('staff.availability')} value={p.days.map((x) => label('enum.weekday', String(x))).join(' ')} /> : null}
            {d.manage ? (
              <Expander title={t('staff.profile')}>
                {(close) => (
                  <Form
                    raw
                    schema={staffSchema}
                    initial={{ userId: p.userId, position: p.position, competencies: p.competencies, note: p.note, rate: p.rateGrosze === null ? '' : (p.rateGrosze / 100).toFixed(2), days: p.days.map(String) }}
                    fields={[{ name: 'position', label: t('staff.position') }, { name: 'competencies', label: t('staff.competencies'), type: 'multiline' }, { name: 'rate', label: t('staff.rate'), type: 'number' }, days, { name: 'note', label: t('tasks.note') }]}
                    submitLabel={t('profile.save')}
                    submit={(v) => api('PUT', `${base}/staff-profile`, { ...(v as object), userId: p.userId })}
                    onDone={close}
                  />
                )}
              </Expander>
            ) : null}
          </Item>
        ))}
      </Card>
    );
  }
  if (tab === 'leaves') {
    return (
      <>
        <Expander title={t('staff.addLeave')}>
          {(close) => (
            <Card>
              <Form raw schema={leaveSchema} initial={{ fromDate: today(), toDate: today() }} fields={[...(d.manage ? [worker] : []), { name: 'fromDate', label: t('staff.from') }, { name: 'toDate', label: t('staff.to') }, { name: 'reason', label: t('staff.reason') }]} submitLabel={t('staff.addLeave')} submit={(v) => api('POST', `${base}/leaves`, v)} onDone={close} />
            </Card>
          )}
        </Expander>
        <Card>
          {d.leaves.length === 0 ? <Empty text={t('staff.noLeaves')} /> : null}
          {d.leaves.map((l) => (
            <Item key={l.id} title={`${l.name}: ${l.fromDate} – ${l.toDate}`} badge={label('enum.leave', l.status)} subtitle={[l.reason, l.substituteName && `${t('staff.substitute')}: ${l.substituteName}`].filter(Boolean).join(' · ')}>
              {d.manage && l.status === 'REQUESTED' ? <Decide leaveId={l.id} people={d.people.filter((p) => p.userId !== l.userId)} /> : null}
            </Item>
          ))}
        </Card>
      </>
    );
  }
  if (tab === 'hours') {
    return (
      <>
        <Expander title={t('staff.addHours')}>
          {(close) => (
            <Card>
              <Form raw schema={workLogSchema} initial={{ date: today() }} fields={[...(d.manage ? [worker] : []), { name: 'date', label: t('tasks.date') }, { name: 'hours', label: t('staff.hoursCount'), type: 'number' }, { name: 'note', label: t('tasks.note') }]} submitLabel={t('profile.save')} submit={(v) => api('POST', `${base}/worklogs`, v)} onDone={close} />
            </Card>
          )}
        </Expander>
        <Card>
          {d.logs.length === 0 ? <Empty text={t('staff.noHours')} /> : null}
          {d.logs.map((l) => (
            <Item key={l.id} title={`${l.name} · ${l.minutes / 60} h`} subtitle={[l.date, l.note].filter(Boolean).join(' · ')} />
          ))}
        </Card>
      </>
    );
  }
  return (
    <>
      <Card>
        <Form raw schema={handoverSchema} fields={[{ name: 'note', label: t('staff.note'), type: 'multiline' }]} submitLabel={t('staff.send')} submit={(v) => api('POST', `${base}/handovers`, v)} />
      </Card>
      <Card>
        {d.handovers.length === 0 ? <Empty text={t('staff.noNotes')} /> : null}
        {d.handovers.map((h) => (
          <Item key={h.id} title={`${h.author} · ${dateTime(h.at)}`}>
            <Text>{h.note}</Text>
          </Item>
        ))}
      </Card>
    </>
  );
}

function Decide({ leaveId, people }: { leaveId: string; people: Data['people'] }) {
  const [substituteId, setSubstitute] = useState<string | null>(null);
  const decide = (accept: boolean) => api('POST', `/v1/leaves/${leaveId}/decide`, { accept, substituteId });
  return (
    <>
      <Text variant="label">{t('staff.substitute')}</Text>
      <Chips items={people.map((p) => ({ value: p.userId, label: p.name }))} value={substituteId} onChange={(v) => setSubstitute(v === substituteId ? null : v)} />
      <Row>
        <ActionButton title={t('staff.accept')} variant="primary" run={() => decide(true)} />
        <ActionButton title={t('staff.reject')} run={() => decide(false)} />
      </Row>
    </>
  );
}
