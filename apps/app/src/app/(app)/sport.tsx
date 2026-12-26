import { checklistSchema, competitionSchema, costKinds, costSchema, disciplines, entrySchema, entryStatuses, entryUpdateSchema, splitMethods, templateSchema, tripPurposes, tripSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useState } from 'react';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Detail, Stats, Table } from '../../components/kit';
import { dateTime, money, plDate, today } from '../../components/money';
import { Card, IconButton, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { openFile } from '../../lib/files';

type Named = { id: string; name: string };
type Doc = { id: string; title: string };
type Check = { id: string; title: string; due: string | null; assignee: string | null; done: boolean };
type Cost = { id: string; description: string; amountGrosze: number; mine: number };
type Entry = { id: string; horseId: string; riderId: string; trainerId: string | null; horse: string; rider: string; trainer: string | null; responsible: string | null; className: string; startsAt: string | null; status: string; place: number | null; score: number | null; result: string | null; notes: string | null; trainerNotes: string | null; documents: Doc[]; vaccination: string | null };
type Competition = { id: string; name: string; place: string | null; discipline: string; startDate: string; endDate: string; entryDeadline: string | null; notes: string | null; manage: boolean; entries: Entry[]; documents: Doc[]; costs: Cost[]; checklist: Check[] };
type Trip = { id: string; purpose: string; origin: string; destination: string; stops: string | null; departAt: string; returnAt: string; carrier: string | null; driver: string | null; vehicle: string | null; emergency: string | null; horses: string[]; manage: boolean; clashes: string[]; documents: Doc[]; costs: Cost[]; checklist: Check[] };
type Sport = { season: string; horses: Named[]; riders: Named[]; vehicles: (Named & { capacity: number; organizationId: string })[]; organizations: Named[]; templates: (Named & { items: string[] })[]; seasonCost: number; competitions: Competition[]; trips: Trip[] };

const pick = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));

export default function SportScreen() {
  const [tab, setTab] = useState('competitions');
  const [season, setSeason] = useState(() => today().slice(0, 4));
  const query = useApi<Sport>(`/v1/sport?season=${/^\d{4}$/.test(season) ? season : today().slice(0, 4)}`);
  return (
    <Page title={t('nav.sport')} width="wide">
      <Chips tabs items={options('sport.tab', ['competitions', 'trips', 'results', 'templates'])} value={tab} onChange={setTab} />
      <Row>
        <Text variant="label">{t('sport.season')}</Text>
        <IconButton icon="chevron-back" label={t('common.previous')} onPress={() => setSeason(String(Number(season) - 1))} />
        <Text variant="strong">{season}</Text>
        <IconButton icon="chevron-forward" label={t('common.next')} onPress={() => setSeason(String(Number(season) + 1))} />
      </Row>
      <Load query={query}>
        {(d) => (
          <>
            {tab === 'competitions' ? <Competitions d={d} /> : null}
            {tab === 'trips' ? <Trips d={d} /> : null}
            {tab === 'results' ? <Results d={d} /> : null}
            {tab === 'templates' ? <Templates d={d} /> : null}
          </>
        )}
      </Load>
    </Page>
  );
}

function Documents({ refKey, list, canAdd }: { refKey: string; list: Doc[]; canAdd: boolean }) {
  return (
    <Row>
      {list.map((doc) => (
        <ActionButton key={doc.id} title={doc.title} run={() => openFile(() => api('GET', `/v1/documents/${doc.id}/url`))} />
      ))}
      {canAdd ? <ActionButton title={t('sport.addFile')} run={() => upload(`/v1/refs/${refKey.replace(':', '/')}/documents`, 'file')} /> : null}
    </Row>
  );
}

