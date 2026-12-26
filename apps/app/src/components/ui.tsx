import Ionicons from '@expo/vector-icons/Ionicons';
import { t } from '@eq/i18n';
import { fonts, radius, spacing, touchTarget, typography } from '@eq/ui';
import { Link, type Href } from 'expo-router';
import { createContext, use, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type PressableStateCallbackType,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLayout } from '../lib/layout';
import { useTheme } from '../lib/theme';

/** Stan „najechany” istnieje tylko w przeglądarce. */
export type PressState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };

const weightFont: Record<string, string> = { '500': fonts.medium, '600': fonts.semibold, '700': fonts.bold, bold: fonts.bold };

export function Text({ variant = 'body', muted, style, ...props }: TextProps & { variant?: keyof typeof typography; muted?: boolean }) {
  const { colors } = useTheme();
  const flat = StyleSheet.flatten([typography[variant], { color: muted ? colors.muted : colors.text }, style]) as Record<string, unknown>;
  // Krój niesie grubość – samo `fontWeight` nie działa z własnymi fontami na telefonie.
  const weight = weightFont[String(flat.fontWeight ?? '')];
  if (weight) {
    flat.fontFamily = weight;
    delete flat.fontWeight;
  }
  return <RNText {...props} accessibilityRole={variant === 'display' || variant === 'title' || variant === 'heading' ? 'header' : undefined} style={flat} />;
}

export type IconName = keyof typeof Ionicons.glyphMap;

export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? colors.muted} />;
}

export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const size = desktop ? 34 : touchTarget;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({
        width: size,
        height: size,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: hovered || pressed ? colors.subtle : 'transparent',
      })}
    >
      <Icon name={icon} size={20} color={colors.text} />
      {badge ? (
        <View style={{ position: 'absolute', top: desktop ? 2 : 6, right: desktop ? 0 : 4, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 10, lineHeight: 12, color: '#FFFFFF', fontWeight: '700' }}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export type Tone = 'neutral' | 'primary' | 'success' | 'danger' | 'warning' | 'info';
export function useTone(tone: Tone) {
  const { colors } = useTheme();
  return {
    neutral: [colors.subtle, colors.muted],
    primary: [colors.tint, colors.primary],
    success: [colors.successSurface, colors.success],
    danger: [colors.dangerSurface, colors.danger],
    warning: [colors.accentSurface, colors.accent],
    info: [colors.infoSurface, colors.info],
  }[tone] as [string, string];
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: string }) {
  const [background, color] = useTone(tone);
  return (
    <View style={{ backgroundColor: background, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text variant="caption" style={{ color, fontWeight: '600' }}>{children}</Text>
    </View>
  );
}

export function Progress({ value, max, tone = 'primary' }: { value: number; max: number; tone?: Tone }) {
  const { colors } = useTheme();
  const [, color] = useTone(tone);
  const percent = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max, now: value }} style={{ height: 6, borderRadius: 3, backgroundColor: colors.subtle, overflow: 'hidden' }}>
      <View style={{ width: `${percent}%`, height: '100%', backgroundColor: color }} />
    </View>
  );
}

export function Screen({ children, narrow, width = 'default' }: { children: ReactNode; narrow?: boolean; width?: 'narrow' | 'default' | 'wide' }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const max = narrow ? 420 : { narrow: 720, default: 1040, wide: 1440 }[width];
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        flexGrow: 1,
        paddingHorizontal: desktop ? spacing.xxl : spacing.lg,
        paddingVertical: desktop ? spacing.xl : spacing.lg,
        // Węższe widoki treściowe wyrównane do lewej, pulpity i tabele – na całą szerokość.
        alignItems: narrow ? 'center' : 'flex-start',
        justifyContent: narrow ? 'center' : 'flex-start',
      }}
    >
      <View style={{ width: '100%', maxWidth: max, gap: spacing.xl, paddingBottom: spacing.xxl }}>{children}</View>
    </ScrollView>
  );
}

/** Wewnątrz panelu bocznego sekcje nie dostają własnej ramki. */
export const InSheet = createContext(false);

/** Sekcja: nagłówek nad treścią, treść na jednej białej powierzchni z cienką linią. */
export function Card({ title, action, list, flush, children }: { title?: string; action?: ReactNode; list?: boolean; flush?: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  const inSheet = use(InSheet);
  return (
    <View style={{ gap: spacing.sm }}>
      {title || action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 28 }}>
          <Text variant="heading" style={{ flex: 1 }}>{title ?? ''}</Text>
          {action}
        </View>
      ) : null}
      <View
        style={
          inSheet
            ? { gap: spacing.md }
            : {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: radius.lg,
                paddingHorizontal: flush ? 0 : spacing.lg,
                paddingVertical: list || flush ? 0 : spacing.lg,
                gap: list || flush ? 0 : spacing.md,
                overflow: 'hidden',
                alignSelf: 'stretch',
              }
        }
      >
        {list && !inSheet ? <View style={{ marginTop: -1 }}>{children}</View> : children}
      </View>
    </View>
  );
}

/** W wierszu (pasek narzędzi) przyciski wyrównuje sam wiersz. */
export const InRow = createContext(false);

