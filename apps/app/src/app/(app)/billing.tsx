import {
  allocationMethods,
  businessCategories,
  chargeSchema,
  chargeUpdateSchema,
  expenseSchema,
  paymentMethods,
  paymentSchema,
  priceRuleSchema,
  subscriptionSchema,
} from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Bars, Columns } from '../../components/charts';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Table, type FieldSpec } from '../../components/kit';
import { money, shiftDate, today } from '../../components/money';
import { Register } from '../../components/register';
import { Badge, Button, Card, Field, Notice, Sheet, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { openFile } from '../../lib/files';

type ChargeItem = { id: string; period: string; description: string; detail: string | null; amountGrosze: number; restGrosze: number; dueOn: string; state: string; horseName?: string };
type Named = { id: string; name: string };
type Billing = {
  clients: { id: string; name: string; balance: number; overdue: number; items: ChargeItem[] }[];
  drafts: number;
  horses: (Named & { clientId: string })[];
  members: (Named & { role: string })[];
};
type Report = {
  revenue: number; cost: number; estimatedCost: number; hayAndBedding: number; cashIn: number; cashOut: number; overdue: number;
  forecast: { revenue: number; cost: number };
  trend: { period: string; revenue: number; cost: number; cashIn: number }[];
  costByCategory: { name: string; value: number }[];
  services: { name: string; value: number }[];
  packages: { name: string; horse: string; revenue: number; cost: number }[];
  horses: { id: string; name: string; direct: number; shared: number; cost: number; revenue: number; profit: number }[];
};
type Statement = { organizationId: string; organizationName: string; balance: number; overdue: number; items: ChargeItem[]; payments: { id: string; amountGrosze: number; paidOn: string; method: string }[] };

const zl = (v: number) => money(v) ?? '';
const pick = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
const month = () => today().slice(0, 7);

export default function BillingScreen() {
  const { membership } = useAppContext();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return membership?.permissions.includes('finance.manage') && tab !== 'mine' ? (
    <Manager key={membership.organizationId} id={membership.organizationId} />
  ) : (
    <Mine />
  );
}

async function download(orgId: string, period: string, format: 'pdf' | 'csv', clientId?: string) {
  await openFile(() => api('GET', `/v1/orgs/${orgId}/statement-link?period=${period}&format=${format}${clientId ? `&clientId=${clientId}` : ''}`));
}

function Charges({ items, manage }: { items: ChargeItem[]; manage?: boolean }) {
  return (
    <>
      {items.map((c) => (
        <Item key={c.id} title={`${zl(c.amountGrosze)} · ${c.description}`} badge={label('enum.charge', c.state)} subtitle={[c.horseName, c.detail, `${t('billing.due')} ${c.dueOn}`, c.state === 'PARTIAL' ? `${t('billing.rest')} ${zl(c.restGrosze)}` : null].filter(Boolean).join(' · ')}>
          {manage && c.state === 'DRAFT' ? (
            <Form raw schema={chargeUpdateSchema} fields={[{ name: 'amount', label: t('billing.amount'), type: 'number' }]} submitLabel={t('billing.price')} submit={(v) => api('PUT', `/v1/charges/${c.id}`, v)} />
          ) : null}
          {manage && c.state !== 'VOID' ? <ActionButton title={t('billing.void')} confirm run={() => api('PUT', `/v1/charges/${c.id}`, { void: true })} /> : null}
        </Item>
      ))}
    </>
  );
}

function Mine() {
  const query = useApi<Statement[]>('/v1/billing');
  return (
    <Page title={t('nav.billing')}>
      <Load query={query}>
        {(list) => (
          <>
            {list.length === 0 ? <Empty text={t('billing.none')} /> : null}
            {list.map((s) => (
              <Card key={s.organizationId} title={s.organizationName}>
                <Info name={s.balance < 0 ? t('billing.credit') : t('billing.toPay')} value={zl(Math.abs(s.balance))} />
                <Info name={t('billing.overdue')} value={s.overdue ? zl(s.overdue) : null} />
                <Row>
                  <ActionButton title="PDF" run={() => download(s.organizationId, month(), 'pdf')} />
                  <ActionButton title="CSV" run={() => download(s.organizationId, month(), 'csv')} />
                </Row>
                <Charges items={s.items} />
                {s.payments.map((p) => (
                  <Info key={p.id} name={`${p.paidOn} · ${label('enum.payment', p.method)}`} value={zl(p.amountGrosze)} />
                ))}
              </Card>
            ))}
          </>
        )}
      </Load>
    </Page>
  );
}

function Manager({ id }: { id: string }) {
  const base = `/v1/orgs/${id}`;
  // Zakładkę wybiera nawigacja obszaru „Finanse”.
  const { tab = 'clients' } = useLocalSearchParams<{ tab?: string }>();
  const billing = useApi<Billing>(`${base}/billing`);
  return (
    <Page width="wide" title={t(tab === 'expenses' ? 'area.expenses' : tab === 'report' ? 'area.revenue' : tab === 'prices' ? 'area.prices' : tab === 'packages' ? 'area.boardingPackages' : 'area.receivables')}>
      {tab === 'report' ? <Reports base={base} /> : null}
      {tab === 'expenses' ? <Expenses base={base} horses={billing.data?.horses ?? []} /> : null}
      <Load query={billing}>
        {(d) =>
          tab === 'clients' ? <Clients id={id} d={d} /> : tab === 'packages' ? <Packages base={base} d={d} /> : tab === 'prices' ? <Prices base={base} d={d} /> : null
        }
      </Load>
    </Page>
  );
}

function Clients({ id, d }: { id: string; d: Billing }) {
  const base = `/v1/orgs/${id}`;
  const [period, setPeriod] = useState(month);
  const [result, setResult] = useState<number | null>(null);
  const [chosen, setClient] = useState<string | null>(null);
  const current = d.clients.find((c) => c.id === chosen);
  const clients = d.members.filter((m) => m.role === 'CLIENT');
  const [requestKey, setKey] = useState(() => Math.random().toString(36).slice(2));
  const client: FieldSpec = { name: 'clientId', label: t('billing.client'), type: 'select', options: pick(clients) };
  return (
    <>
      <Row align="flex-end">
      <Expander title={t('billing.addPayment')} icon="add" variant="primary">
        {(close) => (
            <Form
              raw
              schema={paymentSchema}
              initial={{ method: 'TRANSFER', paidOn: today() }}
              fields={[client, { name: 'amount', label: t('billing.amount'), type: 'number', hint: t('billing.refundHint') }, { name: 'method', label: t('billing.method'), type: 'select', options: options('enum.payment', paymentMethods) }, { name: 'paidOn', label: t('tasks.date') }, { name: 'note', label: t('tasks.note') }]}
              submitLabel={t('billing.addPayment')}
              submit={async (v) => {
                await api('POST', `${base}/payments`, { ...(v as object), requestKey });
                setKey(Math.random().toString(36).slice(2));
              }}
              onDone={close}
            />
        )}
      </Expander>
      <Expander title={t('billing.addCharge')} icon="create-outline">
        {(close) => (
            <Form
              raw
              schema={chargeSchema}
              fields={[client, { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) }, { name: 'description', label: t('assets.description') }, { name: 'amount', label: t('billing.amount'), type: 'number', hint: t('billing.creditHint') }]}
              submitLabel={t('billing.addCharge')}
              submit={(v) => api('POST', `${base}/charges`, v)}
              onDone={close}
            />
        )}
      </Expander>
        <View style={{ flexGrow: 1 }} />
        <View style={{ width: 130 }}>
          <Field label={t('billing.month')} value={period} onChangeText={setPeriod} />
        </View>
        <Button variant="secondary" title={t('billing.run')} onPress={() => void api<{ created: number }>('POST', `${base}/billing/run`, { period }).then((r) => setResult(r.created))} />
        <ActionButton title="PDF" icon="download-outline" run={() => download(id, period, 'pdf')} />
        <ActionButton title="CSV" icon="download-outline" run={() => download(id, period, 'csv')} />
        <ActionButton title={t('billing.remind')} icon="notifications-outline" run={() => api('POST', `${base}/billing/remind`)} />
      </Row>
      {result !== null ? <Notice tone="success">{t('billing.created', { count: result })}</Notice> : null}
      {d.drafts ? <Notice tone="error">{t('billing.drafts', { count: d.drafts })}</Notice> : null}
      <Table
        empty={t('billing.none')}
        rows={[...d.clients].sort((x, y) => y.overdue - x.overdue || y.balance - x.balance)}
        onRow={(c) => setClient(c.id)}
        selected={chosen}
        columns={[
          { key: 'name', title: t('billing.client'), flex: 2, render: (c) => <Text variant="strong">{c.name}</Text> },
          { key: 'items', title: t('billing.column.items'), render: (c) => String(c.items.filter((i) => i.state !== 'PAID' && i.state !== 'VOID').length) },
          { key: 'overdue', title: t('billing.overdue'), align: 'right', render: (c) => (c.overdue ? <Badge tone="danger">{zl(c.overdue)}</Badge> : '—') },
          { key: 'balance', title: t('billing.balance'), align: 'right', render: (c) => <Text variant="strong">{c.balance < 0 ? `${t('billing.credit')} ${zl(-c.balance)}` : zl(c.balance)}</Text> },
        ]}
        mobile={(c) => (
          <Item key={c.id} title={c.name} badge={c.overdue ? `${t('billing.overdue')} ${zl(c.overdue)}` : null} alert subtitle={`${c.balance < 0 ? t('billing.credit') : t('billing.balance')}: ${zl(Math.abs(c.balance))}`} onPress={() => setClient(c.id)} />
        )}
      />
      <Sheet open={Boolean(current)} title={current?.name ?? ''} onClose={() => setClient(null)}>
        {current ? (
          <>
            <Info name={t('billing.balance')} value={zl(current.balance)} />
            <Card title={t('billing.statement')} list>
              <Charges items={current.items} manage />
            </Card>
          </>
        ) : null}
      </Sheet>
    </>
  );
}