/** Lista do odhaczenia, koszty z podziałem i pliki – wspólne dla zawodów i wyjazdów. */
function Logistics({ refKey, d, manage, checklist, costs, documents }: { refKey: string; d: Sport; manage: boolean; checklist: Check[]; costs: Cost[]; documents: Doc[] }) {
  return (
    <>
      <Expander title={t('sport.checklist', { done: checklist.filter((c) => c.done).length, all: checklist.length })}>
        {() => (
          <>
            {checklist.map((c) => (
              <Item key={c.id} title={`${c.done ? '✓ ' : '☐ '}${c.title}`} subtitle={[c.due, c.assignee].filter(Boolean).join(' · ')}>
                <ActionButton title={c.done ? t('sport.undo') : t('sport.tick')} run={() => api('POST', `/v1/checklist/${c.id}/toggle`)} />
              </Item>
            ))}
            {manage ? (
              <Form
                raw
                schema={checklistSchema}
                initial={{ refKey }}
                fields={[
                  { name: 'templateId', label: t('sport.template'), type: 'select', options: pick(d.templates) },
                  { name: 'title', label: t('sport.ownItem') },
                  { name: 'due', label: t('sport.due'), placeholder: today() },
                  { name: 'assigneeId', label: t('sport.assignee'), type: 'select', options: pick(d.riders) },
                ]}
                submitLabel={t('sport.addItems')}
                submit={(v) => api('POST', '/v1/checklist', { ...(v as object), refKey })}
              />
            ) : null}
          </>
        )}
      </Expander>
      <Expander title={t('sport.costs', { total: money(costs.reduce((s, c) => s + c.amountGrosze, 0)) ?? '' })}>
        {() => (
          <>
            {costs.map((c) => (
              <Info key={c.id} name={`${c.description} (${t('sport.myShare')} ${money(c.mine)})`} value={money(c.amountGrosze)} />
            ))}
            {manage ? <Form
              raw
              schema={costSchema}
              initial={{ refKey, kind: 'TRANSPORT', method: 'HORSES', date: today() }}
              fields={[
                { name: 'kind', label: t('school.kind'), type: 'select', options: options('enum.cost', costKinds) },
                { name: 'description', label: t('sport.description') },
                { name: 'amount', label: t('billing.amount'), type: 'number' },
                { name: 'date', label: t('training.date') },
                { name: 'method', label: t('sport.split'), type: 'select', options: options('enum.split', splitMethods) },
                { name: 'shares', label: t('sport.shares'), type: 'multiline', hint: t('sport.sharesHint') },
              ]}
              submitLabel={t('sport.addCost')}
              submit={(v) => api('POST', '/v1/event-costs', { ...(v as object), refKey })}
            /> : null}
          </>
        )}
      </Expander>
      <Documents refKey={refKey} list={documents} canAdd={manage} />
    </>
  );
}

function Competitions({ d }: { d: Sport }) {
  return (
    <>
      <Row>
      <Expander title={t('sport.addCompetition')} icon="add" variant="primary">
        {(close) => (
            <Form
              raw
              schema={competitionSchema}
              initial={{ discipline: 'JUMPING', startDate: today() }}
              fields={[
                { name: 'name', label: t('stock.name') },
                { name: 'discipline', label: t('training.discipline'), type: 'select', options: options('enum.discipline', disciplines) },
                { name: 'startDate', label: t('sport.from') },
                { name: 'endDate', label: t('sport.to') },
                { name: 'entryDeadline', label: t('sport.deadline') },
                { name: 'place', label: t('training.place') },
                ...(d.organizations.length ? [{ name: 'organizationId', label: t('sport.centre'), type: 'select' as const, options: pick(d.organizations) }] : []),
                { name: 'notes', label: t('sport.notesGoals'), type: 'multiline' },
              ]}
              submitLabel={t('sport.addCompetition')}
              submit={(v) => api('POST', '/v1/competitions', v)}
              onDone={close}
            />
        )}
      </Expander>
      </Row>
      <Card list>
      {d.competitions.length === 0 ? <Empty text={t('sport.noCompetitions')} /> : null}
      {d.competitions.map((c) => (
        <Detail
          key={c.id}
          icon="trophy-outline"
          title={c.name}
          subtitle={[plDate(c.startDate), label('enum.discipline', c.discipline), c.place, c.entryDeadline ? `${t('sport.deadline')}: ${plDate(c.entryDeadline)}` : null].filter(Boolean).join(' · ')}
          badge={t('sport.entries', { count: c.entries.length })}
        >
          <Info name={t('sport.notesGoals')} value={c.notes} />
          <Text variant="caption" muted>{t('sport.internal')}</Text>
          {c.entries.map((e) => (
            <Item key={e.id} title={`${e.horse} · ${e.rider}`} badge={label('enum.entry', e.status)} subtitle={[e.className, e.startsAt, e.trainer, e.responsible, e.place ? `${t('sport.place')} ${e.place}` : null].filter(Boolean).join(' · ')}>
              {e.vaccination ? <Info name={t('sport.vaccination')} value={e.vaccination} /> : null}
              <Info name={t('sport.result')} value={e.result} />
              <Info name={t('school.remarks')} value={e.notes} />
              <Info name={t('sport.trainerNotes')} value={e.trainerNotes} />
              <Expander title={t('sport.editEntry')}>
                {(close) => (
                  <Form
                    raw
                    schema={entryUpdateSchema}
                    initial={e}
                    fields={[
                      { name: 'status', label: t('school.kind'), type: 'select', options: options('enum.entry', entryStatuses) },
                      { name: 'startsAt', label: t('sport.startTime') },
                      { name: 'place', label: t('sport.place'), type: 'number' },
                      { name: 'score', label: t('sport.score'), type: 'number' },
                      { name: 'result', label: t('sport.result') },
                      { name: 'notes', label: t('school.remarks'), type: 'multiline' },
                      { name: 'trainerNotes', label: t('sport.trainerNotes'), type: 'multiline' },
                    ]}
                    submitLabel={t('profile.save')}
                    submit={(v) => api('PUT', `/v1/entries/${e.id}`, v)}
                    onDone={close}
                  />
                )}
              </Expander>
              <Documents refKey={`entry:${e.id}`} list={e.documents} canAdd />
            </Item>
          ))}
          <Expander title={t('sport.addEntry')}>
            {(close) => (
              <Form
                raw
                schema={entrySchema}
                fields={[
                  { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) },
                  { name: 'riderId', label: t('school.riderName'), type: 'select', options: pick(d.riders) },
                  { name: 'className', label: t('sport.class') },
                  { name: 'startsAt', label: t('sport.startTime'), placeholder: `${c.startDate} 10:00` },
                  { name: 'trainerId', label: t('school.instructor'), type: 'select', options: pick(d.riders) },
                  { name: 'responsibleId', label: t('sport.responsible'), type: 'select', options: pick(d.riders) },
                ]}
                submitLabel={t('sport.addEntry')}
                submit={(v) => api('POST', `/v1/competitions/${c.id}/entries`, v)}
                onDone={close}
              />
            )}
          </Expander>
          <Logistics refKey={`competition:${c.id}`} d={d} manage={c.manage} checklist={c.checklist} costs={c.costs} documents={c.documents} />
        </Detail>
      ))}
      </Card>
    </>
  );
}

