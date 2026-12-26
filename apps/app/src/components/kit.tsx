import { t, type MessageKey } from '@eq/i18n';
import { fonts, radius, spacing, touchTarget } from '@eq/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { use, useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, Switch, View } from 'react-native';
import type { z } from 'zod';
import { useAction } from '../lib/api';
import { AppError } from '../lib/errors';
import { useLayout } from '../lib/layout';
import { useTheme } from '../lib/theme';
import { plDate } from './money';
import { Badge, Button, Card, ErrorState, Field, Icon, InSheet, Loading, Notice, Progress, Screen, Sheet, Text, type IconName, type PressState, type Tone, InRow } from './ui';

export const label = (group: string, value: string) => t(`${group}.${value}` as MessageKey);
export const options = (group: string, values: readonly string[]) =>
  values.map((value) => ({ value, label: label(group, value) }));

/** Stany zapytania w jednym miejscu. */
export function Load<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.error) {
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  }
  if (query.data === undefined) return <Loading />;
  return <>{children(query.data)}</>;
}

export function Page({
  title,
  subtitle,
  actions,
  back,
  width,
  children,
}: {
  title: string;
  subtitle?: string | null;
  /** Główne działania ekranu – obok tytułu. */
  actions?: ReactNode;
  back?: boolean;
  width?: 'narrow' | 'default' | 'wide';
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Screen width={width}>
      <View style={{ gap: spacing.xs }}>
        {back ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
          >
            <Icon name="arrow-back" size={14} color={colors.muted} />
            <Text variant="label" muted>{t('common.back')}</Text>
          </Pressable>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flexGrow: 1, flexShrink: 1 }}>
            <Text variant="title">{title}</Text>
            {subtitle ? <Text muted>{subtitle}</Text> : null}
          </View>
          <InRow.Provider value>{actions}</InRow.Provider>
        </View>
      </View>
      {children}
    </Screen>
  );
}

/** Układ pulpitu: kolumna główna i boczna; na węższym ekranie jedna pod drugą. */
export function Columns2({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  const { columns } = useLayout();
  return (
    <View style={{ flexDirection: columns ? 'row' : 'column', gap: spacing.xl, alignItems: columns ? 'flex-start' : 'stretch' }}>
      <View style={{ flex: columns ? 2 : undefined, minWidth: 0, gap: spacing.xl }}>{main}</View>
      <View style={{ flex: columns ? 1 : undefined, minWidth: 0, gap: spacing.xl }}>{aside}</View>
    </View>
  );
}

/** Filtry i przełączniki widoku. `tabs` – podkreślone zakładki sekcji. */
export function Chips<T extends string>({
  items,
  value,
  onChange,
  scroll,
  tabs,
  flush,
}: {
  items: { value: T; label: string }[];
  value: T | T[] | null;
  onChange: (value: T) => void;
  /** Jeden przewijany wiersz zamiast zawijania. */
  scroll?: boolean;
  tabs?: boolean;
  /** Zakładki w pasku, który ma już własną linię. */
  flush?: boolean;
}) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  const chips = items.map((item) => {
    const active = Array.isArray(value) ? value.includes(item.value) : value === item.value;
    return (
      <Pressable
        key={item.value}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(item.value)}
        style={({ hovered }: PressState) =>
          tabs
            ? { minHeight: desktop ? 36 : touchTarget, justifyContent: 'center', borderBottomWidth: 2, borderColor: active ? colors.primary : 'transparent', paddingHorizontal: 2 }
            : {
                minHeight: desktop ? 30 : 36,
                paddingHorizontal: spacing.md,
                justifyContent: 'center',
                borderRadius: radius.sm,
                borderWidth: 1,
                borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? colors.tint : hovered ? colors.subtle : colors.surface,
              }
        }
      >
        <Text variant="label" style={{ color: active ? colors.primary : tabs ? colors.muted : colors.text }}>{item.label}</Text>
      </Pressable>
    );
  });
  const gap = tabs ? spacing.xl : 6;
  if (scroll || tabs) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, borderBottomWidth: tabs && !flush ? 1 : 0, borderColor: colors.border }}
        contentContainerStyle={{ gap }}
      >
        {chips}
      </ScrollView>
    );
  }
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>{chips}</View>;
}

