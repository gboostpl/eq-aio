import { signInSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useLocalSearchParams } from 'expo-router';
import { AuthLayout } from '../../components/auth-layout';
import { emailProps, FormField, SubmitRow, useZodForm } from '../../components/form';
import { Notice, TextLink } from '../../components/ui';
import { authClient } from '../../lib/auth-client';
import { call, errorMessage } from '../../lib/errors';
import { appUrl } from '../../lib/links';

export default function Login() {
  // Better Auth po kliknięciu linku weryfikacyjnego wraca z ?verified=1 lub ?error=KOD.
  const { verified, error } = useLocalSearchParams<{ verified?: string; error?: string }>();
  const { form, mutation, submit } = useZodForm(
    signInSchema,
    { email: '', password: '' },
    (values) =>
      call(authClient.signIn.email({ ...values, callbackURL: appUrl('/login?verified=1') })),
  );

  return (
    <AuthLayout title={t('auth.login.title')}>
      {error ? (
        <Notice tone="error">{errorMessage({ code: error.toUpperCase() })}</Notice>
      ) : verified ? (
        <Notice tone="success">{t('auth.login.verified')}</Notice>
      ) : null}
      <FormField control={form.control} name="email" label={t('field.email')} {...emailProps} />
      <FormField
        control={form.control}
        name="password"
        label={t('field.password')}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
      />
      <SubmitRow
        title={t('auth.login.submit')}
        onPress={submit}
        pending={mutation.isPending}
        error={mutation.error}
      />
      <TextLink href="/forgot-password">{t('auth.login.forgot')}</TextLink>
      <TextLink href="/register">{t('auth.login.noAccount')}</TextLink>
    </AuthLayout>
  );
}
