import Ionicons from '@expo/vector-icons/Ionicons';
import { t } from '@eq/i18n';
import { radius, spacing, touchTarget, typography } from '@eq/ui';
import { Link, type Href } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { useTheme } from '../lib/theme';

export function Text({
  variant = 'body',
  muted,
  style,
  ...props
}: TextProps & { variant?: keyof typeof typography; muted?: boolean }) {
  const { colors } = useTheme();
  return (
    <RNText
      {...props}
      accessibilityRole={variant === 'title' || variant === 'heading' ? 'header' : undefined}
      style={[typography[variant], { color: muted ? colors.muted : colors.text }, style]}
    />
  );
}

export type IconName = keyof typeof Ionicons.glyphMap;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? colors.primary} />;
}

/** Ikona w miękkim kafelku – wspólny znak pozycji listy, kafli i menu. */
export function IconTile({ name, size = 40 }: { name: IconName; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={size * 0.5} />
    </View>
  );
}

export function Screen({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  const { colors } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        flexGrow: 1,
        padding: spacing.lg,
        alignItems: 'center',
        justifyContent: narrow ? 'center' : 'flex-start',
      }}
    >
      <View style={{ width: '100%', maxWidth: narrow ? 420 : 880, gap: spacing.lg, paddingBottom: spacing.xl }}>
        {children}
      </View>
    </ScrollView>
  );
}

/** `list`: karta z samymi pozycjami listy – bez kreski nad pierwszą. */
export function Card({ title, list, children }: { title?: string; list?: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.lg,
        padding: spacing.lg,
        gap: spacing.md,
        boxShadow: '0 1px 2px rgba(31, 42, 34, 0.05), 0 6px 20px rgba(31, 42, 34, 0.05)',
      }}
    >
      {title ? <Text variant="heading">{title}</Text> : null}
      {list ? (
        <View style={{ overflow: 'hidden' }}>
          <View style={{ marginTop: -(spacing.md + 1), gap: spacing.md }}>{children}</View>
        </View>
      ) : (
        children
      )}
    </View>
  );
}

export function Button({
  title,
  onPress,
  busy,
  variant = 'primary',
  icon,
}: {
  title: string;
  onPress: () => void;
  busy?: boolean;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
}) {
  const { colors } = useTheme();
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: primary ? colors.primary : colors.border,
        backgroundColor: primary ? colors.primary : colors.surface,
        flexDirection: 'row',
        gap: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.lg,
        opacity: busy || pressed ? 0.7 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={primary ? colors.onPrimary : colors.primary} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={18} color={primary ? colors.onPrimary : colors.primary} /> : null}
          <Text variant="label" style={{ color: primary ? colors.onPrimary : colors.primary }}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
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
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="label">{label}</Text>
      <TextInput
        {...props}
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={{
          ...typography.body,
          minHeight: props.multiline ? touchTarget * 2 : touchTarget,
          paddingVertical: props.multiline ? spacing.sm : 0,
          textAlignVertical: props.multiline ? 'top' : 'center',
          color: colors.text,
          backgroundColor: colors.background,
          borderColor: error ? colors.danger : colors.border,
          borderWidth: 1,
          borderRadius: radius.md,
          paddingHorizontal: spacing.md,
        }}
      />
      {error ? (
        <Text variant="caption" style={{ color: colors.danger }} accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" muted>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: string }) {
  const { colors } = useTheme();
  const error = tone === 'error';
  const info = tone === 'info';
  return (
    <View
      accessibilityRole={info ? undefined : 'alert'}
      style={{
        borderWidth: info ? 1 : 0,
        borderColor: colors.border,
        backgroundColor: info ? colors.surface : error ? colors.dangerSurface : colors.successSurface,
        borderRadius: radius.md,
        padding: spacing.md,
      }}
    >
      <Text style={{ color: info ? colors.text : error ? colors.danger : colors.success }}>{children}</Text>
    </View>
  );
}

export function TextLink({ href, children }: { href: Href; children: string }) {
  const { colors } = useTheme();
  return (
    <Link href={href} style={{ paddingVertical: spacing.sm }}>
      <Text variant="label" style={{ color: colors.primary }}>
        {children}
      </Text>
    </Link>
  );
}

export function Loading() {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.md,
        backgroundColor: colors.background,
      }}
    >
      <ActivityIndicator color={colors.primary} />
      <Text muted>{t('common.loading')}</Text>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={{ gap: spacing.md }}>
      <Notice tone="error">{message}</Notice>
      <Button title={t('common.retry')} variant="secondary" onPress={onRetry} />
    </View>
  );
}
