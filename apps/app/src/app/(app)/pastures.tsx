import { groupSchema, paddockKinds, paddockSchema, paddockStatuses } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { FaultForm } from '../../components/fault-form';
import { ActionButton, Chips, Empty, Expander, Item, label, Load, options, Page } from '../../components/kit';
import { dateTime } from '../../components/money';
import { Register } from '../../components/register';
import { Card, Notice } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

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
    <Page title={t('nav.pastures')}>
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
            <Card>
              {d.history.length === 0 ? <Empty text={t('pastures.noHistory')} /> : null}
              {d.history.map((h) => (
                <Item key={h.id} title={`${h.horse} · ${h.paddock}`} subtitle={`${dateTime(h.from)} – ${h.to ? dateTime(h.to) : ''}`} />
              ))}
            </Card>
          )
        }
      </Load>
    </Page>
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
