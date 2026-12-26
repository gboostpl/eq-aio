// E12: pakiety, limity, licencje, cykl życia i webhooki. API na 3000 (bez dostawcy) + drugie z testowymi sekretami i udawanym Stripe.
import { spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { account, step as done, API, ORIGIN as WEB } from './lib.mjs';

// Krok liczy się dopiero po wykonaniu.
const step = async (name, run) => {
  await run();
  done(name);
};

const admin = await account('Operator');
const owner = await account('Kierownik');
const worker = await account('Pracownik');
const rider = await account('Wlasciciel');

// Fałszywy Stripe: zapisuje wywołania i odpowiada minimalnie.
const calls = [];
const fake = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    calls.push(`${req.method} ${req.url} ${decodeURIComponent(body)}`);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/v1/checkout/sessions' ? { id: 'cs_1', url: 'https://checkout.example/cs_1' } : { id: 'obj_1', items: { data: [{ id: 'si_1' }] } }));
  });
});
await new Promise((r) => fake.listen(3198, r));
const PORT = 3112;
const child = spawn('node', ['dist/server.js'], {
  cwd: new URL('../apps/api', import.meta.url),
  env: { ...process.env, API_PORT: String(PORT), PLATFORM_ADMIN_EMAILS: admin.email, STRIPE_SECRET_KEY: 'sk_test_smoke', STRIPE_WEBHOOK_SECRET: 'whsec_smoke', STRIPE_API_URL: 'http://127.0.0.1:3198', REVENUECAT_WEBHOOK_AUTH: 'rc-smoke-secret' },
  stdio: 'ignore',
});
const base2 = API.replace(/:\d+$/, `:${PORT}`);
for (let i = 0; i < 50 && !(await fetch(`${base2}/health`).catch(() => null))?.ok; i++) await new Promise((r) => setTimeout(r, 200));

