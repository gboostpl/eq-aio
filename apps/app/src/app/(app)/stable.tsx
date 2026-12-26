import { boxSchema, catalogSchema, waitlistSchema, type BoxInfo, type CatalogItem, type OrgDetail, type WaitlistItem } from '@eq/contracts';
import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Chips, Empty, Expander, Form, Item, label, Load, options, Page, type FieldSpec } from '../../components/kit';
import { money } from '../../components/money';
import { Badge, Card, Progress, Sheet, Text, type PressState } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { useTheme } from '../../lib/theme';

export default function Stable() {
  const { membership } = useAppContext();
  const [tab, setTab] = useState('boxes');
  if (!membership) return <Redirect href="/" />;
  const id = membership.organizationId;
  const manage = membership.permissions.includes('stable.manage');
  const tabs = ['boxes', ...(manage ? ['waitlist', 'services', 'packages'] : [])];
  return (
    <Page title={t('nav.stable')} width="wide">
      <Chips tabs items={options('stable.tab', tabs)} value={tab} onChange={setTab} />
      {tab === 'boxes' ? <Boxes id={id} manage={manage} /> : null}
      {tab === 'waitlist' ? <Waitlist id={id} /> : null}
      {tab === 'services' ? <Catalog key="s" id={id} segment="services" /> : null}
      {tab === 'packages' ? <Catalog key="p" id={id} segment="packages" /> : null}
    </Page>
  );
}

function Boxes({ id, manage }: { id: string; manage: boolean }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState<string | null>(null);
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
  const list = boxes.data ?? [];
  const current = list.find((x) => x.id === open);
  const places = list.reduce((sum, x) => sum + (x.blocked ? 0 : x.capacity), 0);
  const taken = list.reduce((sum, x) => sum + x.occupants.length, 0);
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.lg }}>
        <View style={{ flexGrow: 1, minWidth: 180, gap: 4 }}>
          <Text variant="label">{t('boxes.occupancy', { taken, all: places })}</Text>
          <Progress value={taken} max={places} />
        </View>
        {manage ? (
          <Expander title={t('boxes.add')} icon="add" variant="primary">
            {(close) => <Form schema={boxSchema} initial={{ capacity: 1, locationId: locations[0]?.id }} fields={fields} submitLabel={t('boxes.add')} submit={(v) => api('POST', `/v1/orgs/${id}/boxes`, v)} onDone={close} />}
          </Expander>
        ) : null}
      </View>
      <Load query={boxes}>
        {() =>
          list.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {list.map((x) => {
                const free = !x.blocked && x.occupants.length < x.capacity;
                return (
                  <Pressable
                    key={x.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('boxes.box')} ${x.name}`}
                    disabled={!manage}
                    onPress={() => setOpen(x.id)}
                    style={({ hovered }: PressState) => ({ flexBasis: 160, flexGrow: 1, maxWidth: 240, minHeight: 92, padding: spacing.md, gap: 4, borderWidth: 1, borderRadius: radius.md, borderStyle: free ? 'dashed' : 'solid', borderColor: hovered ? colors.primary : colors.border, backgroundColor: x.occupants.length ? colors.surface : colors.subtle })}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
                      <Text variant="strong">{x.name}</Text>
                      <Badge tone={x.blocked ? 'danger' : free ? 'success' : 'neutral'}>{x.blocked ? t('boxes.blocked') : free ? t('boxes.free', { count: x.capacity - x.occupants.length }) : t('boxes.full')}</Badge>
                    </View>
                    <Text numberOfLines={2}>{x.occupants.map((o) => o.horseName).join(', ') || '—'}</Text>
                    <Text variant="caption" muted numberOfLines={1}>{[x.building, x.zone, locations.length > 1 ? x.locationName : null].filter(Boolean).join(' · ')}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Empty text={t('boxes.empty')} />
          )
        }
      </Load>
      <Sheet open={Boolean(current)} title={current ? `${t('boxes.box')} ${current.name}` : ''} onClose={() => setOpen(null)}>
        {current ? <Form key={current.id} schema={boxSchema} initial={current} fields={fields} submitLabel={t('profile.save')} submit={(v) => api('PUT', `/v1/orgs/${id}/boxes/${current.id}`, v)} onDone={() => setOpen(null)} /> : null}
      </Sheet>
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
        {(close) => <Form schema={waitlistSchema} initial={{ priority: 3, status: 'WAITING' }} fields={fields} submitLabel={t('waitlist.add')} submit={(v) => api('POST', `/v1/orgs/${id}/waitlist`, v)} onDone={close} />}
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
