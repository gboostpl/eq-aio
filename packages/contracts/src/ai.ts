import { z } from 'zod';
import { zId, zOptText, zText } from './common';

export const proposalTypes = ['TASK', 'DELIVERY', 'STABLE_EXPENSE', 'PERSONAL_EXPENSE', 'HEALTH', 'TRAINING', 'NOTE', 'HORSE_PROFILE', 'MESSAGE'] as const;
export type ProposalType = (typeof proposalTypes)[number];

/** Pola propozycji. `*` = wymagane przed zapisem. horseId, productId i threadId wybiera się z list. */
export const proposalFields: Record<ProposalType, string[]> = {
  TASK: ['title*', 'date*', 'time', 'horseId', 'instructions'],
  DELIVERY: ['productId*', 'qty*', 'unit', 'price', 'batchCode', 'expiresOn'],
  STABLE_EXPENSE: ['category*', 'description*', 'amount*', 'date*', 'horseId'],
  PERSONAL_EXPENSE: ['category*', 'description*', 'amount*', 'date*', 'horseId'],
  HEALTH: ['horseId*', 'kind*', 'title*', 'date*', 'provider', 'description', 'nextDueDate'],
  TRAINING: ['horseId*', 'date*', 'type*', 'minutes', 'done', 'note'],
  NOTE: ['horseId*', 'category*', 'title*', 'body', 'occurredAt*'],
  HORSE_PROFILE: ['horseId*', 'breed', 'sex', 'birthDate', 'color', 'ueln', 'chip', 'passport'],
  MESSAGE: ['threadId*', 'body*'],
};

export const composeKinds = ['ANNOUNCEMENT', 'REPLY', 'SUMMARY', 'TRANSLATE', 'OWNER_REPORT', 'AGREEMENT', 'TIDY_NOTES'] as const;
export const insightAreas = ['STABLE', 'STOCK', 'FINANCE', 'TRAINING'] as const;
export const automationKinds = ['LOW_STOCK', 'UPCOMING_VISIT', 'TASK_ESCALATION', 'UNSTAFFED_SHIFT', 'SESSION_SUMMARY', 'MONTH_SUMMARY'] as const;

const zOrg = z.string().nullish().transform((v) => v || null);

export const aiCaptureSchema = z.object({ text: zText(6000), organizationId: zOrg, source: z.enum(['TEXT', 'VOICE']).default('TEXT') });
export const aiApplySchema = z.object({ values: z.record(z.string(), z.string()) });
export const aiAskSchema = z.object({
  question: zText(2000),
  organizationId: zOrg,
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(8).default([]),
});
export const aiComposeSchema = z.object({ kind: z.enum(composeKinds), text: zOptText(6000), threadId: zOrg, horseId: zOrg, organizationId: zOrg, language: zOptText(40) });
export const aiExplainSchema = z.object({ area: z.enum(insightAreas), organizationId: zOrg });
export const automationSchema = z.object({ kind: z.enum(automationKinds), enabled: z.boolean(), organizationId: zOrg });
export const zProposalId = zId;
