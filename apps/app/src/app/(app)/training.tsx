import { confirmSessionSchema, goalKinds, goalSchema, pairSchema, sessionSchema, sessionTypes, type HorseSummary } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useState } from 'react';
import { Bars, Columns } from '../../components/charts';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, type FieldSpec } from '../../components/kit';
import { today } from '../../components/money';
import { Card, Field, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { openFile } from '../../lib/files';

type Named = { id: string; name: string };
type Session = { id: string; horseId: string | null; riderId: string; date: string; time: string | null; minutes: number; type: string; status: string; place: string | null; plan: string | null; done: string | null; intensity: number | null; observations: string | null; note: string | null; horse: string | null; rider: string; trainer: string | null; canConfirm: boolean; canEdit: boolean; media: { id: string; title: string }[] };
type Pair = { id: string; horseId: string; riderId: string; trainerId: string | null; discipline: string | null; level: string | null; goals: string | null; plan: string | null; notes: string | null; status: string; horse: string | null; rider: string; trainer: string | null; canConfirm: boolean; canEdit: boolean };
type Goal = { id: string; title: string; kind: string; targetDate: string | null; status: string; horse: string | null; rider: string };
type Training = {
  me: string; from: string; horses: Named[]; clients: Named[]; sessions: Session[]; pairs: Pair[]; goals: Goal[];
  stats: { sessions: number; minutes: number; restDays: number; planned: number; plannedDone: number; goalsDone: number; goals: number; byType: { name: string; value: number }[]; weeks: { name: string; value: number }[] };
};

const pick = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));

export default function TrainingScreen() {
  const [tab, setTab] = useState('today');
  const [horseId, setHorse] = useState<string | null>(null);
  const query = useApi<Training>(`/v1/training${horseId ? `?horseId=${horseId}` : ''}`);
  return (
    <Page title={t('nav.training')}>
      <Chips tabs items={options('training.tab', ['today', 'journal', 'goals', 'pairs', 'stats'])} value={tab} onChange={setTab} />
      <Load query={query}>
        {(d) => (
          <>
            {d.horses.length > 1 ? <Chips items={pick(d.horses)} value={horseId} onChange={(v) => setHorse(v === horseId ? null : v)} /> : null}
            {tab === 'today' || tab === 'journal' ? <Add d={d} /> : null}
            {tab === 'today' ? <Today d={d} /> : null}
            {tab === 'journal' ? <Sessions list={d.sessions.filter((s) => s.date <= today())} /> : null}
            {tab === 'goals' ? <Goals d={d} /> : null}
            {tab === 'pairs' ? <Pairs d={d} /> : null}
            {tab === 'stats' ? <Stats d={d} /> : null}
          </>
        )}
      </Load>
    </Page>
  );
}

/** Szybki wpis: rodzaj, koń i czas; reszta opcjonalna. */
function Add({ d }: { d: Training }) {
  const pairs = d.pairs.filter((p) => p.status === 'ACTIVE');
  return (
    <Expander title={t('training.add')}>
      {(close) => (
        <Card>
          <Form
            raw
            schema={sessionSchema}
            initial={{ date: today(), minutes: 45, type: 'DRESSAGE', status: 'DONE', repeatWeeks: 1, horseId: d.horses.length === 1 ? d.horses[0]!.id : '' }}
            fields={[
              { name: 'type', label: t('training.type'), type: 'select', options: options('enum.session', sessionTypes) },
              { name: 'status', label: t('training.status'), type: 'select', options: options('enum.sessionStatus', ['DONE', 'PLANNED']) },
              ...(pairs.length ? [{ name: 'pairId', label: t('training.pair'), type: 'select', options: pairs.map((p) => ({ value: p.id, label: `${p.horse} · ${p.rider}` })) } as FieldSpec] : []),
              { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) },
              ...(d.clients.length ? [{ name: 'riderId', label: t('school.riderName'), type: 'select', options: pick(d.clients), hint: t('training.riderHint') } as FieldSpec] : []),
              { name: 'date', label: t('training.date') },
              { name: 'time', label: t('training.time'), placeholder: '17:00' },
              { name: 'minutes', label: t('school.minutes'), type: 'number' },
              { name: 'intensity', label: t('training.intensity'), type: 'number' },
              { name: 'place', label: t('training.place') },
              { name: 'plan', label: t('training.plan'), type: 'multiline' },
              { name: 'done', label: t('training.done'), type: 'multiline' },
              { name: 'observations', label: t('training.observations'), type: 'multiline' },
              { name: 'note', label: t('school.remarks') },
              { name: 'repeatWeeks', label: t('school.weeks'), type: 'number' },
            ]}
            submitLabel={t('training.save')}
            submit={(v) => api('POST', '/v1/training', v)}
            onDone={close}
          />
        </Card>
      )}
    </Expander>
  );
}

