import { userIntents } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { ActionButton, label, Page } from '../../components/kit';
import { Card, Text, TextLink } from '../../components/ui';
import { api } from '../../lib/api';

const next = {
  OWN_HORSE: '/horses?add=1',
  RIDE: '/orgs',
  RUN_STABLE: '/orgs?add=1',
  TRAINER: '/orgs?add=1',
  SPECIALIST: '/orgs?add=1',
} as const;

export default function Onboarding() {
  return (
    <Page title={t('onboarding.title')}>
      <Text muted>{t('onboarding.body')}</Text>
      <Card>
        {userIntents.map((intent) => (
          <ActionButton
            key={intent}
            title={label('onboarding.intent', intent)}
            run={async () => {
              await api('PUT', '/v1/me/onboarding', { intent });
              router.replace(next[intent]);
            }}
          />
        ))}
      </Card>
      <TextLink href="/">{t('onboarding.skip')}</TextLink>
    </Page>
  );
}
