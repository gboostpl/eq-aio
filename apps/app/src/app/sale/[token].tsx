import { t } from '@eq/i18n';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';
import { ActionButton, Info, label, Load, Page } from '../../components/kit';
import { money } from '../../components/money';
import { Card, Text } from '../../components/ui';
import { api } from '../../lib/api';
import { fileUrl } from '../../lib/files';

type Offer = {
  horse: { name: string | null; breed: string | null; sex: string | null; birthDate: string | null; color: string | null; heightCm: number | null; ueln: string | null };
  priceGrosze: number | null;
  description: string | null;
  pedigree: { path: string; name: string }[];
  results: { date: string; name: string; className: string; place: number | null }[];
  documents: { title: string; url: string }[];
  expiresAt: string;
};

export default function SaleView() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const query = useQuery({ queryKey: ['sale', token], queryFn: () => api<Offer>('GET', `/v1/public/sale/${token}`), retry: false });
  return (
    <Load query={query}>
      {(d) => (
        <Page title={d.horse.name ?? t('own.offer')}>
          <Card>
            <Info name={t('horse.breed')} value={d.horse.breed} />
            <Info name={t('horse.sex')} value={d.horse.sex ? label('enum.sex', d.horse.sex) : null} />
            <Info name={t('horse.birthDate')} value={d.horse.birthDate} />
            <Info name={t('horse.color')} value={d.horse.color} />
            <Info name={t('horse.height')} value={d.horse.heightCm} />
            <Info name={t('horse.ueln')} value={d.horse.ueln} />
            <Info name={t('billing.amount')} value={money(d.priceGrosze)} />
            {d.description ? <Text>{d.description}</Text> : null}
          </Card>
          {d.pedigree.length ? (
            <Card title={t('own.pedigree')}>
              {d.pedigree.map((n) => (
                <Info key={n.path} name={n.path.split('').map((c) => (c === 'S' ? t('own.sire') : t('own.dam'))).join(' → ')} value={n.name} />
              ))}
            </Card>
          ) : null}
          {d.results.length ? (
            <Card title={t('sport.tab.results')}>
              {d.results.map((r) => (
                <Info key={`${r.date}${r.name}${r.className}`} name={`${r.date} · ${r.name} · ${r.className}`} value={r.place} />
              ))}
            </Card>
          ) : null}
          {d.documents.map((doc) => (
            <ActionButton key={doc.url} title={doc.title} run={() => Linking.openURL(fileUrl(doc.url))} />
          ))}
          <Text variant="caption" muted>{`${t('ride.until')} ${d.expiresAt.slice(0, 10)}`}</Text>
        </Page>
      )}
    </Load>
  );
}
