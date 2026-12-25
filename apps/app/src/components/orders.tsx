import { decideOrderSchema, orderSchema, type ServiceOption, type ServiceOrderInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { api, useApi } from '../lib/api';
import { ActionButton, Empty, Expander, Form, label, Load } from './kit';
import { Compose } from './compose';
import { money, today } from './money';
import { Card, Text } from './ui';

export function Order({ order, organizationId, decide }: { order: ServiceOrderInfo; organizationId?: string; decide?: boolean }) {
  return (
    <Card title={`${order.name} – ${order.horseName}`}>
      <Text variant="label">{label('enum.order', order.status)}</Text>
      <Text muted>
        {[order.organizationName, order.dates.join(', '), order.time, money(order.priceGrosze), order.requestedByName]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {order.note ? <Text>{order.note}</Text> : null}
      {order.reply ? <Text muted>{order.reply}</Text> : null}
      {order.done ? <Text muted>{t('services.progress', { done: order.done, all: order.dates.length })}</Text> : null}
      {decide && order.status === 'SUBMITTED' ? (
        <Form
          schema={decideOrderSchema.pick({ reply: true })}
          fields={[{ name: 'reply', label: t('services.reply') }]}
          submitLabel={t('common.accept')}
          submit={(v) => api('POST', `/v1/orders/${order.id}/decide`, { accept: true, reply: v.reply })}
        />
      ) : null}
      {decide && order.status === 'SUBMITTED' ? (
        <ActionButton title={t('common.reject')} confirm run={() => api('POST', `/v1/orders/${order.id}/decide`, { accept: false })} />
      ) : null}
      {order.status === 'SUBMITTED' || order.status === 'ACCEPTED' ? (
        <ActionButton title={t('services.cancel')} confirm run={() => api('POST', `/v1/orders/${order.id}/cancel`)} />
      ) : null}
      {organizationId ? (
        <Expander title={t('messages.thread')}>
          {() => <Compose organizationId={organizationId} kind="ORDER" extra={{ orderId: order.id }} />}
        </Expander>
      ) : null}
    </Card>
  );
}

export function HorseServices({ horseId }: { horseId: string }) {
  const optionsQuery = useApi<ServiceOption[]>(`/v1/horses/${horseId}/service-options`);
  const orders = useApi<ServiceOrderInfo[]>(`/v1/horses/${horseId}/orders`);
  return (
    <>
      <Load query={optionsQuery}>
        {(list) =>
          list.length ? (
            list.map((o) => (
              <Card key={o.organizationId} title={o.organizationName}>
                {o.services.length ? (
                  <Expander title={t('services.order')}>
                    {(close) => (
                      <Form
                        schema={orderSchema.omit({ organizationId: true })}
                        initial={{ dates: today(), time: '17:00' }}
                        fields={[
                          {
                            name: 'serviceTypeId',
                            label: t('services.service'),
                            type: 'select',
                            options: o.services.map((s) => ({ value: s.id, label: [s.name, money(s.priceGrosze)].filter(Boolean).join(' · ') })),
                          },
                          { name: 'dates', label: t('services.dates'), hint: t('services.datesHint') },
                          { name: 'time', label: t('services.time') },
                          { name: 'note', label: t('tasks.note'), type: 'multiline' },
                        ]}
                        submitLabel={t('services.order')}
                        submit={(v) => api('POST', `/v1/horses/${horseId}/orders`, { ...v, dates: v.dates.join(','), organizationId: o.organizationId })}
                        onDone={close}
                      />
                    )}
                  </Expander>
                ) : (
                  <Empty text={t('services.noCatalog')} />
                )}
              </Card>
            ))
          ) : (
            <Empty text={t('services.notBoarded')} />
          )
        }
      </Load>
      <Load query={orders}>
        {(list) => (
          <>
            {list.map((o) => (
              <Order key={o.id} order={o} />
            ))}
          </>
        )}
      </Load>
    </>
  );
}