/** Wiersz listy operacyjnej. */
export function Item({
  title,
  subtitle,
  badge,
  alert,
  tone,
  href,
  onPress,
  left,
  right,
  icon,
  selected,
  children,
}: {
  title: string;
  subtitle?: string | null;
  badge?: string | null;
  /** Wyróżnij plakietkę jako pilną. */
  alert?: boolean;
  tone?: Tone;
  href?: Href;
  onPress?: () => void;
  left?: ReactNode;
  right?: ReactNode;
  icon?: IconName;
  selected?: boolean;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const inCard = !use(InSheet);
  const action = onPress ?? (href ? () => router.push(href) : undefined);
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: colors.border,
        paddingVertical: spacing.sm,
        gap: spacing.sm,
        ...(selected && { backgroundColor: colors.tint }),
        // Zaznaczenie i najechanie sięgają krawędzi powierzchni.
        ...(inCard && { marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg }),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Pressable
          accessibilityRole={action ? 'button' : undefined}
          disabled={!action}
          onPress={action}
          style={({ hovered }: PressState) => ({ flex: 1, flexDirection: 'row', gap: spacing.md, alignItems: 'center', minHeight: 36, opacity: hovered && action ? 0.75 : 1 })}
        >
          {left ?? (icon ? <Icon name={icon} size={18} color={alert ? colors.danger : colors.muted} /> : null)}
          <View style={{ flex: 1 }}>
            <Text variant="strong">{title}</Text>
            {subtitle ? <Text variant="caption" muted>{subtitle}</Text> : null}
          </View>
          {badge ? <Badge tone={alert ? 'danger' : (tone ?? 'neutral')}>{badge}</Badge> : null}
          {action && !right ? <Icon name="chevron-forward" size={14} color={colors.faint} /> : null}
        </Pressable>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ paddingVertical: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Icon name="file-tray-outline" size={16} color={colors.faint} />
      <Text muted style={{ flexShrink: 1 }}>{text}</Text>
    </View>
  );
}

/**
 * Wiersz, którego szczegóły i działania otwierają się w panelu.
 * `quick` zostaje pod wierszem – dla czynności, które mają być o jedno kliknięcie.
 */
export function Detail({ children, quick, heading, ...item }: Omit<Parameters<typeof Item>[0], 'onPress' | 'href' | 'children'> & { quick?: ReactNode; heading?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Item {...item} selected={open} onPress={() => setOpen(true)}>
        {quick}
      </Item>
      <Sheet open={open} title={heading ?? item.title} onClose={() => setOpen(false)}>
        {item.subtitle ? <Text muted>{item.subtitle}</Text> : null}
        {children}
      </Sheet>
    </>
  );
}

/** Zdjęcie konia lub inicjał w stonowanym kolorze wyliczonym z nazwy. */
export function Avatar({ name, size = 36, uri }: { name: string; size?: number; uri?: string | null }) {
  const hues = ['#3D6450', '#8A6238', '#4C6276', '#765668', '#6B6838', '#8A4F40'];
  const color = hues[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % hues.length]!;
  const shape = { width: size, height: size, borderRadius: size > 48 ? radius.lg : size / 2 };
  if (uri) return <Image source={{ uri }} style={shape} accessibilityLabel={name} />;
  return (
    <View style={{ ...shape, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#FFFFFF', fontFamily: fonts.display, fontSize: size * 0.42, lineHeight: size * 0.52 }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

export function Row({ children, align = 'center' }: { children: ReactNode; align?: 'center' | 'flex-end' | 'flex-start' }) {
  return (
    <InRow.Provider value>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: align, flexShrink: 1, maxWidth: '100%' }}>{children}</View>
    </InRow.Provider>
  );
}

export function Info({ name, value }: { name: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm }}>
      <Text muted>{name}</Text>
      <Text variant="strong" style={{ flexShrink: 1, textAlign: 'right' }}>{plDate(String(value))}</Text>
    </View>
  );
}

