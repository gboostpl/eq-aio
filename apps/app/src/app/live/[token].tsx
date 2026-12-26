import { t } from '@eq/i18n';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Info, label, Load, Page } from '../../components/kit';
import { dateTime } from '../../components/money';
import { RouteMap } from '../../components/route-map';
import { Card, Notice } from '../../components/ui';
import { api } from '../../lib/api';

type Live = { name: string; status: string; returnAt: string | null; expiresAt: string; position: { lat: number; lng: number; accuracy: number | null; at: string } | null };

/** Podgląd dla osoby z linkiem: ostatnia zapisana pozycja, nie obraz „na żywo”. */
export default function LiveView() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const query = useQuery({ queryKey: ['live', token], queryFn: () => api<Live>('GET', `/v1/public/live/${token}`), refetchInterval: 15_000, retry: false });
  return (
    <Load query={query}>
      {(d) => (
        <Page title={d.name}>
          <Card>
            <Info name={t('ride.status')} value={label('enum.ride', d.status)} />
            <Info name={t('ride.lastUpdate')} value={d.position ? dateTime(d.position.at) : t('ride.noPosition')} />
            <Info name={t('ride.returnAt')} value={d.returnAt ? dateTime(d.returnAt) : null} />
            <Info name={t('ride.until')} value={dateTime(d.expiresAt)} />
          </Card>
          {d.position ? <RouteMap segments={[[[d.position.lat, d.position.lng]]]} /> : null}
          {d.position ? <Info name={t('ride.coords')} value={`${d.position.lat.toFixed(5)}, ${d.position.lng.toFixed(5)}`} /> : null}
          <Notice>{t('ride.limits')}</Notice>
        </Page>
      )}
    </Load>
  );
}
