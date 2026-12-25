import { resetPasswordSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { AuthLayout } from '../components/auth-layout';
import { FormField, SubmitRow, useZodForm } from '../components/form';
import { Notice, TextLink } from '../components/ui';
import { authClient } from '../lib/auth-client';
import { call } from '../lib/errors';

export default function ResetPassword() {
  const { token, error } = useLocalSearchParams<{ token?: string; error?: string }>();
  const { form, mutation, submit } = useZodForm(
    resetPasswordSchema,
    { password: '' },
    async ({ password }) => {
      await call(authClient.resetPassword({ newPassword: password, token }));
      // Reset unieważnia wszystkie sesje – odśwież także stan tego urządzenia.
      await authClient.getSession({ query: { disableCookieCache: true } });
    },
  );

  return (
    <AuthLayout title={t('auth.reset.title')}>
      {mutation.isSuccess ? (
        <Notice tone="success">{t('auth.reset.done')}</Notice>
      ) : error || !token ? (
        <>
          <Notice tone="error">{t('auth.reset.invalid')}</Notice>
          <TextLink href="/forgot-password">{t('auth.reset.again')}</TextLink>
        </>
      ) : (
        <>
          <FormField
            control={form.control}
            name="password"
            label={t('field.newPassword')}
            hint={t('field.passwordHint')}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            onSubmitEditing={submit}
          />
          <SubmitRow
            title={t('auth.reset.submit')}
            onPress={submit}
            pending={mutation.isPending}
            error={mutation.error}
          />
        </>
      )}
      <TextLink href="/">{t('auth.backToLogin')}</TextLink>
    </AuthLayout>
  );
}
