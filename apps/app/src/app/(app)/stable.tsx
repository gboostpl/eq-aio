import { boxSchema, catalogSchema, waitlistSchema, type BoxInfo, type CatalogItem, type OrgDetail, type WaitlistItem } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Chips, Empty, Expander, Form, Item, label, Load, options, Page, type FieldSpec } from '../../components/kit';
import { money } from '../../components/money';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Stable() {
  const { membership } = useAppContext();
  const [tab, setTab] = useState('boxes');
  if (!membership) return <Redirect href="/" />;
  const id = membership.organizationId;
  const manage = membership.permissions.includes('stable.manage');
  const tabs = ['boxes', ...(manage ? ['waitlist', 'services', 'packages'] : [])];
  return (
    <Page title={t('nav.stable')}>
      <Chips items={options('stable.tab', tabs)} value={tab} onChange={setTab} />
      {tab === 'boxes' ? <Boxes id={id} manage={manage} /> : null}
      {tab === 'waitlist' ? <Waitlist id={id} /> : null}
      {tab === 'services' ? <Catalog key="s" id={id} segment="services" /> : null}
      {tab === 'packages' ? <Catalog key="p" id={id} segment="packages" /> : null}
    </Page>
  );
}

function Boxes({ id, manage }: { id: string; manage: boolean }) {
  const boxes = useApi<BoxInfo[]>(`/v1/orgs/${id}/boxes`);
  const org = useApi<OrgDetail>(`/v1/orgs/${id}`);
  const locations = org.data?.locations ?? [];
  const fields: FieldSpec[] = [
    { name: 'name', label: t('boxes.name') },
    { name: 'locationId', label: t('org.locations'), type: 'select', options: locations.map((l) => ({ value: l.id, label: l.name })) },
    { name: 'building', label: t('boxes.building') },
    { name: 'zone', label: t('boxes.zone') },
    { name: 'capacity', label: t('boxes.capacity'), type: 'number' },
    { name: 'blocked', label: t('boxes.blocked'), type: 'switch' },
    { name: 'note', label: t('tasks.note') },
  ];
  return (
    <>
      {manage ? (
        <Expander title={t('boxes.add')}>
          {(close) => (
            <Card>
              <Form
                schema={boxSchema}
                initial={{ capacity: 1, locationId: locations[0]?.id }}
                fields={fields}
                submitLabel={t('boxes.add')}
                submit={(v) => api('POST', `/v1/orgs/${id}/boxes`, v)}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Card list>
        <Load query={boxes}>
          {(list) =>
            list.length ? (
              list.map((b) => (
                <Item
                  key={b.id}
                  title={b.name}
                  subtitle={[b.building, b.zone, b.locationName, b.occupants.map((o) => o.horseName).join(', ')].filter(Boolean).join(' · ')}
                  badge={b.blocked ? t('boxes.blocked') : b.occupants.length >= b.capacity ? t('boxes.full') : t('boxes.free', { count: b.capacity - b.occupants.length })}
                >
                  {manage ? (
                    <Expander title={t('org.editLocation')}>
                      {(close) => (
                        <Form
                          schema={boxSchema}
                          initial={b}
                          fields={fields}
                          submitLabel={t('profile.save')}
                          submit={(v) => api('PUT', `/v1/orgs/${id}/boxes/${b.id}`, v)}
                          onDone={close}
                        />
                      )}
                    </Expander>
                  ) : null}
                </Item>
              ))
            ) : (
              <Empty text={t('boxes.empty')} />
            )
          }
        </Load>
        <Text variant="caption" muted>{t('boxes.assignHint')}</Text>
      </Card>
    </>
  );
}

function Waitlist({ id }: { id: string }) {
  const list = useApi<WaitlistItem[]>(`/v1/orgs/${id}/waitlist`);
  const fields: FieldSpec[] = [
    { name: 'horseName', label: t('horse.name') },
    { name: 'contactName', label: t('waitlist.person') },
    { name: 'contact', label: t('waitlist.contact') },
    { name: 'preferredDate', label: t('waitlist.date'), placeholder: t('common.dateFormat') },
    { name: 'priority', label: t('waitlist.priority'), type: 'number' },
    { name: 'note', label: t('tasks.note'), type: 'multiline' },
    { name: 'status', label: t('tasks.result'), type: 'select', options: options('enum.waitlist', ['WAITING', 'OFFERED', 'ACCEPTED', 'CANCELLED']) },
  ];
  return (
    <>
      <Expander title={t('waitlist.add')}>
        {(close) => (
          <Card>
            <Form schema={waitlistSchema} initial={{ priority: 3, status: 'WAITING' }} fields={fields} submitLabel={t('waitlist.add')} submit={(v) => api('POST', `/v1/orgs/${id}/waitlist`, v)} onDone={close} />
          </Card>
        )}
      </Expander>
      <Card list>
        <Load query={list}>
          {(rows) =>
            rows.length ? (
              rows.map((r) => (
                <Item key={r.id} title={r.horseName} subtitle={[r.contactName, r.contact, r.preferredDate, r.note].filter(Boolean).join(' · ')} badge={label('enum.waitlist', r.status)}>
                  <Expander title={t('org.editLocation')}>
                    {(close) => (
                      <Form schema={waitlistSchema} initial={r} fields={fields} submitLabel={t('profile.save')} submit={(v) => api('PUT', `/v1/orgs/${id}/waitlist/${r.id}`, v)} onDone={close} />
                    )}
                  </Expander>
                </Item>
              ))
            ) : (
              <Empty text={t('waitlist.empty')} />
            )
          }
        </Load>
      </Card>
    </>
  );
}

function Catalog({ id, segment }: { id: string; segment: 'services' | 'packages' }) {
  const items = useApi<CatalogItem[]>(`/v1/orgs/${id}/${segment}`);
  const fields: FieldSpec[] = [
    { name: 'name', label: t('org.name') },
    { name: 'description', label: t('records.body'), type: 'multiline' },
    { name: 'price', label: t('contracts.price'), type: 'number' },
    { name: 'active', label: t('catalog.active'), type: 'switch' },
  ];
  // Schemat zamienia złote na grosze; do API wysyłamy z powrotem złote.
  const input = (v: { price: number | null }) => ({ ...v, price: v.price === null ? null : String(v.price / 100) });
  return (
    <>
      <Expander title={t('catalog.add')}>
        {(close) => (
          <Card>
            <Form schema={catalogSchema} initial={{ active: true }} fields={fields} submitLabel={t('catalog.add')} submit={(v) => api('POST', `/v1/orgs/${id}/${segment}`, input(v))} onDone={close} />
          </Card>
        )}
      </Expander>
      <Card list>
        <Load query={items}>
          {(rows) =>
            rows.length ? (
              rows.map((r) => (
                <Item key={r.id} title={r.name} subtitle={r.description} badge={r.active ? money(r.priceGrosze) : t('catalog.inactive')}>
                  <Expander title={t('org.editLocation')}>
                    {(close) => (
                      <Form
                        schema={catalogSchema}
                        initial={{ ...r, price: r.priceGrosze === null ? '' : r.priceGrosze / 100 }}
                        fields={fields}
                        submitLabel={t('profile.save')}
                        submit={(v) => api('PUT', `/v1/orgs/${id}/${segment}/${r.id}`, input(v))}
                        onDone={close}
                      />
                    )}
                  </Expander>
                </Item>
              ))
            ) : (
              <Empty text={t('catalog.empty')} />
            )
          }
        </Load>
      </Card>
    </>
  );
}