function Packages({ base, d }: { base: string; d: Billing }) {
  type Sub = { id: string; name: string; horseName: string; clientName: string; amountGrosze: number; unit: string; startsOn: string; endsOn: string | null };
  const subs = useApi<Sub[]>(`${base}/subscriptions`);
  const services = useApi<{ services: Named[] }>(`${base}/price-rules`);
  return (
    <>
      <Expander title={t('billing.addPackage')}>
        {(close) => (
          <Card>
            <Form
              raw
              schema={subscriptionSchema}
              initial={{ unit: 'MONTH', startsOn: `${month()}-01` }}
              fields={[
                { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) },
                { name: 'clientId', label: t('billing.client'), type: 'select', options: pick(d.members.filter((m) => m.role === 'CLIENT')) },
                { name: 'name', label: t('stock.name') },
                { name: 'amount', label: t('billing.amount'), type: 'number' },
                { name: 'unit', label: t('billing.unit'), type: 'select', options: options('enum.subscription', ['MONTH', 'DAY']) },
                { name: 'discountPct', label: t('billing.discount'), type: 'number' },
                { name: 'absenceDiscountPct', label: t('billing.absence'), type: 'number' },
                { name: 'includedServiceIds', label: t('billing.included'), type: 'multi', options: pick(services.data?.services ?? []) },
                { name: 'startsOn', label: t('staff.from') },
                { name: 'endsOn', label: t('staff.to') },
              ]}
              submitLabel={t('billing.addPackage')}
              submit={(v) => api('POST', `${base}/subscriptions`, v)}
              onDone={close}
            />
          </Card>
        )}
      </Expander>
      <Load query={subs}>
        {(rows) => (
          <Card>
            {rows.length === 0 ? <Empty text={t('billing.noPackages')} /> : null}
            {rows.map((s) => (
              <Item key={s.id} title={`${s.horseName} · ${s.name}`} subtitle={`${zl(s.amountGrosze)} / ${label('enum.subscription', s.unit)} · ${s.clientName} · ${s.startsOn} – ${s.endsOn ?? ''}`}>
                {!s.endsOn ? <ActionButton title={t('billing.end')} confirm run={() => api('POST', `/v1/subscriptions/${s.id}/end`, { endsOn: shiftDate(today(), 0) })} /> : null}
              </Item>
            ))}
          </Card>
        )}
      </Load>
    </>
  );
}

