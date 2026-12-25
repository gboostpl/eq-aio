import { calendarEventSchema, type CalendarItem, type HorseSummary, type ResourceInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { breakpoints, spacing } from '@eq/ui';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { ActionButton, Chips, Empty, Expander, Form, Item, label, Load, options, Page, Row } from '../../components/kit';
import { dayLabel, localDay, shiftDate, time, today } from '../../components/money';
import { Schedule } from '../../components/schedule';
import { Button, Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { fileUrl, openFile } from '../../lib/files';
import { useTheme } from '../../lib/theme';

type View_ = 'day' | 'week' | 'month' | 'list';

function range(view: View_, date: string): [string, string] {
  if (view === 'day') return [date, date];
  if (view === 'week') {
    const day = new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
    const monday = shiftDate(date, 1 - day);
    return [monday, shiftDate(monday, 6)];
  }
  if (view === 'month') {
    const first = `${date.slice(0, 7)}-01`;
    const next = `${shiftDate(first, 32).slice(0, 7)}-01`;
    return [first, shiftDate(next, -1)];
  }
  return [date, shiftDate(date, 45)];
}

const step = { day: 1, week: 7, month: 31, list: 30 };

export default function Calendar() {
  const { colors } = useTheme();
  const { membership } = useAppContext();
  const wide = useWindowDimensions().width >= breakpoints.desktop;
  const [view, setView] = useState<View_>('week');
  const [date, setDate] = useState(today);
  const [source, setSource] = useState('');
  const [horseId, setHorse] = useState('');
  const [resourceId, setResource] = useState('');
  const [mine, setMine] = useState(false);
  const [from, to] = range(view, date);
  const org = membership?.organizationId;
  const query = new URLSearchParams({
    from,
    to,
    ...(org && { organizationId: org }),
    ...(source && { type: source }),
    ...(horseId && { horseId }),
    ...(resourceId && { resourceId }),
  });
  const calendar = useApi<CalendarItem[]>(`/v1/calendar?${query}`);
  const horses = useApi<HorseSummary[]>(org ? `/v1/horses?organizationId=${org}` : '/v1/horses');
  const resources = useApi<ResourceInfo[]>(org ? `/v1/orgs/${org}/resources` : null);

  const days: string[] = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) days.push(d);

  const line = (i: CalendarItem) => (
    <Item
      key={`${i.source}${i.id}`}
      title={`${time(i.start)}–${time(i.end)}  ${i.title}`}
      subtitle={[...i.horses, ...i.resources, i.organizationName].filter(Boolean).join(' · ') || null}
      badge={label('enum.source', i.source)}
      onPress={i.href ? () => router.push(i.href as Href) : undefined}
    >
      {i.source === 'EVENT' && i.mine ? (
        <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/calendar/events/${i.id}`)} />
      ) : null}
    </Item>
  );

  return (
    <Page title={t('nav.calendar')}>
      <Chips items={options('calendar.view', ['day', 'week', 'month', 'list'])} value={view} onChange={(v) => setView(v as View_)} />
      <Row>
        <Button title="‹" variant="secondary" onPress={() => setDate(shiftDate(view === 'month' ? from : date, view === 'month' ? -1 : -step[view]))} />
        <Button title={t('common.today')} variant="secondary" onPress={() => setDate(today())} />
        <Button title="›" variant="secondary" onPress={() => setDate(view === 'month' ? shiftDate(to, 1) : shiftDate(date, step[view]))} />
        <Text variant="label" style={{ alignSelf: 'center' }}>{from === to ? dayLabel(from) : `${from} – ${to}`}</Text>
      </Row>
      <Expander title={t('calendar.filters')}>
        {() => (
          <Card>
            <Chips
              items={[{ value: '', label: t('common.all') }, ...options('enum.source', ['BOOKING', 'TASK', 'EVENT', 'BLOCK', 'HEALTH'])]}
              value={source}
              onChange={setSource}
            />
            <Chips
              items={[{ value: '', label: t('calendar.allHorses') }, ...(horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [])]}
              value={horseId}
              onChange={setHorse}
            />
            {resources.data?.length ? (
              <Chips
                items={[{ value: '', label: t('calendar.allResources') }, ...resources.data.map((r) => ({ value: r.id, label: r.name }))]}
                value={resourceId}
                onChange={setResource}
              />
            ) : null}
            <Chips items={[{ value: '1', label: t('calendar.onlyMine') }]} value={mine ? '1' : ''} onChange={() => setMine(!mine)} />
            <ActionButton
              title={t('calendar.export')}
              run={() => openFile(() => api('GET', '/v1/calendar-export'))}
            />
            <Text variant="caption" muted>{t('calendar.exportHint', { host: fileUrl('') })}</Text>
          </Card>
        )}
      </Expander>
      <Expander title={t('calendar.addEvent')}>
        {(close) => (
          <Card>
            <Form
              schema={calendarEventSchema}
              initial={{ type: 'PERSONAL', start: `${date} 12:00`, end: `${date} 13:00` }}
              fields={[
                { name: 'title', label: t('records.title') },
                {
                  name: 'type',
                  label: t('calendar.kind'),
                  type: 'select',
                  options: options('enum.event', membership?.permissions.includes('bookings.manage') ? ['PERSONAL', 'HORSE', 'VISIT', 'STABLE'] : ['PERSONAL', 'HORSE', 'VISIT']),
                },
                { name: 'horseId', label: t('messages.horse'), type: 'select', options: horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [], hint: t('calendar.horseHint') },
                { name: 'start', label: t('absences.from') },
                { name: 'end', label: t('booking.end') },
                { name: 'note', label: t('tasks.note'), type: 'multiline' },
              ]}
              submitLabel={t('profile.save')}
              submit={(v) => api('POST', '/v1/calendar/events', { ...v, organizationId: v.type === 'STABLE' ? org : null })}
              onDone={close}
            />
          </Card>
        )}
      </Expander>
      <Load query={calendar}>
        {(all) => {
          const list = mine ? all.filter((i) => i.mine) : all;
          if (view === 'day' && org && wide && resources.data?.length) {
            const rest = list.filter((i) => !i.resourceIds.length);
            return (
              <>
                <Card>
                  <Schedule items={list} resources={resources.data.filter((r) => r.active && (!resourceId || r.id === resourceId))} />
                </Card>
                {rest.length ? <Card title={t('calendar.other')}>{rest.map(line)}</Card> : null}
              </>
            );
          }
          if (view === 'month') {
            const pad = (new Date(`${from}T12:00:00Z`).getUTCDay() || 7) - 1;
            return (
              <Card>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {[...Array<null>(pad).fill(null), ...days].map((d, index) => {
                    const count = d ? list.filter((i) => localDay(i.start) === d).length : 0;
                    return (
                      <Pressable
                        key={d ?? `pad${index}`}
                        accessibilityRole="button"
                        accessibilityLabel={d ? `${d}: ${count}` : undefined}
                        disabled={!d}
                        onPress={() => {
                          setDate(d!);
                          setView('day');
                        }}
                        style={{ width: `${100 / 7}%`, minHeight: 56, padding: spacing.xs, borderTopWidth: 1, borderColor: colors.border }}
                      >
                        <Text variant="label" style={{ color: d === today() ? colors.primary : colors.text }}>{d ? Number(d.slice(8)) : ''}</Text>
                        {count ? <Text variant="caption" style={{ color: colors.accent }}>{`● ${count}`}</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              </Card>
            );
          }
          const filled = days.filter((d) => view !== 'list' || list.some((i) => localDay(i.start) === d));
          return filled.length ? (
            filled.map((d) => {
              const own = list.filter((i) => localDay(i.start) === d);
              return (
                <Card key={d} title={dayLabel(d)}>
                  {own.length ? own.map(line) : <Empty text={t('calendar.free')} />}
                </Card>
              );
            })
          ) : (
            <Empty text={t('calendar.free')} />
          );
        }}
      </Load>
    </Page>
  );
}
