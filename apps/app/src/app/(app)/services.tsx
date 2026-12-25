import type { HorseSummary, ServiceOrderInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Empty, Item, Load, Page } from '../../components/kit';
import { Order } from '../../components/orders';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Services() {
  const { membership } = useAppContext();
  const manage = membership?.permissions.includes('stable.manage');
  const orders = useApi<ServiceOrderInfo[]>(manage ? `/v1/orgs/${membership!.organizationId}/orders` : null);
  const horses = useApi<HorseSummary[]>(manage ? null : '/v1/horses');

  return (
    <Page title={t('nav.services')}>
      {manage ? (
        <Load query={orders}>
          {(list) =>
            list.length ? (
              list.map((o) => <Order key={o.id} order={o} organizationId={membership!.organizationId} decide />)
            ) : (
              <Empty text={t('services.empty')} />
            )
          }
        </Load>
      ) : (
        <Card>
          <Text muted>{t('services.pickHorse')}</Text>
          <Load query={horses}>
            {(list) => (
              <>
                {list
                  .filter((h) => h.relationship && h.organizations.length)
                  .map((h) => (
                    <Item key={h.id} title={h.name} subtitle={h.organizations.join(', ')} href={`/horses/${h.id}?tab=services`} />
                  ))}
              </>
            )}
          </Load>
        </Card>
      )}
    </Page>
  );
}
