import { z } from 'zod';
import { zDate, zId, zOptDate, zOptInt, zOptPrice, zOptText, zText, zTime } from './common';
import { weekdays } from './stable';

// Schematy przyjmują zarówno napisy z formularzy, jak i liczby.

const toNumber = (v: unknown) => Number(String(v).replace(',', '.'));
/** Ilość w jednostce → tysięczne. */
export const zQty = z
  .union([z.string().trim().min(1, 'validation.required'), z.number()])
  .transform((v) => Math.round(toNumber(v) * 1000))
  .pipe(z.number('validation.number').int().positive('validation.number').max(2_000_000_000, 'validation.number'));
export const zQty0 = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v == null || v === '' ? 0 : Math.round(toNumber(v) * 1000)))
  .pipe(z.number('validation.number').int().min(0, 'validation.number').max(2_000_000_000, 'validation.number'));
const zRef = z.string().nullish().transform((v) => v || null);
const zDays = z
  .array(z.enum(weekdays))
  .default([])
  .transform((v) => (v.length ? v : [...weekdays]).map(Number).sort());

export const productCategories = ['HAY', 'HAYLAGE', 'STRAW', 'BEDDING', 'FEED', 'SUPPLEMENT', 'CARE', 'CLEANING', 'EQUIPMENT', 'TECHNICAL', 'OTHER'] as const;
export const moveTypes = ['RECEIPT', 'ISSUE', 'TRANSFER', 'RETURN', 'LOSS', 'CORRECTION'] as const;
export const batchStatuses = ['OK', 'QUARANTINE', 'BLOCKED'] as const;
export const paddockKinds = ['PASTURE', 'PADDOCK'] as const;
export const paddockStatuses = ['OPEN', 'CLOSED', 'RESTING'] as const;
export const assetKinds = ['BUILDING', 'FENCE', 'WATERER', 'INSTALLATION', 'ARENA', 'MACHINE', 'OBSTACLE', 'TACK', 'VEHICLE', 'TRAILER', 'OTHER'] as const;
export const conditions = ['OK', 'WORN', 'BROKEN', 'OUT_OF_SERVICE'] as const;
export const maintenanceKinds = ['SERVICE', 'REPAIR', 'INSPECTION'] as const;

export const warehouseSchema = z.object({ name: zText(80) });
export const productSchema = z.object({
  name: zText(100),
  category: z.enum(productCategories),
  unit: zText(20),
  /** "worek=25; bela=12,5" – ile jednostek podstawowych. */
  units: zOptText(300),
  min: zQty0,
  target: zQty0,
  safetyDays: zOptInt(0, 365).transform((v) => v ?? 7),
  leadDays: zOptInt(0, 365).transform((v) => v ?? 7),
  season: zOptText(100),
  supplierId: zRef,
  ownerHorseId: zRef,
  price: zOptPrice,
  sellPrice: zOptPrice,
  active: z.boolean().default(true),
});
export const moveSchema = z.object({
  type: z.enum(moveTypes),
  productId: zId,
  warehouseId: zId,
  toWarehouseId: zRef,
  batchId: zRef,
  qty: zQty,
  unit: zOptText(20),
  /** Tylko dla korekty: zmniejsza stan. */
  decrease: z.boolean().default(false),
  horseId: zRef,
  reason: zOptText(300),
  estimated: z.boolean().default(false),
  batchCode: zOptText(60),
  expiresOn: zOptDate,
  price: zOptPrice,
  requestKey: z.string().max(64).nullish(),
});
export const countSchema = z.object({ productId: zId, warehouseId: zId, counted: zQty0, reason: zOptText(300) });
export const batchSchema = z.object({ status: z.enum(batchStatuses), note: zOptText(300) });
export const reservationSchema = z.object({ productId: zId, qty: zQty, note: zOptText(200) });
export const supplierSchema = z.object({
  name: zText(120),
  contact: zOptText(200),
  terms: zOptText(1000),
  leadDays: zOptInt(0, 365),
  active: z.boolean().default(true),
});
export const offerSchema = z.object({ supplierId: zId, productId: zId, price: zOptPrice.pipe(z.number('validation.price')), note: zOptText(200) });
export const purchaseSchema = z.object({
  supplierId: zId,
  expectedOn: zOptDate,
  note: zOptText(500),
  lines: z.array(z.object({ productId: zId, qty: zQty, price: zOptPrice })).min(1, 'validation.required').max(50),
});
export const receiveSchema = z.object({
  warehouseId: zId,
  lines: z.array(z.object({ qty: zQty0, batchCode: zOptText(60), expiresOn: zOptDate, status: z.enum(batchStatuses).default('OK') })).max(50),
});

export const staffSchema = z.object({
  userId: zId,
  position: zOptText(80),
  competencies: zOptText(500),
  rate: zOptPrice,
  days: zDays,
  note: zOptText(500),
});
export const shiftSchema = z.object({ userId: zId, date: zDate, startTime: zTime, endTime: zTime, note: zOptText(200) });
export const shiftTemplateSchema = z.object({ userId: zId, name: zText(80), days: zDays, startTime: zTime, endTime: zTime, weeks: zOptInt(1, 12).transform((v) => v ?? 4) });
export const leaveSchema = z.object({ userId: zRef, fromDate: zDate, toDate: zDate, reason: zText(200), substituteId: zRef });
export const leaveDecisionSchema = z.object({ accept: z.boolean(), substituteId: zRef });
export const workLogSchema = z.object({ userId: zRef, date: zDate, hours: zQty, note: zOptText(300) });
export const handoverSchema = z.object({ note: zText(3000) });

export const paddockSchema = z.object({
  name: zText(80),
  kind: z.enum(paddockKinds),
  capacity: zOptInt(1, 200).transform((v) => v ?? 1),
  areaM2: zOptInt(1, 10_000_000),
  surface: zOptText(80),
  water: zOptText(80),
  status: z.enum(paddockStatuses).default('OPEN'),
  restUntil: zOptDate,
  note: zOptText(500),
});
export const groupSchema = z.object({ name: zText(80), horseIds: z.array(zId).max(100), note: zOptText(500) });
export const turnoutSchema = z.object({ paddockId: zRef, horseIds: z.array(zId).min(1, 'validation.required').max(100) });

export const assetSchema = z.object({
  name: zText(100),
  kind: z.enum(assetKinds),
  place: zOptText(100),
  ownerName: zOptText(100),
  condition: z.enum(conditions).default('OK'),
  warrantyUntil: zOptDate,
  inspectionDays: zOptInt(1, 3650),
  nextInspection: zOptDate,
  resourceId: zRef,
  note: zOptText(1000),
});
export const faultSchema = z.object({
  assetId: zRef,
  paddockId: zRef,
  title: zText(150),
  description: zOptText(2000),
  blocksUse: z.boolean().default(false),
  until: zOptDate,
});
export const faultStatusSchema = z.object({ status: z.enum(['IN_PROGRESS', 'DONE']) });
export const maintenanceSchema = z.object({
  kind: z.enum(maintenanceKinds),
  date: zDate,
  description: zText(1000),
  vendor: zOptText(120),
  cost: zOptPrice,
});
