import { audiences, billingIntervals, limitKeys, packageKinds, type PlatformSettings } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useState } from 'react';
import { ActionButton, Chips, Empty, Info, Item, label, Load, options, Page } from '../../components/kit';
import { dateTime, money, today } from '../../components/money';
import { Button, Card, Field, Notice, Text } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';

// Panel operatora EQ-AIO. Serwer odpowiada tylko kontom z listy operatorów i nie ma tu danych klientów o koniach.

const zl = (value: string) => Math.round(Number(value.replace(',', '.') || 0) * 100);
const list = (value: string) => value.split(',').map((x) => x.trim()).filter(Boolean);

function Save({ title, run }: { title: string; run: () => Promise<unknown> }) {
  const action = useAction<void>(async () => void (await run()));
  return (
    <>
      <Button title={title} busy={action.isPending} onPress={() => action.mutate()} />
      {action.error ? <Notice tone="error">{action.error.message}</Notice> : null}
      {action.isSuccess ? <Notice tone="success">{t('platform.saved')}</Notice> : null}
    </>
  );
}

const tabs = ['overview', 'customers', 'licences', 'catalog', 'money', 'config', 'reports'] as const;

export default function PlatformScreen() {
  const [tab, setTab] = useState<string>('overview');
  return (
    <Page title={t('platform.title')}>
      <Chips tabs items={options('platform.tab', tabs)} value={tab} onChange={setTab} />
      {tab === 'overview' ? <Overview /> : null}
      {tab === 'customers' ? <Customers /> : null}
      {tab === 'licences' ? <Licences /> : null}
      {tab === 'catalog' ? <CatalogAdmin /> : null}
      {tab === 'money' ? <Money /> : null}
      {tab === 'config' ? <Config /> : null}
      {tab === 'reports' ? <Reports /> : null}
    </Page>
  );
}

type Analytics = {
  users: number; newUsers30d: number; organizations: number; newOrganizations30d: number; activeSubscriptions: number; trials: number;
  mrrNetGrosze: number; mrrGrossGrosze: number; payers: number; newPayers30d: number; churned30d: number; trialConversion: number | null;
  modules: { name: string; value: number }[]; packages: { name: string; value: number }[]; aiCalls30d: number; aiCostUsd30d: number;
  infraCosts: { id: string; period: string; name: string; amountGrosze: number }[];
};

function Overview() {
  const query = useApi<Analytics>('/v1/admin/analytics');
  return (
    <Load query={query}>
      {(a) => (
        <>
          <Card title={t('platform.customersTitle')}>
            <Info name={t('platform.users')} value={`${a.users} (+${a.newUsers30d})`} />
            <Info name={t('platform.orgs')} value={`${a.organizations} (+${a.newOrganizations30d})`} />
          </Card>
          <Card title={t('platform.revenue')}>
            <Info name={t('platform.mrrNet')} value={money(a.mrrNetGrosze)} />
            <Info name={t('platform.mrrGross')} value={money(a.mrrGrossGrosze)} />
            <Info name={t('platform.activeSubs')} value={`${a.activeSubscriptions} (${t('platform.trials')}: ${a.trials})`} />
            <Info name={t('platform.payers')} value={`${a.payers} (+${a.newPayers30d})`} />
            <Info name={t('platform.churn')} value={a.churned30d} />
            <Info name={t('platform.conversion')} value={a.trialConversion === null ? t('platform.noData') : `${Math.round(a.trialConversion * 100)}%`} />
            <Text variant="caption" muted>{t('platform.revenueNote')}</Text>
          </Card>
          <Card title={t('platform.popularity')}>
            {a.packages.length === 0 ? <Empty text={t('platform.noData')} /> : null}
            {a.packages.map((p) => <Info key={p.name} name={p.name} value={p.value} />)}
            {a.modules.map((m) => <Info key={m.name} name={m.name} value={m.value} />)}
          </Card>
          <Card title={t('platform.costs')}>
            <Info name={t('platform.aiCost')} value={`${a.aiCostUsd30d.toFixed(2)} USD (${a.aiCalls30d})`} />
            {a.infraCosts.length === 0 ? <Text muted>{t('platform.noInfra')}</Text> : null}
            {a.infraCosts.map((c) => <Info key={c.id} name={`${c.period} · ${c.name}`} value={money(c.amountGrosze)} />)}
          </Card>
        </>
      )}
    </Load>
  );
}

