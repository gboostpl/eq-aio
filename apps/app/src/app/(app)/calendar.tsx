import { calendarEventSchema, type CalendarItem, type HorseSummary, type ResourceInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ActionButton, Chips, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row } from '../../components/kit';
import { dayLabel, localDay, shiftDate, time, today } from '../../components/money';
import { Schedule } from '../../components/schedule';
import { Button, Card, IconButton, Sheet, Text, useTone, type PressState, type Tone } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';
import { fileUrl, openFile } from '../../lib/files';
import { useLayout, usePersisted } from '../../lib/layout';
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

const sources = ['BOOKING', 'TASK', 'EVENT', 'HEALTH', 'BLOCK'] as const;
const tones: Record<CalendarItem['source'], Tone> = { BOOKING: 'primary', TASK: 'neutral', EVENT: 'info', HEALTH: 'warning', BLOCK: 'danger' };

/** Kafelek wydarzenia w siatce tygodnia i miesiąca; kolor = rodzaj. */
function Chip({ item, onPress, compact }: { item: CalendarItem; onPress: () => void; compact?: boolean }) {
  const [background, color] = useTone(tones[item.source]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${time(item.start)} ${item.title}`}
      onPress={onPress}
      style={({ hovered }: PressState) => ({ backgroundColor: background, borderLeftWidth: 2, borderColor: color, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: compact ? 1 : 4, opacity: hovered ? 0.8 : 1 })}
    >
      <Text variant="caption" numberOfLines={compact ? 1 : 3}>
        <Text variant="caption" style={{ fontWeight: '600', color }}>{time(item.start)} </Text>
        {item.title}
      </Text>
      {!compact && (item.horses.length || item.resources.length) ? (
        <Text variant="caption" muted numberOfLines={1}>{[...item.horses, ...item.resources].join(' · ')}</Text>
      ) : null}
    </Pressable>
  );
}

export default function Calendar() {
  const { colors } = useTheme();
  const { membership } = useAppContext();
  const { desktop, columns } = useLayout();
  const [view, setView] = usePersisted<View_>('calendar.view', 'week');
  const [date, setDate] = useState(today);
  const [hidden, setHidden] = useState<string[]>([]);
  const [horseId, setHorse] = useState('');
  const [resourceId, setResource] = useState('');
  const [mine, setMine] = useState(false);
  const [open, setOpen] = useState<CalendarItem | null>(null);
  const [from, to] = range(view, date);
  const org = membership?.organizationId;
  const query = new URLSearchParams({ from, to, ...(org && { organizationId: org }), ...(horseId && { horseId }), ...(resourceId && { resourceId }) });
  const calendar = useApi<CalendarItem[]>(`/v1/calendar?${query}`);
  const horses = useApi<HorseSummary[]>(org ? `/v1/horses?organizationId=${org}` : '/v1/horses');
  const resources = useApi<ResourceInfo[]>(org ? `/v1/orgs/${org}/resources` : null);

  const days: string[] = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) days.push(d);
  const move = (direction: 1 | -1) =>
    setDate(view === 'month' ? shiftDate(direction > 0 ? to : from, direction) : shiftDate(date, direction * step[view]));
  const filtered = Number(Boolean(horseId)) + Number(Boolean(resourceId)) + Number(mine);

  const line = (i: CalendarItem) => (
    <Item
      key={`${i.source}${i.id}`}
      title={i.title}
      subtitle={[...i.horses, ...i.resources].filter(Boolean).join(' · ') || null}
      badge={label('enum.source', i.source)}
      tone={tones[i.source]}
      onPress={() => setOpen(i)}
      left={<Text variant="strong" style={{ width: 88 }}>{`${time(i.start)}–${time(i.end)}`}</Text>}
      right={<View />}
    />
  );

  return (
    <Page
      title={t('nav.calendar')}
      width="wide"
      subtitle={from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`}
      actions={
        <Expander title={t('calendar.addEvent')} icon="add" variant="primary">
          {(close) => (
            <Form
              schema={calendarEventSchema}
              initial={{ type: 'PERSONAL', start: `${date} 12:00`, end: `${date} 13:00` }}
              fields={[
                { name: 'title', label: t('records.title') },
                { name: 'type', label: t('calendar.kind'), type: 'select', options: options('enum.event', membership?.permissions.includes('bookings.manage') ? ['PERSONAL', 'HORSE', 'VISIT', 'STABLE'] : ['PERSONAL', 'HORSE', 'VISIT']) },
                { name: 'horseId', label: t('messages.horse'), type: 'select', options: horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [], hint: t('calendar.horseHint') },
                { name: 'start', label: t('absences.from') },
                { name: 'end', label: t('booking.end') },
                { name: 'note', label: t('tasks.note'), type: 'multiline' },
              ]}
              submitLabel={t('profile.save')}
              submit={(v) => api('POST', '/v1/calendar/events', { ...v, organizationId: v.type === 'STABLE' ? org : null })}
              onDone={close}
            />
          )}
        </Expander>
      }
    >
      <Row>
        <Chips items={options('calendar.view', ['day', 'week', 'month', 'list'])} value={view} onChange={(v) => setView(v as View_)} />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton icon="chevron-back" label={t('common.previous')} onPress={() => move(-1)} />
          <Button compact variant="secondary" title={t('common.today')} onPress={() => setDate(today())} />
          <IconButton icon="chevron-forward" label={t('common.next')} onPress={() => move(1)} />
        </View>
        <View style={{ flexGrow: 1 }} />
        <Expander title={filtered ? `${t('calendar.filters')} (${filtered})` : t('calendar.filters')} icon="options-outline" compact>
          {() => (
            <>
              <Text variant="label">{t('messages.horse')}</Text>
              <Chips items={[{ value: '', label: t('calendar.allHorses') }, ...(horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [])]} value={horseId} onChange={setHorse} />
              {resources.data?.length ? (
                <>
                  <Text variant="label">{t('nav.resources')}</Text>
                  <Chips items={[{ value: '', label: t('calendar.allResources') }, ...resources.data.map((r) => ({ value: r.id, label: r.name }))]} value={resourceId} onChange={setResource} />
                </>
              ) : null}
              <Chips items={[{ value: '1', label: t('calendar.onlyMine') }]} value={mine ? '1' : ''} onChange={() => setMine(!mine)} />
              <ActionButton title={t('calendar.export')} icon="download-outline" run={() => openFile(() => api('GET', '/v1/calendar-export'))} />
              <Text variant="caption" muted>{t('calendar.exportHint', { host: fileUrl('') })}</Text>
            </>
          )}
        </Expander>
      </Row>
      {/* Jeden kalendarz: rodzaje wydarzeń włączane i wyłączane. */}
      <Chips
        scroll
        items={sources.map((value) => ({ value, label: label('enum.source', value) }))}
        value={sources.filter((value) => !hidden.includes(value))}
        onChange={(v) => setHidden(hidden.includes(v) ? hidden.filter((x) => x !== v) : [...hidden, v])}
      />
      <Load query={calendar}>
        {(all) => {
          const list = all.filter((i) => !hidden.includes(i.source) && (!mine || i.mine)).sort((a, b) => a.start.localeCompare(b.start));
          const of = (d: string) => list.filter((i) => localDay(i.start) === d);
          if (view === 'day' && org && desktop && resources.data?.length) {
            const rest = list.filter((i) => !i.resourceIds.length);
            return (
              <>
                <Card>
                  <Schedule items={list} resources={resources.data.filter((r) => r.active && (!resourceId || r.id === resourceId))} />
                </Card>
                {rest.length ? <Card title={t('calendar.other')} list>{rest.map(line)}</Card> : null}
              </>
            );
          }
          if (view === 'week' && columns) {
            return (
              <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surface, overflow: 'hidden' }}>
                {days.map((d, index) => (
                  <View key={d} style={{ flex: 1, minWidth: 0, minHeight: 420, borderLeftWidth: index ? 1 : 0, borderColor: colors.border }}>
                    <Pressable accessibilityRole="button" onPress={() => { setDate(d); setView('day'); }} style={{ padding: spacing.sm, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: d === today() ? colors.tint : colors.subtle }}>
                      <Text variant="label" numberOfLines={1} style={{ color: d === today() ? colors.primary : colors.text }}>{dayLabel(d)}</Text>
                    </Pressable>
                    <View style={{ padding: 4, gap: 4 }}>
                      {of(d).map((i) => (
                        <Chip key={`${i.source}${i.id}`} item={i} onPress={() => setOpen(i)} />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            );
          }
          if (view === 'month') {
            const pad = (new Date(`${from}T12:00:00Z`).getUTCDay() || 7) - 1;
            return (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surface, overflow: 'hidden' }}>
                  {[...Array<null>(pad).fill(null), ...days].map((d, index) => {
                    const own = d ? of(d) : [];
                    return (
                      <Pressable
                        key={d ?? `pad${index}`}
                        accessibilityRole="button"
                        accessibilityLabel={d ? `${d}: ${own.length}` : undefined}
                        disabled={!d}
                        onPress={() => { setDate(d!); setView('day'); }}
                        style={{ width: `${100 / 7}%`, minHeight: desktop ? 104 : 56, padding: 4, gap: 2, borderTopWidth: 1, borderColor: colors.border }}
                      >
                        <Text variant="label" style={{ color: d === today() ? colors.primary : colors.text, fontWeight: d === today() ? '700' : '500' }}>{d ? Number(d.slice(8)) : ''}</Text>
                        {desktop ? own.slice(0, 3).map((i) => <Chip key={`${i.source}${i.id}`} compact item={i} onPress={() => setOpen(i)} />) : null}
                        {own.length && (!desktop || own.length > 3) ? <Text variant="caption" style={{ color: colors.accent }}>{desktop ? `+${own.length - 3}` : `● ${own.length}`}</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            );
          }
          const filled = days.filter((d) => view === 'day' || of(d).length);
          return filled.length ? (
            filled.map((d) => (
              <Card key={d} title={d === today() ? `${t('common.today')}, ${dayLabel(d)}` : dayLabel(d)} list>
                {of(d).length ? of(d).map(line) : <Empty text={t('calendar.free')} />}
              </Card>
            ))
          ) : (
            <Card>
              <Empty text={t('calendar.free')} />
            </Card>
          );
        }}
      </Load>
      <Sheet open={Boolean(open)} title={open ? label('enum.source', open.source) : ''} onClose={() => setOpen(null)}>
        {open ? (
          <>
            <Text variant="title">{open.title}</Text>
            <Info name={t('tasks.date')} value={dayLabel(localDay(open.start))} />
            <Info name={t('calendar.hours')} value={`${time(open.start)}–${time(open.end)}`} />
            <Info name={t('nav.horses')} value={open.horses.join(', ')} />
            <Info name={t('nav.resources')} value={open.resources.join(', ')} />
            <Info name={t('nav.organization')} value={open.organizationName} />
            <Row>
              {open.href ? <Button title={t('calendar.openItem')} icon="arrow-forward" onPress={() => { setOpen(null); router.push(open.href as Href); }} /> : null}
              {open.source === 'EVENT' && open.mine ? <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `/v1/calendar/events/${open.id}`).then(() => setOpen(null))} /> : null}
            </Row>
          </>
        ) : null}
      </Sheet>
    </Page>
  );
}
