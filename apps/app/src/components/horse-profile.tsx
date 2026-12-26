import { blockSchema, horseSchema, requestStaySchema, type HorseDetail } from '@eq/contracts';
import { t } from '@eq/i18n';
import { radius } from '@eq/ui';
import { Image } from 'react-native';
import { api } from '../lib/api';
import { fileUrl, hasCamera, openFile, pickFile } from '../lib/files';
import { horseFields } from './horse-form';
import { ActionButton, Expander, Form, Info, label, Row } from './kit';
import { categoryField } from './category-field';
import { Card } from './ui';

export async function upload(path: string, source: 'file' | 'image' | 'camera' | 'media', fields: Record<string, string> = {}) {
  const file = await pickFile(source);
  if (!file) return false;
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file.part, file.name);
  await api('POST', path, form);
  return true;
}

export function HorseProfile({ horse }: { horse: HorseDetail }) {
  const canEdit = horse.write.includes('BASIC');
  return (
    <>
      <Card>
        {horse.photoUrl ? (
          <Image
            source={{ uri: fileUrl(horse.photoUrl) }}
            style={{ width: '100%', height: 220, borderRadius: radius.md }}
            resizeMode="cover"
            accessibilityLabel={horse.name}
          />
        ) : null}
        <Info name={t('horse.breed')} value={horse.breed} />
        <Info name={t('horse.sex')} value={horse.sex ? label('enum.sex', horse.sex) : null} />
        <Info name={t('horse.birthDate')} value={horse.birthDate} />
        <Info name={t('horse.color')} value={horse.color} />
        <Info name={t('horse.height')} value={horse.heightCm} />
        <Info name={t('horse.weight')} value={horse.weightKg} />
        <Info name={t('horse.ueln')} value={horse.ueln} />
        <Info name={t('horse.chip')} value={horse.chip} />
        <Info name={t('horse.passport')} value={horse.passport} />
        <Info name={t('horse.privateNotes')} value={horse.privateNotes} />
        <Info name={t('horse.stable')} value={horse.organizations.join(', ')} />
        {canEdit ? (
          <Row>
            <ActionButton
              title={t('horse.addPhoto')}
              run={() => upload(`/v1/horses/${horse.id}/photo`, 'image')}
            />
            {hasCamera ? (
              <ActionButton
                title={t('files.camera')}
                run={() => upload(`/v1/horses/${horse.id}/photo`, 'camera')}
              />
            ) : null}
          </Row>
        ) : null}
      </Card>
      {canEdit ? (
        <Expander title={t('horse.edit')}>
          {(close) => (
            <Card>
              <Form
                schema={horseSchema}
                initial={horse}
                fields={horseFields({ identity: horse.write.includes('IDENTITY'), notes: horse.isOwner })}
                submitLabel={t('profile.save')}
                submit={(v) => api('PUT', `/v1/horses/${horse.id}`, v)}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      {horse.write.includes('CARE') ? (
        <Expander title={t('horse.restrict')}>
          {(close) => (
            <Card>
              <Form
                schema={blockSchema}
                fields={[
                  { name: 'start', label: t('absences.from'), placeholder: t('common.dateTimeFormat') },
                  { name: 'end', label: t('booking.end'), placeholder: t('common.dateTimeFormat') },
                  { name: 'reason', label: t('resources.reason'), hint: t('resources.reasonHint') },
                ]}
                submitLabel={t('profile.save')}
                success={t('profile.saved')}
                submit={(v) => api('POST', '/v1/blocks', { ...v, horseId: horse.id })}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      {horse.canShare ? (
        <Expander title={t('stays.join')}>
          {() => (
            <Card>
              <Form
                schema={requestStaySchema}
                initial={{ read: ['BASIC', 'CARE', 'HEALTH', 'CONTACTS'], write: ['CARE', 'HEALTH'] }}
                fields={[
                  { name: 'joinCode', label: t('org.joinCode') },
                  categoryField('read', t('access.read')),
                  categoryField('write', t('access.write')),
                ]}
                submitLabel={t('stays.request')}
                success={t('stays.requested')}
                submit={(v) => api('POST', `/v1/horses/${horse.id}/stays`, v)}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      {horse.isOwner ? (
        <ActionButton
          title={t('horse.export')}
          run={() => openFile(async () => ({ url: '/v1/me/export' }))}
        />
      ) : null}
    </>
  );
}
