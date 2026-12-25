import { z } from 'zod';
import { zDate, zId, zOptDate, zOptInt, zOptText, zText } from './common';

const toGrosze = (v: unknown) => Math.round(Number(String(v).replace(/\s/g, '').replace(',', '.')) * 100);
const money = z.union([z.string().trim().min(1, 'validation.required'), z.number()]);
/** Kwota w zł → grosze, dodatnia. */
export const zMoney = money.transform(toGrosze).pipe(z.number('validation.price').int().positive('validation.price').max(1_000_000_000, 'validation.price'));
export const zSignedMoney = money
  .transform(toGrosze)
  .pipe(z.number('validation.price').int().min(-1_000_000_000).max(1_000_000_000).refine((v) => v !== 0, 'validation.price'));
export const zPeriod = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'validation.date');

export const businessCategories = ['FEED', 'BEDDING', 'LABOUR', 'UTILITIES', 'RENT', 'TRANSPORT', 'REPAIR', 'EQUIPMENT', 'EXTERNAL', 'OTHER'] as const;
export const ownerCategories = ['BOARDING', 'FEED', 'VET', 'FARRIER', 'PHYSIO', 'TRAINING', 'EQUIPMENT', 'COMPETITION', 'TRANSPORT', 'LEASE', 'INSURANCE', 'OTHER'] as const;
export const paymentMethods = ['TRANSFER', 'CASH', 'OTHER'] as const;
export const allocationMethods = ['HORSES', 'DAYS'] as const;

export const subscriptionSchema = z.object({
  horseId: zId,
  clientId: zId,
  name: zText(100),
  amount: zMoney,
  unit: z.enum(['MONTH', 'DAY']).default('MONTH'),
  discountPct: zOptInt(0, 100).transform((v) => v ?? 0),
  absenceDiscountPct: zOptInt(0, 100).transform((v) => v ?? 0),
  includedServiceIds: z.array(zId).default([]),
  startsOn: zDate,
  endsOn: zOptDate,
});
export const endSubscriptionSchema = z.object({ endsOn: zDate });
export const priceRuleSchema = z.object({ serviceTypeId: zId, clientId: z.string().nullish().transform((v) => v || null), price: zMoney, validFrom: zDate });
export const runBillingSchema = z.object({ period: zPeriod });
export const chargeSchema = z.object({
  clientId: zId,
  horseId: z.string().nullish().transform((v) => v || null),
  description: zText(200),
  amount: zSignedMoney,
  category: z.enum(ownerCategories).default('BOARDING'),
  dueOn: zOptDate,
});
export const chargeUpdateSchema = z.object({ amount: zMoney.optional(), void: z.boolean().default(false), reason: zOptText(200) });
export const paymentSchema = z.object({
  clientId: zId,
  amount: zSignedMoney,
  method: z.enum(paymentMethods),
  paidOn: zDate,
  note: zOptText(200),
  requestKey: z.string().max(64).nullish(),
});
export const expenseSchema = z.object({
  category: z.enum(businessCategories),
  description: zText(200),
  amount: zMoney,
  date: zDate,
  horseId: z.string().nullish().transform((v) => v || null),
  monthly: z.boolean().default(false),
  estimated: z.boolean().default(false),
});

export const personalExpenseSchema = z.object({
  category: z.enum(ownerCategories),
  description: zText(200),
  amount: zMoney,
  date: zDate,
  horseIds: z.array(zId).max(20).default([]),
  repeat: z.enum(['NONE', 'MONTHLY', 'YEARLY']).default('NONE'),
  planned: z.boolean().default(false),
  paidById: z.string().nullish().transform((v) => v || null),
  /** Dzielić z osobami wskazanymi w zasadach podziału konia. */
  split: z.boolean().default(false),
});
export const budgetSchema = z.object({ category: z.string().default('ALL'), monthly: zMoney });
export const shareRuleSchema = z.object({
  category: z.string().default('ALL'),
  shares: z.array(z.object({ userId: zId, pct: z.coerce.number().int().min(0).max(100) })).min(1),
});
export const settlementSchema = z.object({ toUserId: zId, amount: zMoney, date: zDate });
