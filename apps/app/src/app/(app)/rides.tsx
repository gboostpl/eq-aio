import { emergencyContactSchema, ridePlanSchema, rideSettingsSchema, saveRideSchema, sessionTypes, toGpx, trackStats, type GpsPoint } from '@eq/contracts';
import { t } from '@eq/i18n';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { Linking, Platform, Switch, View } from 'react-native';
import { Bars } from '../../components/charts';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Columns2, Detail, Stats } from '../../components/kit';
import { dateTime, today } from '../../components/money';
import { RouteMap } from '../../components/route-map';
import type { LatLng } from '../../components/route-style';
import { Button, Card, Field, Notice, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { authClient } from '../../lib/auth-client';
import * as recorder from '../../lib/recorder';
import { saveText } from '../../lib/save';

type Named = { id: string; name: string };
type Ride = { id: string; type: string; goal: string | null; status: string; startedAt: string; horseId: string | null; horse: string | null; totalSeconds: number; movingSeconds: number; distanceM: number; avgSpeedKmh: number; maxSpeedKmh: number; stops: number; ascentM: number | null; sessionId: string | null; shareWithTrainer: boolean };
type Plan = { id: string; horse: string | null; participants: string | null; startPlace: string; route: string | null; routeId: string | null; departAt: string; returnAt: string; status: string; contact: string | null; sharedNames: string[]; alertStatus: string | null };
type Contact = { id: string; name: string; phone: string | null; email: string | null };
type Data = {
  horses: Named[];
  pairs: { id: string; horseId: string; label: string; hasTrainer: boolean }[];
  planned: { id: string; label: string }[];
  rides: Ride[];
  plans: Plan[];
  shared: { id: string; owner: string; startPlace: string; route: string | null; returnAt: string; status: string }[];
  contacts: Contact[];
  routes: (Named & { distanceM: number; points: LatLng[] })[];
  shares: { id: string; rideId: string; expiresAt: string; recipients: string[] }[];
  retentionDays: number | null;
};

const km = (m: number) => `${(m / 1000).toFixed(2)} km`;
const clock = (s: number) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
const pick = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
const segmentsOf = (points: GpsPoint[]) => {
  const map = new Map<number, LatLng[]>();
  for (const p of points) map.set(p.segment, [...(map.get(p.segment) ?? []), [p.lat, p.lng]]);
  return [...map.values()];
};

export default function RidesScreen() {
  const { data: session } = authClient.useSession();
  const { draft } = recorder.useRecorder();
  const [tab, setTab] = useState('ride');
  const query = useApi<Data>('/v1/rides');
  const userId = session?.user.id;
  useEffect(() => {
    if (userId) void recorder.restore(userId);
  }, [userId]);

  if (draft && draft.userId === userId) return <Active contacts={query.data?.contacts ?? []} shares={query.data?.shares ?? []} />;
  return (
    <Page title={t('nav.rides')} width="wide">
      <Chips tabs items={options('ride.tab', ['ride', 'history', 'plans', 'safety'])} value={tab} onChange={setTab} />
      <Load query={query}>
        {(d) => (
          <>
            {d.plans.filter((p) => p.status === 'STARTED').map((p) => (
              <Card key={p.id} title={`${t('ride.returnAt')} ${dateTime(p.returnAt)}`}>
                <Text muted>{t('ride.confirmReturn')}</Text>
                <ActionButton title={t('ride.safe')} variant="primary" run={() => api('POST', `/v1/ride-plans/${p.id}/safe`)} />
              </Card>
            ))}
            {tab === 'ride' ? (
              <Columns2
                main={<Start d={d} userId={userId!} />}
                aside={
                  <Card title={t('ride.recent')} list>
                    {d.rides.length === 0 ? <Empty text={t('ride.none')} /> : null}
                    {d.rides.slice(0, 5).map((r) => (
                      <Item key={r.id} title={`${dateTime(r.startedAt)} · ${label('enum.session', r.type)}`} subtitle={[r.horse, km(r.distanceM), clock(r.totalSeconds)].filter(Boolean).join(' · ')} onPress={() => setTab('history')} />
                    ))}
                  </Card>
                }
              />
            ) : null}
            {tab === 'history' ? <History d={d} /> : null}
            {tab === 'plans' ? <Plans d={d} userId={userId!} /> : null}
            {tab === 'safety' ? <Safety d={d} /> : null}
          </>
        )}
      </Load>
    </Page>
  );
}

function Start({ d, userId, planId }: { d: Data; userId: string; planId?: string }) {
  const { gps } = recorder.useRecorder();
  const [type, setType] = useState<string>('TRAIL');
  const [horseId, setHorse] = useState<string | null>(d.horses.length === 1 ? d.horses[0]!.id : null);
  const [pairId, setPair] = useState<string | null>(null);
  const [goal, setGoal] = useState('');
  return (
    <Card title={t('ride.start')}>
      <Notice>{t('ride.foreground')}</Notice>
      {gps === 'denied' ? <Notice tone="error">{t('ride.denied')}</Notice> : null}
      {d.pairs.length ? <Chips items={d.pairs.map((p) => ({ value: p.id, label: p.label }))} value={pairId} onChange={(v) => setPair(v === pairId ? null : v)} /> : null}
      {pairId ? null : <Chips items={pick(d.horses)} value={horseId} onChange={(v) => setHorse(v === horseId ? null : v)} />}
      <Chips items={options('enum.session', sessionTypes.filter((x) => x !== 'REST' && x !== 'WALKER'))} value={type} onChange={setType} />
      <Field label={t('ride.goal')} value={goal} onChangeText={setGoal} />
      <Button title={t('ride.record')} onPress={() => void recorder.start({ userId, type, horseId, pairId, goal: goal || null, planId: planId ?? null })} />
    </Card>
  );
}

/** Ekran w trakcie jazdy: duże wartości, trzy przyciski. */
function Active({ contacts, shares }: { contacts: Contact[]; shares: Data['shares'] }) {
  // Przeglądarka może odmówić blokady wygaszania; to nie może przerwać nagrywania.
  useEffect(() => {
    const on = activateKeepAwakeAsync('ride').catch(() => {});
    return () => void on.then(() => deactivateKeepAwake('ride')).catch(() => {});
  }, []);
  const { draft, gps, accuracy, speed, syncError, syncedAt } = recorder.useRecorder();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  if (!draft) return null;
  const stats = trackStats(draft.points);
  const paused = !draft.resumedAt;
  const last = draft.points.at(-1);
  const big = { fontSize: 56, lineHeight: 64, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const], textAlign: 'center' as const };
  return (
    <Page title={draft.endedAt ? t('ride.finishing') : paused ? t('ride.paused') : t('ride.recording')}>
      <Text style={big}>{clock(recorder.activeSeconds(draft))}</Text>
      <Text style={big}>{km(stats.distanceM)}</Text>
      <Text variant="title" style={{ textAlign: 'center' }}>{speed === null ? '— km/h' : `${(speed * 3.6).toFixed(1)} km/h`}</Text>
      <Text muted style={{ textAlign: 'center' }}>
        {t(`ride.gps.${gps}`)}
        {accuracy !== null && gps === 'ok' ? ` · ±${Math.round(accuracy)} m` : ''}
      </Text>
      <Text muted style={{ textAlign: 'center' }}>
        {syncError ? t('ride.offline', { count: draft.points.length - draft.synced }) : syncedAt ? t('ride.synced') : t('ride.syncing')}
      </Text>
      {gps === 'denied' ? <Notice tone="error">{t('ride.denied')}</Notice> : null}
      {draft.endedAt ? (
        <>
          <Notice tone="error">{t('ride.notSent')}</Notice>
          <ActionButton title={t('common.retry')} variant="primary" run={() => recorder.finish()} />
          <ActionButton title={t('ride.discard')} confirm run={async () => recorder.discard()} />
        </>
      ) : (
        <>
          {paused ? <Button title={t('ride.resume')} onPress={() => void recorder.resume()} /> : <Button title={t('ride.pause')} onPress={recorder.pause} />}
          <ActionButton title={t('ride.finish')} confirm run={() => recorder.finish()} />
        </>
      )}
      <RouteMap segments={segmentsOf(draft.points)} />
      <Share rideId={draft.id} contacts={contacts} shares={shares.filter((s) => s.rideId === draft.id)} />
      <Alarm contacts={contacts} position={last ? [last.lat, last.lng] : null} />
      <Notice>{t('ride.foreground')}</Notice>
    </Page>
  );
}

