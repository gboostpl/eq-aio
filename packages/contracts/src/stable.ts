import { z } from 'zod';
import { zDate, zDateTime, zId, zOptDate, zOptDateTime, zOptInt, zOptPrice, zOptText, zText, zTime } from './common';

export const careTypes = [
  'FEED',
  'HAY',
  'WATER',
  'MUCK',
  'TURNOUT',
  'RUG',
  'BOOTS',
  'GROOMING',
  'EXERCISE',
  'MEDICATION',
  'MANURE',
  'CLEANING',
  'ARENA',
  'MOWING',
  'FENCE',
  'DISINFECTION',
  'TECHNICAL',
  'OTHER',
] as const;
export const priorities = ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'] as const;
export const weekdays = ['1', '2', '3', '4', '5', '6', '7'] as const;
export const executionStatuses = ['DONE', 'PARTIAL', 'SKIPPED'] as const;
export const healthKinds = [
  'VET',
  'VACCINATION',
  'DEWORMING',
  'FARRIER',
  'DENTAL',
  'PHYSIO',
  'SADDLE',
  'OBSERVATION',
  'INJURY',
  'TEST_RESULT',
  'RECOMMENDATION',
] as const;

/** "07:00, 18:00" → ['07:00','18:00']. */
const zTimes = z
  .string()
  .transform((v) => [...new Set(v.split(/[,;\s]+/).filter(Boolean))].sort())
  .pipe(z.array(zTime).min(1, 'validation.time').max(12, 'validation.tooLong'));
const zDateList = z
  .string()
  .nullish()
  .transform((v) => [...new Set((v ?? '').split(/[,;\s]+/).filter(Boolean))].sort())
  .pipe(z.array(zDate).max(60, 'validation.tooLong'));
const zDays = z
  .array(z.enum(weekdays))
  .default([])
  .transform((v) => (v.length ? v : [...weekdays]).map(Number).sort());

export const boxSchema = z.object({
  locationId: zId,
  name: zText(40),
  building: zOptText(60),
  zone: zOptText(60),
  capacity: zOptInt(1, 50).transform((v) => v ?? 1),
  blocked: z.boolean().default(false),
  note: zOptText(300),
});
export const assignBoxSchema = z.object({ boxId: z.string().nullish().transform((v) => v || null) });
export const stayInfoSchema = z.object({
  emergencyInfo: zOptText(2000),
  vetContact: zOptText(200),
  farrierContact: zOptText(200),
  equipment: zOptText(2000),
});
export const absenceSchema = z.object({
  startsAt: zDateTime,
  expectedReturn: zOptDateTime,
  reason: zText(200),
});
export const waitlistSchema = z.object({
  contactName: zText(80),
  contact: zText(120),
  horseName: zText(80),
  preferredDate: zOptDate,
  note: zOptText(1000),
  priority: zOptInt(1, 5).transform((v) => v ?? 3),
  status: z.enum(['WAITING', 'OFFERED', 'ACCEPTED', 'CANCELLED']).default('WAITING'),
});
export const catalogSchema = z.object({
  minutes: zOptInt(5, 720).transform((v) => v ?? undefined),
  name: zText(100),
  description: zOptText(2000),
  price: zOptPrice,
  active: z.boolean().default(true),
});
export const contractSchema = z.object({
  packageName: zText(100),
  terms: zOptText(5000),
  price: zOptPrice,
  validFrom: zDate,
});

const consumption = {
  productId: z.string().nullish().transform((v) => v || null),
  qty: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v) => (v === '' || v == null ? null : Math.round(Number(String(v).replace(',', '.')) * 1000)))
    .pipe(z.number('validation.number').int().positive('validation.number').max(2_000_000_000).nullable()),
};

export const careItemSchema = z.object({
  ...consumption,
  type: z.enum(careTypes),
  title: zText(120),
  instructions: zOptText(2000),
  times: zTimes,
  daysOfWeek: zDays,
  excludedDates: zDateList,
  startDate: zOptDate,
  endDate: zOptDate,
  assigneeId: z.string().nullish().transform((v) => v || null),
  priority: z.enum(priorities).default('NORMAL'),
});

