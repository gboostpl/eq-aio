import { assetKinds, assetSchema, conditions, maintenanceKinds, maintenanceSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { FaultForm } from '../../components/fault-form';
import { upload } from '../../components/horse-profile';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row } from '../../components/kit';
import { money, today } from '../../components/money';
import { Register } from '../../components/register';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { openFile } from '../../lib/files';

type Asset = { id: string; name: string; kind: string; place: string | null; ownerName: string | null; condition: string; warrantyUntil: string | null; inspectionDays: number | null; nextInspection: string | null; resourceId: string | null; note: string | null };
type Fault = { id: string; title: string; description: string | null; status: string; blocksUse: boolean; target: string | null; reportedBy: string };

export default function Assets() {
  const { membership } = useAppContext();
  if (!membership || membership.role === 'CLIENT') return <Redirect href="/" />;
  return <OrgAssets key={membership.organizationId} id={membership.organizationId} manage={membership.permissions.includes('facility.manage')} />;
}

function OrgAssets({ id, manage }: { id: string; manage: boolean }) {
  const [tab, setTab] = useState('list');
  const base = `/v1/orgs/${id}`;
  const assets = useApi<Asset[]>(`${base}/assets`);
  const faults = useApi<Fault[]>(`${base}/faults`);
  const resources = useApi<{ id: string; name: string }[]>(`${base}/resources`);
  return (
    <Page title={t('nav.assets')}>
      <Chips tabs items={options('assets', ['list', 'faults'])} value={tab} onChange={setTab} />
      {tab === 'faults' ? (
        <>
          <FaultForm orgId={id} target={{}} title={t('assets.report')} />
          <Load query={faults}>
            {(rows) => (
              <Card>
                {rows.length === 0 ? <Empty text={t('assets.noFaults')} /> : null}
                {rows.map((f) => (
                  <Item key={f.id} title={f.title} badge={label('enum.faultStatus', f.status)} subtitle={[f.target, f.blocksUse ? t('assets.blocks') : null, f.description, f.reportedBy].filter(Boolean).join(' · ')}>
                    {manage && f.status !== 'DONE' ? (
                      <Row>
                        {f.status === 'OPEN' ? <ActionButton title={t('assets.start')} run={() => api('POST', `/v1/faults/${f.id}/status`, { status: 'IN_PROGRESS' })} /> : null}
                        <ActionButton title={t('assets.done')} confirm run={() => api('POST', `/v1/faults/${f.id}/status`, { status: 'DONE' })} />
                      </Row>
                    ) : null}
                  </Item>
                ))}
              </Card>
            )}
          </Load>
        </>
      ) : (
        <Load query={assets}>
          {(rows) => (
            <Register
              path={`${base}/assets`}
              rows={rows}
              schema={assetSchema}
              edit={manage}
              fields={[
                { name: 'name', label: t('assets.name') },
                { name: 'kind', label: t('assets.kind'), type: 'select', options: options('enum.assetKind', assetKinds) },
                { name: 'place', label: t('assets.place') },
                { name: 'ownerName', label: t('assets.owner') },
                { name: 'condition', label: t('assets.condition'), type: 'select', options: options('enum.condition', conditions) },
                { name: 'warrantyUntil', label: t('assets.warranty'), placeholder: t('common.dateFormat') },
                { name: 'inspectionDays', label: t('assets.interval'), type: 'number' },
                { name: 'nextInspection', label: t('assets.next'), placeholder: t('common.dateFormat') },
                { name: 'resourceId', label: t('assets.resource'), type: 'select', hint: t('assets.resourceHint'), options: resources.data?.map((r) => ({ value: r.id, label: r.name })) ?? [] },
                { name: 'note', label: t('tasks.note') },
              ]}
              initial={{ kind: 'OTHER', condition: 'OK' }}
              addLabel={t('assets.add')}
              empty={t('assets.noAssets')}
              title={(a) => a.name}
              badge={(a) => (a.condition === 'OK' ? null : label('enum.condition', a.condition))}
              subtitle={(a) => [label('enum.assetKind', a.kind), a.place, a.nextInspection && `${t('assets.next')}: ${a.nextInspection}`].filter(Boolean).join(' · ')}
              extra={(a) => (
                <>
                  <FaultForm orgId={id} target={{ assetId: a.id }} title={t('assets.report')} />
                  <Expander title={t('assets.details')}>{() => <Detail id={a.id} manage={manage} />}</Expander>
                </>
              )}
            />
          )}
        </Load>
      )}
    </Page>
  );
}

function Detail({ id, manage }: { id: string; manage: boolean }) {
  const detail = useApi<{
    history: { id: string; kind: string; date: string; description: string; vendor: string | null; costGrosze: number | null }[];
    documents: { id: string; title: string }[];
    totalGrosze: number;
  }>(`/v1/assets/${id}`);
  return (
    <Load query={detail}>
      {(d) => (
        <Card title={t('assets.history')}>
          <Info name={t('assets.total')} value={money(d.totalGrosze)} />
          {d.history.map((h) => (
            <Item key={h.id} title={`${h.date} · ${label('enum.maintenance', h.kind)}`} subtitle={[h.description, h.vendor, h.costGrosze === null ? null : money(h.costGrosze)].filter(Boolean).join(' · ')} />
          ))}
          <Text variant="label">{t('assets.documents')}</Text>
          {d.documents.map((doc) => (
            <ActionButton key={doc.id} title={doc.title} run={() => openFile(() => api('GET', `/v1/documents/${doc.id}/url`))} />
          ))}
          {manage ? (
            <>
              <ActionButton title={t('assets.addDocument')} run={() => upload(`/v1/assets/${id}/documents`, 'file')} />
              <Expander title={t('assets.addEntry')}>
                {(close) => (
                  <Form
                    raw
                    schema={maintenanceSchema}
                    initial={{ kind: 'SERVICE', date: today() }}
                    fields={[
                      { name: 'kind', label: t('assets.kind'), type: 'select', options: options('enum.maintenance', maintenanceKinds) },
                      { name: 'date', label: t('tasks.date') },
                      { name: 'description', label: t('assets.description'), type: 'multiline' },
                      { name: 'vendor', label: t('assets.vendor') },
                      { name: 'cost', label: t('assets.cost'), type: 'number' },
                    ]}
                    submitLabel={t('assets.addEntry')}
                    submit={(v) => api('POST', `/v1/assets/${id}/maintenance`, v)}
                    onDone={close}
                  />
                )}
              </Expander>
            </>
          ) : null}
        </Card>
      )}
    </Load>
  );
}
