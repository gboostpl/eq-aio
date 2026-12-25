import type { CalendarItem, ResourceInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { radius, spacing } from '@eq/ui';
import { router, type Href } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { useTheme } from '../lib/theme';
import { time } from './money';
import { Text } from './ui';

const HOUR = 48;
const COLUMN = 160;

/** Grafik obiektu na dzień (desktop/tablet): kolumny = zasoby, pionowo godziny. */
export function Schedule({ items, resources }: { items: CalendarItem[]; resources: ResourceInfo[] }) {
  const { colors } = useTheme();
  const minutes = (iso: string) => {
    const [h, m] = time(iso).split(':').map(Number);
    return h! * 60 + m!;
  };
  const booked = items.filter((i) => i.resourceIds.length);
  const first = Math.min(6, ...booked.map((i) => Math.floor(minutes(i.start) / 60)));
  const last = Math.max(22, ...booked.map((i) => Math.ceil(minutes(i.end) / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);

  return (
    <ScrollView horizontal>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 48, paddingTop: 32 }}>
          {hours.map((h) => (
            <Text key={h} variant="caption" muted style={{ height: HOUR }}>{`${h}:00`}</Text>
          ))}
        </View>
        {resources.map((resource) => (
          <View key={resource.id} style={{ width: COLUMN, borderLeftWidth: 1, borderColor: colors.border }}>
            <Text variant="label" numberOfLines={1} style={{ height: 32, paddingHorizontal: spacing.xs }}>
              {resource.name}
            </Text>
            <View style={{ height: hours.length * HOUR }}>
              {hours.map((h) => (
                <View key={h} style={{ height: HOUR, borderTopWidth: 1, borderColor: colors.border }} />
              ))}
              {booked
                .filter((i) => i.resourceIds.includes(resource.id))
                .map((i) => (
                  <Pressable
                    key={`${i.source}${i.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${time(i.start)} ${i.title}`}
                    disabled={!i.href}
                    onPress={() => router.push(i.href as Href)}
                    style={{
                      position: 'absolute',
                      left: 2,
                      right: 2,
                      top: ((minutes(i.start) - first * 60) / 60) * HOUR,
                      height: Math.max(20, ((minutes(i.end) - minutes(i.start)) / 60) * HOUR - 2),
                      borderRadius: radius.sm,
                      padding: spacing.xs,
                      overflow: 'hidden',
                      backgroundColor: i.source === 'BLOCK' || i.masked ? colors.border : colors.successSurface,
                    }}
                  >
                    <Text variant="caption" numberOfLines={3}>
                      {[`${time(i.start)} ${i.title}`, ...i.horses, i.status === 'PENDING' ? t('enum.booking.PENDING') : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </Pressable>
                ))}
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