/** Kompaktowy pas liczb zamiast rzędu osobnych kafli. */
export function Stats({ items }: { items: { label: string; value: string | number; detail?: string | null; tone?: Tone; href?: Href; progress?: [number, number] }[] }) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.border, gap: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' }}>
      {items.map((s) => (
        <Pressable
          key={s.label}
          accessibilityRole={s.href ? 'link' : undefined}
          accessibilityLabel={`${s.label}: ${s.value}`}
          disabled={!s.href}
          onPress={() => router.push(s.href!)}
          style={({ hovered }: PressState) => ({ flexGrow: 1, flexBasis: desktop ? 160 : 140, padding: desktop ? spacing.lg : spacing.md, gap: 2, backgroundColor: hovered && s.href ? colors.subtle : colors.surface })}
        >
          <Text variant="caption" muted>{s.label}</Text>
          {/* Długa wartość (np. godziny zmiany) mieści się w jednym wierszu. */}
          <Text variant="metric" numberOfLines={1} style={[String(s.value).length > 9 && !desktop && { fontSize: 21 }, s.tone === 'danger' && { color: colors.danger }]}>{s.value}</Text>
          {s.progress ? <Progress value={s.progress[0]} max={s.progress[1]} /> : null}
          {s.detail ? <Text variant="caption" muted>{s.detail}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

export type Column<R> = { key: string; title: string; width?: number; flex?: number; align?: 'right'; render: (row: R) => ReactNode };

/** Tabela na komputerze; na telefonie wiersze z `mobile`. */
export function Table<R extends { id: string }>({
  columns,
  rows,
  mobile,
  onRow,
  selected,
  empty,
}: {
  columns: Column<R>[];
  rows: R[];
  mobile: (row: R) => ReactNode;
  onRow?: (row: R) => void;
  selected?: string | null;
  empty: string;
}) {
  const { colors } = useTheme();
  const { desktop } = useLayout();
  if (!rows.length) return <Card><Empty text={empty} /></Card>;
  if (!desktop) return <Card list>{rows.map(mobile)}</Card>;
  const cell = (c: Column<R>) => ({ width: c.width, flex: c.width ? undefined : (c.flex ?? 1), alignItems: c.align ? ('flex-end' as const) : ('flex-start' as const), paddingHorizontal: spacing.md });
  const text = (value: ReactNode) => (typeof value === 'string' || typeof value === 'number' ? <Text numberOfLines={2}>{value}</Text> : value);
  return (
    <Card flush>
      <View style={{ flexDirection: 'row', backgroundColor: colors.subtle, paddingVertical: spacing.sm }}>
        {columns.map((c) => (
          <View key={c.key} style={cell(c)}>
            <Text variant="overline" muted>{c.title}</Text>
          </View>
        ))}
      </View>
      {rows.map((row) => (
        <Pressable
          key={row.id}
          accessibilityRole={onRow ? 'button' : undefined}
          disabled={!onRow}
          onPress={() => onRow!(row)}
          style={({ hovered }: PressState) => ({
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: 48,
            borderTopWidth: 1,
            borderColor: colors.border,
            backgroundColor: selected === row.id ? colors.tint : hovered && onRow ? colors.background : colors.surface,
          })}
        >
          {columns.map((c) => (
            <View key={c.key} style={cell(c)}>
              {text(c.render(row))}
            </View>
          ))}
        </Pressable>
      ))}
    </Card>
  );
}

/** Przycisk z akcją na serwerze; błąd pokazuje obok. `confirm` wymaga drugiego dotknięcia. */
export function ActionButton({
  title,
  run,
  confirm,
  variant = 'secondary',
  icon,
  compact,
}: {
  title: string;
  run: () => Promise<unknown>;
  confirm?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost';
  icon?: IconName;
  compact?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const mutation = useAction<void>(run);
  const inRow = use(InRow);
  return (
    <View style={{ gap: spacing.xs, alignSelf: inRow ? undefined : 'flex-start' }}>
      <Button
        title={armed ? t('common.confirm') : title}
        variant={armed ? 'primary' : variant}
        icon={icon}
        compact={compact}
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

/** Dodawanie, edycja i szczegóły w panelu – bez opuszczania listy. */
export function Expander({
  title,
  icon,
  variant = 'secondary',
  compact,
  initiallyOpen,
  children,
}: {
  title: string;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost';
  compact?: boolean;
  initiallyOpen?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(Boolean(initiallyOpen));
  useEffect(() => {
    if (initiallyOpen) setOpen(true);
  }, [initiallyOpen]);
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <Button title={title} icon={icon} variant={variant} compact={compact} onPress={() => setOpen(true)} />
      <Sheet open={open} title={title} onClose={() => setOpen(false)}>
        {children(() => setOpen(false))}
      </Sheet>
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
