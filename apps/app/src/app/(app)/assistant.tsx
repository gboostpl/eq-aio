import { automationKinds, businessCategories, composeKinds, healthKinds, horseCategories, horseSexes, insightAreas, ownerCategories, proposalFields, sessionTypes, type HorseSummary, type ProposalType, type ThreadInfo } from '@eq/contracts';
import { isMessageKey, t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Info, Item, label, Load, options, Page, Row, Columns2 } from '../../components/kit';
import { today } from '../../components/money';
import { Button, Card, Field, Notice, Text } from '../../components/ui';
import { VoiceButton } from '../../components/voice';
import { api, useAction, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { openFile } from '../../lib/files';

type Proposal = { id: string; type: ProposalType; values: Record<string, string>; read: { name: string; value: string }[]; warning: string | null; status: string };
type Draft = { id: string; source: string; status: string; error: string | null; summary: string | null; input: string | null; documentId: string | null; duplicate: boolean; createdAt: string; proposals: Proposal[] };
type Status = { configured: boolean; transcription: boolean; usedUsd: number; limitUsd: number };

const errorText = (code: string) => (isMessageKey(`error.${code}`) ? t(`error.${code}` as 'error.generic') : t('error.generic'));
const Failure = ({ error }: { error: Error | null }) => (error ? <Notice tone="error">{error.message}</Notice> : null);

export default function AssistantScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState(params.tab ?? 'ask');
  const { membership } = useAppContext();
  const org = membership && membership.role !== 'CLIENT' ? membership.organizationId : null;
  const status = useApi<Status>('/v1/ai/status');
  return (
    <Page title={t('nav.assistant')} width="wide">
      <Chips tabs items={options('ai.tab', ['ask', 'capture', 'insights', 'compose', 'settings'])} value={tab} onChange={setTab} />
      {status.data && !status.data.configured ? <Notice>{t('ai.notConfigured')}</Notice> : null}
      {tab === 'ask' ? <Ask org={org} /> : null}
      {tab === 'capture' ? <Capture org={org} status={status.data} /> : null}
      {tab === 'insights' ? <Insights org={org} /> : null}
      {tab === 'compose' ? <Compose org={org} /> : null}
      {tab === 'settings' ? <Settings org={membership?.permissions.includes('org.manage') ? membership.organizationId : null} status={status.data} /> : null}
    </Page>
  );
}

type Answer = { answer: string; sources: { ref: string; label: string }[] };

function Ask({ org }: { org: string | null }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<{ role: 'user' | 'assistant'; text: string; sources?: Answer['sources'] }[]>([]);
  const send = useAction<void>(async () => {
    const reply = await api<Answer>('POST', '/v1/ai/ask', { question, organizationId: org, history: history.slice(-6).map(({ role, text }) => ({ role, text })) });
    setHistory((h) => [...h, { role: 'user', text: question }, { role: 'assistant', text: reply.answer || t('ai.noAnswer'), sources: reply.sources }]);
    setQuestion('');
  });
  return (
    <Columns2
      main={
        <>
          {history.map((m, i) => (
            <View key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', maxWidth: '100%' }}>
              <Card>
                <Text variant="caption" muted>{m.role === 'user' ? t('ai.you') : t('ai.answerFrom')}</Text>
                <Text selectable>{m.text}</Text>
                {m.sources?.length ? <Info name={t('ai.sources')} value={m.sources.map((s) => `${s.label} [${s.ref}]`).join('; ')} /> : null}
              </Card>
            </View>
          ))}
          <Card>
            <Field label={t('ai.question')} value={question} onChangeText={setQuestion} multiline placeholder={t(org ? 'ai.exampleStable' : 'ai.examplePrivate')} />
            <Row>
              <Button title={t('ai.ask')} icon="send" busy={send.isPending} onPress={() => question.trim() && send.mutate()} />
            </Row>
            <Failure error={send.error} />
          </Card>
        </>
      }
      aside={
        <Card title={t('ai.examples')} list>
          {(org ? ['ai.exampleStable', 'ai.exampleStock', 'ai.exampleTasks'] : ['ai.examplePrivate', 'ai.exampleCosts', 'ai.exampleTraining']).map((key) => (
            <Item key={key} icon="chatbubble-ellipses-outline" title={t(key as 'ai.exampleStable')} onPress={() => setQuestion(t(key as 'ai.exampleStable'))} />
          ))}
        </Card>
      }
    />
  );
}

