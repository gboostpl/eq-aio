import nodemailer from 'nodemailer';
import { env } from './env';

const transport = env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      requireTLS: env.NODE_ENV === 'production' && !env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 10_000,
    })
  : null;

let lastCheck: { at: number; ok: Promise<boolean> } | undefined;

/** Czy serwer SMTP przyjmuje połączenia. Wynik buforowany, żeby nie zalewać serwera. */
export function mailAvailable(): Promise<boolean> {
  if (!transport) return Promise.resolve(false);
  if (!lastCheck || Date.now() - lastCheck.at > 15_000) {
    const ok = transport.verify().then(
      () => true,
      () => false,
    );
    lastCheck = { at: Date.now(), ok };
  }
  return lastCheck.ok;
}

export async function sendMail(to: string, subject: string, intro: string, url: string) {
  if (!transport) throw new Error('Dostarczanie e-mail nie jest skonfigurowane');
  await transport.sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    text: `${intro}\n\n${url}\n\nJeśli to nie Ty, zignoruj tę wiadomość.\nEQ-AIO`,
  });
}
