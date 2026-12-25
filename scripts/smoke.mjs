// Smoke E01 na działającym dev: rejestracja → weryfikacja (Mailpit) → login → /v1/me → logout → reset hasła.
import assert from 'node:assert/strict';

const API = process.env.API_URL ?? 'http://localhost:3000';
const MAIL = process.env.MAIL_DEV_INBOX_URL ?? 'http://localhost:8025';
const ORIGIN = 'http://localhost:8081';
const email = `smoke-${Date.now()}@example.test`;
let password = 'smoke-password-1';

const post = (path, body, cookie) =>
  fetch(`${API}/v1/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...(cookie && { cookie }) },
    body: JSON.stringify(body ?? {}),
  });
const me = (cookie) => fetch(`${API}/v1/me`, { headers: cookie ? { cookie } : {} });
const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

async function mailLink(subject) {
  for (let i = 0; i < 25; i++) {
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

const step = (name) => console.log(`✔ ${name}`);

assert.equal((await fetch(`${API}/health`)).status, 200);
step('health');

let res = await post('/sign-up/email', { name: 'Smoke', email, password, callbackURL: ORIGIN });
assert.equal(res.status, 200, await res.text());
step('rejestracja');

res = await post('/sign-in/email', { email, password });
assert.equal(res.status, 403);
step('logowanie przed weryfikacją odrzucone');

res = await fetch(await mailLink('Potwierdź adres'), { redirect: 'manual' });
assert.equal(res.status, 302);
step('weryfikacja e-mail z lokalnej skrzynki');

res = await post('/sign-in/email', { email, password });
assert.equal(res.status, 200, await res.clone().text());
const cookie = cookieOf(res);
const profile = await (await me(cookie)).json();
assert.equal(profile.user.email, email);
assert.equal(profile.user.emailVerified, true);
step('logowanie i /v1/me');

assert.equal((await post('/sign-out', {}, cookie)).status, 200);
assert.equal((await me(cookie)).status, 401);
assert.equal((await me()).status, 401);
step('wylogowanie unieważnia sesję');

res = await post('/request-password-reset', { email, redirectTo: `${ORIGIN}/reset-password` });
assert.equal(res.status, 200);
res = await fetch(await mailLink('Reset hasła'), { redirect: 'manual' });
const token = new URL(res.headers.get('location')).searchParams.get('token');
password = 'smoke-password-2';
assert.equal((await post('/reset-password', { newPassword: password, token })).status, 200);
assert.equal((await post('/sign-in/email', { email, password })).status, 200);
step('reset hasła');
