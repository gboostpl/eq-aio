import { z } from 'zod';
import type { Membership } from './core';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

// Komunikaty to klucze i18n (@eq/i18n).
const email = z.string().trim().toLowerCase().pipe(z.email('validation.email'));
const newPassword = z
  .string()
  .min(PASSWORD_MIN, 'validation.passwordMin')
  .max(PASSWORD_MAX, 'validation.passwordMax');
const name = z.string().trim().min(2, 'validation.name').max(80, 'validation.nameMax');

export const signUpSchema = z.object({ name, email, password: newPassword });
export const signInSchema = z.object({
  email,
  password: z.string().min(1, 'validation.required'),
});
export const emailSchema = z.object({ email });
export const resetPasswordSchema = z.object({ password: newPassword });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'validation.required'),
  newPassword,
});
export const profileSchema = z.object({ name });

export const publicConfigSchema = z.object({
  emailEnabled: z.boolean(),
  devInboxUrl: z.string().nullable(),
  supportEmail: z.string().nullable(),
});

const quietTime = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'validation.time').or(z.literal('')).nullish().transform((v) => v || null);
export const preferencesSchema = z.object({
  emailNotifications: z.boolean(),
  pushNotifications: z.boolean(),
  quietFrom: quietTime,
  quietTo: quietTime,
});
export type Preferences = z.infer<typeof preferencesSchema>;
export const pushTokenSchema = z.object({ token: z.string().max(200).regex(/^Expo(nent)?PushToken\[.+\]$/) });
export type PublicConfig = z.infer<typeof publicConfigSchema>;

export const meSchema = z.object({
  user: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
    createdAt: z.string(),
  }),
  activeSessions: z.number().int(),
  intent: z.string().nullable(),
  phone: z.string().nullable(),
  emergencyName: z.string().nullable(),
  emergencyPhone: z.string().nullable(),
  memberships: z.array(z.custom<Membership>()),
  notifications: z.number(),
  invitations: z.number().int(),
});
export type Me = z.infer<typeof meSchema>;
