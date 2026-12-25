import { locale, t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { View } from 'react-native';
import { Card, ErrorState, Loading, Screen, Text } from '../../components/ui';
import { useMe } from '../../lib/api';
import { authClient } from '../../lib/auth-client';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        gap: spacing.sm,
      }}
    >
      <Text muted>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

export default function Home() {
  const { data: session } = authClient.useSession();
  const me = useMe(session?.user.id);

  if (me.isPending) return <Loading />;
  if (me.error) {
    return (
      <Screen>
        <ErrorState message={me.error.message} onRetry={() => void me.refetch()} />
      </Screen>
    );
  }
  const { user, activeSessions } = me.data;

  return (
    <Screen>
      <Text variant="title">{t('home.greeting', { name: user.name })}</Text>
      <Card title={t('home.account')}>
        <Row label={t('home.email')} value={user.email} />
        <Row label={t('home.emailStatus')} value={t(user.emailVerified ? 'home.verified' : 'home.unverified')} />
        <Row label={t('home.since')} value={new Date(user.createdAt).toLocaleDateString(locale)} />
        <Row label={t('home.sessions')} value={String(activeSessions)} />
      </Card>
      <Card title={t('home.next')}>
        <Text muted>{t('home.nextBody')}</Text>
      </Card>
    </Screen>
  );
}
