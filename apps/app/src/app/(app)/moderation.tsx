import type { AbuseReportInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { ActionButton, Empty, Load, Page, Row } from '../../components/kit';
import { Card, Text } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Moderation() {
  const { membership } = useAppContext();
  const reports = useApi<AbuseReportInfo[]>(membership ? `/v1/orgs/${membership.organizationId}/reports` : null);
  if (!membership) return <Redirect href="/" />;
  return (
    <Page title={t('nav.moderation')}>
      <Load query={reports}>
        {(list) =>
          list.length ? (
            list.map((r) => (
              <Card key={r.id} title={r.authorName}>
                <Text>{r.body}</Text>
                <Text muted>{`${r.reporterName}: ${r.reason}`}</Text>
                <Row>
                  <ActionButton title={t('moderation.hide')} confirm run={() => api('POST', `/v1/reports/${r.id}/resolve`, { hide: true })} />
                  <ActionButton title={t('moderation.dismiss')} run={() => api('POST', `/v1/reports/${r.id}/resolve`, { hide: false })} />
                </Row>
              </Card>
            ))
          ) : (
            <Empty text={t('moderation.empty')} />
          )
        }
      </Load>
    </Page>
  );
}