function Customers() {
  const [q, setQ] = useState('');
  const users = useApi<{ id: string; name: string; email: string; createdAt: string }[]>(`/v1/admin/users?q=${encodeURIComponent(q)}`);
  const orgs = useApi<{ id: string; name: string; type: string; members: number }[]>(`/v1/admin/organizations?q=${encodeURIComponent(q)}`);
  return (
    <>
      <Field label={t('platform.search')} value={q} onChangeText={setQ} />
      <Card title={t('platform.users')}>
        <Load query={users}>{(rows) => <>{rows.map((u) => <Item key={u.id} title={u.name} subtitle={`${u.email} · ${u.createdAt.slice(0, 10)}`} />)}</>}</Load>
      </Card>
      <Card title={t('platform.orgs')}>
        <Load query={orgs}>{(rows) => <>{rows.map((o) => <Item key={o.id} title={o.name} subtitle={`${label('enum.orgType', o.type)} · ${o.members} · ${o.id}`} />)}</>}</Load>
      </Card>
    </>
  );
}

type AdminCatalog = {
  modules: { id: string; name: string; description: string; features: string[]; audience: string; requires: string[]; available: boolean }[];
  packages: { id: string; code: string; name: string; description: string; audience: string; kind: string; active: boolean; trialDays: number; current: null | { version: number; modules: string[]; limits: Record<string, number>; priceMonthly: number; priceYearly: number; priceGross: boolean; storeSku: string | null } }[];
  promos: { code: string; percentOff: number; trialDays: number; uses: number; maxUses: number | null; validUntil: string | null; active: boolean }[];
};
type Sub = { id: string; owner: string; package: string; version: number; provider: string; status: string; live: boolean; priceGrosze: number; interval: string; periodEnd: string | null; note: string | null };

function Licences() {
  const catalog = useApi<AdminCatalog>('/v1/admin/catalog');
  const subs = useApi<Sub[]>('/v1/admin/subscriptions');
  const [packageId, setPackage] = useState<string | null>(null);
  const [who, setWho] = useState('');
  const [until, setUntil] = useState('');
  const [price, setPrice] = useState('');
  const [interval, setInterval] = useState<string>('MONTH');
  const [note, setNote] = useState('');
  const forOrg = catalog.data?.packages.find((p) => p.id === packageId)?.audience === 'ORGANIZATION';
  return (
    <>
      <Card title={t('platform.grant')}>
        <Load query={catalog}>
          {(c) => <Chips items={c.packages.filter((p) => p.active && p.kind !== 'FREE').map((p) => ({ value: p.id, label: p.name }))} value={packageId} onChange={setPackage} />}
        </Load>
        <Field label={t(forOrg ? 'platform.orgId' : 'platform.email')} value={who} onChangeText={setWho} />
        <Field label={t('platform.until')} value={until} onChangeText={setUntil} placeholder={today()} />
        <Field label={t('platform.price')} value={price} onChangeText={setPrice} />
        <Chips items={options('enum.interval', billingIntervals)} value={interval} onChange={setInterval} />
        <Field label={t('platform.note')} value={note} onChangeText={setNote} />
        <Save
          title={t('platform.grantButton')}
          run={() => api('POST', '/v1/admin/grants', { packageId, ...(forOrg ? { organizationId: who.trim() } : { email: who.trim() }), until: until || null, priceGrosze: zl(price), interval, note })}
        />
      </Card>
      <Card title={t('platform.subs')}>
        <Load query={subs}>
          {(rows) => (
            <>
              {rows.length === 0 ? <Empty text={t('platform.noData')} /> : null}
              {rows.map((s) => (
                <Item
                  key={s.id}
                  title={`${s.owner} · ${s.package} v${s.version}`}
                  badge={label('enum.subStatus', s.status)}
                  subtitle={[label('enum.provider', s.provider), s.priceGrosze ? money(s.priceGrosze) : t('saas.noCharge'), s.periodEnd?.slice(0, 10), s.note].filter(Boolean).join(' · ')}
                >
                  {s.live && s.provider !== 'STRIPE' && s.provider !== 'STORE' ? <ActionButton confirm title={t('platform.revoke')} run={() => api('POST', `/v1/admin/subscriptions/${s.id}/revoke`)} /> : null}
                </Item>
              ))}
            </>
          )}
        </Load>
      </Card>
    </>
  );
}

