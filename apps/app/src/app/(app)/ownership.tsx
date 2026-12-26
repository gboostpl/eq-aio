import { breedingKinds, breedingSchema, leadSchema, leadStages, leaseSchema, pedigreeSchema, saleFields, saleLinkSchema, saleSchema, transferSchema, weekdays } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useState } from 'react';
import { Platform } from 'react-native';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Columns2, Detail } from '../../components/kit';
import { money, plDate, today } from '../../components/money';
import { Card, Notice, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { openFile } from '../../lib/files';

type Doc = { id: string; title: string };
type Horse = { id: string; name: string; sex: string; documents: Doc[] };
type Sale = { id: string; horse: string; horseId: string; description: string | null; priceGrosze: number | null; status: string; documents: Doc[]; links: { id: string; expiresAt: string }[]; leads: { id: string; name: string; contact: string | null; stage: string; meetingAt: string | null; history: string[] }[] };
type Lease = { id: string; horse: string; owner: string; lessee: string; kind: string; startsOn: string; endsOn: string | null; days: number[]; duties: string | null; expenseRules: string | null; feeGrosze: number; read: string[]; write: string[]; status: string; incoming: boolean; documents: Doc[] };
type Transfer = { id: string; horse: string; toEmail: string; from: string; status: string; categories: string[]; incoming: boolean };
type Data = { horses: Horse[]; sales: Sale[]; transfers: Transfer[]; leases: Lease[] };

const pick = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));
const categories = () => options('enum.category', ['BASIC', 'HEALTH', 'CARE', 'TRAINING', 'CONTACTS']);

export default function OwnershipScreen() {
  const [tab, setTab] = useState('leases');
  const query = useApi<Data>('/v1/ownership');
  return (
    <Page title={t('nav.ownership')} width="wide">
      <Chips tabs items={options('own.tab', ['leases', 'breeding', 'sales', 'transfers'])} value={tab} onChange={setTab} />
      <Load query={query}>
        {(d) => (
          <>
            {tab === 'leases' ? <Leases d={d} /> : null}
            {tab === 'breeding' ? <Breeding d={d} /> : null}
            {tab === 'sales' ? <Sales d={d} /> : null}
            {tab === 'transfers' ? <Transfers d={d} /> : null}
          </>
        )}
      </Load>
    </Page>
  );
}

const Files = ({ list }: { list: Doc[] }) => (
  <>
    {list.map((doc) => (
      <ActionButton key={doc.id} title={doc.title} run={() => openFile(() => api('GET', `/v1/documents/${doc.id}/url`))} />
    ))}
  </>
);