function Prices({ base, d }: { base: string; d: Billing }) {
  const query = useApi<{ services: Named[]; rules: { id: string; service: string; client: string | null; priceGrosze: number; validFrom: string }[] }>(`${base}/price-rules`);
  return (
    <Load query={query}>
      {(p) => (
        <>
          <Card title={t('billing.newPrice')}>
            <Form
              raw
              schema={priceRuleSchema}
              initial={{ validFrom: today() }}
              fields={[
                { name: 'serviceTypeId', label: t('nav.services'), type: 'select', options: pick(p.services) },
                { name: 'clientId', label: t('billing.individual'), type: 'select', options: pick(d.members.filter((m) => m.role === 'CLIENT')) },
                { name: 'price', label: t('billing.amount'), type: 'number' },
                { name: 'validFrom', label: t('staff.from') },
              ]}
              submitLabel={t('common.add')}
              submit={(v) => api('POST', `${base}/price-rules`, v)}
            />
          </Card>
          <Card>
            {p.rules.length === 0 ? <Empty text={t('billing.noPrices')} /> : null}
            {p.rules.map((r) => (
              <Info key={r.id} name={[r.service, r.client, `${t('staff.from')} ${r.validFrom}`].filter(Boolean).join(' · ')} value={zl(r.priceGrosze)} />
            ))}
          </Card>
        </>
      )}
    </Load>
  );
}