function Capture({ org, status }: { org: string | null; status?: Status }) {
  const [text, setText] = useState('');
  const [source, setSource] = useState<'TEXT' | 'VOICE'>('TEXT');
  const drafts = useApi<Draft[]>('/v1/ai/drafts');
  const analyze = useAction<void>(async () => {
    await api('POST', '/v1/ai/capture', { text, organizationId: org, source });
    setText('');
    setSource('TEXT');
  });
  const scan = (from: 'file' | 'camera') => upload('/v1/ai/scan', from, org ? { organizationId: org } : {});
  return (
    <Columns2
      main={
      <Card title={t('ai.quick')}>
        <Field label={t('ai.entry')} value={text} onChangeText={setText} multiline />
        {status?.transcription ? (
          <VoiceButton
            onText={(value) => {
              setText((v) => `${v} ${value}`.trim());
              setSource('VOICE');
            }}
          />
        ) : (
          <Text variant="caption" muted>{t('ai.noVoice')}</Text>
        )}
        <Button title={t('ai.prepare')} busy={analyze.isPending} onPress={() => text.trim() && analyze.mutate()} />
        <Failure error={analyze.error} />
        <Row>
          <ActionButton title={t('ai.scanFile')} run={() => scan('file')} />
          <ActionButton title={t('ai.scanPhoto')} run={() => scan('camera')} />
        </Row>
      </Card>
      }
      aside={
      <Load query={drafts}>
        {(rows) => (
          <>
            {rows.length === 0 ? <Empty text={t('ai.noDrafts')} /> : null}
            {rows.map((d) => (
              <Card key={d.id} title={d.summary ?? d.input?.slice(0, 80) ?? t('ai.document')}>
                <Text variant="caption" muted>{label('enum.draftSource', d.source)}</Text>
                {d.status === 'PENDING' || d.status === 'RUNNING' ? (
                  <>
                    <Text muted>{t('ai.reading')}</Text>
                    <Button title={t('common.retry')} variant="secondary" onPress={() => void drafts.refetch()} />
                  </>
                ) : null}
                {d.status === 'FAILED' ? <Notice tone="error">{errorText(d.error ?? '')}</Notice> : null}
                {d.duplicate ? <Notice tone="error">{t('ai.duplicateFile')}</Notice> : null}
                {d.documentId ? <ActionButton title={t('ai.original')} run={() => openFile(() => api('GET', `/v1/documents/${d.documentId}/url`))} /> : null}
                {d.status === 'DONE' && d.proposals.length === 0 ? <Empty text={t('ai.nothing')} /> : null}
                {d.proposals.map((p) => (
                  <ProposalCard key={p.id} p={p} org={org} />
                ))}
              </Card>
            ))}
          </>
        )}
      </Load>
      }
    />
  );
}

const enums: Record<string, [string, readonly string[]]> = {
  'HEALTH.kind': ['enum.health', healthKinds],
  'TRAINING.type': ['enum.session', sessionTypes],
  'NOTE.category': ['enum.category', horseCategories],
  'HORSE_PROFILE.sex': ['enum.sex', horseSexes],
  'STABLE_EXPENSE.category': ['enum.business', businessCategories],
  'PERSONAL_EXPENSE.category': ['enum.owner', ownerCategories],
};

