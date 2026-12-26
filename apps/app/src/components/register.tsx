import { t } from '@eq/i18n';
import { useState } from 'react';
import type { z } from 'zod';
import { api } from '../lib/api';
import { ActionButton, Empty, Expander, Form, Item, type FieldSpec } from './kit';
import { Card, Sheet, Text } from './ui';

export type RegisterRow = { id: string };

/** Lista z dodawaniem i edycją rekordów pod adresem `path`. */
export function Register<R extends RegisterRow>({
  path,
  rows,
  schema,
  fields,
  initial,
  addLabel,
  empty,
  title,
  subtitle,
  badge,
  values,
  remove,
  edit = true,
  extra,
}: {
  path: string;
  rows: R[];
  schema: z.ZodType<unknown>;
  fields: FieldSpec[];
  initial?: Record<string, unknown>;
  addLabel: string;
  empty: string;
  title: (row: R) => string;
  subtitle?: (row: R) => string | null;
  badge?: (row: R) => string | null;
  /** Wartości pól do edycji, gdy różnią się od pól rekordu. */
  values?: (row: R) => Record<string, unknown>;
  remove?: boolean;
  edit?: boolean;
  extra?: (row: R) => React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const current = rows.find((r) => r.id === open);
  return (
    <>
      {edit ? (
        <Expander title={addLabel} icon="add" variant="primary">
          {(close) => <Form raw schema={schema} initial={initial} fields={fields} submitLabel={addLabel} submit={(v) => api('POST', path, v)} onDone={close} />}
        </Expander>
      ) : null}
      <Card list>
        {rows.length === 0 ? <Empty text={empty} /> : null}
        {rows.map((row) => (
          <Item
            key={row.id}
            title={title(row)}
            subtitle={subtitle?.(row)}
            badge={badge?.(row)}
            selected={row.id === open}
            onPress={edit || extra ? () => setOpen(row.id) : undefined}
          />
        ))}
      </Card>
      <Sheet open={Boolean(current)} title={current ? title(current) : ''} onClose={() => setOpen(null)}>
        {current ? (
          <>
            {subtitle?.(current) ? <Text muted>{subtitle(current)}</Text> : null}
            {extra?.(current)}
            {edit ? (
              <>
                <Text variant="heading">{t('common.edit')}</Text>
                <Form
                  key={current.id}
                  raw
                  schema={schema}
                  initial={values ? values(current) : (current as Record<string, unknown>)}
                  fields={fields}
                  submitLabel={t('profile.save')}
                  submit={(v) => api('PUT', `${path}/${current.id}`, v)}
                  onDone={() => setOpen(null)}
                />
                {remove ? <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `${path}/${current.id}`).then(() => setOpen(null))} /> : null}
              </>
            ) : null}
          </>
        ) : null}
      </Sheet>
    </>
  );
}
