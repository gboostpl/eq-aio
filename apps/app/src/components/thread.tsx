import { radius, spacing } from '@eq/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../lib/theme';
import { messageSchema, reportSchema, type ThreadDetail } from '@eq/contracts';
import { t } from '@eq/i18n';
import { upload } from './horse-profile';
import { ActionButton, Expander, Form, Load, Page, Row } from './kit';
import { dateTime } from './money';
import { Card, Text } from './ui';
import { api, useApi, useMe } from '../lib/api';
import { hasCamera, openFile } from '../lib/files';

/** Rozmowa – osobny ekran na telefonie, prawa kolumna listy na komputerze. */
export function Thread({ id, embedded }: { id: string; embedded?: boolean }) {
  const thread = useApi<ThreadDetail>(`/v1/threads/${id}`);
  const me = useMe();
  const { colors } = useTheme();
  return (
    <Load query={thread}>
      {(data) => {
        const mine = me.data?.user.id;
        const direct = data.kind === 'DIRECT' ? data.participants.find((p) => p.userId !== mine) : null;
        const acks = data.participants.filter((p) => p.userId !== mine);
        return (
          <Frame title={data.title} embedded={embedded}>
            {data.needsAck ? (
              <ActionButton title={t('messages.ack')} variant="primary" run={() => api('POST', `/v1/threads/${id}/ack`)} />
            ) : null}
            {data.messages.map((m) => (
              <View key={m.id} style={{ alignSelf: m.authorId === mine ? 'flex-end' : 'flex-start', maxWidth: '85%', gap: 4, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: m.authorId === mine ? colors.tint : colors.surface }}>
                <Text variant="caption" muted>{`${m.authorName} · ${dateTime(m.createdAt)}`}</Text>
                <Text>{m.hidden ? t('messages.hidden') : m.body}</Text>
                {m.documentId ? (
                  <ActionButton title={t('documents.open')} run={() => openFile(() => api('GET', `/v1/documents/${m.documentId}/url`))} />
                ) : null}
                {m.authorId !== mine && !m.hidden ? (
                  <Expander title={t('messages.report')}>
                    {(close) => (
                      <Form
                        schema={reportSchema}
                        fields={[{ name: 'reason', label: t('messages.reason') }]}
                        submitLabel={t('messages.report')}
                        submit={(v) => api('POST', `/v1/messages/${m.id}/report`, v)}
                        onDone={close}
                      />
                    )}
                  </Expander>
                ) : null}
              </View>
            ))}
            {data.canReply ? (
              <Card>
                <Form
                  schema={messageSchema}
                  fields={[{ name: 'body', label: t('messages.body'), type: 'multiline' }]}
                  submitLabel={t('messages.send')}
                  submit={(v) => api('POST', `/v1/threads/${id}/messages`, v)}
                />
                <Row>
                  <ActionButton title={t('messages.attach')} run={() => upload(`/v1/threads/${id}/attachments`, 'file')} />
                  {hasCamera ? (
                    <ActionButton title={t('files.camera')} run={() => upload(`/v1/threads/${id}/attachments`, 'camera')} />
                  ) : null}
                </Row>
              </Card>
            ) : null}
            {data.kind === 'ANNOUNCEMENT' && acks.length > 0 && acks.some((p) => p.acknowledged) ? (
              <Card title={t('messages.acks')}>
                {acks.map((p) => (
                  <Text key={p.userId}>{`${p.acknowledged ? '✓' : '—'} ${p.name}`}</Text>
                ))}
              </Card>
            ) : null}
            {direct ? (
              <ActionButton
                title={data.canReply ? t('messages.block') : t('messages.unblock')}
                confirm
                run={() => api('PUT', `/v1/blocks/${direct.userId}`, { blocked: data.canReply })}
              />
            ) : null}
          </Frame>
        );
      }}
    </Load>
  );
}

function Frame({ title, embedded, children }: { title: string; embedded?: boolean; children: ReactNode }) {
  return embedded ? (
    <View style={{ gap: spacing.md }}>
      <Text variant="title">{title}</Text>
      {children}
    </View>
  ) : (
    <Page title={title} back>
      {children}
    </Page>
  );
}