/** Podgląd przed zapisem: co odczytano, czego brakuje, poprawki i świadome zatwierdzenie. */
function ProposalCard({ p, org }: { p: Proposal; org: string | null }) {
  const [values, setValues] = useState(p.values);
  const [missing, setMissing] = useState<string[]>([]);
  const names = proposalFields[p.type];
  const has = (name: string) => names.some((n) => n.replace('*', '') === name);
  const pending = p.status === 'PENDING';
  const horses = useApi<HorseSummary[]>(pending && has('horseId') ? '/v1/horses' : null);
  const products = useApi<{ id: string; name: string; unit: string }[]>(pending && org && has('productId') ? `/v1/orgs/${org}/stock` : null);
  const threads = useApi<ThreadInfo[]>(pending && has('threadId') ? '/v1/threads' : null);
  const save = useAction<void>(async () => {
    const reply = await api<{ error?: string; fields?: Record<string, string> }>('POST', `/v1/ai/proposals/${p.id}/apply`, { values });
    setMissing(Object.keys(reply.fields ?? {}));
    if (reply.error) throw new Error(t('ai.fix'));
  });
  const lists: Record<string, { value: string; label: string }[] | undefined> = {
    horseId: horses.data?.map((h) => ({ value: h.id, label: h.name })),
    productId: products.data?.map((x) => ({ value: x.id, label: `${x.name} (${x.unit})` })),
    threadId: threads.data?.map((x) => ({ value: x.id, label: x.title })),
  };
  const set = (name: string) => (value: string) => setValues((v) => ({ ...v, [name]: value }));
  return (
    <Item title={label('enum.proposal', p.type)} badge={label('enum.proposalStatus', p.status)} subtitle={p.read.map((r) => `${r.name}: ${r.value}`).join(' · ')}>
      {p.warning ? <Notice tone="error">{t('ai.duplicateExpense')}</Notice> : null}
      {pending ? (
        <>
          <Text variant="caption" muted>{t('ai.proposalNote')}</Text>
          {names.map((raw) => {
            const name = raw.replace('*', '');
            const title = `${label('enum.field', name)}${raw.endsWith('*') ? ' *' : ''}`;
            const fixed = enums[`${p.type}.${name}`];
            const choices = lists[name] ?? (fixed ? options(fixed[0], fixed[1]) : undefined);
            const error = missing.includes(name) || (raw.endsWith('*') && !values[name]) ? t('validation.required') : undefined;
            return choices ? (
              <Card key={name}>
                <Text variant="label">{title}</Text>
                <Chips items={choices} value={values[name] ?? null} onChange={set(name)} />
                {error ? <Text variant="caption" muted>{error}</Text> : null}
              </Card>
            ) : (
              <Field key={name} label={title} value={values[name] ?? ''} onChangeText={set(name)} error={error} placeholder={name === 'date' ? today() : undefined} />
            );
          })}
          <Button title={t('ai.approve')} busy={save.isPending} onPress={() => save.mutate()} />
          <Failure error={save.error} />
          <ActionButton title={t('ai.discard')} run={() => api('POST', `/v1/ai/proposals/${p.id}/discard`)} />
        </>
      ) : null}
    </Item>
  );
}

type Insight = { ref: string; title: string; detail: string; estimate?: boolean; action?: unknown };

function Insights({ org }: { org: string | null }) {
  const [area, setArea] = useState(org ? 'STABLE' : 'FINANCE');
  const [summary, setSummary] = useState<string | null>(null);
  const areas = org ? insightAreas : (['FINANCE', 'TRAINING'] as const);
  const query = useApi<Insight[]>(`/v1/ai/insights?area=${area}${org ? `&organizationId=${org}` : ''}`);
  const explain = useAction<void>(async () => setSummary((await api<{ text: string }>('POST', '/v1/ai/insights/explain', { area, organizationId: org })).text));
  return (
    <>
      <Chips
        items={options('ai.area', areas)}
        value={area}
        onChange={(next) => {
          setArea(next);
          setSummary(null);
        }}
      />
      <Text variant="caption" muted>{t('ai.realData')}</Text>
      <Load query={query}>
        {(rows) => (
          <Card>
            {rows.length === 0 ? <Empty text={t('ai.nothing')} /> : null}
            {rows.map((r) => (
              <Item key={r.ref} title={r.title} badge={r.estimate ? t('ai.estimate') : undefined} subtitle={r.detail}>
                {r.action ? <ActionButton title={t('ai.toDraft')} run={() => api('POST', '/v1/ai/insights/draft', { area, organizationId: org, ref: r.ref })} /> : null}
              </Item>
            ))}
          </Card>
        )}
      </Load>
      <Button title={t('ai.summarize')} variant="secondary" busy={explain.isPending} onPress={() => explain.mutate()} />
      <Failure error={explain.error} />
      {summary ? (
        <Card title={t('ai.proposalAi')}>
          <Text selectable>{summary}</Text>
        </Card>
      ) : null}
    </>
  );
}

