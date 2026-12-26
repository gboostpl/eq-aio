import { z } from 'zod';
import { zDateTime, zId, zOptInt, zOptPrice, zOptText, zText, zTime } from './common';
import { weekdays } from './stable';

export const resourceKinds = [
  'ARENA',
  'TRAILER',
  'YARD',
  'LUNGE_RING',
  'WASH',
  'WALKER',
  'GUEST_BOX',
  'PADDOCK',
  'HORSE',
  'TRAINER',
  'EQUIPMENT',
  'TRAILER',
  'CUSTOM',
] as const;
export const bookingTypes = ['RIDE', 'TRAINING', 'GROUP_TRAINING', 'COMPETITION', 'SERVICE', 'OTHER'] as const;
export const eventTypes = ['PERSONAL', 'HORSE', 'STABLE', 'VISIT'] as const;
export const bookingRoles = ['MANAGER', 'STAFF', 'TRAINER', 'SPECIALIST', 'CLIENT'] as const;

export const resourceSchema = z.object({
  name: zText(80),
  kind: z.enum(resourceKinds),
  locationId: z.string().nullish().transform((v) => v || null),
  userId: z.string().nullish().transform((v) => v || null),
  capacity: zOptInt(1, 100).transform((v) => v ?? 1),
  shareable: z.boolean().default(false),
  requiresApproval: z.boolean().default(false),
  price: zOptPrice,
  minMinutes: zOptInt(5, 1440).transform((v) => v ?? 30),
  maxMinutes: zOptInt(5, 1440).transform((v) => v ?? 120),
  bufferMinutes: zOptInt(0, 240).transform((v) => v ?? 0),
  allowedRoles: z.array(z.enum(bookingRoles)).default([]),
  openDays: z.array(z.enum(weekdays)).default([]),
  openFrom: zTime.default('06:00'),
  openTo: zTime.default('22:00'),
  active: z.boolean().default(true),
});

export const blockSchema = z.object({
  resourceId: z.string().nullish().transform((v) => v || null),
  horseId: z.string().nullish().transform((v) => v || null),
  start: zDateTime,
  end: zDateTime,
  reason: zOptText(300),
});

export const slotSchema = z.object({
  resourceIds: z.array(zId).min(1, 'validation.required').max(10),
  horseIds: z.array(zId).max(10).default([]),
  participantIds: z.array(zId).max(30).default([]),
  start: zDateTime,
  minutes: z.coerce.number().int().min(5, 'validation.number').max(1440, 'validation.number'),
  exclusive: z.boolean().default(false),
});

export const bookingSchema = slotSchema.extend({
  title: zOptText(120),
  type: z.enum(bookingTypes).default('RIDE'),
  openForJoin: z.boolean().default(false),
  note: zOptText(1000),
  repeatWeeks: zOptInt(1, 26).transform((v) => v ?? 1),
  requestKey: z.string().max(64).nullish(),
});

export const rescheduleSchema = z.object({
  start: zDateTime,
  minutes: z.coerce.number().int().min(5, 'validation.number').max(1440, 'validation.number'),
});
export const attendanceSchema = z.object({ userId: zId, attendance: z.enum(['PRESENT', 'ABSENT', 'UNKNOWN']) });

export const calendarEventSchema = z.object({
  type: z.enum(eventTypes).default('PERSONAL'),
  title: zText(150),
  note: zOptText(2000),
  start: zDateTime,
  end: zDateTime,
  organizationId: z.string().nullish().transform((v) => v || null),
  horseId: z.string().nullish().transform((v) => v || null),
});

// ---- odpowiedzi API

export type ResourceInfo = {
  id: string;
  name: string;
  kind: (typeof resourceKinds)[number];
  locationId: string | null;
  userId: string | null;
  capacity: number;
  shareable: boolean;
  requiresApproval: boolean;
  priceGrosze: number | null;
  minMinutes: number;
  maxMinutes: number;
  bufferMinutes: number;
  allowedRoles: string[];
  openDays: number[];
  openFrom: string;
  openTo: string;
  active: boolean;
  canBook: boolean;
  canBlock: boolean;
};

export type Problem = { code: string; name: string };
export type CheckResult = {
  problems: Problem[];
  warnings: string[];
  priceGrosze: number | null;
  needsApproval: boolean;
  nextSlots: string[];
  alternatives: { id: string; name: string }[];
};

export type BookingInfo = {
  id: string;
  organizationId: string;
  title: string;
  type: (typeof bookingTypes)[number];
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'REJECTED' | 'COMPLETED' | 'NO_SHOW';
  exclusive: boolean;
  openForJoin: boolean;
  startsAt: string;
  endsAt: string;
  resources: { id: string; name: string }[];
  horses: { id: string; name: string }[];
  participants: { userId: string; name: string; attendance: string }[];
  note: string | null;
  priceGrosze: number | null;
  seriesId: string | null;
  holdExpiresAt: string | null;
  createdByName: string;
  canCancel: boolean;
  canManage: boolean;
  canJoin: boolean;
  joined: boolean;
  logs: { at: string; byName: string; action: string; detail: string | null }[];
};

export type BlockInfo = { id: string; resourceName: string | null; horseName: string | null; startsAt: string; endsAt: string; reason: string | null };
export type WaitlistBooking = { id: string; status: string; startsAt: string; resources: string[]; userName: string; bookingId: string | null; mine: boolean };
export type Utilization = { resourceId: string; name: string; hours: number; bookings: number };

export type CalendarItem = {
  id: string;
  source: 'BOOKING' | 'TASK' | 'EVENT' | 'BLOCK' | 'HEALTH';
  title: string;
  start: string;
  end: string;
  status: string | null;
  organizationName: string | null;
  resourceIds: string[];
  resources: string[];
  horses: string[];
  href: string | null;
  mine: boolean;
  /** true = szczegóły ukryte, widać tylko zajętość. */
  masked: boolean;
};