function Leases({ d }: { d: Data }) {
  const days = (list: number[]) => list.map((n) => label('enum.weekday', String(n))).join(', ') || t('own.allDays');
  return (
    <>
      <Card list>
        {d.leases.length === 0 ? <Empty text={t('own.noLeases')} /> : null}
        {d.leases.map((l) => (
          <Detail key={l.id} icon="document-text-outline" quick={l.status === 'PROPOSED' && l.incoming ? <Row><ActionButton compact title={t('staff.accept')} variant="primary" run={() => api('POST', `/v1/leases/${l.id}/accept`)} /></Row> : null} title={`${l.horse} · ${l.incoming ? l.owner : l.lessee}`} badge={label('enum.lease', l.status)} subtitle={`${label('enum.leaseKind', l.kind)} · ${plDate(l.startsOn)} – ${l.endsOn ? plDate(l.endsOn) : '…'} · ${days(l.days)}`}>
            <Info name={t('own.fee')} value={l.feeGrosze ? money(l.feeGrosze) : null} />
            <Info name={t('own.duties')} value={l.duties} />
            <Info name={t('own.expenses')} value={l.expenseRules} />
            <Info name={t('own.read')} value={l.read.map((c) => label('enum.category', c)).join(', ')} />
            <Files list={l.documents} />
            <Row>
              {l.status === 'PROPOSED' || l.status === 'ACTIVE' ? <ActionButton title={t('own.end')} confirm run={() => api('POST', `/v1/leases/${l.id}/end`)} /> : null}
              <ActionButton title={t('sport.addFile')} run={() => upload(`/v1/refs/lease/${l.id}/documents`, 'file')} />
            </Row>
          </Detail>
        ))}
      </Card>
      {d.horses.length ? (
        <Row>
        <Expander title={t('own.addLease')} icon="add">
          {(close) => (
              <Form
                raw
                schema={leaseSchema}
                initial={{ kind: 'SHARED', startsOn: today(), read: ['BASIC', 'TRAINING'], write: ['TRAINING'], canBook: true }}
                fields={[
                  { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) },
                  { name: 'lesseeEmail', label: t('own.email'), type: 'email' },
                  { name: 'kind', label: t('school.kind'), type: 'select', options: options('enum.leaseKind', ['SHARED', 'FULL']) },
                  { name: 'startsOn', label: t('sport.from') },
                  { name: 'endsOn', label: t('sport.to') },
                  { name: 'days', label: t('staff.days'), type: 'multi', options: options('enum.weekday', weekdays) },
                  { name: 'fee', label: t('own.fee'), type: 'number' },
                  { name: 'duties', label: t('own.duties'), type: 'multiline' },
                  { name: 'expenseRules', label: t('own.expenses'), type: 'multiline' },
                  { name: 'read', label: t('own.read'), type: 'multi', options: categories() },
                  { name: 'write', label: t('own.write'), type: 'multi', options: options('enum.category', ['CARE', 'TRAINING']) },
                  { name: 'canBook', label: t('own.canBook'), type: 'switch' },
                ]}
                submitLabel={t('own.addLease')}
                submit={(v) => api('POST', '/v1/leases', v)}
                onDone={close}
              />
          )}
        </Expander>
        </Row>
      ) : null}
    </>
  );
}

type Breed = { horse: { id: string; name: string; sex: string }; pedigree: { path: string; name: string }[]; offspring: { id: string; name: string }[]; records: { id: string; kind: string; date: string; specialist: string | null; notes: string | null; sireName: string | null; remindOn: string | null }[]; canEdit: boolean; costGrosze: number };

const ancestor = (path: string) => path.split('').map((c) => (c === 'S' ? t('own.sire') : t('own.dam'))).join(' → ');

function Breeding({ d }: { d: Data }) {
  const [horseId, setHorse] = useState<string | null>(null);
  return (
    <>
      <Notice>{t('own.breedingNote')}</Notice>
      <Chips items={pick(d.horses)} value={horseId} onChange={setHorse} />
      {horseId ? <HorseBreeding key={horseId} id={horseId} horses={d.horses} /> : <Text muted>{t('own.chooseHorse')}</Text>}
    </>
  );
}

