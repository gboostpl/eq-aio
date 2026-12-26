import { t, type MessageKey } from '@eq/i18n';
import { radius, spacing, touchTarget } from '@eq/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import type { z } from 'zod';
import { useAction } from '../lib/api';
import { plDate } from './money';
import { AppError } from '../lib/errors';
import { useTheme } from '../lib/theme';
import { Button, ErrorState, Field, Icon, IconTile, Loading, Notice, Screen, Text, type IconName } from './ui';

export const label = (group: string, value: string) => t(`${group}.${value}` as MessageKey);
export const options = (group: string, values: readonly string[]) =>
  values.map((value) => ({ value, label: label(group, value) }));

/** Stany zapytania w jednym miejscu. */
export function Load<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.error) {
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  }
  if (query.data === undefined) return <Loading />;
  return <>{children(query.data)}</>;
}

export function Page({
  title,
  back,
  children,
}: {
  title: string;
  back?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Screen>
      {back ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={{ minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' }}
        >
          <Text variant="label" style={{ color: colors.primary }}>
            ‹ {t('common.back')}
          </Text>
        </Pressable>
      ) : null}
      <Text variant="title">{title}</Text>
      {children}
    </Screen>
  );
}

export function Chips<T extends string>({
  items,
  value,
  onChange,
  scroll,
}: {
  items: { value: T; label: string }[];
  value: T | T[] | null;
  onChange: (value: T) => void;
  /** Jeden przewijany wiersz (zakładki) zamiast zawijania. */
  scroll?: boolean;
}) {
  const { colors } = useTheme();
  const chips = items.map((item) => {
        const active = Array.isArray(value) ? value.includes(item.value) : value === item.value;
        return (
          <Pressable
            key={item.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(item.value)}
            style={{
              minHeight: 40,
              paddingHorizontal: spacing.md,
              justifyContent: 'center',
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: active ? colors.primary : colors.border,
              backgroundColor: active ? colors.primary : colors.surface,
            }}
          >
            <Text variant="label" style={{ color: active ? colors.onPrimary : colors.text }}>
              {item.label}
            </Text>
          </Pressable>
        );
  });
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
        {chips}
      </ScrollView>
    );
  }
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{chips}</View>;
}

export function Item({
  title,
  subtitle,
  badge,
  alert,
  href,
  onPress,
  left,
  icon,
  children,
}: {
  title: string;
  subtitle?: string | null;
  badge?: string | null;
  /** Wyróżnij plakietkę jako pilną. */
  alert?: boolean;
  href?: Href;
  onPress?: () => void;
  left?: ReactNode;
  icon?: IconName;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const action = onPress ?? (href ? () => router.push(href) : undefined);
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing.md, gap: spacing.sm }}>
      <Pressable
        accessibilityRole={action ? 'button' : undefined}
        disabled={!action}
        onPress={action}
        style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', minHeight: touchTarget }}
      >
        {left ?? (icon ? <IconTile name={icon} /> : null)}
        <View style={{ flex: 1 }}>
          <Text variant="heading">{title}</Text>
          {subtitle ? <Text muted>{subtitle}</Text> : null}
        </View>
        {badge ? (
          <View style={{ backgroundColor: alert ? colors.dangerSurface : colors.tint, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 }}>
            <Text variant="caption" style={{ color: alert ? colors.danger : colors.primary, fontWeight: '700' }}>
              {badge}
            </Text>
          </View>
        ) : null}
        {href ? <Icon name="chevron-forward" size={18} color={colors.muted} /> : null}
      </Pressable>
      {children}
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg }}>
      <IconTile name="leaf-outline" />
      <Text muted style={{ textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

/** Inicjały konia lub osoby w kolorze wyliczonym z nazwy – gdy nie ma zdjęcia. */
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const hues = ['#3F6B53', '#8A5A33', '#4A6273', '#7A5468', '#6E6A34', '#8E4B3B'];
  const color = hues[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % hues.length]!;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="heading" style={{ color: '#FFFFFF' }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{children}</View>;
}

export function Info({ name, value }: { name: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm }}>
      <Text muted>{name}</Text>
      <Text>{plDate(String(value))}</Text>
    </View>
  );
}

/** Przycisk z akcją na serwerze; błąd pokazuje obok. `confirm` wymaga drugiego dotknięcia. */
export function ActionButton({
  title,
  run,
  confirm,
  variant = 'secondary',
}: {
  title: string;
  run: () => Promise<unknown>;
  confirm?: boolean;
  variant?: 'primary' | 'secondary';
}) {
  const [armed, setArmed] = useState(false);
  const mutation = useAction<void>(run);
  return (
    <View style={{ gap: spacing.xs }}>
      <Button
        title={armed ? t('common.confirm') : title}
        variant={armed ? 'primary' : variant}
        busy={mutation.isPending}
        onPress={() => {
          if (confirm && !armed) return setArmed(true);
          setArmed(false);
          mutation.mutate();
        }}
      />
      {mutation.error ? <Notice tone="error">{mutation.error.message}</Notice> : null}
    </View>
  );
}

