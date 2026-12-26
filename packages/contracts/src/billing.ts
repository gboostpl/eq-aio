import { z } from 'zod';

export const limitKeys = ['horses', 'organizations', 'locations', 'students', 'storageMb', 'aiOps', 'scans', 'transcriptionMinutes', 'sms'] as const;
export type LimitKey = (typeof limitKeys)[number];
export const monthlyLimits: readonly LimitKey[] = ['aiOps', 'scans', 'transcriptionMinutes', 'sms'];
export const audiences = ['PERSONAL', 'ORGANIZATION', 'PROFESSIONAL'] as const;
export const packageKinds = ['FREE', 'BUNDLE', 'ADDON'] as const;
export const billingIntervals = ['MONTH', 'YEAR'] as const;

const id = z.string().min(1).max(64);
const orgId = id.nullish();
const limits = z.partialRecord(z.enum(limitKeys), z.number().int().min(0));

export const billingScopeSchema = z.object({ organizationId: orgId });
export const trialSchema = z.object({ organizationId: orgId, packageId: id, promo: z.string().max(40).optional() });
export const checkoutSchema = trialSchema.extend({ interval: z.enum(billingIntervals) });
export const changePlanSchema = z.object({ packageId: id, interval: z.enum(billingIntervals) });
export const quoteSchema = z.object({ organizationId: orgId, modules: z.array(z.string().max(8)).min(1).max(30), interval: z.enum(billingIntervals) });
export const supportSchema = z.object({ kind: z.enum(['SUPPORT', 'ABUSE']), message: z.string().trim().min(5).max(2000) });

export const moduleUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300),
  features: z.array(z.string().trim().max(80)).max(20),
  audience: z.enum([...audiences, 'ALL']),
  requires: z.array(z.string().max(8)).max(20),
  available: z.boolean(),
});
export const packageSchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9_]{2,30}$/),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300),
  audience: z.enum(audiences),
  kind: z.enum(packageKinds),
  active: z.boolean().default(true),
  trialDays: z.coerce.number().int().min(0).max(365).default(0),
});
export const versionSchema = z.object({
  modules: z.array(z.string().max(8)).max(30),
  limits,
  priceMonthly: z.number().int().min(0).max(100_000_000),
  priceYearly: z.number().int().min(0).max(1_000_000_000),
  priceGross: z.boolean(),
  storeSku: z.string().max(100).nullish(),
});
export const grantSchema = z.object({
  email: z.email().optional(),
  organizationId: orgId,
  packageId: id,
  until: z.iso.date().nullish(),
  priceGrosze: z.number().int().min(0).default(0),
  interval: z.enum(billingIntervals).default('MONTH'),
  limits: limits.optional(),
  note: z.string().trim().min(3).max(300),
});
export const promoSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/),
  percentOff: z.number().int().min(0).max(100).default(0),
  trialDays: z.number().int().min(0).max(365).default(0),
  packageId: id.nullish(),
  validUntil: z.iso.date().nullish(),
  maxUses: z.number().int().min(1).nullish(),
  active: z.boolean().default(true),
});
export const settingsSchema = z.object({
  enforcement: z.boolean(),
  graceDays: z.number().int().min(0).max(60),
  aiUserMonthlyUsd: z.number().min(0),
  aiOrgMonthlyUsd: z.number().min(0),
  aiPlatformMonthlyUsd: z.number().min(0),
  aiModelFast: z.string().trim().min(3).max(60),
  aiModelStandard: z.string().trim().min(3).max(60),
});
export type PlatformSettings = z.infer<typeof settingsSchema>;
export const infraCostSchema = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/), name: z.string().trim().min(2).max(100), amountGrosze: z.number().int().min(0) });
export const resolveReportSchema = z.object({ resolution: z.string().trim().min(2).max(500) });
