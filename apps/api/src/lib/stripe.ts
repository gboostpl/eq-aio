import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../env';
import { HttpError } from './http';

// Cienki klient REST Stripe Billing. Dane kart zbiera wyłącznie strona Stripe.

export const stripeConfigured = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
export const stripeTestMode = !env.STRIPE_SECRET_KEY?.startsWith('sk_live_');

function form(value: unknown, prefix: string, out: URLSearchParams) {
  if (value === undefined || value === null) return;
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) form(v, prefix ? `${prefix}[${k}]` : k, out);
  } else out.append(prefix, String(value));
}

export async function stripe<T = { id: string }>(method: 'GET' | 'POST' | 'DELETE', path: string, params: object = {}, idempotencyKey?: string): Promise<T> {
  if (!stripeConfigured) throw new HttpError(503, 'PAYMENTS_UNAVAILABLE');
  const body = new URLSearchParams();
  form(params, '', body);
  const response = await fetch(`${env.STRIPE_API_URL}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(method === 'POST' && { 'content-type': 'application/x-www-form-urlencoded' }),
      ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
    },
    body: method === 'POST' ? body : undefined,
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!response?.ok) {
    console.error('Stripe', path, response?.status);
    throw new HttpError(503, 'PAYMENTS_UNAVAILABLE');
  }
  return (await response.json()) as T;
}

/** Nagłówek `t=…,v1=…`: HMAC-SHA256 z "t.treść", tolerancja 5 minut (ochrona przed powtórką). */
export function verifySignature(payload: Buffer, header: string | undefined, secret: string, now = Date.now()) {
  const parts = (header ?? '').split(',').map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  if (!t || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(payload).digest();
  return parts.some(([k, v]) => {
    if (k !== 'v1' || !v) return false;
    const given = Buffer.from(v, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