function Trips({ d }: { d: Sport }) {
  return (
    <>
      <Row>
      <Expander title={t('sport.addTrip')} icon="add" variant="primary">
        {(close) => (
            <Form
              raw
              schema={tripSchema}
              initial={{ purpose: 'COMPETITION', departAt: `${today()} 07:00`, returnAt: `${today()} 19:00` }}
              fields={[
                { name: 'purpose', label: t('sport.purpose'), type: 'select', options: options('enum.trip', tripPurposes) },
                { name: 'competitionId', label: t('sport.competition'), type: 'select', options: d.competitions.map((c) => ({ value: c.id, label: c.name })) },
                { name: 'origin', label: t('sport.origin') },
                { name: 'destination', label: t('sport.destination') },
                { name: 'stops', label: t('sport.stops') },
                { name: 'departAt', label: t('ride.departAt') },
                { name: 'returnAt', label: t('ride.returnAt') },
                { name: 'horseIds', label: t('nav.horses'), type: 'multi', options: pick(d.horses) },
                ...(d.organizations.length ? [{ name: 'organizationId', label: t('sport.centre'), type: 'select' as const, options: pick(d.organizations) }] : []),
                ...(d.vehicles.length ? [{ name: 'vehicleId', label: t('sport.ownVehicle'), type: 'select' as const, options: d.vehicles.map((v) => ({ value: v.id, label: `${v.name} (${v.capacity})` })) }] : []),
                { name: 'vehicle', label: t('sport.vehicle') },
                { name: 'carrier', label: t('sport.carrier') },
                { name: 'driver', label: t('sport.driver') },
                { name: 'emergency', label: t('ride.contact') },
              ]}
              submitLabel={t('sport.addTrip')}
              submit={(v) => api('POST', '/v1/trips', v)}
              onDone={close}
            />
        )}
      </Expander>
      </Row>
      <Card list>
      {d.trips.length === 0 ? <Empty text={t('sport.noTrips')} /> : null}
      {d.trips.map((trip) => (
        <Detail
          key={trip.id}
          icon="car-outline"
          title={trip.destination}
          subtitle={[dateTime(trip.departAt), label('enum.trip', trip.purpose), trip.horses.join(', '), `${t('ride.returnAt')} ${dateTime(trip.returnAt)}`].join(' · ')}
          badge={trip.clashes.length ? t('sport.clashes') : null}
          alert={trip.clashes.length > 0}
        >
          <Info name={t('sport.origin')} value={trip.origin} />
          <Info name={t('sport.stops')} value={trip.stops} />
          <Info name={t('sport.vehicle')} value={trip.vehicle} />
          <Info name={t('sport.carrier')} value={trip.carrier} />
          <Info name={t('sport.driver')} value={trip.driver} />
          <Info name={t('ride.contact')} value={trip.emergency} />
          <Info name={t('sport.clashes')} value={trip.clashes.join(', ')} />
          <Logistics refKey={`trip:${trip.id}`} d={d} manage={trip.manage} checklist={trip.checklist} costs={trip.costs} documents={trip.documents} />
          {trip.manage ? <ActionButton title={t('common.cancel')} confirm run={() => api('POST', `/v1/trips/${trip.id}/cancel`)} /> : null}
        </Detail>
      ))}
      </Card>
    </>
  );
}