export const taskSchema = z.object({
  ...consumption,
  type: z.enum(careTypes).default('OTHER'),
  title: zText(120),
  instructions: zOptText(2000),
  horseIds: z.array(zId).max(200).default([]),
  date: zDate,
  times: zTimes,
  assigneeId: z.string().nullish().transform((v) => v || null),
  priority: z.enum(priorities).default('NORMAL'),
  /** Puste = zadanie jednorazowe; inaczej seria od `date` do `endDate`. */
  repeatDays: z.array(z.enum(weekdays)).default([]),
  endDate: zOptDate,
});
export const assignTaskSchema = z.object({ assigneeId: z.string().nullish().transform((v) => v || null) });
export const executeTaskSchema = z
  .object({
    status: z.enum(executionStatuses),
    note: zOptText(2000),
    reason: zOptText(500),
    planVersion: z.number().int().nullish(),
    /** Faktycznie zmierzone zużycie; bez niego zapisujemy wartość planowaną jako szacunek. */
    usedQty: consumption.qty,
  })
  .refine((v) => v.status === 'DONE' || v.reason, { path: ['reason'], message: 'validation.required' });
export const problemSchema = z.object({ note: zText(2000) });

export const healthSchema = z.object({
  kind: z.enum(healthKinds),
  title: zText(150),
  date: zDate,
  provider: zOptText(150),
  description: zOptText(5000),
  nextDueDate: zOptDate,
  isPrivate: z.boolean().default(false),
  organizationId: z.string().nullish().transform((v) => v || null),
});
export const performSchema = z.object({ note: zOptText(1000) });

export const orderSchema = z.object({
  organizationId: zId,
  serviceTypeId: zId,
  dates: zDateList.refine((v) => v.length > 0, 'validation.date'),
  time: zTime,
  note: zOptText(1000),
});
export const decideOrderSchema = z.object({ accept: z.boolean(), reply: zOptText(1000) });

export const threadSchema = z.object({
  organizationId: zId,
  kind: z.enum(['DIRECT', 'GROUP', 'ANNOUNCEMENT', 'HORSE', 'TASK', 'ORDER']),
  title: zOptText(150),
  body: zText(5000),
  userIds: z.array(zId).max(100).default([]),
  horseId: z.string().nullish().transform((v) => v || null),
  taskId: z.string().nullish().transform((v) => v || null),
  orderId: z.string().nullish().transform((v) => v || null),
  requiresAck: z.boolean().default(false),
  audience: z.enum(['ALL', 'STAFF', 'CLIENTS']).default('ALL'),
});
export const messageSchema = z.object({ body: zText(5000) });
export const reportSchema = z.object({ reason: zText(500) });

// ---- odpowiedzi API

export type StayRef = { id: string; organizationId: string; organizationName: string };

export type BoxInfo = {
  id: string;
  locationId: string;
  locationName: string;
  name: string;
  building: string | null;
  zone: string | null;
  capacity: number;
  blocked: boolean;
  note: string | null;
  occupants: { stayId: string; horseName: string }[];
};

export type CatalogItem = {
  id: string;
  name: string;
  description: string | null;
  priceGrosze: number | null;
  active: boolean;
};

export type WaitlistItem = {
  id: string;
  contactName: string;
  contact: string;
  horseName: string;
  preferredDate: string | null;
  note: string | null;
  priority: number;
  status: 'WAITING' | 'OFFERED' | 'ACCEPTED' | 'CANCELLED';
};

export type StayDetail = {
  id: string;
  horseId: string;
  horseName: string;
  organizationId: string;
  organizationName: string;
  status: string;
  startedAt: string | null;
  canManage: boolean;
  emergencyInfo: string | null;
  vetContact: string | null;
  farrierContact: string | null;
  equipment: string | null;
  ownerContacts: { name: string; phone: string | null; emergencyName: string | null; emergencyPhone: string | null }[];
  box: { id: string; name: string } | null;
  boxHistory: { name: string; startsAt: string; endsAt: string | null }[];
  contracts: { id: string; version: number; packageName: string; terms: string | null; priceGrosze: number | null; validFrom: string }[];
  absences: { id: string; startsAt: string; expectedReturn: string | null; returnedAt: string | null; reason: string }[];
};

