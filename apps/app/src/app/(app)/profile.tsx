import { profileSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { FormField, SubmitRow, useZodForm } from '../../components/form';
import { Card, Notice, Screen, Text } from '../../components/ui';
import { authClient } from '../../lib/auth-client';
import { call } from '../../lib/errors';

function ProfileForm({ name, email }: { name: string; email: string }) {
  const queryClient = useQueryClient();
  const { form, mutation, submit } = useZodForm(profileSchema, { name }, async (values) => {
    await call(authClient.updateUser(values));
    await queryClient.invalidateQueries({ queryKey: ['me'] });
  });

  return (
    <Card>
      <FormField control={form.control} name="name" label={t('field.name')} autoComplete="name" />
      <Text muted>
        {t('field.email')}: {email}
      </Text>
      {mutation.isSuccess ? <Notice tone="success">{t('profile.saved')}</Notice> : null}
      <SubmitRow
        title={t('profile.save')}
        onPress={submit}
        pending={mutation.isPending}
        error={mutation.error}
      />
    </Card>
  );
}

export default function Profile() {
  const { data: session } = authClient.useSession();
  if (!session) return null;
  return (
    <Screen>
      <Text variant="title">{t('profile.title')}</Text>
      <ProfileForm key={session.user.id} name={session.user.name} email={session.user.email} />
    </Screen>
  );
}