function Results({ d }: { d: Sport }) {
  const [filter, setFilter] = useState<{ horse?: string; rider?: string; trainer?: string; discipline?: string }>({});
  const all = d.competitions.flatMap((c) => c.entries.filter((e) => e.status === 'DONE').map((e) => ({ ...e, date: c.startDate, competition: c.name, discipline: c.discipline })));
  const rows = all.filter((e) => (!filter.horse || e.horseId === filter.horse) && (!filter.rider || e.riderId === filter.rider) && (!filter.trainer || e.trainerId === filter.trainer) && (!filter.discipline || e.discipline === filter.discipline));
  const unique = (key: (e: (typeof all)[number]) => [string | null, string | null]) => [...new Map(all.map(key).filter((x): x is [string, string] => Boolean(x[0] && x[1])))].map(([value, name]) => ({ value, label: name }));
  const placed = rows.filter((r) => r.place);
  const toggle = (key: keyof typeof filter) => (value: string) => setFilter((f) => ({ ...f, [key]: f[key] === value ? undefined : value }));
  return (
    <>
      <Chips items={unique((e) => [e.horseId, e.horse])} value={filter.horse ?? null} onChange={toggle('horse')} />
      <Chips items={unique((e) => [e.riderId, e.rider])} value={filter.rider ?? null} onChange={toggle('rider')} />
      <Chips items={unique((e) => [e.trainerId, e.trainer])} value={filter.trainer ?? null} onChange={toggle('trainer')} />
      <Chips items={unique((e) => [e.discipline, label('enum.discipline', e.discipline)])} value={filter.discipline ?? null} onChange={toggle('discipline')} />
      <Stats
        items={[
          { label: t('sport.starts'), value: rows.length },
          { label: t('sport.best'), value: placed.length ? Math.min(...placed.map((r) => r.place!)) : '—' },
          { label: t('sport.podiums'), value: placed.filter((r) => r.place! <= 3).length },
          { label: t('sport.seasonCost'), value: money(d.seasonCost) ?? '—' },
        ]}
      />
      <Table
        empty={t('sport.noResults')}
        rows={[...rows].sort((a, b) => b.date.localeCompare(a.date))}
        columns={[
          { key: 'date', title: t('tasks.date'), width: 120, render: (r) => plDate(r.date) },
          { key: 'event', title: t('sport.competition'), flex: 2, render: (r) => `${r.competition} · ${r.className}` },
          { key: 'pair', title: t('training.pair'), flex: 2, render: (r) => `${r.horse} / ${r.rider}` },
          { key: 'result', title: t('sport.result'), align: 'right', render: (r) => [r.place ? `${r.place}.` : null, r.score, r.result].filter((x) => x !== null && x !== '').join(' · ') || '—' },
        ]}
        mobile={(r) => <Item key={r.id} title={`${r.horse} / ${r.rider}`} subtitle={`${plDate(r.date)} · ${r.competition} · ${r.className}`} badge={r.place ? `${r.place}.` : null} />}
      />
    </>
  );
}

function Templates({ d }: { d: Sport }) {
  return (
    <>
      <Row>
        <Expander title={t('sport.addTemplate')} icon="add">
          {(close) => <Form raw schema={templateSchema} fields={[{ name: 'name', label: t('stock.name') }, { name: 'items', label: t('sport.items'), type: 'multiline' }]} submitLabel={t('sport.addTemplate')} submit={(v) => api('POST', '/v1/checklist-templates', v)} onDone={close} />}
        </Expander>
      </Row>
      <Card list>
        {d.templates.length === 0 ? <Empty text={t('sport.noTemplates')} /> : null}
        {d.templates.map((x) => (
          <Detail key={x.id} icon="list-outline" title={x.name} subtitle={x.items.join(', ')}>
            <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/checklist-templates/${x.id}`)} />
          </Detail>
        ))}
      </Card>
    </>
  );
}