function HorseBreeding({ id, horses }: { id: string; horses: Horse[] }) {
  const query = useApi<Breed>(`/v1/horses/${id}/breeding`);
  const others = horses.filter((h) => h.id !== id);
  return (
    <Load query={query}>
      {(b) => (
        <Columns2
          main={
          <>
          <Card title={t('own.pedigree')}>
            {b.pedigree.length === 0 ? <Empty text={t('own.noPedigree')} /> : null}
            {[...b.pedigree].sort((a, c) => a.path.length - c.path.length || a.path.localeCompare(c.path)).map((n) => (
              <Info key={n.path} name={ancestor(n.path)} value={n.name} />
            ))}
            <Info name={t('own.offspring')} value={b.offspring.map((o) => o.name).join(', ')} />
            {b.canEdit ? (
              <Expander title={t('common.edit')} icon="create-outline">
              {(close) => (
              <Form
                onDone={close}
                raw
                schema={pedigreeSchema}
                initial={{ path: 'S' }}
                fields={[
                  { name: 'path', label: t('own.ancestor'), type: 'select', options: ['S', 'D', 'SS', 'SD', 'DS', 'DD'].map((p) => ({ value: p, label: ancestor(p) })) },
                  { name: 'parentHorseId', label: t('own.profile'), type: 'select', options: pick(others) },
                  { name: 'name', label: t('own.manualName') },
                ]}
                submitLabel={t('profile.save')}
                submit={(v) => api('PUT', `/v1/horses/${id}/pedigree`, v)}
              />
              )}
              </Expander>
            ) : null}
          </Card>
          </>
          }
          aside={
          <Card title={t('own.records')}>
            <Info name={t('own.cost')} value={money(b.costGrosze)} />
            {b.records.map((r) => (
              <Item key={r.id} title={`${r.date} · ${label('enum.breeding', r.kind)}`} subtitle={[r.sireName, r.specialist, r.notes, r.remindOn ? `${t('own.remind')} ${r.remindOn}` : null].filter(Boolean).join(' · ')} />
            ))}
            {b.canEdit && b.horse.sex === 'MARE' ? (
              <Expander title={t('own.addRecord')}>
                {(close) => (
                  <Form
                    raw
                    schema={breedingSchema}
                    initial={{ kind: 'COVERING', date: today() }}
                    fields={[
                      { name: 'kind', label: t('school.kind'), type: 'select', options: options('enum.breeding', breedingKinds) },
                      { name: 'date', label: t('training.date') },
                      { name: 'sireId', label: t('own.sireProfile'), type: 'select', options: pick(others.filter((h) => h.sex === 'STALLION')) },
                      { name: 'sireName', label: t('own.sireName') },
                      { name: 'foalName', label: t('own.foalName') },
                      { name: 'specialist', label: t('own.specialist') },
                      { name: 'notes', label: t('school.remarks'), type: 'multiline' },
                      { name: 'remindOn', label: t('own.remind'), placeholder: today() },
                    ]}
                    submitLabel={t('own.addRecord')}
                    submit={(v) => api('POST', `/v1/horses/${id}/breeding`, v)}
                    onDone={close}
                  />
                )}
              </Expander>
            ) : null}
          </Card>
          }
        />
      )}
    </Load>
  );
}

function Sales({ d }: { d: Data }) {
  return (
    <>
      <Card list>
        {d.sales.length === 0 ? <Empty text={t('own.noSales')} /> : null}
        {d.sales.map((s) => (
          <Detail key={s.id} icon="pricetag-outline" title={s.horse} subtitle={[money(s.priceGrosze), t('own.leads', { count: s.leads.length })].filter(Boolean).join(' · ')} badge={label('enum.sale', s.status)}>
            <SaleCard s={s} horse={d.horses.find((h) => h.id === s.horseId)} />
          </Detail>
        ))}
      </Card>
      {d.horses.length ? (
        <Row>
        <Expander title={t('own.addSale')} icon="add">
          {(close) => (
              <Form raw schema={saleSchema} fields={[{ name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) }, { name: 'price', label: t('billing.amount'), type: 'number' }, { name: 'description', label: t('sport.description'), type: 'multiline' }]} submitLabel={t('own.addSale')} submit={(v) => api('POST', '/v1/sales', v)} onDone={close} />
          )}
        </Expander>
        </Row>
      ) : null}
    </>
  );
}

