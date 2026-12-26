import type { NotificationInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router, type Href } from 'expo-router';
import { ActionButton, Empty, Item, Load, Page } from '../../components/kit';
import { dateTime } from '../../components/money';
import { Card } from '../../components/ui';
import { api, useApi } from '../../lib/api';

export default function Notifications() {
  const notifications = useApi<NotificationInfo[]>('/v1/notifications');
  return (
    <Page title={t('nav.notifications')}>
      <ActionButton title={t('notifications.readAll')} run={() => api('POST', '/v1/notifications/read')} />
      <Card list>
        <Load query={notifications}>
          {(list) =>
            list.length ? (
              list.map((n) => (
                <Item
                  key={n.id}
                  title={n.title}
                  subtitle={[n.body, dateTime(n.createdAt), n.emailStatus === 'SENT' ? t('prefs.sentEmail') : n.emailStatus === 'FAILED' ? t('prefs.failedEmail') : null, n.pushStatus === 'SENT' ? t('prefs.sentPush') : null].filter(Boolean).join('\n')}
                  badge={n.read ? null : t('messages.unread')}
                  onPress={n.link ? () => router.push(n.link as Href) : undefined}
                />
              ))
            ) : (
              <Empty text={t('notifications.empty')} />
            )
          }
        </Load>
      </Card>
    </Page>
  );
}
