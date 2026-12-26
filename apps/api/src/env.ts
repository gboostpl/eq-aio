import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Dev: .env z katalogu repo. Produkcja przekazuje zmienne przez środowisko.
const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const optional = z
  .string()
  .optional()
  .transform((v) => v?.trim() || undefined);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    DATABASE_URL: z.string().min(1),
    API_HOST: z.string().default('0.0.0.0'),
    API_PORT: z.coerce.number().int().default(3000),
    API_URL: z.url(),
    WEB_ORIGINS: z
      .string()
      .min(1)
      .transform((v) => v.split(',').map((o) => new URL(o.trim()).origin)),
    BETTER_AUTH_SECRET: z.string().min(32),
    SMTP_HOST: optional,
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: optional,
    SMTP_PASSWORD: optional,
    MAIL_FROM: z.string().default('EQ-AIO <no-reply@eqaio.local>'),
    MAIL_DEV_INBOX_URL: optional,
    FILES_DIR: z.string().default('.data/files'),
    // Operator platformy: adresy kont (potwierdzone, gdy poczta działa) z dostępem do panelu.
    PLATFORM_ADMIN_EMAILS: z
      .string()
      .optional()
      .transform((v) => (v ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),
    // Płatności webowe (opcjonalne). Klucz produkcyjny wymaga świadomego STRIPE_ALLOW_LIVE=true.
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,
    STRIPE_API_URL: z.string().default('https://api.stripe.com'),
    STRIPE_ALLOW_LIVE: z.stringbool().default(false),
    // Zakupy w sklepach: sekret nagłówka webhooka RevenueCat.
    REVENUECAT_WEBHOOK_AUTH: optional,
    // Push przez usługę Expo (APNs/FCM skonfigurowane w EAS). Domyślnie wyłączone.
    PUSH_ENABLED: z.stringbool().default(false),
    PUSH_API_URL: z.string().default('https://exp.host/--/api/v2/push/send'),
    SUPPORT_EMAIL: optional,
    // AI (opcjonalne). Bez klucza aplikacja działa, a funkcje AI zgłaszają niedostępność.
    ANTHROPIC_API_KEY: optional,
    AI_MODEL_FAST: z.string().default('claude-haiku-5-5'),
    AI_MODEL_STANDARD: z.string().default('claude-opus-5-6'),
    AI_USER_MONTHLY_USD: z.coerce.number().default(3),
    AI_ORG_MONTHLY_USD: z.coerce.number().default(30),
    AI_TRANSCRIBE_URL: optional,
    AI_TRANSCRIBE_KEY: optional,
    AI_TRANSCRIBE_MODEL: z.string().default('whisper-1'),
  })
  .superRefine((env, ctx) => {
    if (env.STRIPE_SECRET_KEY && !env.STRIPE_SECRET_KEY.startsWith('sk_test_') && !env.STRIPE_ALLOW_LIVE) {
      ctx.addIssue({ code: 'custom', path: ['STRIPE_SECRET_KEY'], message: 'dozwolony tylko klucz testowy (sk_test_), chyba że STRIPE_ALLOW_LIVE=true' });
    }
    if (env.NODE_ENV !== 'production') return;
    if (!env.SMTP_HOST) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'wymagane w produkcji' });
    }
    if (!env.API_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['API_URL'], message: 'w produkcji wymagany HTTPS' });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(`Błędna konfiguracja:\n${z.prettifyError(parsed.error)}`);
  process.exit(1);
}
export const env = parsed.data;
export const emailEnabled = Boolean(env.SMTP_HOST);
export const devInboxUrl =
  env.NODE_ENV === 'production' ? null : (env.MAIL_DEV_INBOX_URL ?? null);
