import { signUpSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useMutation } from '@tanstack/react-query';
import { AuthLayout } from '../../components/auth-layout';
import { emailProps, FormField, SubmitRow, useZodForm } from '../../components/form';
import { Button, Notice, TextLink } from '../../components/ui';
import { usePublicConfig } from '../../lib/api';
import { authClient } from '../../lib/auth-client';
import { call } from '../../lib/errors';
import { appUrl } from '../../lib/links';

export default function Register() {
  const config = usePublicConfig();
  const callbackURL = appUrl('/login?verified=1');
  const { form, mutation, submit } = useZodForm(
    signUpSchema,
    { name: '', email: '', password: '' },
    (values) => call(authClient.signUp.email({ ...values, callbackURL })),
  );
  const resend = useMutation({
    mutationFn: (email: string) =>
      call(authClient.sendVerificationEmail({ email, callbackURL })),
  });

  // Bez wysyłki e-mail serwer loguje od razu po rejestracji i ten ekran znika.
  if (mutation.isSuccess && config.data?.emailEnabled) {
    const email = mutation.variables.email;
    return (
      <AuthLayout title={t('auth.register.title')}>
        <Notice tone="success">{t('auth.register.checkEmail', { email })}</Notice>
        {resend.isSuccess ? <Notice tone="success">{t('auth.register.resent')}</Notice> : null}
        {resend.error ? <Notice tone="error">{resend.error.message}</Notice> : null}
        <Button
          title={t('auth.register.resend')}
          variant="secondary"
          busy={resend.isPending}
          onPress={() => resend.mutate(email)}
        />
        <TextLink href="/login">{t('auth.backToLogin')}</TextLink>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('auth.register.title')}>
      <FormField control={form.control} name="name" label={t('field.name')} autoComplete="name" />
      <FormField control={form.control} name="email" label={t('field.email')} {...emailProps} />
      <FormField
        control={form.control}
        name="password"
        label={t('field.password')}
        hint={t('field.passwordHint')}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        onSubmitEditing={submit}
      />
      <SubmitRow
        title={t('auth.register.submit')}
        onPress={submit}
        pending={mutation.isPending}
        error={mutation.error}
      />
      <TextLink href="/login">{t('auth.register.hasAccount')}</TextLink>
    </AuthLayout>
  );
}