function CatalogAdmin() {
  const query = useApi<AdminCatalog>('/v1/admin/catalog');
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Load query={query}>
      {(c) => (
        <>
          <Card title={t('platform.packages')}>
            {c.packages.map((p) => (
              <Item
                key={p.id}
                title={`${p.name} (${p.code})`}
                badge={p.active ? undefined : t('platform.hidden')}
                subtitle={p.current ? `v${p.current.version} · ${money(p.current.priceMonthly)} / ${money(p.current.priceYearly)} · ${p.current.modules.join(', ')}` : t('platform.noVersion')}
              >
                <Button title={t(editing === p.id ? 'platform.close' : 'platform.edit')} variant="secondary" onPress={() => setEditing(editing === p.id ? null : p.id)} />
                {editing === p.id ? <PackageEditor pack={p} modules={c.modules} /> : null}
              </Item>
            ))}
            <Button title={t(editing === 'new' ? 'platform.close' : 'platform.newPackage')} variant="secondary" onPress={() => setEditing(editing === 'new' ? null : 'new')} />
            {editing === 'new' ? <PackageMeta /> : null}
          </Card>
          <Card title={t('platform.modules')}>
            {c.modules.map((m) => (
              <Item key={m.id} title={`${m.id} · ${m.name}`} badge={m.available ? undefined : t('platform.disabled')} subtitle={`${m.description}${m.requires.length ? ` · ${t('platform.requires')}: ${m.requires.join(', ')}` : ''}`}>
                <Button title={t(editing === m.id ? 'platform.close' : 'platform.edit')} variant="secondary" onPress={() => setEditing(editing === m.id ? null : m.id)} />
                {editing === m.id ? <ModuleEditor module={m} /> : null}
              </Item>
            ))}
          </Card>
          <Promos rows={c.promos} />
        </>
      )}
    </Load>
  );
}

function ModuleEditor({ module }: { module: AdminCatalog['modules'][number] }) {
  const [m, setM] = useState({ name: module.name, description: module.description, features: module.features.join(', '), requires: module.requires.join(', '), available: module.available });
  return (
    <>
      <Field label={t('platform.name')} value={m.name} onChangeText={(name) => setM({ ...m, name })} />
      <Field label={t('platform.description')} value={m.description} onChangeText={(description) => setM({ ...m, description })} />
      <Field label={t('platform.features')} value={m.features} onChangeText={(features) => setM({ ...m, features })} />
      <Field label={t('platform.requires')} value={m.requires} onChangeText={(requires) => setM({ ...m, requires })} />
      <Chips items={[{ value: 'on', label: t('platform.enabled') }, { value: 'off', label: t('platform.disabled') }]} value={m.available ? 'on' : 'off'} onChange={(v) => setM({ ...m, available: v === 'on' })} />
      <Save title={t('profile.save')} run={() => api('PUT', `/v1/admin/modules/${module.id}`, { ...m, audience: module.audience, features: list(m.features), requires: list(m.requires) })} />
    </>
  );
}

function PackageMeta({ pack }: { pack?: AdminCatalog['packages'][number] }) {
  const [p, setP] = useState({
    code: pack?.code ?? '', name: pack?.name ?? '', description: pack?.description ?? '', audience: pack?.audience ?? 'PERSONAL',
    kind: pack?.kind ?? 'BUNDLE', active: pack?.active ?? true, trialDays: String(pack?.trialDays ?? 0),
  });
  return (
    <>
      <Field label={t('platform.code')} value={p.code} onChangeText={(code) => setP({ ...p, code: code.toUpperCase() })} />
      <Field label={t('platform.name')} value={p.name} onChangeText={(name) => setP({ ...p, name })} />
      <Field label={t('platform.description')} value={p.description} onChangeText={(description) => setP({ ...p, description })} />
      <Chips items={options('enum.audience', audiences)} value={p.audience} onChange={(audience) => setP({ ...p, audience })} />
      <Chips items={options('enum.packageKind', packageKinds)} value={p.kind} onChange={(kind) => setP({ ...p, kind })} />
      <Field label={t('platform.trialDays')} value={p.trialDays} onChangeText={(trialDays) => setP({ ...p, trialDays })} />
      <Chips items={[{ value: 'on', label: t('platform.offered') }, { value: 'off', label: t('platform.hidden') }]} value={p.active ? 'on' : 'off'} onChange={(v) => setP({ ...p, active: v === 'on' })} />
      <Save title={t('platform.savePackage')} run={() => api(pack ? 'PUT' : 'POST', pack ? `/v1/admin/packages/${pack.id}` : '/v1/admin/packages', p)} />
    </>
  );
}