function Compose({ org }: { org: string | null }) {
  const [kind, setKind] = useState<string>('ANNOUNCEMENT');
  const [text, setText] = useState('');
  const [threadId, setThread] = useState<string | null>(null);
  const [horseId, setHorse] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const threads = useApi<ThreadInfo[]>(kind === 'REPLY' || kind === 'SUMMARY' ? '/v1/threads' : null);
  const horses = useApi<HorseSummary[]>(kind === 'OWNER_REPORT' ? '/v1/horses' : null);
  const run = useAction<void>(async () => {
    setResult((await api<{ text: string }>('POST', '/v1/ai/compose', { kind, text, organizationId: org, threadId, horseId })).text);
  });
  return (
    <>
      <Chips
        items={options('enum.compose', composeKinds)}
        value={kind}
        onChange={(next) => {
          setKind(next);
          setThread(null);
          setHorse(null);
          setResult(null);
        }}
      />
      {threads.data ? <Chips items={threads.data.map((x) => ({ value: x.id, label: x.title }))} value={threadId} onChange={setThread} /> : null}
      {horses.data ? <Chips items={horses.data.map((x) => ({ value: x.id, label: x.name }))} value={horseId} onChange={setHorse} /> : null}
      <Field label={t('ai.notes')} value={text} onChangeText={setText} multiline />
      <Button title={t('ai.draftText')} busy={run.isPending} onPress={() => (text.trim() || threadId || horseId) && run.mutate()} />
      <Failure error={run.error} />
      {result ? (
        <Card title={t('ai.proposalAi')}>
          <Field label={t('ai.draftLabel')} value={result} onChangeText={setResult} multiline />
          <Text variant="caption" muted>{t('ai.notSent')}</Text>
        </Card>
      ) : null}
    </>
  );
}

type Usage = { period: string; limitUsd: number; rows: { user: string; feature: string; model: string; calls: number; tokens: number; usd: number }[] };

function Settings({ org, status }: { org: string | null; status?: Status }) {
  const [scope, setScope] = useState('me');
  const [period, setPeriod] = useState(() => today().slice(0, 7));
  const orgId = scope === 'org' ? org : null;
  const month = /^\d{4}-\d{2}$/.test(period) ? period : today().slice(0, 7);
  const usage = useApi<Usage>(`/v1/ai/usage?period=${month}${orgId ? `&organizationId=${orgId}` : ''}`);
  const rules = useApi<{ kind: (typeof automationKinds)[number]; enabled: boolean }[]>(`/v1/ai/automations${orgId ? `?organizationId=${orgId}` : ''}`);
  return (
    <>
      {org ? <Chips items={options('ai.scope', ['me', 'org'])} value={scope} onChange={setScope} /> : null}
      <Columns2
        main={
      <Card title={t('ai.automations')}>
        <Load query={rules}>
          {(rows) => (
            <>
              {rows.map((r) => (
                <Item key={r.kind} title={label('enum.automation', r.kind)} badge={r.enabled ? t('ai.on') : t('ai.off')} tone={r.enabled ? 'success' : 'neutral'} right={<ActionButton compact title={r.enabled ? t('ai.disable') : t('ai.enable')} run={() => api('PUT', '/v1/ai/automations', { kind: r.kind, enabled: !r.enabled, organizationId: orgId })} />} />
              ))}
            </>
          )}
        </Load>
      </Card>
        }
        aside={
      <Card title={t('ai.usage')}>
        {status ? <Info name={t('ai.myLimit')} value={`${status.usedUsd.toFixed(3)} / ${status.limitUsd} USD`} /> : null}
        <Field label={t('billing.period')} value={period} onChangeText={setPeriod} />
        <Load query={usage}>
          {(u) => (
            <>
              {u.rows.length === 0 ? <Empty text={t('ai.noUsage')} /> : null}
              {u.rows.map((r) => (
                <Info key={`${r.user}${r.feature}${r.model}`} name={`${r.user} · ${label('enum.aiFeature', r.feature)} · ${r.model} (${r.calls})`} value={`${r.usd.toFixed(4)} USD`} />
              ))}
            </>
          )}
        </Load>
      </Card>
        }
      />
    </>
  );
}
