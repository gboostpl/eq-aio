import { contactSchema, profileSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { FormField, SubmitRow, useZodForm } from '../../components/form';
import { Columns2, Form, Load, Page } from '../../components/kit';
import { Card, Notice, Text } from '../../components/ui';
import { api, useMe } from '../../lib/api';
import { authClient } from '../../lib/auth-client';
import { call } from '../../lib/errors';

function ProfileForm({ name, email }: { name: string; email: string }) {
  const queryClient = useQueryClient();
  const { form, mutation, submit } = useZodForm(profileSchema, { name }, async (values) => {
    await call(authClient.updateUser(values));
    await queryClient.invalidateQueries({ queryKey: ['api'] });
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
  const me = useMe();
  if (!session) return null;
  return (
    <Page title={t('profile.title')}>
      <Columns2
        main={
          <Card title={t('profile.contact')}>
            <Text variant="caption" muted>{t('profile.contactHint')}</Text>
            <Load query={me}>
              {(data) => (
                <Form
                  schema={contactSchema}
                  initial={data}
                  fields={[
                    { name: 'phone', label: t('org.phone') },
                    { name: 'emergencyName', label: t('profile.emergencyName') },
                    { name: 'emergencyPhone', label: t('profile.emergencyPhone') },
                  ]}
                  submitLabel={t('profile.save')}
                  success={t('profile.saved')}
                  submit={(v) => api('PUT', '/v1/me/contact', v)}
                />
              )}
            </Load>
          </Card>
        }
        aside={<ProfileForm key={session.user.id} name={session.user.name} email={session.user.email} />}
      />
    </Page>
  );
}
