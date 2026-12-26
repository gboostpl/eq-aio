import { groupSchema, paddockKinds, paddockSchema, paddockStatuses } from '@eq/contracts';
import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { FaultForm } from '../../components/fault-form';
import { ActionButton, Chips, Empty, Expander, Item, label, Load, options, Page, Table } from '../../components/kit';
import { dateTime } from '../../components/money';
import { Register } from '../../components/register';
import { Badge, Notice, Progress, Text, type PressState } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { useTheme } from '../../lib/theme';

type Named = { id: string; name: string };
type Paddock = Named & { kind: string; capacity: number; areaM2: number | null; surface: string | null; water: string | null; status: string; restUntil: string | null; note: string | null; occupants: Named[] };
type Data = {
  horses: Named[];
  paddocks: Paddock[];
  groups: (Named & { horseIds: string[]; horses: string[]; note: string | null })[];
  history: { id: string; horse: string; paddock: string; from: string; to: string | null }[];
};

export default function Pastures() {
  const { membership } = useAppContext();
  if (!membership || membership.role === 'CLIENT') return <Redirect href="/" />;
  return <OrgPastures key={membership.organizationId} id={membership.organizationId} manage={membership.permissions.includes('facility.manage')} />;
}

function OrgPastures({ id, manage }: { id: string; manage: boolean }) {
  const [tab, setTab] = useState('paddocks');
  const data = useApi<Data>(`/v1/orgs/${id}/pastures`);
  const base = `/v1/orgs/${id}`;
  return (
    <Page title={t('nav.pastures')} width="wide">
      <Chips tabs items={options('pastures', ['paddocks', 'groups', 'history'])} value={tab} onChange={setTab} />
      <Load query={data}>
        {(d) =>
          tab === 'paddocks' ? (
            <Register
              path={`${base}/paddocks`}
              rows={d.paddocks}
              schema={paddockSchema}
              edit={manage}
              fields={[
                { name: 'name', label: t('pastures.name') },
                { name: 'kind', label: t('pastures.kind'), type: 'select', options: options('enum.paddockKind', paddockKinds) },
                { name: 'capacity', label: t('pastures.capacity'), type: 'number' },
                { name: 'areaM2', label: t('pastures.area'), type: 'number' },
                { name: 'surface', label: t('pastures.surface') },
                { name: 'water', label: t('pastures.water') },
                { name: 'status', label: t('pastures.status'), type: 'select', options: options('enum.paddockStatus', paddockStatuses) },
                { name: 'restUntil', label: t('pastures.restUntil'), placeholder: t('common.dateFormat') },
                { name: 'note', label: t('tasks.note') },
              ]}
              initial={{ kind: 'PADDOCK', status: 'OPEN', capacity: 2 }}
              addLabel={t('pastures.add')}
              empty={t('pastures.noPaddocks')}
              title={(p) => p.name}
              tile={(p, open) => <PaddockTile key={p.id} p={p} onPress={open} />}
              badge={(p) => (p.status === 'OPEN' ? `${p.occupants.length}/${p.capacity}` : label('enum.paddockStatus', p.status))}
              subtitle={(p) => (p.occupants.length ? t('pastures.occupants', { names: p.occupants.map((o) => o.name).join(', ') }) : t('pastures.free'))}
              extra={(p) => (
                <>
                  {p.occupants.length ? (
                    <ActionButton title={t('pastures.bringIn')} run={() => api('POST', `${base}/turnout`, { paddockId: null, horseIds: p.occupants.map((o) => o.id) })} />
                  ) : null}
                  {p.status === 'OPEN' ? <Turnout base={base} paddockId={p.id} data={d} /> : null}
                  <FaultForm orgId={id} target={{ paddockId: p.id }} title={t('pastures.fault')} />
                </>
              )}
            />
          ) : tab === 'groups' ? (
            <>
              <Notice tone="success">{t('pastures.groupHint')}</Notice>
              <Register
                path={`${base}/groups`}
                rows={d.groups}
                schema={groupSchema}
                edit={manage}
                remove
                fields={[
                  { name: 'name', label: t('pastures.name') },
                  { name: 'horseIds', label: t('nav.horses'), type: 'multi', options: d.horses.map((h) => ({ value: h.id, label: h.name })) },
                  { name: 'note', label: t('tasks.note') },
                ]}
                addLabel={t('pastures.addGroup')}
                empty={t('pastures.noGroups')}
                title={(g) => g.name}
                subtitle={(g) => g.horses.join(', ')}
              />
            </>
          ) : (
            <Table
              empty={t('pastures.noHistory')}
              rows={d.history}
              columns={[
                { key: 'horse', title: t('stock.horse'), render: (h) => h.horse },
                { key: 'paddock', title: t('pastures.name'), render: (h) => h.paddock },
                { key: 'from', title: t('sport.from'), width: 180, render: (h) => dateTime(h.from) },
                { key: 'to', title: t('sport.to'), width: 180, render: (h) => (h.to ? dateTime(h.to) : '—') },
              ]}
              mobile={(h) => <Item key={h.id} title={`${h.horse} · ${h.paddock}`} subtitle={`${dateTime(h.from)} – ${h.to ? dateTime(h.to) : ''}`} />}
            />
          )
        }
      </Load>
    </Page>
  );
}

/** Kafelek miejsca: stan, obsada i kto na nim jest. */
function PaddockTile({ p, onPress }: { p: Paddock; onPress: () => void }) {
  const { colors } = useTheme();
  const open = p.status === 'OPEN';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.name}
      onPress={onPress}
      style={({ hovered }: PressState) => ({ flexGrow: 1, flexBasis: 200, maxWidth: 320, gap: spacing.xs, padding: spacing.md, borderWidth: 1, borderRadius: radius.md, borderColor: hovered ? colors.borderStrong : colors.border, backgroundColor: open ? colors.surface : colors.subtle })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text variant="strong" style={{ flex: 1 }}>{p.name}</Text>
        {open ? <Text variant="label" muted>{`${p.occupants.length}/${p.capacity}`}</Text> : <Badge>{label('enum.paddockStatus', p.status)}</Badge>}
      </View>
      <Text variant="caption" muted>{label('enum.paddockKind', p.kind)}</Text>
      {open ? <Progress value={p.occupants.length} max={p.capacity} /> : null}
      <Text variant="caption" numberOfLines={2}>{p.occupants.length ? p.occupants.map((o) => o.name).join(', ') : t('pastures.free')}</Text>
    </Pressable>
  );
}

function Turnout({ base, paddockId, data }: { base: string; paddockId: string; data: Data }) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <Expander title={t('pastures.turnout')}>
      {(close) => (
        <>
          <Chips
            items={data.horses.map((h) => ({ value: h.id, label: h.name }))}
            value={selected}
            onChange={(v) => setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]))}
          />
          {data.groups.length ? (
            <Chips items={data.groups.map((g) => ({ value: g.id, label: g.name }))} value={null} onChange={(g) => setSelected(data.groups.find((x) => x.id === g)!.horseIds)} />
          ) : null}
          <ActionButton
            title={t('common.confirm')}
            variant="primary"
            run={async () => {
              await api('POST', `${base}/turnout`, { paddockId, horseIds: selected });
              setSelected([]);
              close();
            }}
          />
        </>
      )}
    </Expander>
  );
}