export function Button({
  title,
  onPress,
  busy,
  variant = 'primary',
  icon,
  compact,
  block,
}: {
  /** Pełna szerokość także na komputerze (formularz logowania). */
  block?: boolean;
  title: string;
  onPress: () => void;
  busy?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const primary = variant === 'primary';
  const color = primary ? colors.onPrimary : variant === 'danger' ? colors.danger : colors.text;
  const height = compact ? (desktop ? 30 : 36) : desktop ? 36 : touchTarget;
  const inRow = use(InRow);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed, hovered }: PressState) => ({
        minHeight: height,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: primary ? colors.primary : variant === 'ghost' ? 'transparent' : colors.borderStrong,
        backgroundColor: primary ? (hovered ? colors.primaryHover : colors.primary) : hovered ? colors.subtle : variant === 'ghost' ? 'transparent' : colors.surface,
        flexDirection: 'row',
        gap: 6,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: compact ? spacing.sm : spacing.lg,
        alignSelf: desktop && !block && !inRow ? 'flex-start' : undefined,
        opacity: busy || pressed ? 0.7 : 1,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={16} color={color} /> : null}
          <Text variant="label" style={{ color }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

function ActivityIndicator({ color }: { color: string }) {
  const opacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(opacity, { toValue: 0.3, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View style={{ flexDirection: 'row', gap: 4, opacity }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      ))}
    </Animated.View>
  );
}

export function Field({
  label,
  error,
  hint,
  ref,
  ...props
}: TextInputProps & { label: string; error?: string; hint?: string; ref?: ComponentProps<typeof TextInput>['ref'] }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const [focused, setFocused] = useState(false);
  const height = desktop ? 36 : touchTarget;
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="label">{label}</Text>
      <TextInput
        {...props}
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={colors.faint}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        style={{
          fontFamily: fonts.regular,
          // 16 px na telefonie: iOS nie powiększa wtedy widoku.
          fontSize: desktop ? 14 : 16,
          minHeight: props.multiline ? height * 2 : height,
          paddingVertical: props.multiline ? spacing.sm : 0,
          textAlignVertical: props.multiline ? 'top' : 'center',
          color: colors.text,
          backgroundColor: colors.surface,
          borderColor: error ? colors.danger : focused ? colors.primary : colors.borderStrong,
          borderWidth: 1,
          borderRadius: radius.md,
          paddingHorizontal: spacing.md,
        }}
      />
      {error ? (
        <Text variant="caption" style={{ color: colors.danger }} accessibilityRole="alert">{error}</Text>
      ) : hint ? (
        <Text variant="caption" muted>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: string }) {
  const { colors } = useTheme();
  const [background, color] = useTone(tone === 'error' ? 'danger' : tone === 'success' ? 'success' : 'neutral');
  return (
    <View
      accessibilityRole={tone === 'info' ? undefined : 'alert'}
      style={{ flexDirection: 'row', gap: spacing.sm, backgroundColor: background, borderRadius: radius.md, padding: spacing.md }}
    >
      <Icon name={tone === 'error' ? 'alert-circle' : tone === 'success' ? 'checkmark-circle' : 'information-circle'} size={18} color={color} />
      <Text style={{ flex: 1, color: tone === 'info' ? colors.text : color }}>{children}</Text>
    </View>
  );
}

/** Panel boczny na komputerze, arkusz od dołu na telefonie. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const insets = useSafeAreaInsets();
  if (!open) return null;
  return (
    <Modal transparent visible animationType={desktop ? 'fade' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, flexDirection: desktop ? 'row' : 'column', backgroundColor: colors.overlay }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={onClose} style={{ flex: 1, minHeight: desktop ? undefined : 64 }} />
        <View
          accessibilityViewIsModal
          style={
            desktop
              ? { width: 460, maxWidth: '100%', backgroundColor: colors.surface, borderLeftWidth: 1, borderColor: colors.border, boxShadow: '-12px 0 40px rgba(20, 30, 24, 0.14)' }
              : { maxHeight: '88%', backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: insets.bottom }
          }
        >
          {desktop ? null : <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginTop: spacing.sm }} />}
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.xl, paddingRight: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderColor: colors.border }}>
            <Text variant="heading" style={{ flex: 1 }}>{title}</Text>
            <IconButton icon="close" label={t('common.close')} onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}>
            <InSheet value>{children}</InSheet>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function TextLink({ href, children }: { href: Href; children: string }) {
  const { colors } = useTheme();
  return (
    <Link href={href} style={{ paddingVertical: spacing.xs }}>
      <Text variant="label" style={{ color: colors.primary }}>{children}</Text>
    </Link>
  );
}

/** Szkielet zamiast kręciołka: układ nie skacze po wczytaniu. */
export function Loading() {
  const { colors } = useTheme();
  return (
    <View accessibilityLabel={t('common.loading')} style={{ flexGrow: 1, gap: spacing.md, padding: spacing.lg, backgroundColor: 'transparent' }}>
      {[60, 100, 85, 70].map((w, i) => (
        <View key={i} style={{ height: i === 0 ? 18 : 40, width: `${w}%`, borderRadius: radius.md, backgroundColor: colors.subtle }} />
      ))}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={{ gap: spacing.md, alignItems: 'flex-start' }}>
      <Notice tone="error">{message}</Notice>
      <Button title={t('common.retry')} variant="secondary" icon="refresh" onPress={onRetry} />
    </View>
  );
}
