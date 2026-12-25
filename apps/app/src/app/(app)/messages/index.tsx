import type { ThreadInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useState } from 'react';
import { Compose } from '../../../components/compose';
import { Chips, Empty, Expander, Item, label, Load, options, Page } from '../../../components/kit';
import { dateTime } from '../../../components/money';
import { Card, Text } from '../../../components/ui';
import { useApi } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';

export default function Messages() {
  const { membership, memberships } = useAppContext();
  const threads = useApi<ThreadInfo[]>('/v1/threads');
  const [chosen, setChosen] = useState<string>('');
  const [kind, setKind] = useState<'DIRECT' | 'GROUP' | 'ANNOUNCEMENT' | 'HORSE'>('DIRECT');
  const org = membership ?? memberships.find((m) => m.organizationId === chosen) ?? memberships[0];
  const kinds = [
    'DIRECT',
    'HORSE',
    ...(org && org.role !== 'CLIENT' ? ['GROUP'] : []),
    ...(org?.permissions.includes('messages.announce') ? ['ANNOUNCEMENT'] : []),
  ];

  return (
    <Page title={t('nav.messages')}>
      {org ? (
        <Expander title={t('messages.new')}>
          {() => (
            <Card>
              {!membership && memberships.length > 1 ? (
                <Chips
                  items={memberships.map((m) => ({ value: m.organizationId, label: m.organizationName }))}
                  value={org.organizationId}
                  onChange={setChosen}
                />
              ) : null}
              <Chips items={options('enum.thread', kinds)} value={kind} onChange={(v) => setKind(v as typeof kind)} />
              <Compose key={`${org.organizationId}-${kind}`} organizationId={org.organizationId} kind={kind} />
            </Card>
          )}
        </Expander>
      ) : (
        <Text muted>{t('messages.needOrg')}</Text>
      )}
      <Card>
        <Load query={threads}>
          {(list) =>
            list.length ? (
              list.map((x) => (
                <Item
                  key={x.id}
                  title={x.title}
                  subtitle={[label('enum.thread', x.kind), x.organizationName, dateTime(x.updatedAt), x.lastMessage].filter(Boolean).join(' · ')}
                  badge={x.needsAck ? t('messages.toConfirm') : x.unread ? t('messages.unread') : null}
                  href={`/messages/${x.id}`}
                />
              ))
            ) : (
              <Empty text={t('messages.empty')} />
            )
          }
        </Load>
      </Card>
    </Page>
  );
}
