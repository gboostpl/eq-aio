import { z } from 'zod';
import { zDate, zDateTime, zId, zOptDate, zOptInt, zOptText, zText, zTime } from './common';
import { zMoney } from './finance';

export const lessonKinds = ['INDIVIDUAL', 'GROUP', 'LUNGE', 'RECREATION', 'SPORT', 'TRAIL', 'LEAD', 'CHILDREN', 'CONSULTATION', 'OTHER'] as const;
const zRef = z.string().nullish().transform((v) => v || null);
const int = (min: number, max: number, fallback: number) => zOptInt(min, max).transform((v) => v ?? fallback);

export const schoolSettingsSchema = z.object({ publicBooking: z.boolean().default(false), autoApprove: z.boolean().default(true) });
export const lessonTypeSchema = z.object({
  name: zText(100),
  kind: z.enum(lessonKinds),
  price: zMoney,
  minutes: int(15, 480, 60),
  level: int(1, 5, 1),
  capacity: int(1, 30, 1),
  needsHorse: z.boolean().default(true),
  resourceId: zRef,
  cancelHours: int(0, 336, 24),
  lateUsesEntry: z.boolean().default(true),
  noShowUsesEntry: z.boolean().default(true),
  active: z.boolean().default(true),
});
export const riderSchema = z.object({
  guardianId: zRef,
  name: zText(100),
  birthYear: zOptInt(1920, 2100),
  level: int(1, 5, 1),
  emergencyContact: zOptText(200),
  consents: zOptText(1000),
  goals: zOptText(500),
  preferences: zOptText(500),
  preferredInstructorId: zRef,
});
export const riderGroupSchema = z.object({
  name: zText(80),
  lessonTypeId: zId,
  instructorId: zId,
  weekday: z.coerce.number().int().min(1).max(7),
  time: zTime,
  riderIds: z.array(zId).max(30).default([]),
});
export const schoolHorseSchema = z.object({
  horseId: zId,
  lessonTypeIds: z.array(zId).default([]),
  maxLevel: int(1, 5, 5),
  maxLessonsDay: int(1, 12, 3),
  maxMinutesDay: int(15, 720, 180),
  restDays: z.array(z.string()).default([]).transform((v) => v.map(Number)),
  preferredInstructorId: zRef,
  note: zOptText(500),
});
export const lessonSchema = z.object({
  lessonTypeId: zId,
  instructorId: zId,
  resourceId: zRef,
  start: zDateTime,
  repeatWeeks: int(1, 26, 1),
  groupId: zRef,
});
export const lessonChangeSchema = z.object({ instructorId: zRef, start: z.union([zDateTime, z.literal('')]).nullish().transform((v) => v || null) });
export const enrollSchema = z.object({ riderId: zId, passId: zRef });
export const assignHorseSchema = z.object({ horseId: zRef });
export const lessonAttendanceSchema = z.object({ present: z.boolean() });
export const lessonNoteSchema = z.object({ topic: zOptText(200), exercises: zOptText(1000), skills: zOptText(1000), remarks: zOptText(1000), nextGoal: zOptText(500) });
export const passTypeSchema = z.object({
  name: zText(100),
  entries: int(1, 500, 1),
  validDays: int(1, 730, 90),
  price: zMoney,
  lessonTypeIds: z.array(zId).default([]),
  transferable: z.boolean().default(false),
  active: z.boolean().default(true),
});
export const sellPassSchema = z.object({ passTypeId: zId, riderId: zId, price: z.union([zMoney, z.literal('')]).nullish().transform((v) => (typeof v === 'number' ? v : null)), validFrom: zOptDate });
export const passActionSchema = z.object({
  action: z.enum(['ADJUST', 'EXTEND', 'FREEZE', 'TRANSFER']),
  entries: zOptInt(-500, 500),
  days: zOptInt(1, 365),
  riderId: zRef,
  note: zOptText(200),
});
export const lessonRequestSchema = z.object({
  lessonId: zRef,
  name: zText(100),
  contact: zText(150),
  riderName: zOptText(100),
  message: zOptText(500),
});
