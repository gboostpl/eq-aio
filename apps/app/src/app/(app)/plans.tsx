import { limitKeys } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Link, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform } from 'react-native';
import { ActionButton, Chips, Empty, Info, Item, label, Load, options, Page, Columns2 } from '../../components/kit';
import { dateTime, money } from '../../components/money';
import { Button, Card, Field, Notice, Text } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

type Status = {
  enforced: boolean;
  canManage: boolean;
  isPlatformAdmin: boolean;
  payments: { web: boolean; testMode: boolean };
  modules: string[];
  limits: { key: (typeof limitKeys)[number]; used: number; limit: number | null }[];
  subscriptions: { id: string; packageId: string; name: string; kind: string; status: string; live: boolean; provider: string; interval: string; priceGrosze: number; priceGross: boolean; periodEnd: string | null; cancelAtPeriodEnd: boolean }[];
  history: { id: string; name: string; type: string; amountGrosze: number | null; detail: string | null; createdAt: string }[];
};
type Catalog = {
  modules: { id: string; name: string; description: string; features: string[] }[];
  packages: { id: string; name: string; description: string; audience: string; kind: string; trialDays: number; modules: string[]; priceMonthly: number; priceYearly: number; priceGross: boolean }[];
};
type Quote = { alreadyOwned: string[]; missing: string[]; options: { items: { packageId: string; name: string; priceGrosze: number }[]; totalGrosze: number }[] };

// Zakupy cyfrowe w aplikacjach mobilnych muszą iść przez sklep – dlatego płatność webowa tylko w przeglądarce.
const web = Platform.OS === 'web';
const taxLabel = (gross: boolean) => t(gross ? 'saas.gross' : 'saas.net');

export default function PlansScreen() {
  const { membership } = useAppContext();
  const params = useLocalSearchParams<{ paid?: string }>();
  const org = membership && membership.role !== 'CLIENT' ? membership : null;
  const [scope, setScope] = useState(org?.permissions.includes('org.manage') ? 'org' : 'me');
  const organizationId = org && scope === 'org' ? org.organizationId : null;
  const status = useApi<Status>(`/v1/billing/status${organizationId ? `?organizationId=${organizationId}` : ''}`);
  const catalog = useApi<Catalog>('/v1/billing/catalog');
  return (
    <Page title={t('nav.plans')} width="wide">
      {params.paid ? <Notice tone="success">{t('saas.thanks')}</Notice> : null}
      {org ? <Chips items={[{ value: 'me', label: t('saas.mine') }, { value: 'org', label: org.organizationName }]} value={scope} onChange={setScope} /> : null}
      <Load query={status}>
        {(s) => (
          <Load query={catalog}>
            {(c) => <Content key={organizationId ?? 'me'} s={s} c={c} organizationId={organizationId} />}
          </Load>
        )}
      </Load>
    </Page>
  );
}

