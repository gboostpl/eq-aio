import { radius, spacing } from '@eq/ui';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../lib/theme';
import { money } from './money';
import { Text } from './ui';

type Point = { name: string; value: number };
const zl = (v: number) => money(v) ?? '';

/** Poziome słupki jednej serii: nazwa i kwota tekstem, więc pełnią też rolę tabeli. */
export function Bars({ data, format = zl }: { data: Point[]; format?: (v: number) => string }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  return (
    <View style={{ gap: spacing.md }}>
      {data.map((d) => (
        <View key={d.name} style={{ gap: spacing.xs }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
            <Text style={{ flexShrink: 1 }}>{d.name}</Text>
            <Text>{format(d.value)}</Text>
          </View>
          <View
            style={{
              height: 8,
              width: `${(Math.abs(d.value) / max) * 100}%`,
              backgroundColor: colors.primary,
              borderTopRightRadius: 4,
              borderBottomRightRadius: 4,
            }}
          />
        </View>
      ))}
    </View>
  );
}

/** Trend miesięczny jednej serii; dotknięcie lub najechanie pokazuje kwotę. */
export function Columns({ title, data, format = zl }: { title: string; data: Point[]; format?: (v: number) => string }) {
  const { colors } = useTheme();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const shown = active === null ? data.length - 1 : active;
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="label">{title}</Text>
      <Text muted>{data[shown] ? `${data[shown].name}: ${format(data[shown].value)}` : ''}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 2, borderBottomWidth: 1, borderColor: colors.border }}>
        {data.map((d, i) => (
          <Pressable
            key={d.name}
            accessibilityRole="button"
            accessibilityLabel={`${d.name}: ${format(d.value)}`}
            onPress={() => setActive(i)}
            onHoverIn={() => setActive(i)}
            style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }}
          >
            <View
              style={{
                width: '70%',
                maxWidth: 40,
                height: `${(Math.max(0, d.value) / max) * 100}%`,
                backgroundColor: colors.primary,
                opacity: i === shown ? 1 : 0.55,
                borderTopLeftRadius: radius.sm ?? 4,
                borderTopRightRadius: radius.sm ?? 4,
              }}
            />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 2 }}>
        {data.map((d) => (
          <Text key={d.name} variant="caption" muted style={{ flex: 1, textAlign: 'center' }}>
            {d.name.slice(5)}
          </Text>
        ))}
      </View>
    </View>
  );
}