export type CareItemInfo = {
  id: string;
  type: (typeof careTypes)[number];
  title: string;
  instructions: string | null;
  times: string[];
  daysOfWeek: number[];
  excludedDates: string[];
  startDate: string | null;
  endDate: string | null;
  assigneeName: string | null;
  priority: (typeof priorities)[number];
  productId: string | null;
  qty: number | null;
};

export type CarePlanInfo = {
  id: string;
  version: number;
  status: 'DRAFT' | 'APPROVED' | 'SUPERSEDED';
  approvedByName: string | null;
  approvedAt: string | null;
  acknowledged: boolean;
  items: CareItemInfo[];
};

export type TaskInfo = {
  id: string;
  horseId: string | null;
  horseName: string | null;
  boxName: string | null;
  type: (typeof careTypes)[number];
  title: string;
  instructions: string | null;
  date: string;
  time: string;
  overdue: boolean;
  priority: (typeof priorities)[number];
  status: 'OPEN' | 'DONE' | 'PARTIAL' | 'SKIPPED' | 'CANCELLED';
  assigneeId: string | null;
  assigneeName: string | null;
  planVersion: number | null;
  problem: string | null;
  execution: { byName: string; note: string | null; reason: string | null; at: string } | null;
  photos: { id: string; title: string }[];
};

export type TemplateInfo = { id: string; title: string; times: string[]; daysOfWeek: number[]; startDate: string; endDate: string | null; horses: number };

export type CareCard = {
  horseId: string;
  horseName: string;
  stayId: string;
  boxName: string | null;
  away: boolean;
  emergencyInfo: string | null;
  vetContact: string | null;
  ownerContacts: StayDetail['ownerContacts'];
  plan: CarePlanInfo | null;
};

export type HealthRecordInfo = {
  id: string;
  kind: (typeof healthKinds)[number];
  title: string;
  date: string;
  provider: string | null;
  description: string | null;
  nextDueDate: string | null;
  isPrivate: boolean;
  authorName: string;
  organizationName: string | null;
  superseded: boolean;
  canEdit: boolean;
  logs: { byName: string; note: string | null; at: string }[];
  documents: { id: string; title: string }[];
};

export type Reminder = { horseId: string; horseName: string; title: string; kind: string; dueDate: string };

export type ServiceOrderInfo = {
  id: string;
  horseId: string;
  horseName: string;
  organizationName: string;
  name: string;
  priceGrosze: number | null;
  dates: string[];
  time: string;
  note: string | null;
  reply: string | null;
  status: 'SUBMITTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'DONE';
  requestedByName: string;
  done: number;
};

export type ServiceOption = { organizationId: string; organizationName: string; services: CatalogItem[] };

export type ThreadInfo = {
  id: string;
  kind: string;
  title: string;
  organizationName: string;
  lastMessage: string | null;
  updatedAt: string;
  unread: boolean;
  needsAck: boolean;
};

export type ThreadDetail = ThreadInfo & {
  participants: { userId: string; name: string; acknowledged: boolean }[];
  canReply: boolean;
  messages: {
    id: string;
    authorId: string;
    authorName: string;
    body: string;
    hidden: boolean;
    documentId: string | null;
    createdAt: string;
  }[];
};

export type Contact = { userId: string; name: string; role: string; blocked: boolean };
export type AbuseReportInfo = { id: string; reason: string; body: string; authorName: string; reporterName: string; createdAt: string };
export type NotificationInfo = { id: string; title: string; body: string; link: string | null; read: boolean; createdAt: string; emailStatus: string; pushStatus: string };

export type EmergencySheet = {
  organizationName: string;
  generatedAt: string;
  horses: Pick<CareCard, 'horseId' | 'horseName' | 'boxName' | 'away' | 'emergencyInfo' | 'vetContact' | 'ownerContacts'>[];
};

export type Dashboard = {
  today: string;
  tasks: { open: number; overdue: number; done: number; problems: number; mine: number };
  pendingOrders: number;
  pendingStays: number;
  freeBoxes: number;
  horses: number;
};
