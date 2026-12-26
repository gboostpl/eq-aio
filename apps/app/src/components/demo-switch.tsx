import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useMe } from '../lib/api';
import { authClient } from '../lib/auth-client';
import { useAppContext } from '../lib/context';
import { DEMO, demoAccounts, demoPassword, type DemoAccount } from '../lib/demo';
import { useLayout } from '../lib/layout';
import { useTheme } from '../lib/theme';
import { Avatar, Item } from './kit';
import { Icon, Notice, Sheet, Text, type PressState } from './ui';

/** Dyskretne oznaczenie trybu demonstracyjnego z przełącznikiem ról. */
export function DemoSwitch() {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const me = useMe();
  const client = useQueryClient();
  const { select } = useAppContext();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!DEMO) return null;

  const active = demoAccounts.find((a) => a.email === me.data?.user.email);
  const enter = async (account: DemoAccount) => {
    setError(null);
    const result = await authClient.signIn.email({ email: account.email, password: demoPassword });
    if (result.error) return setError(t('demo.failed'));
    client.removeQueries({ queryKey: ['api'] });
    const fresh = await client.fetchQuery<{ memberships: { organizationId: string }[] }>({ queryKey: ['api', '/v1/me'], queryFn: async () => (await import('../lib/api')).api('GET', '/v1/me') });
    select(account.inStable ? (fresh.memberships[0]?.organizationId ?? null) : null);
    setOpen(false);
    router.dismissTo('/');
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('demo.switch')}
        onPress={() => setOpen(true)}
        style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: hovered ? colors.subtle : 'transparent', marginRight: spacing.xs })}
      >
        <Icon name="eye-outline" size={13} />
        <Text variant="caption" muted numberOfLines={1}>{desktop && active ? `Demo · ${t(active.role)}` : 'Demo'}</Text>
      </Pressable>
      <Sheet open={open} title={t('demo.switch')} onClose={() => setOpen(false)}>
        <Text muted>{t('demo.hint')}</Text>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <View>
          {demoAccounts.map((a) => (
            <Item key={a.email} title={t(a.role)} subtitle={a.name} left={<Avatar name={a.name} size={32} />} selected={a === active} onPress={() => void enter(a)} />
          ))}
        </View>
      </Sheet>
    </>
  );
}