function PackageEditor({ pack, modules }: { pack: AdminCatalog['packages'][number]; modules: AdminCatalog['modules'] }) {
  const v = pack.current;
  const [picked, setPicked] = useState<string[]>(v?.modules ?? ['M00']);
  const [limits, setLimits] = useState<Record<string, string>>(Object.fromEntries(Object.entries(v?.limits ?? {}).map(([k, n]) => [k, String(n)])));
  const [monthly, setMonthly] = useState(v ? String(v.priceMonthly / 100) : '');
  const [yearly, setYearly] = useState(v ? String(v.priceYearly / 100) : '');
  const [gross, setGross] = useState(v?.priceGross ?? pack.audience === 'PERSONAL');
  const [sku, setSku] = useState(v?.storeSku ?? '');
  return (
    <>
      <PackageMeta pack={pack} />
      <Text variant="label">{t('platform.newVersion')}</Text>
      <Text variant="caption" muted>{t('platform.versionNote')}</Text>
      <Chips items={modules.map((m) => ({ value: m.id, label: m.name }))} value={picked} onChange={(id) => setPicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))} />
      {limitKeys.map((key) => (
        <Field key={key} label={`${label('enum.limit', key)} (${t('platform.emptyUnlimited')})`} value={limits[key] ?? ''} onChangeText={(value) => setLimits({ ...limits, [key]: value })} />
      ))}
      <Field label={t('platform.priceMonthly')} value={monthly} onChangeText={setMonthly} />
      <Field label={t('platform.priceYearly')} value={yearly} onChangeText={setYearly} />
      <Chips items={[{ value: 'gross', label: t('saas.gross') }, { value: 'net', label: t('saas.net') }]} value={gross ? 'gross' : 'net'} onChange={(x) => setGross(x === 'gross')} />
      <Field label={t('platform.sku')} value={sku} onChangeText={setSku} />
      <Save
        title={t('platform.saveVersion')}
        run={() =>
          api('POST', `/v1/admin/packages/${pack.id}/versions`, {
            modules: picked,
            limits: Object.fromEntries(Object.entries(limits).filter(([, n]) => n.trim() !== '').map(([k, n]) => [k, Number(n)])),
            priceMonthly: zl(monthly),
            priceYearly: zl(yearly),
            priceGross: gross,
            storeSku: sku.trim() || null,
          })
        }
      />
    </>
  );
}

function Promos({ rows }: { rows: AdminCatalog['promos'] }) {
  const [code, setCode] = useState('');
  const [percent, setPercent] = useState('');
  const [days, setDays] = useState('');
  const [uses, setUses] = useState('');
  const [until, setUntil] = useState('');
  return (
    <Card title={t('platform.promos')}>
      {rows.map((p) => (
        <Info key={p.code} name={p.code} value={`-${p.percentOff}% · ${t('platform.trialDays')}: ${p.trialDays} · ${p.uses}/${p.maxUses ?? '∞'}${p.validUntil ? ` · ${p.validUntil.slice(0, 10)}` : ''}`} />
      ))}
      <Field label={t('platform.code')} value={code} onChangeText={setCode} />
      <Field label={t('platform.percent')} value={percent} onChangeText={setPercent} />
      <Field label={t('platform.trialDays')} value={days} onChangeText={setDays} />
      <Field label={t('platform.maxUses')} value={uses} onChangeText={setUses} />
      <Field label={t('platform.until')} value={until} onChangeText={setUntil} />
      <Save title={t('profile.save')} run={() => api('POST', '/v1/admin/promos', { code, percentOff: Number(percent || 0), trialDays: Number(days || 0), maxUses: uses ? Number(uses) : null, validUntil: until || null })} />
    </Card>
  );
}

