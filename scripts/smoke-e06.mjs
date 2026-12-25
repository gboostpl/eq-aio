// Smoke E06: 10 usług po 8 zł, 9 wykonanych = 72 zł, bez dubli, raz w budżecie, płatność rozlicza.
import assert from 'node:assert/strict';
import { account, API, step } from './lib.mjs';

const boss = await account('Renata');
const owner = await account('Iwona');
const co = await account('Jurek');
const other = await account('Zenon');
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
const period = today.slice(0, 7);

const org = (await boss.ok('POST', '/v1/orgs', { name: 'Pensjonat E06', type: 'BOARDING' })).id;
const base = `/v1/orgs/${org}`;
const horse = (await owner.ok('POST', '/v1/horses', { name: 'Grosz' })).id;
const { joinCode } = await boss.ok('GET', base);
await owner.ok('POST', `/v1/horses/${horse}/stays`, { joinCode, read: ['CARE'], write: [] });
const [request] = await boss.ok('GET', `${base}/stays`);
await boss.ok('POST', `/v1/stays/${request.id}/decide`, { accept: true });
await other.ok('POST', '/v1/orgs/join', { joinCode });
const members = await boss.ok('GET', `${base}/members`);
for (const m of members.filter((m) => m.status === 'PENDING')) await boss.ok('PUT', `${base}/members/${m.id}`, { role: 'CLIENT' });
const clientId = (await boss.ok('GET', `${base}/billing`)).horses[0].clientId;

