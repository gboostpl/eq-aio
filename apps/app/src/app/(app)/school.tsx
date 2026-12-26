import {
  lessonKinds,
  lessonNoteSchema,
  lessonSchema,
  lessonTypeSchema,
  passTypeSchema,
  riderGroupSchema,
  riderSchema,
  schoolHorseSchema,
  sellPassSchema,
  weekdays,
  type HorseSummary,
} from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { Bars } from '../../components/charts';
import { ActionButton, Avatar, Chips, Detail, Empty, Expander, Form, Info, Item, label, Load, options, Page, Row, Stats, type FieldSpec } from '../../components/kit';
import { dateTime, dayLabel, localDay, money, plDate, time, today } from '../../components/money';
import { Register } from '../../components/register';
import { Card, Field, Notice, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

type Named = { id: string; name: string };
type Enrollment = { id: string; riderId: string; rider: string; status: string; horseId: string | null; horse: string | null; horseConfirmed: boolean; topic: string | null; exercises: string | null; skills: string | null; remarks: string | null; nextGoal: string | null; emergencyContact: string | null };
type Lesson = { id: string; typeId: string; title: string; level: number; startsAt: string; endsAt: string; instructorId: string; instructor: string; capacity: number; taken: number; teach: boolean; enrollments: Enrollment[] };
type Rider = { id: string; guardianId: string; name: string; birthYear: number | null; level: number; emergencyContact: string | null; consents: string | null; goals: string | null; preferences: string | null; preferredInstructorId: string | null; own: boolean };
type Pass = { id: string; riderId: string; rider: string; name: string; validTo: string; transferable: boolean; left: number; reserved: number; used: number; history: { id: string; type: string; entries: number; note: string | null; at: string }[] };
type School = {
  manage: boolean; staff: boolean; me: string;
  settings: { publicBooking: boolean; autoApprove: boolean };
  types: (Named & { kind: string; priceGrosze: number; minutes: number; level: number; capacity: number; needsHorse: boolean; resourceId: string | null; cancelHours: number; lateUsesEntry: boolean; noShowUsesEntry: boolean; active: boolean })[];
  passTypes: (Named & { entries: number; validDays: number; priceGrosze: number; lessonTypeIds: string[]; transferable: boolean; active: boolean })[];
  resources: Named[]; instructors: Named[]; clients: Named[];
  groups: (Named & { lessonTypeId: string; instructorId: string; weekday: number; time: string; riderIds: string[] })[];
  horses: (Named & { horseId: string; lessonTypeIds: string[]; maxLevel: number; maxLessonsDay: number; maxMinutesDay: number; restDays: number[]; preferredInstructorId: string | null; note: string | null; doneMinutes: number; plannedMinutes: number })[];
  requests: { id: string; name: string; contact: string; riderName: string | null; message: string | null }[];
  riders: Rider[]; lessons: Lesson[]; passes: Pass[];
};

const zl = (v: number) => money(v) ?? '';
const pick = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
const price = (grosze: number) => (grosze / 100).toFixed(2);

export default function SchoolScreen() {
  const { membership } = useAppContext();
  if (!membership) return <Redirect href="/" />;
  return <OrgSchool key={membership.organizationId} id={membership.organizationId} />;
}

function OrgSchool({ id }: { id: string }) {
  const [tab, setTab] = useState('lessons');
  const query = useApi<School>(`/v1/orgs/${id}/school`);
  return (
    <Page title={t('nav.school')} width="wide">
      <Load query={query}>
        {(d) => {
          const tabs = d.manage
            ? ['lessons', 'riders', 'passes', 'horses', 'offer', 'report']
            : d.staff
              ? ['lessons', 'riders', 'horses']
              : ['lessons', 'mine', 'riders', 'passes'];
          return (
            <>
              <Chips tabs items={options('school.tab', tabs)} value={tab} onChange={setTab} />
              {tab === 'lessons' || tab === 'mine' ? <Lessons id={id} d={d} history={tab === 'mine'} /> : null}
              {tab === 'riders' ? <Riders id={id} d={d} /> : null}
              {tab === 'passes' ? <Passes id={id} d={d} /> : null}
              {tab === 'horses' ? <Horses id={id} d={d} /> : null}
              {tab === 'offer' ? <Offer id={id} d={d} /> : null}
              {tab === 'report' ? <Report id={id} /> : null}
            </>
          );
        }}
      </Load>
    </Page>
  );
}

function Lessons({ id, d, history }: { id: string; d: School; history: boolean }) {
  const now = Date.now();
  const isMine = (l: Lesson) => l.enrollments.some((e) => d.riders.some((r) => r.own && r.id === e.riderId));
  const lessons = d.lessons.filter((l) =>
    history ? isMine(l) : Date.parse(l.startsAt) > now - 12 * 3600_000 && (!d.staff || d.manage || l.instructorId === d.me),
  );
  const canPlan = d.manage || (d.staff && d.instructors.some((i) => i.id === d.me));
  return (
    <>
      {canPlan && !history ? (
        <Expander title={t('school.addLesson')} icon="add" variant="primary">
          {(close) => (
            <>
              <Form
                raw
                schema={lessonSchema}
                initial={{ instructorId: d.me, repeatWeeks: 1 }}
                fields={[
                  { name: 'lessonTypeId', label: t('school.type'), type: 'select', options: pick(d.types.filter((x) => x.active)) },
                  { name: 'instructorId', label: t('school.instructor'), type: 'select', options: pick(d.manage ? d.instructors : d.instructors.filter((i) => i.id === d.me)) },
                  { name: 'resourceId', label: t('school.place'), type: 'select', options: pick(d.resources) },
                  { name: 'start', label: t('school.start'), placeholder: `${today()} 17:00` },
                  { name: 'repeatWeeks', label: t('school.weeks'), type: 'number' },
                  { name: 'groupId', label: t('school.group'), type: 'select', options: pick(d.groups) },
                ]}
                submitLabel={t('school.addLesson')}
                submit={(v) => api('POST', `/v1/orgs/${id}/lessons`, v)}
                onDone={close}
              />
            </>
          )}
        </Expander>
      ) : null}
      {d.manage && d.requests.length ? (
        <Card title={t('school.requests')}>
          {d.requests.map((r) => (
            <Item key={r.id} title={`${r.name} · ${r.contact}`} subtitle={[r.riderName, r.message].filter(Boolean).join(' · ')}>
              <ActionButton title={t('school.handled')} run={() => api('POST', `/v1/lesson-requests/${r.id}/handled`)} />
            </Item>
          ))}
        </Card>
      ) : null}
      {lessons.length === 0 ? <Empty text={t('school.noLessons')} /> : null}
      {/* Grafik: jeden wiersz na zajęcia, szczegóły i obecność w panelu. */}
      {[...new Set(lessons.map((l) => localDay(l.startsAt)))].map((day) => (
        <Card key={day} title={day === today() ? `${t('common.today')}, ${dayLabel(day)}` : dayLabel(day)} list>
          {lessons.filter((l) => localDay(l.startsAt) === day).map((l) => {
            const mine = l.enrollments.filter((e) => d.riders.some((r) => r.own && r.id === e.riderId));
            const who = (d.staff ? l.enrollments : mine).map((e) => [e.rider, e.horse].filter(Boolean).join(' – '));
            return (
              <Detail
                key={l.id}
                heading={`${dateTime(l.startsAt)} · ${l.title}`}
                left={<Text variant="strong" style={{ width: 48 }}>{time(l.startsAt)}</Text>}
                title={l.title}
                subtitle={[l.instructor, t('school.places', { taken: l.taken, capacity: l.capacity }), who.join(', ')].filter(Boolean).join(' · ')}
                badge={mine.length ? label('enum.enrollment', mine[0]!.status) : l.taken >= l.capacity ? t('school.full') : null}
              >
                <LessonCard l={l} d={d} />
              </Detail>
            );
          })}
        </Card>
      ))}
    </>
  );
}

function LessonCard({ l, d }: { l: Lesson; d: School }) {
  const past = Date.parse(l.startsAt) <= Date.now();
  const startable = Date.parse(l.startsAt) - Date.now() <= 3600_000;
  const own = d.riders.filter((r) => r.own && !l.enrollments.some((e) => e.riderId === r.id));
  const others = l.teach ? d.riders.filter((r) => !r.own && !l.enrollments.some((e) => e.riderId === r.id)) : [];
  return (
    <>
      {l.enrollments.map((e) => (
        <Item key={e.id} title={e.rider} badge={label('enum.enrollment', e.status)} subtitle={e.horse ? `${e.horse}${e.horseConfirmed ? '' : ` · ${t('school.proposed')}`}` : null}>
          {e.topic || e.exercises || e.skills || e.remarks || e.nextGoal ? (
            <View>
              <Info name={t('school.topic')} value={e.topic} />
              <Info name={t('school.exercises')} value={e.exercises} />
              <Info name={t('school.skills')} value={e.skills} />
              <Info name={t('school.remarks')} value={e.remarks} />
              <Info name={t('school.nextGoal')} value={e.nextGoal} />
            </View>
          ) : null}
          <Info name={t('school.emergency')} value={e.emergencyContact} />
          {l.teach && e.status === 'PENDING' ? <ActionButton title={t('staff.accept')} variant="primary" run={() => api('POST', `/v1/enrollments/${e.id}/approve`)} /> : null}
          {l.teach && e.status === 'ENROLLED' ? (
            <>
              {startable ? (
                <Row>
                  <ActionButton title={t('school.present')} variant="primary" run={() => api('POST', `/v1/enrollments/${e.id}/attendance`, { present: true })} />
                  <ActionButton title={t('school.absent')} run={() => api('POST', `/v1/enrollments/${e.id}/attendance`, { present: false })} />
                </Row>
              ) : null}
              {e.horseId && !e.horseConfirmed ? <ActionButton title={t('school.confirmHorse', { name: e.horse ?? '' })} run={() => api('PUT', `/v1/enrollments/${e.id}/horse`, { horseId: e.horseId })} /> : null}
              <Expander title={t('school.changeHorse')}>{(close) => <HorsePicker enrollmentId={e.id} close={close} />}</Expander>
            </>
          ) : null}
          {l.teach && (e.status === 'PRESENT' || e.status === 'ENROLLED') ? (
            <Expander title={t('school.note')}>
              {(close) => (
                <Form
                  raw
                  schema={lessonNoteSchema}
                  initial={e}
                  fields={(['topic', 'exercises', 'skills', 'remarks', 'nextGoal'] as const).map((n) => ({ name: n, label: t(`school.${n}`), type: 'multiline' }))}
                  submitLabel={t('profile.save')}
                  submit={(v) => api('PUT', `/v1/enrollments/${e.id}/note`, v)}
                  onDone={close}
                />
              )}
            </Expander>
          ) : null}
          {!past && ['ENROLLED', 'PENDING', 'WAITLIST'].includes(e.status) ? (
            <ActionButton title={t('school.signOut')} confirm run={() => api('POST', `/v1/enrollments/${e.id}/cancel`)} />
          ) : null}
        </Item>
      ))}
      {!past && [...own, ...others].length ? (
        <Expander title={l.taken >= l.capacity ? t('school.joinWaitlist') : t('school.signUp')}>
          {(close) => (
            <Row>
              {[...own, ...others].map((r) => (
                <ActionButton
                  key={r.id}
                  title={r.name}
                  run={async () => {
                    await api('POST', `/v1/lessons/${l.id}/enroll`, { riderId: r.id });
                    close();
                  }}
                />
              ))}
            </Row>
          )}
        </Expander>
      ) : null}
      {!past && !d.staff && own.length === 0 && l.enrollments.length === 0 ? <Text muted>{t('school.addRiderFirst')}</Text> : null}
      {l.teach && !past ? (
        <Expander title={t('school.manageLesson')}>
          {(close) => (
            <>
              {d.manage ? (
                <Chips items={pick(d.instructors)} value={l.instructorId} onChange={(instructorId) => void api('PUT', `/v1/lessons/${l.id}`, { instructorId }).then(close)} />
              ) : null}
              <Reschedule lessonId={l.id} close={close} />
              <ActionButton title={t('school.cancelLesson')} confirm run={() => api('POST', `/v1/lessons/${l.id}/cancel`)} />
            </>
          )}
        </Expander>
      ) : null}
    </>
  );
}

function Reschedule({ lessonId, close }: { lessonId: string; close: () => void }) {
  const [start, setStart] = useState('');
  return (
    <>
      <Field label={t('school.newStart')} value={start} onChangeText={setStart} placeholder={`${today()} 17:00`} />
      <ActionButton
        title={t('school.move')}
        run={async () => {
          await api('PUT', `/v1/lessons/${lessonId}`, { start });
          close();
        }}
      />
    </>
  );
}

function HorsePicker({ enrollmentId, close }: { enrollmentId: string; close: () => void }) {
  const query = useApi<{ horseId: string; name: string; load: number }[]>(`/v1/enrollments/${enrollmentId}/horses`);
  const set = async (horseId: string | null) => {
    await api('PUT', `/v1/enrollments/${enrollmentId}/horse`, { horseId });
    close();
  };
  return (
    <Load query={query}>
      {(list) => (
        <Row>
          {list.length === 0 ? <Empty text={t('school.noHorses')} /> : null}
          {list.map((h) => (
            <ActionButton key={h.horseId} title={`${h.name} (${h.load})`} run={() => set(h.horseId)} />
          ))}
          <ActionButton title={t('school.noHorse')} run={() => set(null)} />
        </Row>
      )}
    </Load>
  );
}

function Riders({ id, d }: { id: string; d: School }) {
  const fields: FieldSpec[] = [
    ...(d.manage ? [{ name: 'guardianId', label: t('school.guardian'), type: 'select' as const, options: pick(d.clients) }] : []),
    { name: 'name', label: t('school.riderName') },
    { name: 'birthYear', label: t('school.birthYear'), type: 'number' },
    ...(d.manage ? [{ name: 'level', label: t('school.level'), type: 'number' as const }] : []),
    { name: 'emergencyContact', label: t('school.emergency') },
    { name: 'consents', label: t('school.consents'), type: 'multiline' },
    { name: 'goals', label: t('school.goals') },
    { name: 'preferences', label: t('school.preferences') },
    { name: 'preferredInstructorId', label: t('school.instructor'), type: 'select', options: pick(d.instructors) },
  ];
  const editable = d.riders.filter((r) => d.manage || r.own);
  return (
    <>
      <Card list>
        {editable.length === 0 ? <Empty text={t('school.noRiders')} /> : null}
        {editable.map((r) => (
          <Detail
            key={r.id}
            left={<Avatar name={r.name} size={32} />}
            title={r.name}
            subtitle={[`${t('school.levelShort')} ${r.level}`, r.goals].filter(Boolean).join(' · ')}
            badge={d.passes.filter((p) => p.riderId === r.id && p.left > 0 && p.validTo >= today()).map((p) => t('school.left', { count: p.left }))[0]}
          >
            <Form raw schema={riderSchema} initial={r} fields={fields.filter((f) => f.name !== 'guardianId')} submitLabel={t('profile.save')} submit={(v) => api('PUT', `/v1/riders/${r.id}`, v)} />
          </Detail>
        ))}
      </Card>
      <Row>
        <Expander title={t('school.addRider')} icon="add">
          {(close) => <Form raw schema={riderSchema} initial={{ level: 1 }} fields={fields} submitLabel={t('school.addRider')} submit={(v) => api('POST', `/v1/orgs/${id}/riders`, v)} onDone={close} />}
        </Expander>
      </Row>
      {d.manage ? (
        <Register
          path={`/v1/orgs/${id}/rider-groups`}
          rows={d.groups}
          schema={riderGroupSchema}
          remove
          fields={[
            { name: 'name', label: t('school.group') },
            { name: 'lessonTypeId', label: t('school.type'), type: 'select', options: pick(d.types) },
            { name: 'instructorId', label: t('school.instructor'), type: 'select', options: pick(d.instructors) },
            { name: 'weekday', label: t('staff.days'), type: 'select', options: options('enum.weekday', weekdays) },
            { name: 'time', label: t('staff.start'), placeholder: '17:00' },
            { name: 'riderIds', label: t('school.tab.riders'), type: 'multi', options: pick(d.riders) },
          ]}
          addLabel={t('school.addGroup')}
          empty={t('pastures.noGroups')}
          title={(g) => g.name}
          subtitle={(g) => `${label('enum.weekday', String(g.weekday))} ${g.time} · ${g.riderIds.length}`}
        />
      ) : null}
    </>
  );
}

function Passes({ id, d }: { id: string; d: School }) {
  const passes = d.manage ? d.passes : d.passes.filter((p) => d.riders.some((r) => r.own && r.id === p.riderId));
  return (
    <>
      {d.manage ? (
        <Expander title={t('school.sellPass')}>
          {(close) => (
            <Card>
              <Form
                raw
                schema={sellPassSchema}
                fields={[
                  { name: 'riderId', label: t('school.riderName'), type: 'select', options: pick(d.riders) },
                  { name: 'passTypeId', label: t('school.passType'), type: 'select', options: pick(d.passTypes.filter((x) => x.active)) },
                  { name: 'price', label: t('billing.amount'), type: 'number', hint: t('school.priceHint') },
                ]}
                submitLabel={t('school.sellPass')}
                submit={(v) => api('POST', `/v1/orgs/${id}/passes`, v)}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Card list>
        {passes.length === 0 ? <Empty text={t('school.noPasses')} /> : null}
        {passes.map((p) => (
          <Detail key={p.id} title={`${p.rider} · ${p.name}`} badge={p.validTo < today() ? t('school.expired') : t('school.left', { count: p.left })} subtitle={`${t('school.usage', { reserved: p.reserved, used: p.used })} · ${t('school.validTo')} ${plDate(p.validTo)}`}>
            <Text variant="heading">{t('school.history')}</Text>
                  {p.history.map((h) => (
                    <Info key={h.id} name={[dateTime(h.at), label('enum.passOp', h.type), h.note].filter(Boolean).join(' · ')} value={h.entries > 0 ? `+${h.entries}` : h.entries} />
                  ))}
                  {d.manage ? (
                    <Row>
                      <ActionButton title={t('school.addEntry')} run={() => api('POST', `/v1/passes/${p.id}`, { action: 'ADJUST', entries: 1, note: 'Odrabianie' })} />
                      <ActionButton title={t('school.extend')} run={() => api('POST', `/v1/passes/${p.id}`, { action: 'EXTEND', days: 14 })} />
                      <ActionButton title={t('school.freeze')} run={() => api('POST', `/v1/passes/${p.id}`, { action: 'FREEZE', days: 30 })} />
                    </Row>
                  ) : null}
                  {d.manage && p.transferable ? (
                    <Chips items={pick(d.riders.filter((r) => r.id !== p.riderId))} value={null} onChange={(riderId) => void api('POST', `/v1/passes/${p.id}`, { action: 'TRANSFER', riderId })} />
                  ) : null}
          </Detail>
        ))}
      </Card>
    </>
  );
}

function Horses({ id, d }: { id: string; d: School }) {
  const all = useApi<HorseSummary[]>(d.manage ? `/v1/horses?organizationId=${id}` : null);
  return (
    <Register
      path={`/v1/orgs/${id}/school-horses`}
      rows={d.horses}
      schema={schoolHorseSchema}
      edit={d.manage}
      remove
      initial={{ maxLevel: 5, maxLessonsDay: 3, maxMinutesDay: 180 }}
      fields={[
        { name: 'horseId', label: t('stock.horse'), type: 'select', options: all.data?.map((h) => ({ value: h.id, label: h.name })) ?? [] },
        { name: 'lessonTypeIds', label: t('school.types'), type: 'multi', options: pick(d.types) },
        { name: 'maxLevel', label: t('school.maxLevel'), type: 'number' },
        { name: 'maxLessonsDay', label: t('school.maxLessons'), type: 'number' },
        { name: 'maxMinutesDay', label: t('school.maxMinutes'), type: 'number', hint: t('school.limitsHint') },
        { name: 'restDays', label: t('school.restDays'), type: 'multi', options: options('enum.weekday', weekdays) },
        { name: 'preferredInstructorId', label: t('school.instructor'), type: 'select', options: pick(d.instructors) },
        { name: 'note', label: t('school.limits') },
      ]}
      values={(h) => ({ ...h, restDays: h.restDays.map(String) })}
      addLabel={t('school.addHorse')}
      empty={t('school.noHorses')}
      title={(h) => h.name}
      subtitle={(h) => [t('school.work', { done: Math.round(h.doneMinutes / 6) / 10, planned: Math.round(h.plannedMinutes / 6) / 10 }), h.note].filter(Boolean).join(' · ')}
    />
  );
}

function Offer({ id, d }: { id: string; d: School }) {
  const base = `/v1/orgs/${id}`;
  const settings = (patch: Partial<School['settings']>) => void api('PUT', `${base}/school-settings`, { ...d.settings, ...patch });
  const org = useApi<{ joinCode: string | null }>(base);
  return (
    <>
      <Card title={t('school.booking')}>
        {(['autoApprove', 'publicBooking'] as const).map((key) => (
          <View key={key} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Switch accessibilityLabel={t(`school.${key}`)} value={d.settings[key]} onValueChange={(v) => settings({ [key]: v })} />
            <Text style={{ flex: 1 }}>{t(`school.${key}`)}</Text>
          </View>
        ))}
        {d.settings.publicBooking && org.data?.joinCode ? <Notice tone="success">{t('school.publicLink', { path: `/book/${org.data.joinCode}` })}</Notice> : null}
      </Card>
      <Text variant="heading">{t('school.lessonTypes')}</Text>
      <Register
        path={`${base}/lesson-types`}
        rows={d.types}
        schema={lessonTypeSchema}
        initial={{ kind: 'INDIVIDUAL', minutes: 60, level: 1, capacity: 1, needsHorse: true, cancelHours: 24, lateUsesEntry: true, noShowUsesEntry: true, active: true }}
        fields={[
          { name: 'name', label: t('stock.name') },
          { name: 'kind', label: t('school.kind'), type: 'select', options: options('enum.lesson', lessonKinds) },
          { name: 'price', label: t('billing.amount'), type: 'number' },
          { name: 'minutes', label: t('school.minutes'), type: 'number' },
          { name: 'level', label: t('school.level'), type: 'number' },
          { name: 'capacity', label: t('school.capacity'), type: 'number' },
          { name: 'needsHorse', label: t('school.needsHorse'), type: 'switch' },
          { name: 'resourceId', label: t('school.place'), type: 'select', options: pick(d.resources) },
          { name: 'cancelHours', label: t('school.cancelHours'), type: 'number' },
          { name: 'lateUsesEntry', label: t('school.lateUses'), type: 'switch' },
          { name: 'noShowUsesEntry', label: t('school.noShowUses'), type: 'switch' },
          { name: 'active', label: t('stock.active'), type: 'switch' },
        ]}
        values={(x) => ({ ...x, price: price(x.priceGrosze) })}
        addLabel={t('school.addType')}
        empty={t('school.noTypes')}
        title={(x) => x.name}
        subtitle={(x) => `${zl(x.priceGrosze)} · ${x.minutes} min · ${x.capacity} os.`}
      />
      <Text variant="heading">{t('school.passTypes')}</Text>
      <Register
        path={`${base}/pass-types`}
        rows={d.passTypes}
        schema={passTypeSchema}
        initial={{ entries: 10, validDays: 90, active: true }}
        fields={[
          { name: 'name', label: t('stock.name') },
          { name: 'entries', label: t('school.entries'), type: 'number' },
          { name: 'validDays', label: t('school.validDays'), type: 'number' },
          { name: 'price', label: t('billing.amount'), type: 'number' },
          { name: 'lessonTypeIds', label: t('school.types'), type: 'multi', options: pick(d.types) },
          { name: 'transferable', label: t('school.transferable'), type: 'switch' },
          { name: 'active', label: t('stock.active'), type: 'switch' },
        ]}
        values={(x) => ({ ...x, price: price(x.priceGrosze) })}
        addLabel={t('school.addPassType')}
        empty={t('school.noPasses')}
        title={(x) => x.name}
        subtitle={(x) => `${x.entries} · ${x.validDays} dni · ${zl(x.priceGrosze)}`}
      />
    </>
  );
}

function Report({ id }: { id: string }) {
  const [period, setPeriod] = useState(() => today().slice(0, 7));
  const query = useApi<{
    activeRiders: number; absences: number; cancellations: number; passSales: number; entriesSold: number; entriesUsed: number;
    types: { name: string; lessons: number; occupancy: number; revenue: number; labour: number }[];
    instructors: { name: string; value: number }[]; horses: { name: string; value: number }[]; weekdays: { name: string; value: number }[];
  }>(`/v1/orgs/${id}/school-report?period=${period}`);
  return (
    <>
      <Field label={t('billing.month')} value={period} onChangeText={setPeriod} />
      <Load query={query}>
        {(r) => (
          <>
            <Stats
              items={[
                { label: t('school.activeRiders'), value: r.activeRiders },
                { label: t('school.passSales'), value: zl(r.passSales) },
                { label: t('school.entriesUsage'), value: `${r.entriesUsed} / ${r.entriesSold}` },
                { label: t('school.absences'), value: r.absences },
                { label: t('school.cancellations'), value: r.cancellations },
              ]}
            />
            <Card title={t('school.lessonTypes')} list>
              {r.types.map((x) => (
                <Item key={x.name} title={x.name} subtitle={`${t('report.revenue')} ${zl(x.revenue)} · ${t('school.labour')} ${zl(x.labour)} · ${t('school.occupancy')} ${x.occupancy}%`} right={<Text variant="strong">{zl(x.revenue - x.labour)}</Text>} />
              ))}
            </Card>
            {(['instructors', 'horses', 'weekdays'] as const).map((key) =>
              r[key].length ? (
                <Card key={key} title={t(`school.hours.${key}`)}>
                  {r[key].map((x) => (
                    <Info key={x.name} name={key === 'weekdays' ? label('enum.weekday', x.name) : x.name} value={`${x.value} h`} />
                  ))}
                </Card>
              ) : null,
            )}
            {r.types.length ? (
              <Card title={t('report.revenue')}>
                <Bars data={r.types.map((x) => ({ name: x.name, value: x.revenue }))} />
              </Card>
            ) : null}
          </>
        )}
      </Load>
    </>
  );
}
