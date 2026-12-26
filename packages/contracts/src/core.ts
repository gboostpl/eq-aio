import { z } from 'zod';
import { zDateTime, zId, zOptDate, zOptDateTime, zOptInt, zOptText, zText } from './common';

export const horseCategories = [
  'BASIC',
  'IDENTITY',
  'HEALTH',
  'CARE',
  'TRAINING',
  'DOCUMENTS',
  'CONTACTS',
] as const;
export type HorseCategory = (typeof horseCategories)[number];
export const zCategories = z.array(z.enum(horseCategories)).max(horseCategories.length);

export const relationshipKinds = ['OWNER', 'CO_OWNER', 'LESSEE', 'CAREGIVER', 'RIDER'] as const;
export type RelationshipKind = (typeof relationshipKinds)[number];
export const isOwnerKind = (kind: string) => kind === 'OWNER' || kind === 'CO_OWNER';

export const orgTypes = ['BOARDING', 'RIDING_SCHOOL', 'TRAINING', 'PRACTICE', 'OTHER'] as const;
export const orgRoles = ['OWNER', 'MANAGER', 'STAFF', 'TRAINER', 'SPECIALIST', 'CLIENT'] as const;
export type OrgRole = (typeof orgRoles)[number];

export const orgPermissions = [
  'org.manage',
  'members.manage',
  'horses.view',
  'horses.manage',
  'stable.manage',
  'tasks.manage',
  'tasks.execute',
  'messages.announce',
  'messages.moderate',
  'bookings.manage',
  'stock.manage',
  'staff.manage',
  'facility.manage',
  'finance.manage',
  'school.manage',
] as const;
export type OrgPermission = (typeof orgPermissions)[number];

export const rolePermissions: Record<OrgRole, readonly OrgPermission[]> = {
  OWNER: orgPermissions,
  MANAGER: orgPermissions,
  STAFF: ['horses.view', 'tasks.execute'],
  TRAINER: [],
  SPECIALIST: [],
  CLIENT: [],
};

export const horseSexes = ['MARE', 'GELDING', 'STALLION', 'UNKNOWN'] as const;
export const userIntents = ['OWN_HORSE', 'RIDE', 'RUN_STABLE', 'TRAINER', 'SPECIALIST'] as const;

export const onboardingSchema = z.object({ intent: z.enum(userIntents) });

export const contactSchema = z.object({
  phone: zOptText(30),
  emergencyName: zOptText(80),
  emergencyPhone: zOptText(30),
});

export const orgSchema = z.object({
  name: zText(100),
  type: z.enum(orgTypes),
  phone: zOptText(30),
  email: zOptText(120),
});
export const locationSchema = z.object({ name: zText(100), address: zOptText(200) });
export const joinSchema = z.object({ joinCode: zText(20).transform((v) => v.toUpperCase()) });
export const memberUpdateSchema = z.object({
  role: z.enum(orgRoles),
  permissions: z.array(z.enum(orgPermissions)).optional(),
});

export const horseSchema = z.object({
  name: zText(80),
  breed: zOptText(80),
  sex: z.enum(horseSexes).default('UNKNOWN'),
  birthDate: zOptDate,
  color: zOptText(50),
  heightCm: zOptInt(50, 250),
  weightKg: zOptInt(30, 1500),
  ueln: zOptText(30),
  chip: zOptText(30),
  passport: zOptText(30),
  privateNotes: zOptText(4000),
});
export const createHorseSchema = horseSchema.extend({
  /** Profil roboczy tworzony przez ośrodek dla klienta, który nie ma jeszcze konta. */
  organizationId: zId.nullish(),
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('validation.email')),
  role: z.enum(orgRoles),
});
export const inviteHorseSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('validation.email')),
  relationship: z.union([z.enum(relationshipKinds), z.literal('SHARE')]),
  read: zCategories.default([]),
  write: zCategories.default([]),
  accessUntil: zOptDateTime,
});
export const inviteStaySchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('validation.email')),
});
export const acceptInvitationSchema = z.object({
  horseId: zId.nullish(),
  newHorseName: zOptText(80),
  read: zCategories.default([]),
  write: zCategories.default([]),
});
export const requestStaySchema = z.object({
  joinCode: zText(20).transform((v) => v.toUpperCase()),
  read: zCategories,
  write: zCategories.default([]),
});
export const grantUpdateSchema = z.object({ read: zCategories, write: zCategories });