await boss.ok('POST', `${base}/services`, { name: 'Derkowanie', price: '8' });
const [service] = await boss.ok('GET', `${base}/services`);
const dates = Array.from({ length: 10 }, (_, i) => new Date(Date.parse(`${today}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
const order = await owner.ok('POST', `/v1/horses/${horse}/orders`, { organizationId: org, serviceTypeId: service.id, dates: dates.join(', '), time: '23:00' });
await boss.ok('POST', `/v1/orders/${order.id}/decide`, { accept: true });
let done = 0;
for (const date of dates.slice(0, 9)) {
  const task = (await boss.ok('GET', `${base}/tasks?date=${date}`)).find((t) => t.title === 'Derkowanie');
  await boss.ok('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE' });
  await boss.ok('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE' });
  done++;
}
assert.equal(done, 9);
await boss.ok('POST', `${base}/price-rules`, { serviceTypeId: service.id, clientId, price: '6', validFrom: today });
await owner.ok('POST', `/v1/horses/${horse}/orders`, { organizationId: org, serviceTypeId: service.id, dates: dates[1], time: '23:00' });
assert.equal((await owner.ok('GET', `/v1/horses/${horse}/orders`))[0].priceGrosze, 600);
const account_ = async () => (await boss.ok('GET', `${base}/billing`)).clients.find((c) => c.id === clientId);
assert.equal((await account_()).balance, 7200);
// Zamknięcie okresów, na które przypadają usługi – dwa razy.
for (const p of new Set(dates.map((d) => d.slice(0, 7)))) {
  await boss.ok('POST', `${base}/billing/run`, { period: p });
  assert.equal((await boss.ok('POST', `${base}/billing/run`, { period: p })).created, 0);
}
assert.equal((await account_()).balance, 7200);
step('10 usług po 8 zł, 9 wykonanych → 72 zł; ponowne potwierdzenie i zamknięcie nie dublują');

const statements = await owner.ok('GET', '/v1/billing');
assert.equal(statements[0].balance, 7200);
assert.deepEqual(await other.ok('GET', '/v1/billing'), []);
assert.equal((await owner.call('GET', `${base}/billing`)).status, 403);
assert.equal((await other.call('GET', `${base}/finance-report`)).status, 403);
const budget = await owner.ok('GET', '/v1/budget');
const fromStable = budget.entries.filter((e) => e.fromStable);
const yearTotal = dates.slice(0, 9).filter((d) => d.startsWith(today.slice(0, 4))).length * 800;
assert.equal(fromStable.reduce((s, e) => s + e.amountGrosze, 0), yearTotal);
assert.equal(new Set(fromStable.map((e) => e.id)).size, fromStable.length);
step('właściciel widzi należność; w budżecie raz; inni klienci nie widzą nic');

const payment = { clientId, amount: '100', method: 'TRANSFER', paidOn: today, requestKey: 'p1' };
await boss.ok('POST', `${base}/payments`, payment);
await boss.ok('POST', `${base}/payments`, payment);
let state = await account_();
assert.equal(state.balance, -2800);
assert.ok(state.items.every((i) => i.state === 'PAID'));
await boss.ok('POST', `${base}/payments`, { ...payment, amount: '-28', requestKey: 'p2' });
assert.equal((await account_()).balance, 0);
await boss.ok('POST', `${base}/charges`, { clientId, description: 'Korekta', amount: '-8' });
assert.equal((await account_()).balance, -800);
step('płatność rozlicza należności; nadpłata, zwrot i korekta poprawne; ponowienie bez dubla');

await boss.ok('POST', `${base}/subscriptions`, { horseId: horse, clientId, name: 'Pakiet', amount: '1500', startsOn: `${period}-01` });
assert.equal((await boss.call('POST', `${base}/subscriptions`, { horseId: horse, clientId, name: 'Drugi', amount: '1', startsOn: today })).status, 409);
assert.equal((await boss.ok('POST', `${base}/billing/run`, { period })).created, 1);
assert.equal((await boss.ok('POST', `${base}/billing/run`, { period })).created, 0);
await boss.ok('POST', `${base}/expenses`, { category: 'UTILITIES', description: 'Prąd', amount: '200', date: today });
const report = await boss.ok('GET', `${base}/finance-report?period=${period}`);
assert.ok(report.revenue > 7000 - 800 && report.cost === 20000 && report.horses[0].cost === 20000);
step('abonament raz na okres; raport z rzeczywistych danych');

for (const format of ['pdf', 'csv']) {
  const { url } = await boss.ok('GET', `${base}/statement-link?period=${period}&format=${format}`);
  const file = Buffer.from(await (await fetch(`${API}${url}`)).arrayBuffer());
  assert.ok(format === 'pdf' ? file.subarray(0, 4).toString() === '%PDF' : file.toString().includes('Derkowanie'));
}
const mine = await other.ok('GET', `${base}/statement-link?period=${period}&format=csv&clientId=${clientId}`);
assert.ok(!(await (await fetch(`${API}${mine.url}`)).text()).includes('Derkowanie'));
step('eksport PDF i CSV; klient nie pobierze cudzego zestawienia');

// Współwłasność: podział 70/30, płaci właściciel, współwłaściciel oddaje.
await owner.ok('POST', `/v1/horses/${horse}/invitations`, { email: co.email, relationship: 'CO_OWNER' });
const [pending] = await co.ok('GET', '/v1/invitations');
await co.ok('POST', `/v1/invitations/${pending.id}/accept`, {});
const shares = await owner.ok('GET', `/v1/horses/${horse}/shares`);
assert.equal(shares.partners.length, 2);
const [me, partner] = [clientId, shares.partners.find((p) => p.userId !== clientId).userId];
await owner.ok('PUT', `/v1/horses/${horse}/shares`, { shares: [{ userId: me, pct: 70 }, { userId: partner, pct: 30 }] });
await owner.ok('POST', '/v1/budget/expenses', { category: 'VET', description: 'Wizyta', amount: '100', date: today, horseIds: [horse], split: true });
assert.equal((await co.ok('GET', '/v1/budget')).balances[0].value, -3000);
await co.ok('POST', '/v1/budget/settlements', { toUserId: me, amount: '30', date: today });
const [settlement] = (await owner.ok('GET', '/v1/budget')).settlements;
await owner.ok('POST', `/v1/budget/settlements/${settlement.id}/confirm`);
assert.equal((await co.ok('GET', '/v1/budget')).balances.length, 0);
assert.ok(!(await boss.ok('GET', '/v1/budget')).entries.some((e) => e.description === 'Wizyta'));
step('podział 70/30, rozliczenie potwierdzone; stajnia nie widzi prywatnych wydatków');
