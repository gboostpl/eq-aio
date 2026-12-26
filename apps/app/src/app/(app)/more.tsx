import { t } from '@eq/i18n';
import { router } from 'expo-router';
import { Chips, Item, Page } from '../../components/kit';
import { Card } from '../../components/ui';
import { useAppContext } from '../../lib/context';
import { navFor, navGroups } from '../../lib/modules';

export default function More() {
  const { membership, memberships, select } = useAppContext();
  return (
    <Page title={t('nav.more')}>
      {memberships.length ? (
        <Card title={t('context.title')}>
          <Chips
            items={[
              { value: '', label: t('context.personal') },
              ...memberships.map((m) => ({ value: m.organizationId, label: m.organizationName })),
            ]}
            value={membership?.organizationId ?? ''}
            onChange={(value) => {
              select(value || null);
              router.dismissTo('/');
            }}
          />
        </Card>
      ) : null}
      {navGroups.map((group) => {
        const entries = navFor(membership).filter((item) => item.group === group);
        return entries.length ? (
          <Card key={group} title={t(`nav.group.${group}`)}>
            {entries.map((item) => (
              <Item key={item.href} title={t(item.label)} href={item.href} icon={item.icon} />
            ))}
          </Card>
        ) : null;
      })}
    </Page>
  );
}
