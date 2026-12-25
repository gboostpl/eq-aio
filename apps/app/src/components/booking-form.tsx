import { bookingSchema, bookingTypes, type CheckResult, type Contact, type HorseSummary, type ResourceInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { spacing } from '@eq/ui';
import { api, useAction, useApi } from '../lib/api';
import { useAppContext } from '../lib/context';
import { AppError } from '../lib/errors';
import { Chips, Load, label, options } from './kit';
import { money, today } from './money';
import { dateTime, localDay, time as timeOf } from './money';
import { Button, Card, Field, Notice, Text } from './ui';

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Wybór zasobów i terminu; konflikt pokazuje wolne terminy i zamienniki. */
export function BookingForm({ organizationId }: { organizationId: string }) {
  const { memberships } = useAppContext();
  const my = memberships.find((m) => m.organizationId === organizationId);
  const staff = my && my.role !== 'CLIENT';
  const resources = useApi<ResourceInfo[]>(`/v1/orgs/${organizationId}/resources`);
  const own = useApi<HorseSummary[]>('/v1/horses');
  const orgHorses = useApi<HorseSummary[]>(my?.permissions.includes('horses.view') ? `/v1/horses?organizationId=${organizationId}` : null);
  const contacts = useApi<Contact[]>(staff ? `/v1/orgs/${organizationId}/contacts` : null);
  const horses = [...(own.data ?? []), ...(orgHorses.data ?? [])].filter((h, i, all) => all.findIndex((x) => x.id === h.id) === i);

  const [resourceIds, setResources] = useState<string[]>([]);
  const [horseIds, setHorses] = useState<string[]>([]);
  const [participantIds, setParticipants] = useState<string[]>([]);
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('17:00');
  const [minutes, setMinutes] = useState('60');
  const [type, setType] = useState<string>('RIDE');
  const [title, setTitle] = useState('');
  const [repeatWeeks, setRepeat] = useState('1');
  const [exclusive, setExclusive] = useState(false);
  const [openForJoin, setOpen] = useState(false);
  const [requestKey, setKey] = useState(newKey);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [message, setMessage] = useState('');

  const body = () => {
    const parsed = bookingSchema.safeParse({
      resourceIds,
      horseIds,
      participantIds,
      start: `${date} ${start}`,
      minutes,
      type,
      title,
      exclusive,
      openForJoin,
      repeatWeeks,
      requestKey,
    });
    if (!parsed.success) {
      throw new AppError(label('validation', parsed.error.issues[0]!.message.replace('validation.', '')));
    }
    return parsed.data;
  };
  const verify = useAction<void>(async () => {
    setMessage('');
    setCheck(await api<CheckResult>('POST', `/v1/orgs/${organizationId}/bookings/check`, body()));
  });
  const book = useAction<void>(async () => {
    setMessage('');
    try {
      const result = await api<{ id: string }>('POST', `/v1/orgs/${organizationId}/bookings`, body());
      setKey(newKey());
      setCheck(null);
      router.push(`/bookings/${result.id}`);
    } catch (error) {
      setCheck(await api<CheckResult>('POST', `/v1/orgs/${organizationId}/bookings/check`, body()).catch(() => null));
      throw error;
    }
  });
  const wait = useAction<void>(async () => {
    await api('POST', `/v1/orgs/${organizationId}/booking-waitlist`, body());
    setCheck(null);
    setMessage(t('booking.waiting'));
  });
  const reset = () => {
    setCheck(null);
    setKey(newKey());
    book.reset();
    verify.reset();
    wait.reset();
  };
  const error = book.error ?? verify.error ?? wait.error;
  const flag = (text: string, value: boolean, set: (v: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Switch accessibilityLabel={text} value={value} onValueChange={(v) => { set(v); reset(); }} />
      <Text style={{ flex: 1 }}>{text}</Text>
    </View>
  );

  return (
    <Card title={t('booking.new')}>
      <Text variant="label">{t('booking.what')}</Text>
      <Load query={resources}>
        {(list) =>
          list.some((r) => r.canBook) ? (
            <Chips
              items={list.filter((r) => r.canBook && r.active).map((r) => ({ value: r.id, label: [r.name, money(r.priceGrosze)].filter(Boolean).join(' · ') }))}
              value={resourceIds}
              onChange={(id) => { setResources(toggle(resourceIds, id)); reset(); }}
            />
          ) : (
            <Text muted>{t('resources.none')}</Text>
          )
        }
      </Load>
      {horses.length ? (
        <>
          <Text variant="label">{t('messages.horse')}</Text>
          <Chips items={horses.map((h) => ({ value: h.id, label: h.name }))} value={horseIds} onChange={(id) => { setHorses(toggle(horseIds, id)); reset(); }} />
        </>
      ) : null}
      {staff && contacts.data?.length ? (
        <>
          <Text variant="label">{t('booking.participants')}</Text>
          <Chips items={contacts.data.map((c) => ({ value: c.userId, label: c.name }))} value={participantIds} onChange={(id) => { setParticipants(toggle(participantIds, id)); reset(); }} />
        </>
      ) : null}
      <Field label={t('tasks.date')} value={date} onChangeText={(v) => { setDate(v); reset(); }} placeholder={t('common.dateFormat')} />
      <Field label={t('services.time')} value={start} onChangeText={(v) => { setStart(v); reset(); }} />
      <Field label={t('booking.minutes')} value={minutes} onChangeText={(v) => { setMinutes(v); reset(); }} keyboardType="numeric" />
      <Chips items={options('enum.bookingType', bookingTypes)} value={type} onChange={(v) => { setType(v); reset(); }} />
      <Field label={t('records.title')} value={title} onChangeText={(v) => { setTitle(v); reset(); }} />
      <Field label={t('booking.repeat')} value={repeatWeeks} onChangeText={(v) => { setRepeat(v); reset(); }} keyboardType="numeric" />
      {staff ? flag(t('booking.exclusive'), exclusive, setExclusive) : null}
      {staff ? flag(t('booking.openForJoin'), openForJoin, setOpen) : null}

      {check ? (
        check.problems.length ? (
          <>
            <Notice tone="error">
              {check.problems.map((p) => [label('error', p.code), p.name].filter(Boolean).join(' – ')).join('\n')}
            </Notice>
            {check.nextSlots.length ? (
              <>
                <Text variant="label">{t('booking.nextSlots')}</Text>
                <Chips
                  items={check.nextSlots.map((s) => ({ value: s, label: dateTime(s) }))}
                  value={null}
                  onChange={(s) => {
                    setDate(localDay(s));
                    setStart(timeOf(s));
                    reset();
                  }}
                />
              </>
            ) : null}
            {check.alternatives.length ? (
              <>
                <Text variant="label">{t('booking.alternatives')}</Text>
                <Chips
                  items={check.alternatives.map((a) => ({ value: a.id, label: a.name }))}
                  value={null}
                  onChange={(id) => {
                    const kind = resources.data?.find((r) => r.id === id)?.kind;
                    setResources([...resourceIds.filter((r) => resources.data?.find((x) => x.id === r)?.kind !== kind), id]);
                    reset();
                  }}
                />
              </>
            ) : null}
            <Button title={t('booking.joinWaitlist')} variant="secondary" busy={wait.isPending} onPress={() => wait.mutate()} />
          </>
        ) : (
          <Notice tone="success">
            {[t('booking.available'), money(check.priceGrosze), check.needsApproval ? t('booking.needsApproval') : null, ...check.warnings]
              .filter(Boolean)
              .join('\n')}
          </Notice>
        )
      ) : null}
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      {message ? <Notice tone="success">{message}</Notice> : null}
      <Button title={t('booking.check')} variant="secondary" busy={verify.isPending} onPress={() => verify.mutate()} />
      <Button title={t('booking.book')} busy={book.isPending} onPress={() => book.mutate()} />
    </Card>
  );
}
