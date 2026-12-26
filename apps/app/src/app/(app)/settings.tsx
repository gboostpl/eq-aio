import { changePasswordSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { AccountData, NotificationPreferences } from '../../components/account-cards';
import { FormField, SubmitRow, useZodForm } from '../../components/form';
import { Button, Card, Notice, Screen, Text } from '../../components/ui';
import { authClient } from '../../lib/auth-client';
import { call } from '../../lib/errors';
import { useTheme, type ThemeMode } from '../../lib/theme';

const modes: ThemeMode[] = ['system', 'light', 'dark'];

export default function Settings() {
  const { mode, setMode } = useTheme();
  const queryClient = useQueryClient();
  const refreshMe = () => queryClient.invalidateQueries({ queryKey: ['api'] });

  const password = useZodForm(
    changePasswordSchema,
    { currentPassword: '', newPassword: '' },
    async (values) => {
      await call(authClient.changePassword({ ...values, revokeOtherSessions: true }));
      password.form.reset();
      await refreshMe();
    },
  );
  const revoke = useMutation({
    mutationFn: async () => {
      await call(authClient.revokeOtherSessions());
      await refreshMe();
    },
  });
  // Po sukcesie strażnik nawigacji sam przenosi na ekran logowania.
  const logout = useMutation({ mutationFn: () => call(authClient.signOut()) });

  return (
    <Screen>
      <Text variant="title">{t('settings.title')}</Text>

      <Card title={t('settings.theme')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {modes.map((value) => (
            <Button
              key={value}
              title={t(`settings.theme.${value}`)}
              variant={mode === value ? 'primary' : 'secondary'}
              onPress={() => setMode(value)}
            />
          ))}
        </View>
      </Card>

      <NotificationPreferences />

      <Card title={t('settings.password')}>
        <FormField
          control={password.form.control}
          name="currentPassword"
          label={t('field.currentPassword')}
          secureTextEntry
          autoComplete="current-password"
        />
        <FormField
          control={password.form.control}
          name="newPassword"
          label={t('field.newPassword')}
          hint={t('field.passwordHint')}
          secureTextEntry
          autoComplete="new-password"
        />
        {password.mutation.isSuccess ? (
          <Notice tone="success">{t('settings.password.done')}</Notice>
        ) : null}
        <SubmitRow
          title={t('settings.password.submit')}
          onPress={password.submit}
          pending={password.mutation.isPending}
          error={password.mutation.error}
        />
      </Card>

      <Card title={t('settings.sessions')}>
        {revoke.isSuccess ? <Notice tone="success">{t('settings.sessions.done')}</Notice> : null}
        <SubmitRow
          title={t('settings.sessions.revoke')}
          onPress={() => revoke.mutate()}
          pending={revoke.isPending}
          error={revoke.error}
        />
      </Card>

      <AccountData />

      {logout.error ? <Notice tone="error">{logout.error.message}</Notice> : null}
      <Button
        title={t('settings.logout')}
        variant="secondary"
        busy={logout.isPending}
        onPress={() => logout.mutate()}
      />
    </Screen>
  );
}