function Content({ s, c, organizationId }: { s: Status; c: Catalog; organizationId: string | null }) {
  const [interval, setInterval] = useState('MONTH');
  const [promo, setPromo] = useState('');
  const moduleName = (id: string) => c.modules.find((m) => m.id === id)?.name ?? id;
  const offered = c.packages.filter((p) => p.kind !== 'FREE' && (p.audience === 'ORGANIZATION') === Boolean(organizationId));
  const price = (p: Catalog['packages'][number]) => `${money(interval === 'YEAR' ? p.priceYearly : p.priceMonthly)} ${taxLabel(p.priceGross)} / ${t(interval === 'YEAR' ? 'saas.year' : 'saas.month')}`;
  const changeable = s.subscriptions.find((x) => x.live && x.provider === 'STRIPE' && x.kind === 'BUNDLE');

  const buy = async (packageId: string) => {
    const { url } = await api<{ url: string }>('POST', '/v1/billing/checkout', { organizationId, packageId, interval, promo: promo.trim() || undefined });
    await Linking.openURL(url);
  };

  return (
    <>
      {!s.enforced ? <Notice>{t('saas.pilot')}</Notice> : null}
      <Columns2
        main={
          <>
      <Card title={t('saas.current')}>
        {s.subscriptions.filter((x) => x.live).length === 0 ? <Text muted>{t('saas.free')}</Text> : null}
        {s.subscriptions
          .filter((x) => x.live)
          .map((x) => (
            <Item
              key={x.id}
              title={x.name}
              badge={label('enum.subStatus', x.status)}
              subtitle={[
                x.priceGrosze ? `${money(x.priceGrosze)} ${taxLabel(x.priceGross)} / ${t(x.interval === 'YEAR' ? 'saas.year' : 'saas.month')}` : t('saas.noCharge'),
                x.periodEnd ? `${t(x.cancelAtPeriodEnd || x.provider !== 'STRIPE' ? 'saas.until' : 'saas.renews')} ${x.periodEnd.slice(0, 10)}` : null,
                label('enum.provider', x.provider),
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              {x.provider === 'STORE' ? <Text variant="caption" muted>{t('saas.manageInStore')}</Text> : null}
              {s.canManage && (x.provider === 'STRIPE' || x.provider === 'TRIAL') ? (
                x.cancelAtPeriodEnd ? (
                  <ActionButton title={t('saas.resume')} run={() => api('POST', `/v1/billing/subscriptions/${x.id}/cancel`, { resume: true })} />
                ) : (
                  <ActionButton confirm title={t('saas.cancel')} run={() => api('POST', `/v1/billing/subscriptions/${x.id}/cancel`, {})} />
                )
              ) : null}
            </Item>
          ))}
        <Text variant="caption" muted>{t('saas.keepData')}</Text>
      </Card>

      {s.canManage && !web ? <Notice>{t('saas.noStore')}</Notice> : null}

      {s.canManage ? (
        <>
          {web ? (
            <>
          <Configurator c={c} organizationId={organizationId} interval={interval} moduleName={moduleName} owned={s.modules} />

          <Card title={t('saas.compare')}>
            <Chips items={options('enum.interval', ['MONTH', 'YEAR'])} value={interval} onChange={setInterval} />
            <Field label={t('saas.promo')} value={promo} onChangeText={setPromo} />
            {!s.payments.web ? <Notice>{t('saas.noPayments')}</Notice> : null}
            {s.payments.web && s.payments.testMode ? <Notice>{t('saas.testMode')}</Notice> : null}
            {offered.map((p) => (
              <Item key={p.id} title={p.name} badge={p.kind === 'ADDON' ? t('saas.addon') : undefined} subtitle={`${price(p)}\n${p.description}: ${p.modules.filter((m) => m !== 'M00').map(moduleName).join(', ')}`}>
                {s.subscriptions.some((x) => x.live && x.packageId === p.id && x.provider !== 'TRIAL') ? (
                  <Text variant="caption" muted>{t('saas.yours')}</Text>
                ) : (
                  <>
                    {p.trialDays > 0 && !s.history.some((h) => h.type === 'TRIAL_STARTED') ? (
                      <ActionButton title={`${t('saas.trial')} (${p.trialDays} ${t('saas.days')})`} run={() => api('POST', '/v1/billing/trial', { organizationId, packageId: p.id, promo: promo.trim() || undefined })} />
                    ) : null}
                    {s.payments.web ? (
                      changeable && p.kind === 'BUNDLE' ? (
                        <ActionButton confirm title={t('saas.change')} run={() => api('POST', `/v1/billing/subscriptions/${changeable.id}/change`, { packageId: p.id, interval })} />
                      ) : (
                        <ActionButton title={t('saas.buy')} run={() => buy(p.id)} />
                      )
                    ) : null}
                  </>
                )}
              </Item>
            ))}
          </Card>
            </>
          ) : null}

        </>
      ) : (
        <Notice>{t('saas.managedByOrg')}</Notice>
      )}
          </>
        }
        aside={
          <>
      <Card title={t('saas.limits')}>
        {s.limits
          .filter((l) => l.limit !== 0 || l.used > 0)
          .map((l) => (
            <Info key={l.key} name={label('enum.limit', l.key)} value={`${l.used} / ${l.limit ?? t('saas.unlimited')}`} />
          ))}
        {organizationId ? <Text variant="caption" muted>{t('saas.freeAccounts')}</Text> : null}
      </Card>

      {s.canManage ? (
          <Card title={t('saas.history')}>
            {s.history.length === 0 ? <Empty text={t('saas.noHistory')} /> : null}
            {s.history.map((h) => (
              <Info key={h.id} name={`${dateTime(h.createdAt)} · ${h.name}`} value={`${label('enum.subEvent', h.type)}${h.amountGrosze ? ` · ${money(h.amountGrosze)}` : ''}`} />
            ))}
          </Card>
      ) : null}
      <Support />
      {s.isPlatformAdmin ? (
        <Link href="/platform">
          <Text>{t('saas.openPlatform')}</Text>
        </Link>
      ) : null}
          </>
        }
      />
    </>
  );
}

function Configurator({ c, organizationId, interval, moduleName, owned }: { c: Catalog; organizationId: string | null; interval: string; moduleName: (id: string) => string; owned: string[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const run = useAction<void>(async () => setQuote(await api<Quote>('POST', '/v1/billing/quote', { organizationId, modules: picked, interval })));
  return (
    <Card title={t('saas.configure')}>
      <Text muted>{t('saas.configureHint')}</Text>
      <Chips
        items={c.modules.filter((m) => m.id !== 'M00').map((m) => ({ value: m.id, label: owned.includes(m.id) ? `${m.name} ✓` : m.name }))}
        value={picked}
        onChange={(id) => {
          setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
          setQuote(null);
        }}
      />
      <Button title={t('saas.showOptions')} busy={run.isPending} onPress={() => picked.length && run.mutate()} />
      {run.error ? <Notice tone="error">{run.error.message}</Notice> : null}
      {quote ? (
        <>
          {quote.alreadyOwned.length ? <Info name={t('saas.alreadyOwned')} value={quote.alreadyOwned.map(moduleName).join(', ')} /> : null}
          {quote.missing.length === 0 ? <Notice tone="success">{t('saas.nothingToBuy')}</Notice> : null}
          {quote.missing.length > 0 && quote.options.length === 0 ? <Notice>{t('saas.contactUs')}</Notice> : null}
          {quote.options.map((o, i) => (
            <Info key={i} name={o.items.map((x) => x.name).join(' + ')} value={money(o.totalGrosze)} />
          ))}
        </>
      ) : null}
    </Card>
  );
}

function Support() {
  const [message, setMessage] = useState('');
  const send = useAction<void>(async () => {
    await api('POST', '/v1/support', { kind: 'SUPPORT', message });
    setMessage('');
  });
  return (
    <Card title={t('saas.support')}>
      <Field label={t('saas.supportMessage')} value={message} onChangeText={setMessage} multiline />
      <Button title={t('saas.send')} variant="secondary" busy={send.isPending} onPress={() => message.trim().length >= 5 && send.mutate()} />
      {send.error ? <Notice tone="error">{send.error.message}</Notice> : null}
      {send.isSuccess ? <Notice tone="success">{t('saas.sent')}</Notice> : null}
    </Card>
  );
}
