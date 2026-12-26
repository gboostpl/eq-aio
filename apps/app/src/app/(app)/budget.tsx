import { budgetSchema, ownerCategories, personalExpenseSchema, settlementSchema, shareRuleSchema, type HorseSummary } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { AiLinks } from '../../components/ai-links';
import { Bars, Columns } from '../../components/charts';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Columns2, Detail, Stats } from '../../components/kit';
import { money, plDate, today } from '../../components/money';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { openFile } from '../../lib/files';

type Budget = {
  entries: { id: string; date: string; category: string; description: string; amountGrosze: number; totalGrosze: number; share: number; planned: boolean; paidByName: string; fromStable: boolean; editable: boolean; documents: { id: string; title: string }[] }[];
  months: { period: string; value: number }[];
  categories: { name: string; value: number }[];
  horses: { id: string; name: string; total: number }[];
  budgets: { category: string; monthlyGrosze: number; spentGrosze: number }[];
  upcoming: { date: string; description: string; amountGrosze: number }[];
  balances: { userId: string; name: string; value: number }[];
  settlements: { id: string; from: string; to: string; amountGrosze: number; date: string; confirmed: boolean; canConfirm: boolean }[];
  stableBalance: number;
};

const zl = (v: number) => money(v) ?? '';
const categoryName = (c: string) => (c === 'ALL' ? t('budget.all') : label('enum.owner', c));