function SaleCard({ s, horse }: { s: Sale; horse?: Horse }) {
  const [link, setLink] = useState<string | null>(null);
  const documents = [...(horse?.documents ?? []), ...s.documents];
  return (
    <>
      <Info name={t('sport.description')} value={s.description} />
      <Files list={s.documents} />
      <ActionButton title={t('sport.addFile')} run={() => upload(`/v1/refs/sale/${s.id}/documents`, 'file')} />
      <Chips items={options('enum.sale', ['OPEN', 'NEGOTIATION', 'SOLD', 'CLOSED'])} value={s.status} onChange={(status) => void api('PUT', `/v1/sales/${s.id}`, { status })} />
      {s.leads.map((lead) => (
        <Item key={lead.id} title={lead.name} badge={label('enum.lead', lead.stage)} subtitle={[lead.contact, lead.meetingAt].filter(Boolean).join(' · ')}>
          <Info name={t('school.history')} value={lead.history.join('; ')} />
          <Expander title={t('common.edit')}>
            {(close) => <LeadForm initial={lead} submit={(v) => api('PUT', `/v1/sale-leads/${lead.id}`, v)} close={close} />}
          </Expander>
        </Item>
      ))}
      <Expander title={t('own.addLead')}>{(close) => <LeadForm initial={{ stage: 'INTERESTED' }} submit={(v) => api('POST', `/v1/sales/${s.id}/leads`, v)} close={close} />}</Expander>
      {s.links.map((l) => (
        <Row key={l.id}>
          <Text muted>{`${t('ride.until')} ${l.expiresAt.slice(0, 10)}`}</Text>
          <ActionButton title={t('ride.stopSharing')} run={() => api('DELETE', `/v1/sale-links/${l.id}`)} />
        </Row>
      ))}
      <Expander title={t('own.share')}>
        {() => (
          <Form
            raw
            schema={saleLinkSchema}
            initial={{ fields: ['name', 'price', 'description'], days: 7 }}
            fields={[
              { name: 'fields', label: t('own.visibleFields'), type: 'multi', options: options('enum.saleField', saleFields) },
              { name: 'documentIds', label: t('own.visibleFiles'), type: 'multi', options: documents.map((x) => ({ value: x.id, label: x.title })) },
              { name: 'days', label: t('school.validDays'), type: 'number' },
            ]}
            submitLabel={t('own.createLink')}
            submit={async (v) => {
              const { path } = await api<{ path: string }>('POST', `/v1/sales/${s.id}/links`, v);
              setLink(Platform.OS === 'web' ? `${window.location.origin}${path}` : path);
            }}
          />
        )}
      </Expander>
      {link ? <Text selectable>{link}</Text> : null}
    </>
  );
}

function LeadForm({ initial, submit, close }: { initial: object; submit: (v: unknown) => Promise<unknown>; close: () => void }) {
  return (
    <Form
      raw
      schema={leadSchema}
      initial={initial as Record<string, unknown>}
      fields={[
        { name: 'name', label: t('field.name') },
        { name: 'contact', label: t('school.contact') },
        { name: 'stage', label: t('school.kind'), type: 'select', options: options('enum.lead', leadStages) },
        { name: 'meetingAt', label: t('own.meeting') },
        { name: 'note', label: t('school.remarks') },
      ]}
      submitLabel={t('profile.save')}
      submit={submit}
      onDone={close}
    />
  );
}

function Transfers({ d }: { d: Data }) {
  const [horseId, setHorse] = useState<string | null>(null);
  const horse = d.horses.find((h) => h.id === horseId);
  return (
    <>
      <Notice>{t('own.transferNote')}</Notice>
      <Card list>
        {d.transfers.length === 0 ? <Empty text={t('own.noTransfers')} /> : null}
        {d.transfers.map((x) => (
          <Item icon="swap-horizontal-outline" key={x.id} title={`${x.horse} · ${x.incoming ? x.from : x.toEmail}`} badge={label('enum.transfer', x.status)} subtitle={x.categories.map((c) => label('enum.category', c)).join(', ')}>
            {x.status === 'PENDING' ? (
              <Row>
                {x.incoming ? (
                  <>
                    <ActionButton title={t('staff.accept')} variant="primary" run={() => api('POST', `/v1/transfers/${x.id}/accept`)} />
                    <ActionButton title={t('common.reject')} run={() => api('POST', `/v1/transfers/${x.id}/decline`)} />
                  </>
                ) : (
                  <ActionButton title={t('common.cancel')} confirm run={() => api('POST', `/v1/transfers/${x.id}/cancel`)} />
                )}
              </Row>
            ) : null}
          </Item>
        ))}
      </Card>
      {d.horses.length ? (
        <Card title={t('own.startTransfer')}>
          <Chips items={pick(d.horses)} value={horseId} onChange={setHorse} />
          {horse ? (
            <Form
              key={horse.id}
              raw
              schema={transferSchema}
              initial={{ horseId: horse.id, categories: ['BASIC'] }}
              fields={[
                { name: 'toEmail', label: t('own.email'), type: 'email' },
                { name: 'categories', label: t('own.history'), type: 'multi', options: categories() },
                { name: 'documentIds', label: t('own.visibleFiles'), type: 'multi', options: horse.documents.map((x) => ({ value: x.id, label: x.title })) },
              ]}
              submitLabel={t('own.startTransfer')}
              submit={(v) => api('POST', '/v1/transfers', { ...(v as object), horseId: horse.id })}
            />
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
