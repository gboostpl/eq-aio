import { expo } from '@better-auth/expo';
import { PASSWORD_MAX, PASSWORD_MIN } from '@eq/contracts';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { db } from './db';
import { emailEnabled, env } from './env';
import { sendMail } from './mail';

export const auth = betterAuth({
  appName: 'EQ-AIO',
  baseURL: env.API_URL,
  basePath: '/v1/auth',
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: 'postgresql' }),
  trustedOrigins: [
    ...env.WEB_ORIGINS,
    'eqaio://',
    // Expo Go / dev client w sieci lokalnej.
    ...(env.NODE_ENV === 'production' ? [] : ['exp://', 'exp+eq-aio://']),
  ],
  plugins: [expo()],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: PASSWORD_MIN,
    maxPasswordLength: PASSWORD_MAX,
    requireEmailVerification: emailEnabled,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: emailEnabled
      ? async ({ user, url }) =>
          sendMail(user.email, 'Reset hasła w EQ-AIO', 'Ustaw nowe hasło (link ważny 1 h):', url)
      : undefined,
  },
  emailVerification: emailEnabled
    ? {
        sendOnSignUp: true,
        sendOnSignIn: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: async ({ user, url }) =>
          sendMail(user.email, 'Potwierdź adres e-mail w EQ-AIO', 'Potwierdź swój adres:', url),
      }
    : undefined,
  session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      '/sign-in/email': { window: 60, max: 10 },
      '/sign-up/email': { window: 60, max: 5 },
      '/request-password-reset': { window: 60, max: 3 },
      '/send-verification-email': { window: 60, max: 3 },
    },
  },
  // Adres klienta ustawia wyłącznie nasz serwer (patrz app.ts).
  advanced: { ipAddress: { ipAddressHeaders: ['x-eq-client-ip'] } },
});
