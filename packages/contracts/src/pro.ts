import { z } from 'zod';
import { zDate, zDateTime, zId, zOptDate, zOptInt, zOptText, zText } from './common';
import { zCategories } from './core';
import { zMoney } from './finance';

export const proKinds = ['TRAINER', 'VET', 'FARRIER', 'PHYSIO', 'DENTIST', 'SADDLE_FITTER', 'NUTRITIONIST', 'GROOM', 'OTHER'] as const;
export const sessionTypes = ['DRESSAGE', 'JUMPING', 'TRAIL', 'POLES', 'CAVALETTI', 'LUNGE', 'GROUNDWORK', 'WALK', 'WALKER', 'CONDITIONING', 'REST', 'OTHER'] as const;
export const goalKinds = ['SHORT', 'LONG', 'COMPETITION'] as const;
const zRef = z.string().nullish().transform((v) => v || null);
const zOptStart = z.union([zDateTime, z.literal('')]).nullish().transform((v) => v || null);
const zOptTime = z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'validation.time'), z.literal('')]).nullish().transform((v) => v || null);

export const proProfileSchema = z.object({
  kinds: z.array(z.enum(proKinds)).min(1, 'validation.required'),
  headline: zOptText(150),
  bio: zOptText(2000),
  disciplines: zOptText(500),
  areas: zOptText(500),
});
export const pairSchema = z.object({
  horseId: zId,
  riderId: zRef,
  trainerId: zRef,
  discipline: zOptText(100),
  level: zOptText(100),
  goals: zOptText(1000),
  plan: zOptText(3000),
  notes: zOptText(2000),
});
export const sessionSchema = z.object({
  horseId: zRef,
  riderId: zRef,
  pairId: zRef,
  date: zDate,
  time: zOptTime,
  minutes: zOptInt(0, 720).transform((v) => v ?? 45),
  type: z.enum(sessionTypes),
  place: zOptText(100),
  plan: zOptText(2000),
  done: zOptText(2000),
  intensity: zOptInt(1, 5),
  observations: zOptText(2000),
  note: zOptText(2000),
  status: z.enum(['PLANNED', 'DONE', 'SKIPPED']).default('DONE'),
  repeatWeeks: zOptInt(1, 26).transform((v) => v ?? 1),
});
export const confirmSessionSchema = z.object({
  status: z.enum(['DONE', 'SKIPPED']).default('DONE'),
  done: zOptText(2000),
  note: zOptText(2000),
  intensity: zOptInt(1, 5),
  minutes: zOptInt(0, 720),
});
export const goalSchema = z.object({ userId: zRef, horseId: zRef, title: zText(200), kind: z.enum(goalKinds).default('SHORT'), targetDate: zOptDate });

export const appointmentSchema = z.object({
  organizationId: zId,
  clientId: zRef,
  horseId: zRef,
  serviceTypeId: zId,
  start: zOptStart,
  place: zOptText(150),
  note: zOptText(1000),
  travel: z.union([zMoney, z.literal('')]).nullish().transform((v) => (typeof v === 'number' ? v : 0)),
  /** Części kartoteki udostępniane wykonawcy (wybiera klient). */
  share: zCategories.default([]),
});
export const proposeSchema = z.object({ start: zDateTime, travel: z.union([zMoney, z.literal('')]).nullish().transform((v) => (typeof v === 'number' ? v : null)) });
export const acceptSchema = z.object({ share: zCategories.default([]) });
export const visitReportSchema = z.object({
  report: zText(5000),
  recommendations: zOptText(3000),
  followUpOn: zOptDate,
});
export const visitDaySchema = z.object({
  joinCode: zText(20).transform((v) => v.toUpperCase()),
  serviceTypeId: zId,
  start: zDateTime,
  horseIds: z.array(zId).min(1, 'validation.required').max(40),
});
export const connectSchema = z.object({ joinCode: zText(20).transform((v) => v.toUpperCase()) });
