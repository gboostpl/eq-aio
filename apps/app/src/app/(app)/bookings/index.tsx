import type { BookingInfo, WaitlistBooking } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { BookingForm } from '../../../components/booking-form';
import { ActionButton, Chips, Empty, Expander, Item, label, Load, Page } from '../../../components/kit';
import { dateTime, time } from '../../../components/money';
import { Card, Text, TextLink } from '../../../components/ui';
import { api, useApi } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';

export default function Bookings() {
  const { membership, memberships } = useAppContext();
  const [chosen, setChosen] = useState('');
  const { new: create } = useLocalSearchParams<{ new?: string }>();
  const org = membership ?? memberships.find((m) => m.organizationId === chosen) ?? memberships[0];
  const bookings = useApi<BookingInfo[]>(membership ? `/v1/bookings?organizationId=${membership.organizationId}` : '/v1/bookings');
  const waitlist = useApi<WaitlistBooking[]>(org ? `/v1/orgs/${org.organizationId}/booking-waitlist` : null);

  return (
    <Page title={t('nav.bookings')}>
      {org ? (
        <>
          {!membership && memberships.length > 1 ? (
            <Chips items={memberships.map((m) => ({ value: m.organizationId, label: m.organizationName }))} value={org.organizationId} onChange={setChosen} />
          ) : null}
          <Expander title={t('quick.booking')} icon="add" variant="primary" initiallyOpen={create === '1'}>
            {() => <BookingForm key={org.organizationId} organizationId={org.organizationId} />}
          </Expander>
        </>
      ) : (
        <Text muted>{t('booking.needOrg')}</Text>
      )}
      <Card>
        <Load query={bookings}>
          {(list) =>
            list.length ? (
              list.map((b) => (
                <Item
                  key={b.id}
                  title={`${dateTime(b.startsAt)}–${time(b.endsAt)}  ${b.title}`}
                  subtitle={[...b.resources.map((r) => r.name), ...b.horses.map((h) => h.name), b.createdByName].join(' · ')}
                  badge={b.holdExpiresAt ? t('booking.offered') : label('enum.booking', b.status)}
                  href={`/bookings/${b.id}`}
                />
              ))
            ) : (
              <Empty text={t('booking.empty')} />
            )
          }
        </Load>
        <TextLink href="/calendar">{t('nav.calendar')}</TextLink>
      </Card>
      {waitlist.data?.length ? (
        <Card title={t('booking.waitlist')}>
          {waitlist.data.map((w) => (
            <Item key={w.id} title={`${dateTime(w.startsAt)}  ${w.resources.join(', ')}`} subtitle={w.userName} badge={label('enum.waitlistBooking', w.status)}>
              {w.mine && w.status === 'OFFERED' ? (
                <ActionButton title={t('booking.confirmOffer')} variant="primary" run={() => api('POST', `/v1/booking-waitlist/${w.id}/accept`)} />
              ) : null}
              <ActionButton title={t('booking.leaveWaitlist')} confirm run={() => api('DELETE', `/v1/booking-waitlist/${w.id}`)} />
            </Item>
          ))}
        </Card>
      ) : null}
    </Page>
  );
}