function Share({ rideId, contacts, shares }: { rideId: string; contacts: Contact[]; shares: Data['shares'] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  return (
    <Card title={t('ride.share')}>
      {shares.length === 0 ? <Text muted>{t('ride.notShared')}</Text> : null}
      {shares.map((s) => (
        <Item key={s.id} title={s.recipients.join(', ') || t('ride.linkOnly')} subtitle={`${t('ride.until')} ${dateTime(s.expiresAt)}`}>
          <ActionButton title={t('ride.stopSharing')} run={() => api('DELETE', `/v1/live-shares/${s.id}`)} />
        </Item>
      ))}
      <Chips items={pick(contacts)} value={chosen} onChange={(v) => setChosen(chosen.includes(v) ? chosen.filter((x) => x !== v) : [...chosen, v])} />
      <ActionButton
        title={t('ride.startSharing')}
        run={async () => {
          if (!(await recorder.sync())) throw new Error(t('error.network'));
          const { path } = await api<{ path: string }>('POST', '/v1/live-shares', { rideId, recipients: chosen, hours: 4 });
          setLink(Platform.OS === 'web' ? `${window.location.origin}${path}` : path);
        }}
      />
      {link ? <Text selectable>{link}</Text> : null}
    </Card>
  );
}

/** Ręczny alarm otwiera SMS lub telefon w urządzeniu – nie zależy od naszego serwera. */
function Alarm({ contacts, position }: { contacts: Contact[]; position: LatLng | null }) {
  const withPhone = contacts.filter((c) => c.phone);
  const body = encodeURIComponent(
    `${t('ride.alarmText')}${position ? ` https://www.openstreetmap.org/?mlat=${position[0]}&mlon=${position[1]}` : ''}`,
  );
  return (
    <Card title={t('ride.alarm')}>
      {withPhone.map((c) => (
        <Row key={c.id}>
          <ActionButton title={`SMS: ${c.name}`} run={() => Linking.openURL(`sms:${c.phone}${Platform.OS === 'ios' ? '&' : '?'}body=${body}`)} />
          <ActionButton title={`${t('ride.call')}: ${c.name}`} run={() => Linking.openURL(`tel:${c.phone}`)} />
        </Row>
      ))}
      <ActionButton title={t('ride.call112')} run={() => Linking.openURL('tel:112')} />
      <Text variant="caption" muted>{t('ride.limits')}</Text>
    </Card>
  );
}

function History({ d }: { d: Data }) {
  const month = today().slice(0, 7);
  const finished = d.rides.filter((r) => r.status === 'FINISHED');
  const weekStart = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const sum = (list: Ride[]) => `${list.length} · ${km(list.reduce((s, r) => s + r.distanceM, 0))} · ${clock(list.reduce((s, r) => s + r.totalSeconds, 0))}`;
  const horses = [...finished.reduce((m, r) => m.set(r.horse ?? '—', (m.get(r.horse ?? '—') ?? 0) + r.distanceM), new Map<string, number>())];
  const [type, setType] = useState('all');
  const [compared, setCompared] = useState<string[]>([]);
  const shared = useApi<{ id: string; rider: string; startedAt: string; distanceM: number }[]>('/v1/shared-rides');
  return (
    <>
      <Stats
        items={[
          { label: t('ride.week'), value: km(finished.filter((r) => r.startedAt >= weekStart).reduce((n, r) => n + r.distanceM, 0)), detail: sum(finished.filter((r) => r.startedAt >= weekStart)) },
          { label: t('ride.month'), value: km(finished.filter((r) => r.startedAt.startsWith(month)).reduce((n, r) => n + r.distanceM, 0)), detail: sum(finished.filter((r) => r.startedAt.startsWith(month))) },
        ]}
      />
      {horses.length ? (
        <Card title={t('ride.byHorse')}>
          <Bars data={horses.map(([name, value]) => ({ name, value }))} format={km} />
        </Card>
      ) : null}
      {finished.length > 1 ? (
        <Card title={t('ride.compare')}>
          <Chips
            items={finished.slice(0, 12).map((r) => ({ value: r.id, label: `${dateTime(r.startedAt)} · ${km(r.distanceM)}` }))}
            value={compared}
            onChange={(v) => setCompared(compared.includes(v) ? compared.filter((x) => x !== v) : [...compared, v].slice(-3))}
          />
          {finished.filter((r) => compared.includes(r.id)).map((r) => (
            <Info key={r.id} name={[dateTime(r.startedAt), r.horse].filter(Boolean).join(' · ')} value={`${km(r.distanceM)} · ${clock(r.movingSeconds)} · ${r.avgSpeedKmh} km/h`} />
          ))}
        </Card>
      ) : null}
      <Chips items={options('ride.filter', ['all', 'TRAIL'])} value={type} onChange={setType} />
      <Card list>
        {d.rides.length === 0 ? <Empty text={t('ride.none')} /> : null}
        {d.rides.filter((r) => type === 'all' || r.type === type).map((r) => (
          <Detail key={r.id} icon="trail-sign-outline" title={`${dateTime(r.startedAt)} · ${label('enum.session', r.type)}`} subtitle={[r.horse, km(r.distanceM), clock(r.totalSeconds), `${r.avgSpeedKmh} km/h`].filter(Boolean).join(' · ')} badge={r.sessionId ? null : t('ride.unsaved')}>
            <RideDetail ride={r} d={d} />
          </Detail>
        ))}
      </Card>
      {shared.data?.length ? (
        <Card title={t('ride.sharedWithMe')}>
          {shared.data.map((r) => (
            <Item key={r.id} title={`${r.rider} · ${dateTime(r.startedAt)}`} subtitle={km(r.distanceM)}>
              <Expander title={t('ride.details')}>{() => <Track id={r.id} />}</Expander>
            </Item>
          ))}
        </Card>
      ) : null}
    </>
  );
}

function Track({ id }: { id: string }) {
  const query = useApi<{ points: GpsPoint[] }>(`/v1/rides/${id}`);
  return <Load query={query}>{(r) => <RouteMap segments={segmentsOf(r.points)} />}</Load>;
}

function RideDetail({ ride, d }: { ride: Ride; d: Data }) {
  const query = useApi<{ points: GpsPoint[] }>(`/v1/rides/${ride.id}`);
  const [name, setName] = useState('');
  const [share, setShare] = useState(false);
  return (
    <>
      <Load query={query}>
        {(r) =>
          r.points.length ? (
            <>
              <RouteMap segments={segmentsOf(r.points)} />
              <ActionButton title={t('ride.gpx')} run={() => saveText(`jazda-${ride.startedAt.slice(0, 10)}.gpx`, toGpx(`EQ-AIO ${ride.startedAt}`, r.points))} />
            </>
          ) : (
            <Text muted>{t('ride.noPoints')}</Text>
          )
        }
      </Load>
      <Info name={t('ride.moving')} value={clock(ride.movingSeconds)} />
      <Info name={t('ride.max')} value={`${ride.maxSpeedKmh} km/h`} />
      <Info name={t('ride.stops')} value={ride.stops} />
      <Info name={t('ride.ascent')} value={ride.ascentM === null ? t('ride.noAltitude') : `≈ ${ride.ascentM} m`} />
      {ride.status === 'RECORDING' ? <Notice>{t('ride.unfinished')}</Notice> : null}
      {ride.status === 'FINISHED' && !ride.sessionId ? (
        <>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Switch accessibilityLabel={t('ride.shareTrainer')} value={share} onValueChange={setShare} />
            <Text style={{ flex: 1 }}>{t('ride.shareTrainer')}</Text>
          </View>
          <Form
            raw
            schema={saveRideSchema}
            fields={[
              ...(d.pairs.length ? [{ name: 'pairId', label: t('training.pair'), type: 'select' as const, options: d.pairs.map((p) => ({ value: p.id, label: p.label })) }] : []),
              ...(d.planned.length ? [{ name: 'sessionId', label: t('ride.planned'), type: 'select' as const, options: d.planned.map((p) => ({ value: p.id, label: p.label })) }] : []),
              { name: 'intensity', label: t('training.intensity'), type: 'number' as const },
              { name: 'note', label: t('school.remarks'), type: 'multiline' as const },
            ]}
            submitLabel={t('ride.saveJournal')}
            submit={(v) => api('POST', `/v1/rides/${ride.id}/save`, { ...(v as object), shareWithTrainer: share })}
          />
        </>
      ) : null}
      {ride.sessionId ? <ActionButton title={t('training.media')} run={() => upload(`/v1/training/${ride.sessionId}/media`, 'media')} /> : null}
      {ride.shareWithTrainer ? <ActionButton title={t('ride.unshare')} run={() => api('POST', `/v1/rides/${ride.id}/unshare`)} /> : null}
      <Field label={t('ride.routeName')} value={name} onChangeText={setName} />
      <Row>
        <ActionButton title={t('ride.favourite')} run={() => api('POST', '/v1/favourite-routes', { rideId: ride.id, name })} />
        <ActionButton title={t('ride.delete')} confirm run={() => api('DELETE', `/v1/rides/${ride.id}`)} />
      </Row>
    </>
  );
}

function Plans({ d, userId }: { d: Data; userId: string }) {
  return (
    <>
      <Notice>{t('ride.routeWarning')}</Notice>
      <Card list>
        {d.plans.length === 0 ? <Empty text={t('ride.noPlans')} /> : null}
        {d.plans.map((p) => (
          <Detail key={p.id} icon="map-outline" alert={Boolean(p.alertStatus)} title={`${dateTime(p.departAt)} · ${p.startPlace}`} badge={label('enum.ridePlan', p.status)} subtitle={[p.horse, p.participants, `${t('ride.returnAt')} ${dateTime(p.returnAt)}`].filter(Boolean).join(' · ')}>
            <Info name={t('ride.route')} value={p.route} />
            <Info name={t('ride.contact')} value={p.contact} />
            <Info name={t('ride.sharedTo')} value={p.sharedNames.join(', ')} />
            {d.routes.find((r) => r.id === p.routeId) ? <RouteMap segments={[d.routes.find((r) => r.id === p.routeId)!.points]} height={180} /> : null}
            {p.alertStatus ? <Notice tone="error">{t(`ride.alert.${p.alertStatus as 'SENT' | 'FAILED' | 'NO_CHANNEL'}`)}</Notice> : null}
            {p.status === 'PLANNED' || p.status === 'STARTED' ? (
              <>
                <ActionButton title={t('ride.safe')} variant="primary" run={() => api('POST', `/v1/ride-plans/${p.id}/safe`)} />
                <Row>
                  {p.status === 'PLANNED' ? <ActionButton title={t('ride.departed')} run={() => api('POST', `/v1/ride-plans/${p.id}/start`)} /> : null}
                  <ActionButton title={t('common.cancel')} confirm run={() => api('POST', `/v1/ride-plans/${p.id}/cancel`)} />
                </Row>
                <Expander title={t('ride.recordPlan')}>{() => <Start d={d} userId={userId} planId={p.id} />}</Expander>
              </>
            ) : null}
          </Detail>
        ))}
      </Card>
      <Row>
      <Expander title={t('ride.addPlan')} icon="add">
        {(close) => (
            <Form
              raw
              schema={ridePlanSchema}
              initial={{ departAt: `${today()} 10:00`, returnAt: `${today()} 12:00` }}
              fields={[
                { name: 'startPlace', label: t('ride.startPlace') },
                { name: 'departAt', label: t('ride.departAt') },
                { name: 'returnAt', label: t('ride.returnAt') },
                { name: 'horseId', label: t('stock.horse'), type: 'select', options: pick(d.horses) },
                { name: 'participants', label: t('ride.participants') },
                { name: 'route', label: t('ride.route'), type: 'multiline' },
                { name: 'routeId', label: t('ride.savedRoute'), type: 'select', options: pick(d.routes) },
                { name: 'contactId', label: t('ride.contact'), type: 'select', options: pick(d.contacts) },
                { name: 'sharedWith', label: t('ride.sharedTo'), type: 'multi', options: pick(d.contacts) },
              ]}
              submitLabel={t('ride.addPlan')}
              submit={(v) => api('POST', '/v1/ride-plans', v)}
              onDone={close}
            />
        )}
      </Expander>
      </Row>
      {d.shared.length ? (
        <Card title={t('ride.sharedWithMe')}>
          {d.shared.map((p) => (
            <Item key={p.id} title={`${p.owner} · ${p.startPlace}`} subtitle={`${t('ride.returnAt')} ${dateTime(p.returnAt)}`} badge={label('enum.ridePlan', p.status)}>
              <Info name={t('ride.route')} value={p.route} />
            </Item>
          ))}
        </Card>
      ) : null}
    </>
  );
}

function Safety({ d }: { d: Data }) {
  return (
    <>
      <Notice>{t('ride.limits')}</Notice>
      <Columns2
        main={
          <>
      <Card title={t('ride.contacts')}>
        {d.contacts.map((c) => (
          <Item key={c.id} title={c.name} subtitle={[c.phone, c.email].filter(Boolean).join(' · ')}>
            <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/contacts/${c.id}`)} />
          </Item>
        ))}
        <Form raw schema={emergencyContactSchema} fields={[{ name: 'name', label: t('field.name') }, { name: 'phone', label: t('ride.phone') }, { name: 'email', label: t('field.email'), type: 'email' }]} submitLabel={t('ride.addContact')} submit={(v) => api('POST', '/v1/contacts', v)} />
      </Card>
          </>
        }
        aside={
          <>
      <Alarm contacts={d.contacts} position={null} />
      <Card title={t('ride.routes')}>
        {d.routes.length === 0 ? <Empty text={t('ride.noRoutes')} /> : null}
        {d.routes.map((r) => (
          <Item key={r.id} title={r.name} subtitle={km(r.distanceM)}>
            <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/favourite-routes/${r.id}`)} />
          </Item>
        ))}
      </Card>
      <Card title={t('ride.retention')}>
        <Form raw schema={rideSettingsSchema} initial={{ retentionDays: d.retentionDays ?? '' }} fields={[{ name: 'retentionDays', label: t('ride.retentionDays'), type: 'number', hint: t('ride.retentionHint') }]} submitLabel={t('profile.save')} submit={(v) => api('PUT', '/v1/ride-settings', v)} />
      </Card>
          </>
        }
      />
    </>
  );
}
