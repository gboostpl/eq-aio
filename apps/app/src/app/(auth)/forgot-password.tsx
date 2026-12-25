import { emailSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { AuthLayout } from '../../components/auth-layout';
import { emailProps, FormField, SubmitRow, useZodForm } from '../../components/form';
import { ErrorState, Loading, Notice, TextLink } from '../../components/ui';
import { usePublicConfig } from '../../lib/api';
import { authClient } from '../../lib/auth-client';
import { call } from '../../lib/errors';
import { appUrl } from '../../lib/links';

export default function ForgotPassword() {
  const config = usePublicConfig();
  const { form, mutation, submit } = useZodForm(emailSchema, { email: '' }, ({ email }) =>
    call(authClient.requestPasswordReset({ email, redirectTo: appUrl('/reset-password') })),
  );

  return (
    <AuthLayout title={t('auth.forgot.title')}>
      {config.isPending ? (
        <Loading />
      ) : config.error ? (
        <ErrorState message={config.error.message} onRetry={() => void config.refetch()} />
      ) : !config.data.emailEnabled ? (
        <Notice tone="error">{t('auth.forgot.unavailable')}</Notice>
      ) : mutation.isSuccess ? (
        <Notice tone="success">{t('auth.forgot.sent', { email: mutation.variables.email })}</Notice>
      ) : (
        <>
          <FormField
            control={form.control}
            name="email"
            label={t('field.email')}
            onSubmitEditing={submit}
            {...emailProps}
          />
          <SubmitRow
            title={t('auth.forgot.submit')}
            onPress={submit}
            pending={mutation.isPending}
            error={mutation.error}
          />
        </>
      )}
      <TextLink href="/login">{t('auth.backToLogin')}</TextLink>
    </AuthLayout>
  );
}
