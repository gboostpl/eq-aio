// Wspólne kroki smoke: konta przez prawdziwe API i lokalną skrzynkę.
import assert from 'node:assert/strict';

export const API = process.env.API_URL ?? 'http://localhost:3000';
const MAIL = process.env.MAIL_DEV_INBOX_URL ?? 'http://localhost:8025';
export const ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:8081';
export const run = Date.now().toString(36);
export const step = (name) => console.log(`✔ ${name}`);

export async function mailLink(email, subject) {
  for (let i = 0; i < 40; i++) {
    const query = encodeURIComponent(`to:${email} subject:"${subject}"`);
    const { messages } = await (await fetch(`${MAIL}/api/v1/search?query=${query}`)).json();
    if (messages.length) {
      const msg = await (await fetch(`${MAIL}/api/v1/message/${messages[0].ID}`)).json();
      return msg.Text.match(/https?:\/\/\S+/)[0];
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Brak wiadomości: ${subject}`);
}

/**
 * Nowe potwierdzone konto. Zwraca klienta: call(method, path, body) → { status, data }.
 * Osobny adres IP nie jest potrzebny: skrypt czeka, gdy zadziała rate limit rejestracji.
 */
export async function account(name, fixed = {}) {
  const email = fixed.email ?? `${name.toLowerCase()}-${run}@example.test`;
  const password = fixed.password ?? 'smoke-password-1';
  const post = (path, body) =>
    fetch(`${API}/v1/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify(body),
    });
  const limited = async (path, body) => {
    let res = await post(path, body);
    while (res.status === 429) {
      console.log('  (rate limit – czekam 15 s)');
      await new Promise((r) => setTimeout(r, 15_000));
      res = await post(path, body);
    }
    return res;
  };
  let res = await limited('/sign-up/email', { name, email, password, callbackURL: ORIGIN });
  assert.equal(res.status, 200, await res.clone().text());
  // Podgląd demonstracyjny działa bez poczty – wtedy potwierdzenie adresu nie jest wymagane.
  if (!process.env.NO_MAIL) await fetch(await mailLink(email, 'Potwierdź adres'), { redirect: 'manual' });
  res = await limited('/sign-in/email', { email, password });
  assert.equal(res.status, 200, await res.clone().text());
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  const call = async (method, path, body) => {
    const form = body instanceof FormData;
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        cookie,
        origin: ORIGIN,
        ...(body && !form && { 'content-type': 'application/json' }),
      },
      body: body && (form ? body : JSON.stringify(body)),
    });
    const text = await response.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: response.status, data };
  };
  const ok = async (method, path, body) => {
    const result = await call(method, path, body);
    assert.equal(result.status, 200, `${method} ${path} → ${result.status} ${JSON.stringify(result.data)}`);
    return result.data;
  };
  return { name, email, cookie, call, ok };
}
