import { t } from '@eq/i18n';
import { spacing } from '@eq/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { View } from 'react-native';
import { api } from '../lib/api';
import { AppError } from '../lib/errors';
import { discard, flush, useOffline, type Queued } from '../lib/offline';
import { useTheme } from '../lib/theme';
import { Button, Icon, Text } from './ui';

async function send(item: Queued) {
  try {
    await api('POST', item.path, item.body);
    return 'sent' as const;
  } catch (error) {
    if (error instanceof AppError && (error.code === 'NETWORK' || error.code === 'SESSION')) return 'retry' as const;
    return { error: (error as Error).message };
  }
}

/** Brak sieci i niewysłane potwierdzenia są zawsze widoczne. */
export function OfflineBanner() {
  const { colors } = useTheme();
  const { offline, queue } = useOffline();
  const queryClient = useQueryClient();
  const waiting = queue.filter((q) => !q.error);
  const failed = queue.filter((q) => q.error);
  const retry = async () => {
    const sent = await flush(send);
    if (sent || offline) await queryClient.invalidateQueries({ queryKey: ['api'] });
  };
  useEffect(() => {
    if (!offline && !waiting.length) return;
    void retry();
    const timer = setInterval(() => void retry(), 15_000);
    return () => clearInterval(timer);
  }, [offline, waiting.length > 0]);

  if (!offline && !queue.length) return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: colors.dangerSurface, padding: spacing.md, gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name={offline ? 'cloud-offline-outline' : 'sync-outline'} color={colors.danger} />
        <Text variant="label" style={{ flex: 1, color: colors.danger }}>
          {[offline ? t('offline.banner') : null, waiting.length ? t('offline.waiting', { count: waiting.length }) : null].filter(Boolean).join(' ')}
        </Text>
        <Button title={t('common.retry')} variant="secondary" onPress={() => void retry()} />
      </View>
      {failed.map((q) => (
        <View key={q.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text style={{ flex: 1 }}>{`${q.title}: ${q.error}`}</Text>
          <Button title={t('offline.discard')} variant="secondary" onPress={() => void discard(q.id)} />
        </View>
      ))}
    </View>
  );
}
