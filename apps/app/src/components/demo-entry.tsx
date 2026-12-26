import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { authClient } from '../lib/auth-client';
import { demoAccounts, demoPassword } from '../lib/demo';
import { useTheme } from '../lib/theme';
import { Button, Notice, Text } from './ui';

/** Wejście do podglądu jednym kliknięciem – tylko w buildzie demonstracyjnym. */
export function DemoEntry() {
  const { colors } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  return (
    <View style={{ gap: spacing.sm, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, borderRadius: radius.lg, padding: spacing.md }}>
      <Text variant="caption" muted>{t('demo.enter')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {demoAccounts.map((a) => (
          <Button
            key={a.email}
            compact
            variant="secondary"
            title={t(a.role)}
            busy={busy === a.email}
            onPress={() => {
              setBusy(a.email);
              void authClient.signIn.email({ email: a.email, password: demoPassword }).then((r) => {
                setBusy(null);
                setError(Boolean(r.error));
              });
            }}
          />
        ))}
      </View>
      {error ? <Notice tone="error">{t('demo.failed')}</Notice> : null}
    </View>
  );
}