function Today({ d }: { d: Training }) {
  const day = today();
  const todays = d.sessions.filter((s) => s.date === day);
  const overdue = d.sessions.filter((s) => s.status === 'PLANNED' && s.date < day);
  const upcoming = d.sessions.filter((s) => s.date > day).reverse();
  return (
    <>
      <Card title={t('training.today')}>
        {todays.length === 0 ? <Empty text={t('training.empty')} /> : null}
        {todays.map((s) => (
          <SessionItem key={s.id} s={s} />
        ))}
      </Card>
      {overdue.length ? <Sessions title={t('training.overdue')} list={overdue} /> : null}
      {upcoming.length ? <Sessions title={t('training.upcoming')} list={upcoming} /> : null}
    </>
  );
}

function Sessions({ list, title }: { list: Session[]; title?: string }) {
  return (
    <Card title={title}>
      {list.length === 0 ? <Empty text={t('training.empty')} /> : null}
      {list.map((s) => (
        <SessionItem key={s.id} s={s} />
      ))}
    </Card>
  );
}

function SessionItem({ s }: { s: Session }) {
  return (
    <Item
      title={`${s.date}${s.time ? ` ${s.time}` : ''} · ${label('enum.session', s.type)}`}
      subtitle={[s.horse, s.rider, s.trainer ? `${t('school.instructor')}: ${s.trainer}` : null, `${s.minutes} min`].filter(Boolean).join(' · ')}
      badge={label('enum.sessionStatus', s.status)}
    >
      <Info name={t('training.plan')} value={s.plan} />
      <Info name={t('training.done')} value={s.done} />
      <Info name={t('training.observations')} value={s.observations} />
      <Info name={t('school.remarks')} value={s.note} />
      <Info name={t('training.intensity')} value={s.intensity ? `${s.intensity}/5` : null} />
      {s.media.map((m) => (
        <ActionButton key={m.id} title={m.title} run={() => openFile(() => api('GET', `/v1/documents/${m.id}/url`))} />
      ))}
      {s.canConfirm ? (
        <Row>
          <ActionButton title={t('training.confirm')} variant="primary" run={() => api('POST', `/v1/training/${s.id}/confirm`, { status: 'DONE' })} />
          <ActionButton title={t('training.skip')} run={() => api('POST', `/v1/training/${s.id}/confirm`, { status: 'SKIPPED' })} />
        </Row>
      ) : null}
      {s.canConfirm ? (
        <Expander title={t('training.confirmNote')}>
          {(close) => (
            <Form
              raw
              schema={confirmSessionSchema}
              initial={{ status: 'DONE', minutes: s.minutes }}
              fields={[
                { name: 'done', label: t('training.done'), type: 'multiline' },
                { name: 'note', label: t('school.remarks') },
                { name: 'intensity', label: t('training.intensity'), type: 'number' },
                { name: 'minutes', label: t('school.minutes'), type: 'number' },
              ]}
              submitLabel={t('training.confirm')}
              submit={(v) => api('POST', `/v1/training/${s.id}/confirm`, v)}
              onDone={close}
            />
          )}
        </Expander>
      ) : null}
      <Row>
        <ActionButton title={t('training.media')} run={() => upload(`/v1/training/${s.id}/media`, 'media')} />
        {s.canEdit ? <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/training/${s.id}`)} /> : null}
      </Row>
    </Item>
  );
}

function Goals({ d }: { d: Training }) {
  return (
    <>
      <Card>
        {d.goals.length === 0 ? <Empty text={t('training.noGoals')} /> : null}
        {d.goals.map((g) => (
          <Item key={g.id} title={g.title} subtitle={[label('enum.goal', g.kind), g.rider, g.horse, g.targetDate].filter(Boolean).join(' · ')} badge={g.status === 'DONE' ? t('training.achieved') : null}>
            {g.status === 'OPEN' ? <ActionButton title={t('training.markDone')} run={() => api('POST', `/v1/goals/${g.id}/done`)} /> : null}
          </Item>
        ))}
      </Card>
      <Expander title={t('training.addGoal')}>
        {(close) => (
          <Card>
            <Form
              raw
              schema={goalSchema}
              initial={{ kind: 'SHORT' }}
              fields={[
                { name: 'title', label: t('training.goal') },
                { name: 'kind', label: t('school.kind'), type: 'select', options: options('enum.goal', goalKinds) },
                { name: 'targetDate', label: t('training.targetDate'), placeholder: today() },
                { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) },
                ...(d.clients.length ? [{ name: 'userId', label: t('school.riderName'), type: 'select', options: pick(d.clients) } as FieldSpec] : []),
              ]}
              submitLabel={t('training.addGoal')}
              submit={(v) => api('POST', '/v1/goals', v)}
              onDone={close}
            />
          </Card>
        )}
      </Expander>
    </>
  );
}

function Pairs({ d }: { d: Training }) {
  const [rider, setRider] = useState<string | null>(null);
  // Trener wybiera konie klienta po jego wskazaniu.
  const own = useApi<HorseSummary[]>('/v1/horses');
  const fields: FieldSpec[] = [
    { name: 'discipline', label: t('training.discipline') },
    { name: 'level', label: t('school.level') },
    { name: 'goals', label: t('school.goals'), type: 'multiline' },
    { name: 'plan', label: t('training.program'), type: 'multiline' },
    { name: 'notes', label: t('school.remarks'), type: 'multiline' },
  ];
  const clientHorses = useApi<Named[]>(rider ? `/v1/pro/clients/${rider}/horses` : null);
  const horses = rider ? (clientHorses.data ?? []) : (own.data ?? []);
  return (
    <>
      <Card>
        {d.pairs.length === 0 ? <Empty text={t('training.noPairs')} /> : null}
        {d.pairs.map((p) => (
          <Item key={p.id} title={`${p.horse} · ${p.rider}`} subtitle={[p.discipline, p.level, p.trainer].filter(Boolean).join(' · ')} badge={p.status === 'PENDING' ? t('training.pending') : null}>
            <Info name={t('school.goals')} value={p.goals} />
            <Info name={t('training.program')} value={p.plan} />
            <Info name={t('school.remarks')} value={p.notes} />
            {p.canConfirm ? <ActionButton title={t('training.confirmPair')} variant="primary" run={() => api('POST', `/v1/pairs/${p.id}/confirm`)} /> : null}
            {p.canEdit ? (
              <Expander title={t('common.edit')}>
                {(close) => <Form raw schema={pairSchema} initial={p} fields={fields} submitLabel={t('profile.save')} submit={(v) => api('PUT', `/v1/pairs/${p.id}`, { ...(v as object), horseId: p.horseId })} onDone={close} />}
              </Expander>
            ) : null}
            <ActionButton title={t('training.endPair')} confirm run={() => api('POST', `/v1/pairs/${p.id}/end`)} />
          </Item>
        ))}
      </Card>
      <Expander title={t('training.addPair')}>
        {(close) => (
          <Card>
            {d.clients.length ? (
              <>
                <Text muted>{t('training.forClient')}</Text>
                <Chips items={pick(d.clients)} value={rider} onChange={(v) => setRider(v === rider ? null : v)} />
              </>
            ) : null}
            <Form
              key={rider ?? 'me'}
              raw
              schema={pairSchema}
              initial={{ riderId: rider ?? '' }}
              fields={[{ name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(horses) }, ...fields]}
              submitLabel={t('training.addPair')}
              submit={(v) => api('POST', '/v1/pairs', { ...(v as object), riderId: rider })}
              onDone={close}
            />
          </Card>
        )}
      </Expander>
    </>
  );
}

function Stats({ d }: { d: Training }) {
  const s = d.stats;
  const [date, setDate] = useState(today());
  const day = d.sessions.filter((x) => x.date === date && x.status === 'DONE');
  return (
    <>
      <Card title={t('training.since', { date: d.from })}>
        <Info name={t('training.sessions')} value={s.sessions} />
        <Info name={t('training.hours')} value={Math.round(s.minutes / 6) / 10} />
        <Info name={t('training.restDays')} value={s.restDays} />
        <Info name={t('training.planVsDone')} value={`${s.plannedDone} / ${s.planned}`} />
        <Info name={t('training.goalsDone')} value={`${s.goalsDone} / ${s.goals}`} />
      </Card>
      {s.byType.length ? (
        <Card title={t('training.byType')}>
          <Bars data={s.byType.map((x) => ({ name: label('enum.session', x.name), value: x.value }))} format={(v) => `${v} min`} />
        </Card>
      ) : null}
      {s.weeks.length ? <Columns title={t('training.weeks')} data={s.weeks.map((w) => ({ name: w.name.slice(5), value: w.value }))} format={String} /> : null}
      <Card title={t('training.dayCheck')}>
        <Field label={t('training.date')} value={date} onChangeText={setDate} />
        {day.length === 0 ? <Empty text={t('training.notTrained')} /> : null}
        {day.map((x) => (
          <Info key={x.id} name={`${x.horse ?? '—'} · ${label('enum.session', x.type)}`} value={`${x.rider} · ${x.minutes} min`} />
        ))}
      </Card>
    </>
  );
}
