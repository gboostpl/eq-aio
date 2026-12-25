import { messageSchema, reportSchema, type ThreadDetail } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { upload } from '../../../components/horse-profile';
import { ActionButton, Expander, Form, Load, Page, Row } from '../../../components/kit';
import { dateTime } from '../../../components/money';
import { Card, Text } from '../../../components/ui';
import { api, useApi, useMe } from '../../../lib/api';
import { hasCamera, openFile } from '../../../lib/files';

export default function Thread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const thread = useApi<ThreadDetail>(`/v1/threads/${id}`);
  const me = useMe();
  return (
    <Load query={thread}>
      {(data) => {
        const mine = me.data?.user.id;
        const direct = data.kind === 'DIRECT' ? data.participants.find((p) => p.userId !== mine) : null;
        const acks = data.participants.filter((p) => p.userId !== mine);
        return (
          <Page title={data.title} back>
            {data.needsAck ? (
              <ActionButton title={t('messages.ack')} variant="primary" run={() => api('POST', `/v1/threads/${id}/ack`)} />
            ) : null}
            {data.messages.map((m) => (
              <Card key={m.id}>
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
              </Card>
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
          </Page>
        );
      }}
    </Load>
  );
}
