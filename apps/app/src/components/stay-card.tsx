import {
  absenceSchema,
  contractSchema,
  stayInfoSchema,
  type BoxInfo,
  type StayDetail,
} from '@eq/contracts';
import { locale, t } from '@eq/i18n';
import { api, useApi } from '../lib/api';
import { CarePlans } from './care-plan';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, Load } from './kit';
import { dateTime, money, today } from './money';
import { Card, Text } from './ui';
import { useAppContext } from '../lib/context';

export function StayCard({ stayId, isOwner }: { stayId: string; isOwner: boolean }) {
  const stay = useApi<StayDetail>(`/v1/stays/${stayId}`);
  return <Load query={stay}>{(data) => <Body stay={data} isOwner={isOwner} />}</Load>;
}

function Body({ stay, isOwner }: { stay: StayDetail; isOwner: boolean }) {
  const { memberships } = useAppContext();
  const permissions = memberships.find((m) => m.organizationId === stay.organizationId)?.permissions ?? [];
  const boxes = useApi<BoxInfo[]>(stay.canManage ? `/v1/orgs/${stay.organizationId}/boxes` : null);
  const absent = isOwner || stay.canManage;

  return (
    <>
      <Card title={stay.organizationName}>
        <Info name={t('boxes.box')} value={stay.box?.name ?? t('boxes.none')} />
        <Info name={t('stays.since')} value={stay.startedAt ? new Date(stay.startedAt).toLocaleDateString(locale) : null} />
        <Info name={t('stays.emergency')} value={stay.emergencyInfo} />
        <Info name={t('stays.vet')} value={stay.vetContact} />
        <Info name={t('stays.farrier')} value={stay.farrierContact} />
        <Info name={t('stays.equipment')} value={stay.equipment} />
        {stay.ownerContacts.map((c) => (
          <Info key={c.name} name={c.name} value={[c.phone, c.emergencyName, c.emergencyPhone].filter(Boolean).join(' · ')} />
        ))}
        {stay.canManage ? (
          <>
            <Expander title={t('boxes.assign')}>
              {() => (
                <>
                  <Chips
                    items={(boxes.data ?? [])
                      .filter((b) => !b.blocked && (b.occupants.length < b.capacity || b.id === stay.box?.id))
                      .map((b) => ({ value: b.id, label: b.name }))}
                    value={stay.box?.id ?? null}
                    onChange={(id) => void api('POST', `/v1/stays/${stay.id}/box`, { boxId: id })}
                  />
                  <ActionButton title={t('boxes.release')} run={() => api('POST', `/v1/stays/${stay.id}/box`, { boxId: null })} />
                </>
              )}
            </Expander>
            <Expander title={t('stays.editInfo')}>
              {(close) => (
                <Form
                  schema={stayInfoSchema}
                  initial={stay}
                  fields={[
                    { name: 'emergencyInfo', label: t('stays.emergency'), type: 'multiline' },
                    { name: 'vetContact', label: t('stays.vet') },
                    { name: 'farrierContact', label: t('stays.farrier') },
                    { name: 'equipment', label: t('stays.equipment'), type: 'multiline' },
                  ]}
                  submitLabel={t('profile.save')}
                  submit={(v) => api('PUT', `/v1/stays/${stay.id}/info`, v)}
                  onDone={close}
                />
              )}
            </Expander>
          </>
        ) : null}
      </Card>

      <CarePlans
        stayId={stay.id}
        organizationId={stay.organizationId}
        edit={stay.status === 'ACTIVE' && permissions.includes('tasks.manage')}
      />

      <Card title={t('absences.title')}>
        {stay.absences.map((a) => (
          <Item
            key={a.id}
            title={a.reason}
            subtitle={`${dateTime(a.startsAt)} – ${a.returnedAt ? dateTime(a.returnedAt) : a.expectedReturn ? `${t('absences.planned')} ${dateTime(a.expectedReturn)}` : '…'}`}
          >
            {!a.returnedAt && absent ? (
              <ActionButton title={t('absences.returned')} run={() => api('POST', `/v1/absences/${a.id}/return`)} />
            ) : null}
          </Item>
        ))}
        {absent ? (
          <Expander title={t('absences.add')}>
            {(close) => (
              <Form
                schema={absenceSchema}
                fields={[
                  { name: 'reason', label: t('absences.reason') },
                  { name: 'startsAt', label: t('absences.from'), placeholder: t('common.dateTimeFormat') },
                  { name: 'expectedReturn', label: t('absences.to'), placeholder: t('common.dateTimeFormat') },
                ]}
                submitLabel={t('profile.save')}
                submit={(v) => api('POST', `/v1/stays/${stay.id}/absences`, v)}
                onDone={close}
              />
            )}
          </Expander>
        ) : null}
      </Card>

      {stay.contracts.length || stay.canManage ? (
        <Card title={t('contracts.title')}>
          {stay.contracts.length ? (
            stay.contracts.map((c) => (
              <Item key={c.id} title={`${c.packageName} (v${c.version})`} subtitle={[c.validFrom, money(c.priceGrosze)].filter(Boolean).join(' · ')}>
                {c.terms ? <Text>{c.terms}</Text> : null}
              </Item>
            ))
          ) : (
            <Empty text={t('contracts.none')} />
          )}
          {stay.canManage ? (
            <Expander title={t('contracts.add')}>
              {(close) => (
                <Form
                  schema={contractSchema}
                  initial={{ validFrom: today() }}
                  fields={[
                    { name: 'packageName', label: t('contracts.package') },
                    { name: 'price', label: t('contracts.price'), type: 'number' },
                    { name: 'validFrom', label: t('contracts.validFrom') },
                    { name: 'terms', label: t('contracts.terms'), type: 'multiline' },
                  ]}
                  submitLabel={t('profile.save')}
                  submit={(v) => api('POST', `/v1/stays/${stay.id}/contracts`, { ...v, price: v.price === null ? null : String(v.price / 100) })}
                  onDone={close}
                />
              )}
            </Expander>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