function Expenses({ base, horses }: { base: string; horses: Named[] }) {
  const query = useApi<{ id: string; category: string; description: string; amountGrosze: number; date: string; horseId: string | null; monthly: boolean; estimated: boolean }[]>(`${base}/expenses`);
  return (
    <Load query={query}>
      {(rows) => (
        <>
          <Text muted>{t('billing.expensesHint')}</Text>
          <Register
            path={`${base}/expenses`}
            rows={rows}
            schema={expenseSchema}
            remove
            initial={{ category: 'OTHER', date: today() }}
            fields={[
              { name: 'category', label: t('stock.category'), type: 'select', options: options('enum.business', businessCategories) },
              { name: 'description', label: t('assets.description') },
              { name: 'amount', label: t('billing.amount'), type: 'number' },
              { name: 'date', label: t('tasks.date') },
              { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(horses) },
              { name: 'monthly', label: t('billing.monthly'), type: 'switch' },
              { name: 'estimated', label: t('stock.estimated'), type: 'switch' },
            ]}
            values={(e) => ({ ...e, amount: (e.amountGrosze / 100).toFixed(2) })}
            addLabel={t('billing.addExpense')}
            empty={t('billing.noExpenses')}
            title={(e) => `${zl(e.amountGrosze)} · ${e.description}`}
            subtitle={(e) => [label('enum.business', e.category), e.date, e.monthly ? t('billing.monthly') : null, e.estimated ? t('stock.estimated') : null].filter(Boolean).join(' · ')}
          />
        </>
      )}
    </Load>
  );
}

function Reports({ base }: { base: string }) {
  const [period, setPeriod] = useState(month);
  const [method, setMethod] = useState<string>('HORSES');
  const query = useApi<Report>(`${base}/finance-report?period=${period}&method=${method}`);
  return (
    <>
      <Field label={t('billing.month')} value={period} onChangeText={setPeriod} />
      <Chips items={options('enum.allocation', allocationMethods)} value={method} onChange={setMethod} />
      <Load query={query}>
        {(r) => (
          <>
            <Card>
              <Info name={t('report.revenue')} value={zl(r.revenue)} />
              <Info name={t('report.cost')} value={zl(r.cost)} />
              <Info name={t('report.estimated')} value={r.estimatedCost ? zl(r.estimatedCost) : null} />
              <Info name={t('report.result')} value={zl(r.revenue - r.cost)} />
              <Info name={t('report.cashflow')} value={zl(r.cashIn - r.cashOut)} />
              <Info name={t('billing.overdue')} value={zl(r.overdue)} />
              <Info name={t('report.hay')} value={zl(r.hayAndBedding)} />
              <Info name={t('report.forecastRevenue')} value={zl(r.forecast.revenue)} />
              <Info name={t('report.forecastCost')} value={zl(r.forecast.cost)} />
            </Card>
            <Card>
              <Columns title={t('report.revenue')} data={r.trend.map((x) => ({ name: x.period, value: x.revenue }))} />
              <Columns title={t('report.cost')} data={r.trend.map((x) => ({ name: x.period, value: x.cost }))} />
              <Columns title={t('report.cashIn')} data={r.trend.map((x) => ({ name: x.period, value: x.cashIn }))} />
            </Card>
            {r.costByCategory.length ? (
              <Card title={t('report.byCategory')}>
                <Bars data={r.costByCategory.map((c) => ({ name: label('enum.business', c.name), value: c.value }))} />
              </Card>
            ) : null}
            {r.services.length ? (
              <Card title={t('report.services')}>
                <Bars data={r.services} />
              </Card>
            ) : null}
            <Card title={t('report.horses')}>
              {r.horses.map((h) => (
                <Item key={h.id} title={`${h.name}: ${zl(h.profit)}`} subtitle={`${t('report.revenue')} ${zl(h.revenue)} · ${t('report.cost')} ${zl(h.cost)} (${t('report.direct')} ${zl(h.direct)}, ${t('report.shared')} ${zl(h.shared)})`} />
              ))}
            </Card>
            {r.packages.length ? (
              <Card title={t('billing.tab.packages')}>
                {r.packages.map((p) => (
                  <Info key={`${p.name}${p.horse}`} name={`${p.name} · ${p.horse}`} value={zl(p.revenue - p.cost)} />
                ))}
              </Card>
            ) : null}
          </>
        )}
      </Load>
    </>
  );
}
