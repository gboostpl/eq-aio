import { rescheduleSchema, type BookingInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { ActionButton, Expander, Form, Info, Item, label, Load, Page, Row } from '../../../components/kit';
import { dateTime, localDay, money, time } from '../../../components/money';
import { Card, Text } from '../../../components/ui';
import { api, useApi, useMe } from '../../../lib/api';

export default function Booking() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const booking = useApi<BookingInfo>(`/v1/bookings/${id}`);
  const me = useMe();
  const post = (action: string, body?: object) => () => api('POST', `/v1/bookings/${id}/${action}`, body);
  return (
    <Load query={booking}>
      {(b) => {
        const active = b.status === 'PENDING' || b.status === 'CONFIRMED';
        const started = new Date(b.startsAt) < new Date();
        return (
          <Page title={b.title} back>
            <Card title={b.holdExpiresAt ? t('booking.offered') : label('enum.booking', b.status)}>
              <Info name={t('tasks.date')} value={`${dateTime(b.startsAt)} – ${time(b.endsAt)}`} />
              <Info name={t('booking.what')} value={b.resources.map((r) => r.name).join(', ')} />
              <Info name={t('messages.horse')} value={b.horses.map((h) => h.name).join(', ')} />
              <Info name={t('contracts.price')} value={money(b.priceGrosze)} />
              <Info name={t('booking.author')} value={b.createdByName} />
              <Info name={t('tasks.note')} value={b.note} />
              {b.exclusive ? <Text variant="label">{t('booking.exclusive')}</Text> : null}
              {b.canManage && b.status === 'PENDING' && !b.holdExpiresAt ? (
                <Row>
                  <ActionButton title={t('common.accept')} variant="primary" run={post('decide', { accept: true })} />
                  <ActionButton title={t('common.reject')} confirm run={post('decide', { accept: false })} />
                </Row>
              ) : null}
              {b.canJoin ? <ActionButton title={t('booking.join')} variant="primary" run={post('join')} /> : null}
              {b.joined && !b.canCancel && active ? <ActionButton title={t('booking.leave')} confirm run={post('leave')} /> : null}
              {b.canCancel ? (
                <>
                  <Expander title={t('booking.reschedule')}>
                    {(close) => (
                      <Form
                        schema={rescheduleSchema}
                        initial={{ start: `${localDay(b.startsAt)} ${time(b.startsAt)}`, minutes: (Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 60_000 }}
                        fields={[
                          { name: 'start', label: t('absences.from') },
                          { name: 'minutes', label: t('booking.minutes'), type: 'number' },
                        ]}
                        submitLabel={t('profile.save')}
                        submit={(v) => api('POST', `/v1/bookings/${id}/reschedule`, v)}
                        onDone={close}
                      />
                    )}
                  </Expander>
                  <ActionButton title={t('booking.cancel')} confirm run={post('cancel', {})} />
                  {b.seriesId ? <ActionButton title={t('booking.cancelSeries')} confirm run={post('cancel', { series: true })} /> : null}
                </>
              ) : null}
              {b.canManage && b.status === 'CONFIRMED' && started ? (
                <Row>
                  <ActionButton title={t('booking.complete')} run={post('complete', { status: 'COMPLETED' })} />
                  <ActionButton title={t('booking.noShow')} confirm run={post('complete', { status: 'NO_SHOW' })} />
                </Row>
              ) : null}
            </Card>
            <Card title={t('booking.participants')}>
              {b.participants.map((p) => (
                <Item key={p.userId} title={p.name} badge={label('enum.attendance', p.attendance)}>
                  {active && (b.canManage || p.userId === me.data?.user.id) ? (
                    <Row>
                      <ActionButton title={t('booking.present')} run={post('attendance', { userId: p.userId, attendance: 'PRESENT' })} />
                      <ActionButton title={t('booking.absent')} run={post('attendance', { userId: p.userId, attendance: 'ABSENT' })} />
                    </Row>
                  ) : null}
                </Item>
              ))}
            </Card>
            {b.logs.length ? (
              <Card title={t('org.tab.history')}>
                {b.logs.map((l, i) => (
                  <Text key={i} muted>{`${dateTime(l.at)} · ${l.byName} · ${label('enum.bookingLog', l.action)}${l.detail ? ` (${l.action === 'CREATED' ? label('enum.booking', l.detail) : l.detail})` : ''}`}</Text>
                ))}
              </Card>
            ) : null}
          </Page>
        );
      }}
    </Load>
  );
}
