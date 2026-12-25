// Smoke E05: dostawa → stan, zużycie z zadania bez dubli, niski zapas, personel, blokada obiektu.
import assert from 'node:assert/strict';
import { account, step } from './lib.mjs';

const boss = await account('Magda');
const worker = await account('Waldek');
const owner = await account('Ola');
const stranger = await account('Seweryn');

const org = (await boss.ok('POST', '/v1/orgs', { name: 'Stajnia E05', type: 'BOARDING' })).id;
const base = `/v1/orgs/${org}`;
const { joinCode } = await boss.ok('GET', base);
for (const u of [worker, owner]) await u.ok('POST', '/v1/orgs/join', { joinCode });
let workerId;
for (const m of await boss.ok('GET', `${base}/members`)) {
  if (m.status !== 'PENDING') continue;
  const isWorker = m.name === 'Waldek';
  if (isWorker) workerId = m.userId;
  await boss.ok('PUT', `${base}/members/${m.id}`, { role: isWorker ? 'STAFF' : 'CLIENT' });
}
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });

await boss.ok('POST', `${base}/warehouses`, { name: 'Paszarnia' });
const [{ id: store }] = await boss.ok('GET', `${base}/warehouses`);
const oats = (await boss.ok('POST', `${base}/products`, { name: 'Owies', category: 'FEED', unit: 'kg', units: 'worek=25', min: '30' })).id;
const stock = async () => (await boss.ok('GET', `${base}/stock`)).find((p) => p.id === oats);
const supplier = await boss.ok('POST', `${base}/suppliers`, { name: 'Agro' });
await boss.ok('POST', `${base}/purchases`, { supplierId: supplier.id, lines: [{ productId: oats, qty: '50', price: '2' }] });
const [purchase] = await boss.ok('GET', `${base}/purchases`);
assert.equal((await boss.call('POST', `/v1/purchases/${purchase.id}/receive`, { warehouseId: store, lines: [] })).status, 409);
await boss.ok('POST', `/v1/purchases/${purchase.id}/approve`);
const twice = await Promise.all([1, 2].map(() => boss.call('POST', `/v1/purchases/${purchase.id}/receive`, { warehouseId: store, lines: [] })));
assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
await boss.ok('POST', `${base}/moves`, { type: 'RECEIPT', productId: oats, warehouseId: store, qty: '1', unit: 'worek', requestKey: 'r1' });
await boss.ok('POST', `${base}/moves`, { type: 'RECEIPT', productId: oats, warehouseId: store, qty: '1', unit: 'worek', requestKey: 'r1' });
assert.equal((await stock()).stock, 75);
step('przyjęcie dostawy z zamówienia tylko raz; przelicznik worek = 25 kg; ponowienie nie dubluje');

assert.equal((await worker.call('POST', `${base}/moves`, { type: 'RECEIPT', productId: oats, warehouseId: store, qty: '5' })).status, 403);
assert.equal((await worker.call('POST', `${base}/moves`, { type: 'ISSUE', productId: oats, warehouseId: store, qty: '500' })).status, 409);
assert.equal((await owner.call('GET', `${base}/stock`)).status, 403);
assert.equal((await stranger.call('GET', `${base}/stock`)).status, 404);
step('pracownik nie przyjmuje dostaw, nie wyda więcej niż jest; klient i obcy bez dostępu');

await boss.ok('POST', `${base}/tasks`, { title: 'Karmienie', type: 'FEED', date: today, times: '06:00', assigneeId: workerId, productId: oats, qty: '2,5' });
const task = (await worker.ok('GET', `${base}/tasks?date=${today}`)).find((t) => t.title === 'Karmienie');
assert.equal(task.assigneeId, workerId);
await worker.ok('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE' });
assert.equal((await worker.call('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE' })).status, 200);
assert.equal((await stock()).stock, 72.5);
const [move] = await boss.ok('GET', `${base}/moves`);
assert.equal(move.type, 'CONSUMPTION');
assert.equal(move.estimated, true);
step('przydzielone zadanie zużywa paszę raz, oznaczoną jako szacunek');

await boss.ok('POST', `${base}/moves`, { type: 'ISSUE', productId: oats, warehouseId: store, qty: '50' });
const low = await stock();
assert.ok(low.low && low.suggested > 0 && low.daysLeft !== null);
step('niski zapas wykryty, jest prognoza i sugestia zamówienia');

await boss.ok('PUT', `${base}/staff-profile`, { userId: workerId, rate: '30', position: 'stajenny' });
await boss.ok('POST', `${base}/shifts`, { userId: workerId, date: today, startTime: '06:00', endTime: '14:00' });
await worker.ok('POST', `${base}/leaves`, { fromDate: today, toDate: today, reason: 'urlop' });
const [leave] = (await boss.ok('GET', `${base}/staff`)).leaves;
await boss.ok('POST', `/v1/leaves/${leave.id}/decide`, { accept: true });
const staff = await boss.ok('GET', `${base}/staff`);
assert.ok(staff.shifts[0].absent && staff.uncovered.includes(today));
assert.equal((await owner.call('GET', `${base}/staff`)).status, 403);
step('grafik i nieobecność: brak obsady widoczny dla zarządcy');

const arena = (await boss.ok('POST', `${base}/resources`, { name: 'Hala', kind: 'ARENA' })).id;
const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
const booking = { resourceIds: [arena], start: `${day} 10:00`, minutes: 60, type: 'RIDE' };
await owner.ok('POST', `${base}/bookings`, booking);
await boss.ok('POST', `${base}/assets`, { name: 'Hala', kind: 'ARENA', resourceId: arena });
const [asset] = await boss.ok('GET', `${base}/assets`);
await boss.ok('POST', `${base}/faults`, { assetId: asset.id, title: 'Uszkodzony dach', blocksUse: true });
const refused = await boss.call('POST', `${base}/bookings`, { ...booking, start: `${day} 12:00` });
assert.equal(refused.data.code, 'RESOURCE_BLOCKED');
const notes = await owner.ok('GET', '/v1/notifications');
assert.ok((notes.items ?? notes).some((n) => n.title === 'Obiekt wyłączony z użytkowania'));
const [fault] = await boss.ok('GET', `${base}/faults`);
await boss.ok('POST', `/v1/faults/${fault.id}/status`, { status: 'DONE' });
await boss.ok('POST', `${base}/bookings`, { ...booking, start: `${day} 12:00` });
step('usterka blokuje obiekt i informuje rezerwujących; naprawa odblokowuje');
