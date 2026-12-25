import { t } from '@eq/i18n';
import { Screen, Text, TextLink } from '../components/ui';

export default function NotFound() {
  return (
    <Screen narrow>
      <Text variant="heading">{t('common.notFound')}</Text>
      <TextLink href="/">{t('common.goHome')}</TextLink>
    </Screen>
  );
}