export function Expander({ title, children }: { title: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: spacing.md }}>
      <Button title={open ? t('common.cancel') : title} variant="secondary" onPress={() => setOpen(!open)} />
      {open ? children(() => setOpen(false)) : null}
    </View>
  );
}

export type FieldSpec = {
  name: string;
  label: string;
  type?: 'text' | 'multiline' | 'email' | 'number' | 'select' | 'multi' | 'switch' | 'password';
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
};

type Values = Record<string, string | string[] | boolean>;

/** Formularz z opisu pól; walidacja tym samym schematem co serwer. */
export function Form<T>({
  schema,
  fields,
  initial,
  submit,
  submitLabel,
  onDone,
  success,
  raw,
}: {
  schema: z.ZodType<T>;
  fields: FieldSpec[];
  initial?: Record<string, unknown>;
  submit: (values: T) => Promise<unknown>;
  submitLabel: string;
  onDone?: (result: unknown) => void;
  success?: string;
  /** Wyślij wartości z pól bez przekształceń schematu (serwer przekształci je sam). */
  raw?: boolean;
}) {
  const { colors } = useTheme();
  const blank = (): Values =>
    Object.fromEntries(
      fields.map((f) => {
        const given = initial?.[f.name];
        if (f.type === 'multi') return [f.name, (given as string[]) ?? []];
        if (f.type === 'switch') return [f.name, Boolean(given)];
        return [f.name, given === null || given === undefined ? '' : String(given)];
      }),
    );
  const [values, setValues] = useState<Values>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mutation = useAction<T, unknown>(submit);
  const set = (name: string, value: Values[string]) => {
    setValues((current) => ({ ...current, [name]: value }));
    mutation.reset();
  };

  const send = () => {
    if (mutation.isPending) return;
    // Puste selecty pomijamy, żeby zadziałały wartości domyślne schematu.
    const input = Object.fromEntries(
      Object.entries(values).filter(([name, value]) => {
        const field = fields.find((f) => f.name === name);
        return !(field?.type === 'select' && value === '');
      }),
    );
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])),
      );
      return;
    }
    setErrors({});
    mutation.mutate((raw ? input : parsed.data) as T, {
      onSuccess: (result) => {
        if (!initial) setValues(blank());
        onDone?.(result);
      },
    });
  };
  const message = (key?: string) => (key ? label('validation', key.replace('validation.', '')) : undefined);
  const serverFields = mutation.error instanceof AppError ? mutation.error.fields : undefined;

  return (
    <View style={{ gap: spacing.md }}>
      {fields.map((field) => {
        const value = values[field.name];
        const error = message(errors[field.name] ?? serverFields?.[field.name]);
        if (field.type === 'select' || field.type === 'multi') {
          const multi = field.type === 'multi';
          return (
            <View key={field.name} style={{ gap: spacing.xs }}>
              <Text variant="label">{field.label}</Text>
              <Chips
                items={field.options ?? []}
                value={value as string | string[]}
                onChange={(next) => {
                  if (!multi) return set(field.name, value === next ? '' : next);
                  const list = value as string[];
                  set(field.name, list.includes(next) ? list.filter((v) => v !== next) : [...list, next]);
                }}
              />
              {field.hint ? <Text variant="caption" muted>{field.hint}</Text> : null}
              {error ? <Text variant="caption" style={{ color: colors.danger }}>{error}</Text> : null}
            </View>
          );
        }
        if (field.type === 'switch') {
          return (
            <View key={field.name} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Switch
                accessibilityLabel={field.label}
                value={value as boolean}
                onValueChange={(next) => set(field.name, next)}
              />
              <Text style={{ flex: 1 }}>{field.label}</Text>
            </View>
          );
        }
        return (
          <Field
            key={field.name}
            label={field.label}
            hint={field.hint}
            error={error}
            value={value as string}
            onChangeText={(next) => set(field.name, next)}
            placeholder={field.placeholder}
            multiline={field.type === 'multiline'}
            numberOfLines={field.type === 'multiline' ? 3 : 1}
            secureTextEntry={field.type === 'password'}
            keyboardType={
              field.type === 'email' ? 'email-address' : field.type === 'number' ? 'numeric' : 'default'
            }
            autoCapitalize={field.type === 'email' ? 'none' : 'sentences'}
            onSubmitEditing={field.type === 'multiline' ? undefined : send}
          />
        );
      })}
      {mutation.error ? <Notice tone="error">{mutation.error.message}</Notice> : null}
      {mutation.isSuccess && success ? <Notice tone="success">{success}</Notice> : null}
      <Button title={submitLabel} onPress={send} busy={mutation.isPending} />
    </View>
  );
}
