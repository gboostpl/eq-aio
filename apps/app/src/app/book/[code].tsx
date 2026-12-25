import { lessonRequestSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { Chips, Form, Info, Load, Page } from '../../components/kit';
import { dateTime, money } from '../../components/money';
import { Card, Text } from '../../components/ui';
import { api } from '../../lib/api';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

type School = {
  name: string;
  types: { name: string; minutes: number; priceGrosze: number }[];
  lessons: { id: string; title: string; startsAt: string; free: number }[];
};

/** Publiczna strona zapisów: bez konta, ośrodek odpowiada na zgłoszenie. */
export default function PublicBooking() {
  const { code } = useLocalSearchParams<{ code: string }>();
  // Bez sesji: `useApi` pobiera dane tylko dla zalogowanych.
  const query = useQuery({ queryKey: ['public', code], queryFn: () => api<School>('GET', `/v1/public/schools/${code}`) });
  const [lessonId, setLesson] = useState<string | null>(null);
  return (
    <Load query={query}>
      {(d) => (
        <Page title={d.name}>
          <Card>
            {d.types.map((x) => (
              <Info key={x.name} name={`${x.name} · ${x.minutes} min`} value={money(x.priceGrosze)} />
            ))}
          </Card>
          <Card title={t('school.freeLessons')}>
            {d.lessons.length === 0 ? <Text muted>{t('school.noLessons')}</Text> : null}
            <Chips items={d.lessons.map((l) => ({ value: l.id, label: `${dateTime(l.startsAt)} · ${l.title}` }))} value={lessonId} onChange={(v) => setLesson(v === lessonId ? null : v)} />
          </Card>
          <Card>
            <Form
              raw
              schema={lessonRequestSchema}
              fields={[
                { name: 'name', label: t('field.name') },
                { name: 'contact', label: t('school.contact') },
                { name: 'riderName', label: t('school.riderName') },
                { name: 'message', label: t('school.message'), type: 'multiline' },
              ]}
              submitLabel={t('school.send')}
              success={t('school.sent')}
              submit={(v) => api('POST', `/v1/public/schools/${code}`, { ...(v as object), lessonId })}
            />
          </Card>
        </Page>
      )}
    </Load>
  );
}
