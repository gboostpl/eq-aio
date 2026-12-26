import { appointmentSchema, catalogSchema, connectSchema, proKinds, proProfileSchema, proposeSchema, visitDaySchema, visitReportSchema, type HorseSummary } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Columns2, Detail } from '../../components/kit';
import { dateTime, money, today } from '../../components/money';
import { Register } from '../../components/register';
import { Card, Field, Notice, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { openFile } from '../../lib/files';

type Named = { id: string; name: string };
type Visit = { id: string; title: string; status: string; startsAt: string | null; minutes: number; place: string | null; note: string | null; priceGrosze: number | null; report: string | null; recommendations: string | null; followUpOn: string | null; horseId: string | null; horse: string | null; client: string; provider: string; asProvider: boolean; canPropose: boolean; canAccept: boolean; canReport: boolean; canCancel: boolean; documents: { id: string; title: string }[] };
type Service = Named & { priceGrosze: number | null; minutes: number };
type Data = {
  profile: { kinds: string[]; headline: string | null; bio: string | null; disciplines: string | null; areas: string | null } | null;
  providing: (Named & { joinCode: string })[];
  clients: (Named & { organizationId: string })[];
  practices: (Named & { mine: boolean; kinds: string[]; headline: string | null; services: Service[] })[];
  horses: Named[];
  appointments: Visit[];
};

const pick = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
const shareOptions = () => options('enum.category', ['BASIC', 'HEALTH', 'CARE', 'TRAINING', 'CONTACTS']);

export default function VisitsScreen() {
  const [tab, setTab] = useState('visits');
  const query = useApi<Data>('/v1/visits');
  return (
    <Page title={t('nav.visits')} width="wide">
      <Load query={query}>
        {(d) => (
          <>
            <Chips tabs items={options('visits.tab', d.providing.length ? ['visits', 'clients', 'offer'] : ['visits', 'book', 'offer'])} value={tab} onChange={setTab} />
            {tab === 'visits' ? <Visits d={d} /> : null}
            {tab === 'book' ? <Book d={d} /> : null}
            {tab === 'clients' ? <Clients d={d} /> : null}
            {tab === 'offer' ? <Offer d={d} /> : null}
          </>
        )}
      </Load>
    </Page>
  );
}

function Visits({ d }: { d: Data }) {
  const open = d.appointments.filter((a) => ['REQUESTED', 'PROPOSED', 'ACCEPTED'].includes(a.status)).reverse();
  const rest = d.appointments.filter((a) => !open.includes(a));
  return (
    <>
      <Card title={t('visits.open')} list>
        {open.length === 0 ? <Empty text={t('visits.none')} /> : null}
        {open.map((a) => (
          <VisitItem key={a.id} a={a} />
        ))}
      </Card>
      {rest.length ? (
        <Card title={t('visits.history')} list>
          {rest.map((a) => (
            <VisitItem key={a.id} a={a} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

function VisitItem({ a }: { a: Visit }) {
  const [share, setShare] = useState<string[]>(['BASIC', 'HEALTH']);
  return (
    <Detail
      icon="medkit-outline"
      quick={a.canAccept && !a.horseId ? <Row><ActionButton compact title={t('visits.accept')} variant="primary" run={() => api('POST', `/v1/visits/${a.id}/accept`, { share: [] })} /></Row> : null}
      title={`${a.title}${a.horse ? ` · ${a.horse}` : ''}`}
      subtitle={[a.startsAt ? dateTime(a.startsAt) : t('visits.noDate'), a.asProvider ? a.client : a.provider, a.place, money(a.priceGrosze)].filter(Boolean).join(' · ')}
      badge={label('enum.visit', a.status)}
    >
      <Info name={t('school.message')} value={a.note} />
      <Info name={t('visits.report')} value={a.report} />
      <Info name={t('visits.recommendations')} value={a.recommendations} />
      <Info name={t('visits.followUp')} value={a.followUpOn} />
      {a.documents.map((doc) => (
        <ActionButton key={doc.id} title={doc.title} run={() => openFile(() => api('GET', `/v1/documents/${doc.id}/url`))} />
      ))}
      {a.canAccept ? (
        <>
          {a.horseId ? (
            <>
              <Text muted>{t('visits.share')}</Text>
              <Chips items={shareOptions()} value={share} onChange={(v) => setShare(share.includes(v) ? share.filter((x) => x !== v) : [...share, v])} />
            </>
          ) : null}
          <ActionButton title={t('visits.accept')} variant="primary" run={() => api('POST', `/v1/visits/${a.id}/accept`, { share: a.horseId ? share : [] })} />
        </>
      ) : null}
      {a.canPropose ? (
        <Expander title={t('visits.propose')}>
          {(close) => (
            <Form
              raw
              schema={proposeSchema}
              fields={[
                { name: 'start', label: t('school.start'), placeholder: `${today()} 10:00` },
                { name: 'travel', label: t('visits.travel'), type: 'number' },
              ]}
              submitLabel={t('visits.propose')}
              submit={(v) => api('POST', `/v1/visits/${a.id}/propose`, v)}
              onDone={close}
            />
          )}
        </Expander>
      ) : null}
      {a.canReport ? (
        <Expander title={t('visits.finish')}>
          {(close) => (
            <Form
              raw
              schema={visitReportSchema}
              fields={[
                { name: 'report', label: t('visits.report'), type: 'multiline' },
                { name: 'recommendations', label: t('visits.recommendations'), type: 'multiline' },
                { name: 'followUpOn', label: t('visits.followUp'), placeholder: today() },
              ]}
              submitLabel={t('visits.finish')}
              submit={(v) => api('POST', `/v1/visits/${a.id}/report`, v)}
              onDone={close}
            />
          )}
        </Expander>
      ) : null}
      <Row>
        {a.asProvider ? <ActionButton title={t('visits.attach')} run={() => upload(`/v1/visits/${a.id}/documents`, 'file')} /> : null}
        {a.horseId ? <ActionButton title={t('visits.horse')} run={async () => router.push(`/horses/${a.horseId}`)} /> : null}
        {a.canCancel ? <ActionButton title={t('common.cancel')} confirm run={() => api('POST', `/v1/visits/${a.id}/cancel`)} /> : null}
      </Row>
    </Detail>
  );
}

function Book({ d }: { d: Data }) {
  const [practiceId, setPractice] = useState<string | null>(null);
  const practices = d.practices.filter((p) => !p.mine);
  const practice = practices.find((p) => p.id === practiceId);
  const horses = useApi<HorseSummary[]>('/v1/horses');
  return (
    <>
      <Card title={t('visits.connect')}>
        <Form raw schema={connectSchema} fields={[{ name: 'joinCode', label: t('visits.code') }]} submitLabel={t('visits.connectButton')} submit={(v) => api('POST', '/v1/pro/connect', v)} />
      </Card>
      <Card title={t('visits.request')}>
        {practices.length === 0 ? <Empty text={t('visits.noPractices')} /> : null}
        <Chips items={practices.map((p) => ({ value: p.id, label: p.name }))} value={practiceId} onChange={setPractice} />
        {practice ? (
          <>
            {practice.headline ? <Text muted>{practice.headline}</Text> : null}
            <Form
              key={practice.id}
              raw
              schema={appointmentSchema}
              initial={{ share: ['BASIC', 'HEALTH'] }}
              fields={[
                { name: 'serviceTypeId', label: t('nav.services'), type: 'select', options: practice.services.map((s) => ({ value: s.id, label: [s.name, money(s.priceGrosze)].filter(Boolean).join(' · ') })) },
                { name: 'horseId', label: t('stock.horse'), type: 'select', options: horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [] },
                { name: 'start', label: t('visits.preferred'), placeholder: `${today()} 10:00` },
                { name: 'place', label: t('training.place') },
                { name: 'note', label: t('school.message'), type: 'multiline' },
                { name: 'share', label: t('visits.share'), type: 'multi', options: shareOptions() },
              ]}
              submitLabel={t('visits.send')}
              success={t('visits.sent')}
              submit={(v) => api('POST', '/v1/visits', { ...(v as object), organizationId: practice.id })}
            />
          </>
        ) : null}
      </Card>
    </>
  );
}

function Clients({ d }: { d: Data }) {
  const [clientId, setClient] = useState<string | null>(null);
  const client = d.clients.find((c) => c.id === clientId);
  const horses = useApi<Named[]>(clientId ? `/v1/pro/clients/${clientId}/horses` : null);
  const services = d.practices.find((p) => p.id === client?.organizationId)?.services ?? [];
  return (
    <>
      <Card title={t('school.tab.riders')}>
        {d.clients.length === 0 ? <Empty text={t('visits.noClients')} /> : null}
        <Chips items={pick(d.clients)} value={clientId} onChange={setClient} />
        {client ? (
          <Form
            key={client.id}
            raw
            schema={appointmentSchema}
            fields={[
              { name: 'serviceTypeId', label: t('nav.services'), type: 'select', options: services.map((s) => ({ value: s.id, label: s.name })) },
              { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(horses.data ?? []) },
              { name: 'start', label: t('school.start'), placeholder: `${today()} 10:00` },
              { name: 'place', label: t('training.place') },
              { name: 'travel', label: t('visits.travel'), type: 'number' },
              { name: 'note', label: t('school.message') },
            ]}
            submitLabel={t('visits.propose')}
            success={t('visits.sent')}
            submit={(v) => api('POST', '/v1/visits', { ...(v as object), organizationId: client.organizationId, clientId: client.id })}
          />
        ) : null}
      </Card>
      <Card title={t('visits.sharedHorses')} list>
        {d.horses.length === 0 ? <Empty text={t('visits.noShared')} /> : null}
        {d.horses.map((h) => (
          <Item key={h.id} title={h.name} href={`/horses/${h.id}`} />
        ))}
      </Card>
    </>
  );
}

function Offer({ d }: { d: Data }) {
  return (
    <Columns2
      main={
        <>
          {d.providing.length === 0 ? <NewPractice trainer={d.profile?.kinds.includes('TRAINER') ?? false} /> : null}
          {d.providing.map((p) => (
            <Practice key={p.id} practice={p} services={d.practices.find((x) => x.id === p.id)?.services ?? []} />
          ))}
          <VisitDay />
        </>
      }
      aside={
        <Card title={t('visits.profile')}>
          <Info name={t('school.kind')} value={d.profile?.kinds.map((k) => label('enum.pro', k)).join(', ')} />
          <Info name={t('visits.headline')} value={d.profile?.headline} />
          <Info name={t('training.discipline')} value={d.profile?.disciplines} />
          <Info name={t('visits.areas')} value={d.profile?.areas} />
          <Expander title={t('common.edit')} icon="create-outline">
            {(close) => (
              <Form
                raw
                schema={proProfileSchema}
                initial={d.profile ?? {}}
                fields={[
                  { name: 'kinds', label: t('school.kind'), type: 'multi', options: options('enum.pro', proKinds) },
                  { name: 'headline', label: t('visits.headline') },
                  { name: 'bio', label: t('visits.bio'), type: 'multiline' },
                  { name: 'disciplines', label: t('training.discipline') },
                  { name: 'areas', label: t('visits.areas') },
                ]}
                submitLabel={t('profile.save')}
                success={t('visits.saved')}
                submit={(v) => api('PUT', '/v1/pro/profile', v)}
                onDone={close}
              />
            )}
          </Expander>
        </Card>
      }
    />
  );
}

function NewPractice({ trainer }: { trainer: boolean }) {
  const [name, setName] = useState('');
  return (
    <Card title={t('visits.newPractice')}>
      <Field label={t('stock.name')} value={name} onChangeText={setName} />
      <ActionButton title={t('visits.create')} run={() => api('POST', '/v1/orgs', { name, type: trainer ? 'TRAINING' : 'PRACTICE' })} />
    </Card>
  );
}

function Practice({ practice, services }: { practice: Named & { joinCode: string }; services: Service[] }) {
  return (
    <>
      <Text variant="heading">{practice.name}</Text>
      <Notice tone="success">{t('visits.codeInfo', { code: practice.joinCode })}</Notice>
      <Register
        path={`/v1/orgs/${practice.id}/services`}
        rows={services}
        schema={catalogSchema}
        initial={{ minutes: 60, active: true }}
        fields={[
          { name: 'name', label: t('stock.name') },
          { name: 'price', label: t('billing.amount'), type: 'number' },
          { name: 'minutes', label: t('school.minutes'), type: 'number' },
          { name: 'active', label: t('stock.active'), type: 'switch' },
        ]}
        values={(s) => ({ ...s, price: s.priceGrosze === null ? '' : (s.priceGrosze / 100).toFixed(2), active: true })}
        addLabel={t('catalog.add')}
        empty={t('visits.noServices')}
        title={(s) => s.name}
        subtitle={(s) => `${money(s.priceGrosze) ?? t('visits.quote')} · ${s.minutes} min`}
      />
    </>
  );
}

/** Stajnia: dzień kowala / weterynarza dla wielu koni. */
function VisitDay() {
  const { membership } = useAppContext();
  const orgId = membership?.permissions.includes('stable.manage' as never) ? membership.organizationId : null;
  const [code, setCode] = useState('');
  const practice = useApi<{ name: string; services: Named[] }>(code.length >= 6 ? `/v1/pro/practice/${code}` : null);
  const horses = useApi<HorseSummary[]>(orgId ? `/v1/horses?organizationId=${orgId}` : null);
  if (!orgId) return null;
  return (
    <Card title={t('visits.day')}>
      <Field label={t('visits.code')} value={code} onChangeText={(v) => setCode(v.toUpperCase())} />
      {practice.data ? (
        <Form
          raw
          schema={visitDaySchema}
          initial={{ joinCode: code }}
          fields={[
            { name: 'serviceTypeId', label: `${practice.data.name}: ${t('nav.services')}`, type: 'select', options: pick(practice.data.services) },
            { name: 'start', label: t('school.start'), placeholder: `${today()} 09:00` },
            { name: 'horseIds', label: t('nav.horses'), type: 'multi', options: horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [] },
          ]}
          submitLabel={t('visits.send')}
          success={t('visits.sent')}
          submit={(v) => api('POST', `/v1/orgs/${orgId}/visit-day`, { ...(v as object), joinCode: code })}
        />
      ) : null}
    </Card>
  );
}
