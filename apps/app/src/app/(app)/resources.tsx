import { blockSchema, bookingRoles, resourceKinds, resourceSchema, weekdays, type BlockInfo, type BookingInfo, type Member, type OrgDetail, type ResourceInfo, type Utilization } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { ActionButton, Empty, Expander, Form, Item, label, Load, options, Page, type FieldSpec, Detail } from '../../components/kit';
import { dateTime, money, today } from '../../components/money';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Resources() {
  const { membership } = useAppContext();
  if (!membership) return <Redirect href="/" />;
  return <OrgResources key={membership.organizationId} id={membership.organizationId} manage={membership.permissions.includes('bookings.manage')} />;
}

function OrgResources({ id, manage }: { id: string; manage: boolean }) {
  const resources = useApi<ResourceInfo[]>(`/v1/orgs/${id}/resources`);
  const blocks = useApi<BlockInfo[]>(`/v1/orgs/${id}/blocks`);
  const usage = useApi<Utilization[]>(manage ? `/v1/orgs/${id}/utilization` : null);
  const bookings = useApi<BookingInfo[]>(manage ? `/v1/bookings?organizationId=${id}` : null);
  const org = useApi<OrgDetail>(manage ? `/v1/orgs/${id}` : null);
  const members = useApi<Member[]>(manage ? `/v1/orgs/${id}/members` : null);
  const pending = bookings.data?.filter((b) => b.status === 'PENDING' && !b.holdExpiresAt) ?? [];

  const fields: FieldSpec[] = [
    { name: 'name', label: t('org.name') },
    { name: 'kind', label: t('org.type'), type: 'select', options: options('enum.resource', resourceKinds) },
    { name: 'locationId', label: t('org.locations'), type: 'select', options: org.data?.locations.map((l) => ({ value: l.id, label: l.name })) ?? [] },
    { name: 'userId', label: t('resources.person'), type: 'select', options: members.data?.filter((m) => m.status === 'ACTIVE').map((m) => ({ value: m.userId, label: m.name })) ?? [] },
    { name: 'capacity', label: t('boxes.capacity'), type: 'number' },
    { name: 'shareable', label: t('resources.shareable'), type: 'switch' },
    { name: 'requiresApproval', label: t('resources.approval'), type: 'switch' },
    { name: 'price', label: t('resources.price'), type: 'number' },
    { name: 'minMinutes', label: t('resources.min'), type: 'number' },
    { name: 'maxMinutes', label: t('resources.max'), type: 'number' },
    { name: 'bufferMinutes', label: t('resources.buffer'), type: 'number' },
    { name: 'allowedRoles', label: t('resources.roles'), type: 'multi', options: options('enum.role', bookingRoles), hint: t('resources.rolesHint') },
    { name: 'openDays', label: t('care.days'), type: 'multi', options: options('enum.weekday', weekdays), hint: t('care.daysHint') },
    { name: 'openFrom', label: t('resources.openFrom') },
    { name: 'openTo', label: t('resources.openTo') },
    { name: 'active', label: t('catalog.active'), type: 'switch' },
  ];
  const input = (v: { price: number | null; openDays: (string | number)[] }) => ({
    ...v,
    price: v.price === null ? null : String(v.price / 100),
    openDays: v.openDays.map(String),
  });
  const defaults = { capacity: 1, minMinutes: 30, maxMinutes: 120, bufferMinutes: 0, openFrom: '06:00', openTo: '22:00', active: true };

  return (
    <Page
      title={t('nav.resources')}
      actions={
        manage ? (
          <Expander title={t('resources.add')} icon="add" variant="primary">
            {(close) => <Form schema={resourceSchema} initial={{ ...defaults, kind: 'ARENA' }} fields={fields} submitLabel={t('resources.add')} submit={(v) => api('POST', `/v1/orgs/${id}/resources`, input(v))} onDone={close} />}
          </Expander>
        ) : null
      }
    >
      {pending.length ? (
        <Card title={t('booking.pending')} list>
          {pending.map((b) => (
            <Item key={b.id} title={`${dateTime(b.startsAt)}  ${b.title}`} subtitle={`${b.createdByName} · ${b.resources.map((r) => r.name).join(', ')}`} href={`/bookings/${b.id}`} />
          ))}
        </Card>
      ) : null}
      <Card list>
        <Load query={resources}>
          {(list) =>
            list.length ? (
              list.map((r) => (
                <Detail
                  key={r.id}
                  icon="cube-outline"
                  title={r.name}
                  subtitle={[label('enum.resource', r.kind), `${r.openFrom}–${r.openTo}`, money(r.priceGrosze), usage.data?.find((u) => u.resourceId === r.id) && t('resources.usage', usage.data.find((u) => u.resourceId === r.id)!)].filter(Boolean).join(' · ')}
                  badge={r.active ? null : t('catalog.inactive')}
                >
                  {manage ? (
                    <Expander title={t('org.editLocation')}>
                      {(close) => (
                        <Form
                          schema={resourceSchema}
                          initial={{ ...r, price: r.priceGrosze === null ? '' : r.priceGrosze / 100, openDays: r.openDays.map(String) }}
                          fields={fields}
                          submitLabel={t('profile.save')}
                          submit={(v) => api('PUT', `/v1/orgs/${id}/resources/${r.id}`, input(v))}
                          onDone={close}
                        />
                      )}
                    </Expander>
                  ) : null}
                  {r.canBlock ? (
                    <Expander title={t('resources.block')}>
                      {(close) => (
                        <Form
                          schema={blockSchema}
                          initial={{ start: `${today()} 12:00`, end: `${today()} 13:00` }}
                          fields={[
                            { name: 'start', label: t('absences.from') },
                            { name: 'end', label: t('booking.end') },
                            { name: 'reason', label: t('resources.reason'), hint: t('resources.reasonHint') },
                          ]}
                          submitLabel={t('resources.block')}
                          submit={(v) => api('POST', '/v1/blocks', { ...v, resourceId: r.id })}
                          onDone={close}
                        />
                      )}
                    </Expander>
                  ) : null}
                </Detail>
              ))
            ) : (
              <Empty text={t('resources.none')} />
            )
          }
        </Load>
        {manage ? <Text variant="caption" muted>{t('resources.usageHint')}</Text> : null}
      </Card>
      {blocks.data?.length ? (
        <Card title={t('resources.blocks')} list>
          {blocks.data.map((b) => (
            <Item key={b.id} title={b.resourceName ?? b.horseName ?? ''} subtitle={[`${dateTime(b.startsAt)} – ${dateTime(b.endsAt)}`, b.reason].filter(Boolean).join(' · ')} right={<ActionButton compact title={t('common.remove')} confirm run={() => api('DELETE', `/v1/blocks/${b.id}`)} />} />
          ))}
        </Card>
      ) : null}
    </Page>
  );
}
