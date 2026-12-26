import { preferencesSchema, type Preferences } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { api, useApi } from '../lib/api';
import { registerPush } from '../lib/push';
import { saveText } from '../lib/save';
import { ActionButton, Form, Item, Load } from './kit';
import { dateTime } from './money';
import { Card, Notice, Text } from './ui';

export function NotificationPreferences() {
  const preferences = useApi<Preferences>('/v1/me/preferences');
  const [push, setPush] = useState<string | null>(null);
  return (
    <Card title={t('prefs.title')}>
      <Text muted>{t('prefs.hint')}</Text>
      <Load query={preferences}>
        {(data) => (
          <Form
            raw
            schema={preferencesSchema}
            initial={data}
            fields={[
              { name: 'emailNotifications', label: t('prefs.email'), type: 'switch' },
              { name: 'pushNotifications', label: t('prefs.push'), type: 'switch' },
              { name: 'quietFrom', label: t('prefs.quietFrom'), placeholder: '22:00' },
              { name: 'quietTo', label: t('prefs.quietTo'), placeholder: '07:00' },
            ]}
            submitLabel={t('profile.save')}
            success={t('profile.saved')}
            submit={(v) => api('PUT', '/v1/me/preferences', v)}
          />
        )}
      </Load>
      <ActionButton title={t('prefs.enableDevice')} run={async () => setPush(await registerPush())} />
      {push ? <Notice tone={push === 'ok' ? 'success' : 'info'}>{t(`prefs.push.${push as 'ok' | 'denied' | 'unavailable'}`)}</Notice> : null}
    </Card>
  );
}

export function AccountData() {
  const request = useApi<{ requestedAt: string | null }>('/v1/me/deletion-request');
  return (
    <>
      <Card title={t('account.data')}>
        <ActionButton
          title={t('account.export')}
          run={async () => saveText('eq-aio-moje-dane.json', JSON.stringify(await api('GET', '/v1/me/export'), null, 2))}
        />
        <Text muted>{t('account.deleteHint')}</Text>
        {request.data?.requestedAt ? (
          <>
            <Notice>{t('account.deleteRequested', { at: dateTime(request.data.requestedAt) })}</Notice>
            <ActionButton title={t('account.deleteWithdraw')} run={() => api('DELETE', '/v1/me/deletion-request')} />
          </>
        ) : (
          <ActionButton title={t('account.delete')} confirm run={() => api('POST', '/v1/me/deletion-request')} />
        )}
      </Card>
      <Card title={t('legal.title')}>
        <Item icon="help-circle-outline" title={t('legal.support')} onPress={() => router.push('/legal/support')} />
        <Item icon="lock-closed-outline" title={t('legal.privacy')} onPress={() => router.push('/legal/privacy')} />
        <Item icon="document-text-outline" title={t('legal.terms')} onPress={() => router.push('/legal/terms')} />
        <Item icon="trash-outline" title={t('legal.deletion')} onPress={() => router.push('/account-deletion')} />
      </Card>
    </>
  );
}
