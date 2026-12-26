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
      <View style={{ width: '100%', maxWidth: narrow ? 420 : 760, gap: spacing.lg }}>
        {children}
      </View>
    </ScrollView>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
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
      }}
    >
      {title ? <Text variant="heading">{title}</Text> : null}
      {children}
    </View>
  );
}

export function Button({
  title,
  onPress,
  busy,
  variant = 'primary',
}: {
  title: string;
  onPress: () => void;
  busy?: boolean;
  variant?: 'primary' | 'secondary';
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
        borderColor: colors.primary,
        backgroundColor: primary ? colors.primary : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.lg,
        opacity: busy || pressed ? 0.7 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={primary ? colors.onPrimary : colors.primary} />
      ) : (
        <Text variant="label" style={{ color: primary ? colors.onPrimary : colors.primary }}>
          {title}
        </Text>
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