const call = async (user, method, path, body) => {
  const res = await fetch(base2 + path, { method, headers: { cookie: user.cookie, origin: WEB, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const ok = async (user, method, path, body) => {
  const r = await call(user, method, path, body);
  if (r.status !== 200) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};
const config = async (enforcement) => {
  const current = await ok(admin, 'GET', '/v1/admin/settings');
  await ok(admin, 'PUT', '/v1/admin/settings', { ...current, enforcement });
};

try {
  const org = (await ok(owner, 'POST', '/v1/orgs', { name: 'Pensjonat E12', type: 'BOARDING' })).id;
  const base = `/v1/orgs/${org}`;
  const { joinCode } = await ok(owner, 'GET', base);
  await ok(worker, 'POST', '/v1/orgs/join', { joinCode });
  const member = (await ok(owner, 'GET', `${base}/members`)).find((m) => m.status === 'PENDING');
  await ok(owner, 'PUT', `${base}/members/${member.id}`, { role: 'MANAGER', permissions: ['stock.manage', 'tasks.manage', 'horses.view'] });

  await step('panel operatora niedostępny dla zwykłego konta', async () => {
    expect((await call(owner, 'GET', '/v1/admin/analytics')).status === 404, 'powinno być 404');
    await ok(admin, 'GET', '/v1/admin/analytics');
  });

  let packageId;
  await step('operator tworzy pakiet z wersją', async () => {
    const code = `TEST_${Date.now()}`.slice(0, 30);
    packageId = (await ok(admin, 'POST', '/v1/admin/packages', { code, name: 'Testowy', description: 'smoke', audience: 'ORGANIZATION', kind: 'BUNDLE', active: true, trialDays: 0 })).id;
    await ok(admin, 'POST', `/v1/admin/packages/${packageId}/versions`, { modules: ['M00', 'M01', 'M02'], limits: { locations: 1, horses: 2 }, priceMonthly: 12300, priceYearly: 123000, priceGross: false });
  });

  await config(true);
  const product = { name: 'Owies', category: 'FEED', unit: 'kg' };

  await step('bez pakietu backend odmawia; czytać wolno', async () => {
    const denied = await call(owner, 'POST', `${base}/products`, product);
    expect(denied.status === 402 && denied.data.code === 'MODULE_REQUIRED', JSON.stringify(denied));
    await ok(owner, 'GET', `${base}/stock`);
    await ok(rider, 'GET', '/v1/me/export');
  });

  let grant;
  await step('licencja organizacyjna; pracownik korzysta bez własnego pakietu; limit lokalizacji', async () => {
    grant = (await ok(admin, 'POST', '/v1/admin/grants', { organizationId: org, packageId, priceGrosze: 0, note: 'pilotaż' })).id;
    const locations = (await ok(owner, 'GET', base)).locations ?? [];
    if (!locations.length) await ok(owner, 'POST', `${base}/locations`, { name: 'Główna' });
    const second = await call(owner, 'POST', `${base}/locations`, { name: 'Druga' });
    expect(second.data.code === 'LIMIT_REACHED', JSON.stringify(second));
    await ok(worker, 'POST', `${base}/tasks`, { title: 'Sprzątanie', date: new Date().toISOString().slice(0, 10), times: '09:00', horseIds: [] });
    const status = await ok(worker, 'GET', `/v1/billing/status?organizationId=${org}`);
    expect(status.modules.includes('M02') && status.subscriptions.length === 0, 'pracownik: moduły tak, rozliczenia nie');
  });

  await step('zmiana warunków nie nadpisuje trwającej licencji; zmiana pakietu', async () => {
    await ok(admin, 'POST', `/v1/admin/packages/${packageId}/versions`, { modules: ['M00'], limits: {}, priceMonthly: 99900, priceYearly: 999000, priceGross: false });
    const status = await ok(owner, 'GET', `/v1/billing/status?organizationId=${org}`);
    expect(status.modules.includes('M02'), 'stara wersja powinna zostać');
    await ok(admin, 'POST', `/v1/admin/subscriptions/${grant}/revoke`);
    await ok(admin, 'POST', '/v1/admin/grants', { organizationId: org, packageId: 'pkg_boarding_pro', priceGrosze: 0, note: 'większy pakiet' });
    await ok(owner, 'POST', `${base}/products`, product);
  });

  await step('limit koni w planie bezpłatnym egzekwuje backend; status liczy wykorzystanie', async () => {
    await ok(rider, 'POST', '/v1/horses', { name: 'Bursztyn' });
    const second = await call(rider, 'POST', '/v1/horses', { name: 'Iskra' });
    expect(second.data.code === 'LIMIT_REACHED', JSON.stringify(second));
    const status = await ok(rider, 'GET', '/v1/billing/status');
    expect(status.limits.find((l) => l.key === 'horses').used === 1, 'licznik koni');
  });

  await step('dodatkowy moduł osobisty (okres próbny), bez podwójnego naliczania', async () => {
    const expense = { category: 'FEED', description: 'musli', amount: '10', date: new Date().toISOString().slice(0, 10), horseIds: [] };
    const denied = await call(rider, 'POST', '/v1/budget/expenses', expense);
    expect(denied.data.code === 'MODULE_REQUIRED', JSON.stringify(denied));
    await ok(rider, 'POST', '/v1/billing/trial', { packageId: 'pkg_horse_plus' });
    await ok(rider, 'POST', '/v1/budget/expenses', expense);
    const again = await call(rider, 'POST', '/v1/billing/checkout', { packageId: 'pkg_add_budget', interval: 'MONTH' });
    expect(again.data.code === 'ALREADY_INCLUDED', JSON.stringify(again));
    const quote = await ok(rider, 'POST', '/v1/billing/quote', { modules: ['M11', 'M15'], interval: 'MONTH' });
    expect(quote.alreadyOwned.includes('M11') && quote.options[0].items[0].packageId === 'pkg_add_sport', JSON.stringify(quote));
  });

  const event = async (type, object, id = `evt_${randomUUID()}`, secret = 'whsec_smoke') => {
    const body = JSON.stringify({ id, type, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
    const res = await fetch(`${base2}/v1/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${signature}` }, body });
    return { status: res.status, data: await res.json() };
  };

  await step('checkout + podpisane webhooki: jedna aktywacja mimo powtórki, zła sygnatura odrzucona', async () => {
    const buy = await ok(rider, 'POST', '/v1/billing/checkout', { packageId: 'pkg_horse_team', interval: 'MONTH' });
    expect(buy.url.startsWith('https://checkout.'), 'brak adresu');
    const local = calls.join(' ').match(/client_reference_id=([a-z0-9]+)/)[1];
    const session = { id: 'cs_1', client_reference_id: local, subscription: `sub_${local}`, customer: `cus_${local}`, payment_status: 'paid' };
    expect((await event('checkout.session.completed', session, 'evt_x', 'zly')).status === 400, 'zła sygnatura');
    const id = `evt_${local}`;
    await event('checkout.session.completed', session, id);
    expect((await event('checkout.session.completed', session, id)).data.duplicate, 'powtórka');
    const status = await ok(rider, 'GET', '/v1/billing/status');
    expect(status.history.filter((h) => h.type === 'ACTIVATED').length === 1, 'jedna aktywacja');
    expect(status.subscriptions.filter((s) => s.live).map((s) => s.name).join() === 'Horse Team', 'próbny zastąpiony');

    await event('invoice.payment_failed', { id: 'in_1', subscription: `sub_${local}` });
    expect((await ok(rider, 'GET', '/v1/billing/status')).subscriptions.find((s) => s.name === 'Horse Team').status === 'PAST_DUE', 'karencja');
    await event('customer.subscription.deleted', { id: `sub_${local}` });
    const after = await ok(rider, 'GET', '/v1/billing/status');
    expect(!after.modules.includes('M11'), 'po wygaśnięciu moduł znika');
    // Własne dane zostają.
    const budget = await ok(rider, 'GET', '/v1/budget');
    expect(JSON.stringify(budget).includes('musli'), 'dane po wygaśnięciu');
  });

  await step('zakup w sklepie (RevenueCat): aktywacja i zwrot, sekret wymagany', async () => {
    const [me] = await ok(admin, 'GET', `/v1/admin/users?q=${encodeURIComponent(rider.email)}`);
    const send = async (type, extra, auth = 'rc-smoke-secret') =>
      fetch(`${base2}/v1/webhooks/revenuecat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: auth },
        body: JSON.stringify({ event: { id: randomUUID(), type, app_user_id: me.id, product_id: 'eqaio.horse_plus', original_transaction_id: `t-${me.id}`, expiration_at_ms: Date.now() + 30 * 86_400_000, ...extra } }),
      });
    expect((await send('INITIAL_PURCHASE', {}, 'x')).status === 401, 'bez sekretu');
    await send('INITIAL_PURCHASE', {});
    expect((await ok(rider, 'GET', '/v1/billing/status')).modules.includes('M12'), 'aktywny');
    await send('CANCELLATION', { cancel_reason: 'CUSTOMER_SUPPORT' });
    expect(!(await ok(rider, 'GET', '/v1/billing/status')).modules.includes('M12'), 'zwrot cofa');
  });

  await ok(admin, 'PUT', `/v1/admin/packages/${packageId}`, { code: `TEST_${Date.now()}`.slice(0, 30), name: 'Testowy', description: 'smoke', audience: 'ORGANIZATION', kind: 'BUNDLE', active: false, trialDays: 0 });

  await step('analityka, audyt i zgłoszenia', async () => {
    await ok(rider, 'POST', '/v1/support', { kind: 'SUPPORT', message: 'Pytanie o fakturę' });
    const a = await ok(admin, 'GET', '/v1/admin/analytics');
    expect(a.users > 0 && a.activeSubscriptions > 0, 'metryki');
    expect((await ok(admin, 'GET', '/v1/admin/audit')).some((r) => r.action === 'grant'), 'audyt');
  });
} finally {
  await config(false).catch((e) => console.error('UWAGA: nie wyłączono egzekwowania', e));
  child.kill();
  fake.close();
}
