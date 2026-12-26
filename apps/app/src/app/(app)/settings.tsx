import { changePasswordSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AccountData, NotificationPreferences } from '../../components/account-cards';
import { FormField, SubmitRow, useZodForm } from '../../components/form';
import { Chips, Columns2, Expander, Page, Row } from '../../components/kit';
import { Button, Card, Notice } from '../../components/ui';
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
    <Page title={t('settings.title')}>
      <Columns2
        main={
          <>
            <NotificationPreferences />
            <AccountData />
          </>
        }
        aside={
          <>
            <Card title={t('settings.theme')}>
              <Chips items={modes.map((value) => ({ value, label: t(`settings.theme.${value}`) }))} value={mode} onChange={setMode} />
            </Card>

            <Card title={t('settings.security')}>
              {password.mutation.isSuccess ? <Notice tone="success">{t('settings.password.done')}</Notice> : null}
              {revoke.isSuccess ? <Notice tone="success">{t('settings.sessions.done')}</Notice> : null}
              <Row>
                <Expander title={t('settings.password')} icon="key-outline">
                  {() => (
                    <>
                      <FormField control={password.form.control} name="currentPassword" label={t('field.currentPassword')} secureTextEntry autoComplete="current-password" />
                      <FormField control={password.form.control} name="newPassword" label={t('field.newPassword')} hint={t('field.passwordHint')} secureTextEntry autoComplete="new-password" />
                      {password.mutation.isSuccess ? <Notice tone="success">{t('settings.password.done')}</Notice> : null}
                      <SubmitRow title={t('settings.password.submit')} onPress={password.submit} pending={password.mutation.isPending} error={password.mutation.error} />
                    </>
                  )}
                </Expander>
                <Button title={t('settings.sessions.revoke')} variant="secondary" busy={revoke.isPending} onPress={() => revoke.mutate()} />
              </Row>
              {revoke.error ? <Notice tone="error">{revoke.error.message}</Notice> : null}
            </Card>

            {logout.error ? <Notice tone="error">{logout.error.message}</Notice> : null}
            <Row>
              <Button title={t('settings.logout')} icon="log-out-outline" variant="secondary" busy={logout.isPending} onPress={() => logout.mutate()} />
            </Row>
          </>
        }
      />
    </Page>
  );
}
