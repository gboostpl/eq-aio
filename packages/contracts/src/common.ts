import { z } from 'zod';

// Komunikaty walidacji to klucze i18n.
export const zText = (max = 200) =>
  z.string().trim().min(1, 'validation.required').max(max, 'validation.tooLong');
export const zOptText = (max = 200) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .nullish()
    .transform((v) => v || null);
export const zId = z.string().min(1, 'validation.required').max(64);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date');
export const zOptDate = z
  .union([zDate, z.literal('')])
  .nullish()
  .transform((v) => v || null);
export const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'validation.time');
/** Data i godzina lokalna obiektu: RRRR-MM-DD GG:MM. */
export const zDateTime = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}[ T]([01]\d|2[0-3]):[0-5]\d$/, 'validation.dateTime')
  .transform((v) => v.replace('T', ' '));
export const zOptDateTime = z
  .union([zDateTime, z.literal('')])
  .nullish()
  .transform((v) => v || null);
export const zOptInt = (min: number, max: number) =>
  z
    .union([z.literal(''), z.coerce.number('validation.number').int('validation.number').min(min, 'validation.number').max(max, 'validation.number')])
    .nullish()
    .transform((v) => (v === '' || v == null ? null : v));
/** Kwota w złotych wpisana przez człowieka → grosze. */
export const zOptPrice = z
  .string()
  .trim()
  .regex(/^(\d{1,7}([.,]\d{1,2})?)?$/, 'validation.price')
  .nullish()
  .transform((v) => (v ? Math.round(Number(v.replace(',', '.')) * 100) : null));