export const eventSchema = z.object({
  category: z.enum(horseCategories),
  title: zText(120),
  body: zOptText(4000),
  occurredAt: zDateTime,
  isPrivate: z.boolean().default(false),
  organizationId: zId.nullish(),
});

export const documentMetaSchema = z.object({
  title: zText(120),
  category: z.enum(horseCategories),
  isPrivate: z.boolean().default(false),
  organizationId: zId.nullish(),
});

export const uploadMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4', 'video/quicktime'] as const;
export const uploadMaxBytes = 50 * 1024 * 1024;

// ---- odpowiedzi API

export type Membership = {
  id: string;
  organizationId: string;
  organizationName: string;
  role: OrgRole;
  permissions: OrgPermission[];
  status: 'PENDING' | 'ACTIVE';
};

export type OrgDetail = {
  id: string;
  name: string;
  type: (typeof orgTypes)[number];
  phone: string | null;
  email: string | null;
  joinCode: string | null;
  my: Membership;
  locations: { id: string; name: string; address: string | null }[];
};

export type Member = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
  permissions: OrgPermission[];
  status: 'PENDING' | 'ACTIVE';
};

export type HistoryEntry = {
  id: string;
  action: string;
  actorName: string;
  detail: string | null;
  createdAt: string;
};

export type HorseSummary = {
  id: string;
  name: string;
  breed: string | null;
  relationship: RelationshipKind | null;
  organizations: string[];
  photoUrl: string | null;
};

export type HorseDetail = HorseSummary & {
  sex: (typeof horseSexes)[number] | null;
  birthDate: string | null;
  color: string | null;
  heightCm: number | null;
  weightKg: number | null;
  ueln: string | null;
  chip: string | null;
  passport: string | null;
  privateNotes: string | null;
  read: HorseCategory[];
  write: HorseCategory[];
  isOwner: boolean;
  canShare: boolean;
  hasOwner: boolean;
  /** Ośrodki, w imieniu których bieżący użytkownik może dodawać wpisy. */
  orgContexts: { id: string; name: string }[];
};

export type HorseAccessInfo = {
  people: { id: string; userId: string; name: string; kind: RelationshipKind }[];
  grants: {
    id: string;
    name: string;
    isOrganization: boolean;
    read: HorseCategory[];
    write: HorseCategory[];
    expiresAt: string | null;
  }[];
  stays: StayInfo[];
  invitations: { id: string; email: string; kind: string; expiresAt: string }[];
};

export type StayInfo = {
  id: string;
  horseId: string;
  horseName: string;
  organizationId: string;
  organizationName: string;
  status: 'PENDING' | 'ACTIVE' | 'ENDED' | 'REJECTED';
  startedAt: string | null;
  endedAt: string | null;
};

export type TimelineEvent = {
  id: string;
  category: HorseCategory;
  title: string;
  body: string | null;
  occurredAt: string;
  authorName: string;
  organizationName: string | null;
  isPrivate: boolean;
};

export type DocumentInfo = {
  id: string;
  title: string;
  category: HorseCategory;
  fileName: string;
  mime: string;
  size: number;
  createdAt: string;
  organizationName: string | null;
  isPrivate: boolean;
  canDelete: boolean;
};

export type InvitationInfo = {
  id: string;
  kind: 'MEMBER' | 'HORSE_SHARE' | 'HORSE_RELATION' | 'STAY';
  fromName: string;
  organizationName: string | null;
  horseName: string | null;
  role: OrgRole | null;
  relationship: RelationshipKind | null;
  read: HorseCategory[];
  write: HorseCategory[];
  expiresAt: string;
};
