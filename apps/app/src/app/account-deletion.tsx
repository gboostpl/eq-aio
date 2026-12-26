import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { PublicPage } from '../components/public-page';
import { Button, Text } from '../components/ui';
import { usePublicConfig } from '../lib/api';
import { authClient } from '../lib/auth-client';

export default function AccountDeletion() {
  const { data: session } = authClient.useSession();
  const { data } = usePublicConfig();
  return (
    <PublicPage title={t('legal.deletion')}>
      <Text>{t('deletion.how')}</Text>
      <Text>{t('deletion.removed')}</Text>
      <Text>{t('deletion.kept')}</Text>
      <Text>{t('deletion.noAccess')}</Text>
      <Text variant="label">{data?.supportEmail ?? t('legal.ownerMissing')}</Text>
      <Button title={session ? t('deletion.open') : t('deletion.login')} onPress={() => router.push(session ? '/settings' : '/login')} />
    </PublicPage>
  );
}
