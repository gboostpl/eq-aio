import { t, type MessageKey } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { PublicPage } from '../../components/public-page';
import { Notice, Text } from '../../components/ui';
import { usePublicConfig } from '../../lib/api';

const docs = { privacy: 4, terms: 4, support: 3 } as const;

export default function Legal() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const { data } = usePublicConfig();
  const key = doc && doc in docs ? (doc as keyof typeof docs) : 'support';
  return (
    <PublicPage title={t(`legal.${key}`)}>
      {key !== 'support' ? <Notice tone="error">{t('legal.draft')}</Notice> : null}
      {Array.from({ length: docs[key] }, (_, i) => (
        <Text key={i}>{t(`legal.${key}.${i + 1}` as MessageKey)}</Text>
      ))}
      {key === 'support' ? (
        <Text variant="label">{data?.supportEmail ?? t('legal.ownerMissing')}</Text>
      ) : null}
    </PublicPage>
  );
}
