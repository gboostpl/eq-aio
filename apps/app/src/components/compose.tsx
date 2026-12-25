import { threadSchema, type Contact, type HorseSummary } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { api, useApi } from '../lib/api';
import { useAppContext } from '../lib/context';
import { Form, label, options, type FieldSpec } from './kit';

type Kind = 'DIRECT' | 'GROUP' | 'ANNOUNCEMENT' | 'HORSE' | 'TASK' | 'ORDER';

export function Compose({ organizationId, kind, extra }: { organizationId: string; kind: Kind; extra?: object }) {
  const { memberships } = useAppContext();
  const my = memberships.find((m) => m.organizationId === organizationId);
  const contacts = useApi<Contact[]>(kind === 'DIRECT' || kind === 'GROUP' ? `/v1/orgs/${organizationId}/contacts` : null);
  const staff = my?.permissions.includes('horses.view');
  // Personel wybiera z koni ośrodka, klient ze swoich.
  const horses = useApi<HorseSummary[]>(kind === 'HORSE' ? (staff ? `/v1/horses?organizationId=${organizationId}` : '/v1/horses') : null);
  const people = contacts.data?.map((c) => ({ value: c.userId, label: `${c.name} (${label('enum.role', c.role)})` })) ?? [];

  const fields: FieldSpec[] = [
    ...(kind === 'DIRECT' ? [{ name: 'userId', label: t('messages.to'), type: 'select' as const, options: people }] : []),
    ...(kind === 'GROUP' ? [{ name: 'userIds', label: t('messages.to'), type: 'multi' as const, options: people }] : []),
    ...(kind === 'HORSE' ? [{ name: 'horseId', label: t('messages.horse'), type: 'select' as const, options: horses.data?.map((h) => ({ value: h.id, label: h.name })) ?? [] }] : []),
    ...(kind === 'GROUP' || kind === 'ANNOUNCEMENT' ? [{ name: 'title', label: t('records.title') }] : []),
    ...(kind === 'ANNOUNCEMENT'
      ? [
          { name: 'audience', label: t('messages.audience'), type: 'select' as const, options: options('enum.audience', ['ALL', 'STAFF', 'CLIENTS']) },
          { name: 'requiresAck', label: t('messages.requiresAck'), type: 'switch' as const },
        ]
      : []),
    { name: 'body', label: t('messages.body'), type: 'multiline' },
  ];

  return (
    <Form
      schema={threadSchema.omit({ organizationId: true, kind: true, userIds: true }).extend({
        userId: threadSchema.shape.title,
        userIds: threadSchema.shape.userIds,
      })}
      initial={{ audience: 'ALL' }}
      fields={fields}
      submitLabel={t('messages.send')}
      submit={({ userId, userIds, ...v }) =>
        api<{ id: string }>('POST', '/v1/threads', {
          ...v,
          ...extra,
          organizationId,
          kind,
          userIds: userId ? [userId] : userIds,
        })
      }
      onDone={(result) => router.push(`/messages/${(result as { id: string }).id}`)}
    />
  );
}
