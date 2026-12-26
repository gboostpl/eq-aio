import { t } from '@eq/i18n';
import type { z } from 'zod';
import { api } from '../lib/api';
import { ActionButton, Empty, Expander, Form, Item, type FieldSpec } from './kit';
import { Card } from './ui';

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
  return (
    <>
      {edit ? (
        <Expander title={addLabel}>
          {(close) => (
            <Card>
              <Form
                raw
                schema={schema}
                initial={initial}
                fields={fields}
                submitLabel={addLabel}
                submit={(v) => api('POST', path, v)}
                onDone={close}
              />
            </Card>
          )}
        </Expander>
      ) : null}
      <Card list>
        {rows.length === 0 ? <Empty text={empty} /> : null}
        {rows.map((row) => (
          <Item key={row.id} title={title(row)} subtitle={subtitle?.(row)} badge={badge?.(row)}>
            {extra?.(row)}
            {edit ? (
              <Expander title={t('common.edit')}>
                {(close) => (
                  <>
                    <Form
                      raw
                      schema={schema}
                      initial={values ? values(row) : (row as Record<string, unknown>)}
                      fields={fields}
                      submitLabel={t('profile.save')}
                      submit={(v) => api('PUT', `${path}/${row.id}`, v)}
                      onDone={close}
                    />
                    {remove ? (
                      <ActionButton title={t('common.remove')} confirm run={() => api('DELETE', `${path}/${row.id}`)} />
                    ) : null}
                  </>
                )}
              </Expander>
            ) : null}
          </Item>
        ))}
      </Card>
    </>
  );
}
