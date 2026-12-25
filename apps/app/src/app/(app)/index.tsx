import type { HorseSummary } from '@eq/contracts';
import { t } from '@eq/i18n';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Empty, Item, label, Load, Page } from '../../components/kit';
import { Card, TextLink } from '../../components/ui';
import { useApi, useMe } from '../../lib/api';
import { useAppContext } from '../../lib/context';

export default function Home() {
  const me = useMe();
  const horses = useApi<HorseSummary[]>('/v1/horses');
  const { membership } = useAppContext();
  // Onboarding proponujemy raz na uruchomienie, nie blokujemy nim aplikacji.
  const [offered] = useState(() => !Home.offered);

  return (
    <Load query={me}>
      {(data) => {
        const fresh = !data.intent && !data.memberships.length && horses.data?.length === 0;
        if (fresh && offered) {
          Home.offered = true;
          return <Redirect href="/onboarding" />;
        }
        return (
          <Page title={t('home.greeting', { name: data.user.name })}>
            {data.invitations ? (
              <Card title={t('nav.invitations')}>
                <Item title={t('home.invitations', { count: data.invitations })} href="/invitations" />
              </Card>
            ) : null}
            {membership ? (
              <Card title={membership.organizationName}>
                <Item
                  title={label('enum.role', membership.role)}
                  subtitle={t('home.openOrganization')}
                  href="/organization"
                />
              </Card>
            ) : null}
            <Card title={t('nav.horses')}>
              <Load query={horses}>
                {(list) =>
                  list.length ? (
                    list.slice(0, 5).map((h) => (
                      <Item
                        key={h.id}
                        title={h.name}
                        subtitle={h.organizations.join(', ') || null}
                        href={`/horses/${h.id}`}
                      />
                    ))
                  ) : (
                    <Empty text={t('horses.empty')} />
                  )
                }
              </Load>
              <TextLink href="/horses?add=1">{t('horses.add')}</TextLink>
            </Card>
          </Page>
        );
      }}
    </Load>
  );
}
Home.offered = false;