export default function BudgetScreen() {
  const [tab, setTab] = useState('overview');
  const { new: create } = useLocalSearchParams<{ new?: string }>();
  const [year, setYear] = useState(() => today().slice(0, 4));
  const query = useApi<Budget>(`/v1/budget?year=${year}`);
  const horses = useApi<HorseSummary[]>('/v1/horses');
  const options_ = horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [];
  return (
    <Page
      title={t('nav.budget')}
      width="wide"
      actions={
        <Expander title={t('budget.add')} icon="add" variant="primary" initiallyOpen={create === '1'}>
          {(close) => (
            <Form
              raw
              schema={personalExpenseSchema}
              initial={{ category: 'OTHER', date: today(), repeat: 'NONE' }}
              fields={[
                { name: 'amount', label: t('billing.amount'), type: 'number' },
                { name: 'description', label: t('assets.description') },
                { name: 'category', label: t('stock.category'), type: 'select', options: options('enum.owner', ownerCategories) },
                { name: 'horseIds', label: t('nav.horses'), type: 'multi', options: options_ },
                { name: 'date', label: t('tasks.date') },
                { name: 'repeat', label: t('budget.repeat'), type: 'select', options: options('enum.repeat', ['NONE', 'MONTHLY', 'YEARLY']) },
                { name: 'planned', label: t('budget.planned'), type: 'switch' },
                { name: 'split', label: t('budget.split'), type: 'switch' },
              ]}
              submitLabel={t('budget.add')}
              submit={(v) => api('POST', '/v1/budget/expenses', v)}
              onDone={close}
            />
          )}
        </Expander>
      }
    >
      <Chips tabs items={options('budget.tab', ['overview', 'entries', 'shared', 'limits'])} value={tab} onChange={setTab} />
      <Row>
        <Chips items={[-1, 0].map((d) => ({ value: String(Number(today().slice(0, 4)) + d), label: String(Number(today().slice(0, 4)) + d) }))} value={year} onChange={setYear} />
        <AiLinks show={['scan', 'analyze']} />
      </Row>
      <Load query={query}>
        {(d) =>
          tab === 'overview' ? (
            <>
              <Stats
                items={[
                  { label: t('budget.yearTotal', { year }), value: zl(d.months.reduce((n, m) => n + m.value, 0)) },
                  { label: t('billing.toPay'), value: zl(Math.max(0, d.stableBalance)), href: '/billing', detail: t('nav.billing') },
                  { label: t('budget.upcoming'), value: zl(d.upcoming.reduce((n, u) => n + u.amountGrosze, 0)) },
                ]}
              />
              <Columns2
                main={
                  <>
                    <Columns title={t('budget.spending')} data={d.months.map((m) => ({ name: m.period, value: m.value }))} />
                    <Card title={t('budget.upcoming')}>
                      {d.upcoming.length === 0 ? <Empty text={t('budget.none')} /> : null}
                      {d.upcoming.map((u, i) => (
                        <Info key={i} name={`${plDate(u.date)} · ${u.description}`} value={zl(u.amountGrosze)} />
                      ))}
                    </Card>
                  </>
                }
                aside={
                  <>
                    {d.categories.length ? (
                      <Card title={t('report.byCategory')}>
                        <Bars data={d.categories.map((c) => ({ name: categoryName(c.name), value: c.value }))} />
                      </Card>
                    ) : null}
                    {d.horses.length ? (
                      <Card title={t('budget.horses')}>
                        <Bars data={d.horses.map((h) => ({ name: h.name, value: h.total }))} />
                      </Card>
                    ) : null}
                  </>
                }
              />
            </>
          ) : tab === 'entries' ? (
            <>
              <Row>
                <ActionButton title={t('budget.export')} icon="download-outline" run={() => exportCsv(year)} />
              </Row>
              <Card list>
                {d.entries.length === 0 ? <Empty text={t('budget.none')} /> : null}
                {d.entries.map((e, i) => (
                  <Detail
                    key={`${e.id}${i}`}
                    title={e.description}
                    badge={e.planned ? t('budget.planned') : e.fromStable ? t('budget.stable') : null}
                    subtitle={[plDate(e.date), categoryName(e.category), e.share < 100 ? `${e.share}% z ${zl(e.totalGrosze)}, ${e.paidByName}` : null].filter(Boolean).join(' · ')}
                    right={<Text variant="strong">{zl(e.amountGrosze)}</Text>}
                  >
                    <Info name={t('billing.amount')} value={zl(e.amountGrosze)} />
                    {e.documents.map((doc) => (
                      <ActionButton key={doc.id} title={doc.title} run={() => openFile(() => api('GET', `/v1/documents/${doc.id}/url`))} />
                    ))}
                    {e.editable ? (
                      <Row>
                        <ActionButton title={t('budget.receipt')} run={() => upload(`/v1/budget/expenses/${e.id}/documents`, 'file')} />
                        <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/budget/expenses/${e.id}`)} />
                      </Row>
                    ) : null}
                  </Detail>
                ))}
              </Card>
            </>
          ) : tab === 'shared' ? (
            <>
              <Card title={t('budget.balances')}>
                {d.balances.length === 0 ? <Empty text={t('budget.settled')} /> : null}
                {d.balances.map((b) => (
                  <Item key={b.userId} title={b.name} subtitle={`${b.value > 0 ? t('budget.owesMe') : t('budget.iOwe')} ${zl(Math.abs(b.value))}`}>
                    {b.value < 0 ? (
                      <Form raw schema={settlementSchema} initial={{ toUserId: b.userId, amount: (-b.value / 100).toFixed(2), date: today() }} fields={[{ name: 'amount', label: t('billing.amount'), type: 'number' }]} submitLabel={t('budget.settle')} submit={(v) => api('POST', '/v1/budget/settlements', { ...(v as object), toUserId: b.userId, date: today() })} />
                    ) : null}
                  </Item>
                ))}
              </Card>
              <Card>
                {d.settlements.map((s) => (
                  <Item key={s.id} title={`${s.from} → ${s.to}: ${zl(s.amountGrosze)}`} badge={s.confirmed ? t('budget.confirmed') : t('budget.waiting')} subtitle={s.date}>
                    {s.canConfirm ? <ActionButton title={t('common.confirm')} run={() => api('POST', `/v1/budget/settlements/${s.id}/confirm`)} /> : null}
                  </Item>
                ))}
              </Card>
              {d.horses.map((h) => (
                <Expander key={h.id} title={`${t('budget.rules')}: ${h.name}`}>
                  {() => <Shares horseId={h.id} />}
                </Expander>
              ))}
            </>
          ) : (
            <>
              <Card>
                {d.budgets.map((b) => (
                  <Item key={b.category} title={categoryName(b.category)} badge={b.spentGrosze > b.monthlyGrosze ? t('budget.over') : null} subtitle={`${zl(b.spentGrosze)} / ${zl(b.monthlyGrosze)}`} />
                ))}
                <Form
                  raw
                  schema={budgetSchema}
                  initial={{ category: 'ALL' }}
                  fields={[
                    { name: 'category', label: t('stock.category'), type: 'select', options: ['ALL', ...ownerCategories].map((c) => ({ value: c, label: categoryName(c) })) },
                    { name: 'monthly', label: t('budget.monthlyLimit'), type: 'number' },
                  ]}
                  submitLabel={t('profile.save')}
                  submit={(v) => api('PUT', '/v1/budget/limits', v)}
                />
              </Card>
            </>
          )
        }
      </Load>
    </Page>
  );
}

async function exportCsv(year: string) {
  const { csv } = await api<{ csv: string }>('GET', `/v1/budget/export?year=${year}`);
  const { saveText } = await import('../../lib/save');
  await saveText(`budzet-${year}.csv`, csv);
}

/** Udziały w kosztach konia; suma musi dać 100%. */
function Shares({ horseId }: { horseId: string }) {
  const query = useApi<{ partners: { userId: string; name: string }[]; rules: { category: string; shares: { userId: string; pct: number }[] }[] }>(`/v1/horses/${horseId}/shares`);
  return (
    <Load query={query}>
      {(d) => (
        <Card>
          {d.rules.map((r) => (
            <Info key={r.category} name={categoryName(r.category)} value={r.shares.map((s) => `${d.partners.find((p) => p.userId === s.userId)?.name ?? ''} ${s.pct}%`).join(', ')} />
          ))}
          <Form
            raw
            schema={{ safeParse: (v: Record<string, string>) => shareRuleSchema.safeParse(toRule(d.partners, v)) } as never}
            initial={{ category: 'ALL' }}
            fields={[
              { name: 'category', label: t('stock.category'), type: 'select', options: ['ALL', ...ownerCategories].map((c) => ({ value: c, label: categoryName(c) })) },
              ...d.partners.map((p) => ({ name: p.userId, label: `${p.name} (%)`, type: 'number' as const })),
            ]}
            submitLabel={t('profile.save')}
            submit={(v) => api('PUT', `/v1/horses/${horseId}/shares`, toRule(d.partners, v as never))}
          />
        </Card>
      )}
    </Load>
  );
}

const toRule = (partners: { userId: string }[], v: Record<string, string>) => ({
  category: v.category ?? 'ALL',
  shares: partners.map((p) => ({ userId: p.userId, pct: v[p.userId] || 0 })),
});
