import { z } from 'zod';
import { zDate, zDateTime, zId, zOptDate, zOptInt, zOptText, zText } from './common';
import { zCategories } from './core';
import { zMoney } from './finance';

export const disciplines = ['DRESSAGE', 'JUMPING', 'EVENTING', 'ENDURANCE', 'DRIVING', 'WESTERN', 'VAULTING', 'RECREATION', 'OTHER'] as const;
export const entryStatuses = ['PLANNED', 'SUBMITTED', 'CONFIRMED', 'WITHDRAWN', 'DONE'] as const;
export const tripPurposes = ['COMPETITION', 'CLINIC', 'BOARDING', 'TRAINING', 'OTHER'] as const;
export const costKinds = ['ENTRY_FEE', 'TRANSPORT', 'STABLING', 'LODGING', 'TRAINER', 'SPECIALIST', 'EQUIPMENT', 'OTHER'] as const;
export const splitMethods = ['HORSES', 'PERCENT', 'AMOUNT'] as const;
export const breedingKinds = ['COVERING', 'INSEMINATION', 'VISIT', 'PREGNANCY', 'FOALING', 'FOAL_LOG', 'NOTE'] as const;
export const leadStages = ['INTERESTED', 'VIEWING', 'TRIAL', 'NEGOTIATION', 'DECLINED', 'BOUGHT'] as const;
export const saleFields = ['name', 'breed', 'sex', 'birthDate', 'color', 'heightCm', 'ueln', 'price', 'description', 'pedigree', 'results'] as const;

const zRef = z.string().nullish().transform((v) => v || null);
const zOptNum = z.union([z.string(), z.number()]).nullish().transform((v, ctx) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) ctx.addIssue({ code: 'custom', message: 'validation.number' });
  return n;
});
const zOptMoney = z.union([zMoney, z.literal('')]).nullish().transform((v) => (typeof v === 'number' ? v : null));

export const competitionSchema = z.object({
  name: zText(150),
  place: zOptText(150),
  discipline: z.enum(disciplines),
  startDate: zDate,
  endDate: zOptDate,
  entryDeadline: zOptDate,
  organizationId: zRef,
  notes: zOptText(3000),
});
export const entrySchema = z.object({
  horseId: zId,
  riderId: zRef,
  trainerId: zRef,
  responsibleId: zRef,
  className: zText(100),
  startsAt: zOptText(20),
  notes: zOptText(2000),
});
export const entryUpdateSchema = z.object({
  status: z.enum(entryStatuses),
  startsAt: zOptText(20),
  place: zOptInt(1, 1000),
  score: zOptNum,
  result: zOptText(200),
  notes: zOptText(2000),
  trainerNotes: zOptText(2000),
});
export const templateSchema = z.object({ name: zText(100), items: z.string().transform((v) => v.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 60)) });
export const checklistSchema = z.object({ refKey: zText(80), templateId: zRef, title: zOptText(200), due: zOptDate, assigneeId: zRef });
export const tripSchema = z.object({
  organizationId: zRef,
  competitionId: zRef,
  purpose: z.enum(tripPurposes),
  origin: zText(150),
  destination: zText(150),
  stops: zOptText(500),
  departAt: zDateTime,
  returnAt: zDateTime,
  carrier: zOptText(150),
  driver: zOptText(150),
  vehicleId: zRef,
  vehicle: zOptText(150),
  emergency: zOptText(150),
  horseIds: z.array(zId).min(1, 'validation.required').max(30),
});
export const costSchema = z.object({
  refKey: zText(80),
  kind: z.enum(costKinds),
  description: zText(200),
  amount: zMoney,
  date: zDate,
  method: z.enum(splitMethods).default('HORSES'),
  /** "email lub id = udział/kwota" w liniach; puste dla podziału wg koni. */
  shares: zOptText(1000),
});

export const pedigreeSchema = z.object({ path: z.string().regex(/^[SD]{1,4}$/), parentHorseId: zRef, name: zOptText(100) });
export const breedingSchema = z.object({
  kind: z.enum(breedingKinds),
  date: zDate,
  sireId: zRef,
  sireName: zOptText(100),
  foalName: zOptText(80),
  specialist: zOptText(150),
  notes: zOptText(3000),
  remindOn: zOptDate,
});

export const saleSchema = z.object({ horseId: zId, description: zOptText(4000), price: zOptMoney });
export const saleStatusSchema = z.object({ status: z.enum(['OPEN', 'NEGOTIATION', 'SOLD', 'CLOSED']) });
export const leadSchema = z.object({ name: zText(100), contact: zOptText(150), stage: z.enum(leadStages).default('INTERESTED'), meetingAt: zOptText(20), note: zOptText(500) });
export const saleLinkSchema = z.object({ fields: z.array(z.enum(saleFields)).min(1, 'validation.required'), documentIds: z.array(zId).default([]), days: zOptInt(1, 60).transform((v) => v ?? 7) });
export const transferSchema = z.object({
  horseId: zId,
  toEmail: z.email('validation.email').transform((v) => v.toLowerCase()),
  categories: zCategories.default([]),
  documentIds: z.array(zId).default([]),
});
export const leaseSchema = z.object({
  horseId: zId,
  lesseeEmail: z.email('validation.email').transform((v) => v.toLowerCase()),
  kind: z.enum(['FULL', 'SHARED']),
  startsOn: zDate,
  endsOn: zOptDate,
  days: z.array(z.union([z.string(), z.number()])).default([]).transform((v) => v.map(Number).filter((n) => n >= 1 && n <= 7)),
  duties: zOptText(2000),
  expenseRules: zOptText(2000),
  fee: z.union([zMoney, z.literal('')]).nullish().transform((v) => (typeof v === 'number' ? v : 0)),
  read: zCategories.default(['BASIC']),
  write: zCategories.default([]),
  canBook: z.boolean().default(true),
});
