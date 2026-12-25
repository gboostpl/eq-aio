import type { HistoryEntry } from '@eq/contracts';
import { isMessageKey, locale, t } from '@eq/i18n';
import { useApi } from '../lib/api';
import { Empty, Item, Load } from './kit';
import { Card } from './ui';

export function History({ path }: { path: string }) {
  const history = useApi<HistoryEntry[]>(path);
  return (
    <Card>
      <Load query={history}>
        {(list) =>
          list.length ? (
            list.map((h) => {
              const key = `audit.${h.action}`;
              return (
                <Item
                  key={h.id}
                  title={isMessageKey(key) ? t(key) : h.action}
                  subtitle={[new Date(h.createdAt).toLocaleString(locale), h.actorName, h.detail].filter(Boolean).join(' · ')}
                />
              );
            })
          ) : (
            <Empty text={t('records.empty')} />
          )
        }
      </Load>
    </Card>
  );
}
