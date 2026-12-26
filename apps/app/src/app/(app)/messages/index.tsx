import type { ThreadInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Compose } from '../../../components/compose';
import { Thread } from '../../../components/thread';
import { Chips, Empty, Expander, Item, label, Load, options, Page } from '../../../components/kit';
import { dateTime } from '../../../components/money';
import { Card, Text } from '../../../components/ui';
import { useApi } from '../../../lib/api';
import { useAppContext } from '../../../lib/context';
import { useLayout } from '../../../lib/layout';

export default function Messages() {
  const { membership, memberships } = useAppContext();
  const threads = useApi<ThreadInfo[]>('/v1/threads');
  const [chosen, setChosen] = useState<string>('');
  const { new: create } = useLocalSearchParams<{ new?: string }>();
  const { columns } = useLayout();
  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<'DIRECT' | 'GROUP' | 'ANNOUNCEMENT' | 'HORSE'>('DIRECT');
  const org = membership ?? memberships.find((m) => m.organizationId === chosen) ?? memberships[0];
  const kinds = [
    'DIRECT',
    'HORSE',
    ...(org && org.role !== 'CLIENT' ? ['GROUP'] : []),
    ...(org?.permissions.includes('messages.announce') ? ['ANNOUNCEMENT'] : []),
  ];

  return (
    <Page title={t('nav.messages')} width={columns ? 'wide' : 'default'}>
      {org ? (
        <Expander title={t('messages.new')} icon="create-outline" variant="primary" initiallyOpen={create === '1'}>
          {() => (
            <>
              {!membership && memberships.length > 1 ? (
                <Chips
                  items={memberships.map((m) => ({ value: m.organizationId, label: m.organizationName }))}
                  value={org.organizationId}
                  onChange={setChosen}
                />
              ) : null}
              <Chips items={options('enum.thread', kinds)} value={kind} onChange={(v) => setKind(v as typeof kind)} />
              <Compose key={`${org.organizationId}-${kind}`} organizationId={org.organizationId} kind={kind} />
            </>
          )}
        </Expander>
      ) : (
        <Text muted>{t('messages.needOrg')}</Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xl }}>
        <View style={{ width: columns ? 380 : '100%' }}>
          <Card list>
            <Load query={threads}>
              {(list) =>
                list.length ? (
                  list.map((x) => (
                    <Item
                      key={x.id}
                      title={x.title}
                      subtitle={[label('enum.thread', x.kind), x.organizationName, dateTime(x.updatedAt), x.lastMessage].filter(Boolean).join(' · ')}
                      badge={x.needsAck ? t('messages.toConfirm') : x.unread ? t('messages.unread') : null}
                      selected={columns && x.id === open}
                      {...(columns ? { onPress: () => setOpen(x.id) } : { href: `/messages/${x.id}` as const })}
                    />
                  ))
                ) : (
                  <Empty text={t('messages.empty')} />
                )
              }
            </Load>
          </Card>
        </View>
        {columns ? (
          <View style={{ flex: 1, minWidth: 0 }}>{open ? <Thread key={open} id={open} embedded /> : <Empty text={t('messages.choose')} />}</View>
        ) : null}
      </View>
    </Page>
  );
}