function Money() {
  const payments = useApi<{ id: string; type: string; amountGrosze: number | null; detail: string | null; createdAt: string }[]>('/v1/admin/payments');
  const ai = useApi<{ model: string; feature: string; calls: number; tokens: number; usd: number }[]>('/v1/admin/ai-usage');
  const [period, setPeriod] = useState(() => today().slice(0, 7));
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <>
      <Card title={t('platform.payments')}>
        <Load query={payments}>
          {(rows) => (
            <>
              {rows.length === 0 ? <Empty text={t('platform.noData')} /> : null}
              {rows.map((e) => <Info key={e.id} name={dateTime(e.createdAt)} value={`${label('enum.subEvent', e.type)}${e.amountGrosze ? ` · ${money(e.amountGrosze)}` : ''}${e.detail ? ` · ${e.detail}` : ''}`} />)}
            </>
          )}
        </Load>
      </Card>
      <Card title={t('platform.aiCost')}>
        <Load query={ai}>
          {(rows) => (
            <>
              {rows.length === 0 ? <Empty text={t('platform.noData')} /> : null}
              {rows.map((r) => <Info key={`${r.model}${r.feature}`} name={`${label('enum.aiFeature', r.feature)} · ${r.model} (${r.calls})`} value={`${r.usd.toFixed(4)} USD`} />)}
            </>
          )}
        </Load>
      </Card>
      <Card title={t('platform.addCost')}>
        <Field label={t('platform.period')} value={period} onChangeText={setPeriod} />
        <Field label={t('platform.name')} value={name} onChangeText={setName} />
        <Field label={t('platform.price')} value={amount} onChangeText={setAmount} />
        <Save title={t('profile.save')} run={() => api('POST', '/v1/admin/infra-costs', { period, name, amountGrosze: zl(amount) })} />
      </Card>
    </>
  );
}

function Config() {
  const query = useApi<PlatformSettings>('/v1/admin/settings');
  return <Load query={query}>{(s) => <ConfigForm initial={s} />}</Load>;
}

const numeric = ['graceDays', 'aiUserMonthlyUsd', 'aiOrgMonthlyUsd', 'aiPlatformMonthlyUsd'] as const;
const textual = ['aiModelFast', 'aiModelStandard'] as const;

function ConfigForm({ initial }: { initial: PlatformSettings }) {
  const [on, setOn] = useState(initial.enforcement);
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries([...numeric, ...textual].map((k) => [k, String(initial[k])])));
  return (
    <Card title={t('platform.config')}>
      <Text variant="label">{t('platform.enforcement')}</Text>
      <Chips items={[{ value: 'off', label: t('platform.enforcementOff') }, { value: 'on', label: t('platform.enforcementOn') }]} value={on ? 'on' : 'off'} onChange={(x) => setOn(x === 'on')} />
      <Text variant="caption" muted>{t('platform.enforcementNote')}</Text>
      {[...numeric, ...textual].map((k) => <Field key={k} label={t(`platform.${k}`)} value={v[k] ?? ''} onChangeText={(value) => setV({ ...v, [k]: value })} />)}
      <Save title={t('profile.save')} run={() => api('PUT', '/v1/admin/settings', { enforcement: on, ...Object.fromEntries(numeric.map((k) => [k, Number(v[k])])), ...Object.fromEntries(textual.map((k) => [k, v[k]])) })} />
    </Card>
  );
}

function Reports() {
  const reports = useApi<{ id: string; reporter: string; kind: string; message: string; status: string; resolution: string | null; createdAt: string }[]>('/v1/admin/reports');
  const audit = useApi<{ id: string; admin: string; action: string; target: string | null; createdAt: string }[]>('/v1/admin/audit');
  const [answer, setAnswer] = useState<Record<string, string>>({});
  return (
    <>
      <Card title={t('platform.reports')}>
        <Load query={reports}>
          {(rows) => (
            <>
              {rows.length === 0 ? <Empty text={t('platform.noData')} /> : null}
              {rows.map((r) => (
                <Item key={r.id} title={r.reporter} badge={t(r.status === 'OPEN' ? 'platform.open' : 'platform.closed')} subtitle={`${r.message}${r.resolution ? `\n→ ${r.resolution}` : ''}`}>
                  {r.status === 'OPEN' ? (
                    <>
                      <Field label={t('platform.resolution')} value={answer[r.id] ?? ''} onChangeText={(x) => setAnswer({ ...answer, [r.id]: x })} />
                      <ActionButton title={t('platform.resolve')} run={() => api('POST', `/v1/admin/reports/${r.id}/resolve`, { resolution: answer[r.id] ?? '' })} />
                    </>
                  ) : null}
                </Item>
              ))}
            </>
          )}
        </Load>
      </Card>
      <Card title={t('platform.audit')}>
        <Load query={audit}>
          {(rows) => (
            <>
              {rows.length === 0 ? <Empty text={t('platform.noData')} /> : null}
              {rows.map((a) => <Info key={a.id} name={`${dateTime(a.createdAt)} · ${a.admin}`} value={`${a.action} ${a.target ?? ''}`} />)}
            </>
          )}
        </Load>
      </Card>
    </>
  );
}
