import { faultSchema } from '@eq/contracts';
import { t } from '@eq/i18n';
import { api } from '../lib/api';
import { Expander, Form } from './kit';
import { Card } from './ui';

export function FaultForm({ orgId, target, title }: { orgId: string; target: { assetId?: string; paddockId?: string }; title: string }) {
  return (
    <Expander title={title}>
      {(close) => (
        <Card>
          <Form
            raw
            schema={faultSchema}
            fields={[
              { name: 'title', label: t('assets.title') },
              { name: 'description', label: t('assets.description'), type: 'multiline' },
              { name: 'blocksUse', label: t('assets.blocks'), type: 'switch' },
              { name: 'until', label: t('assets.until'), placeholder: t('common.dateFormat') },
            ]}
            submitLabel={t('assets.report')}
            submit={(v) => api('POST', `/v1/orgs/${orgId}/faults`, { ...(v as object), ...target })}
            onDone={close}
          />
        </Card>
      )}
    </Expander>
  );
}
