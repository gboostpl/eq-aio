// Smoke E04: rezerwacja wielu zasobów, ostatnie miejsce pod równoległością, zwalnianie, kalendarz.
import assert from 'node:assert/strict';
import { account, API, step } from './lib.mjs';

const boss = await account('Kamil');
const a = await account('Ala');
const b = await account('Bartek');
const stranger = await account('Cezary');
const c = await account('Celina');
const d = await account('Darek');

const org = (await boss.ok('POST', '/v1/orgs', { name: 'Klub', type: 'RIDING_SCHOOL' })).id;
const { joinCode } = await boss.ok('GET', `/v1/orgs/${org}`);
for (const u of [a, b, c, d]) await u.ok('POST', '/v1/orgs/join', { joinCode });
for (const m of await boss.ok('GET', `/v1/orgs/${org}/members`)) {
  if (m.status === 'PENDING') await boss.ok('PUT', `/v1/orgs/${org}/members/${m.id}`, { role: 'CLIENT' });
}

const resource = async (data) => (await boss.ok('POST', `/v1/orgs/${org}/resources`, data)).id;
const arena = await resource({ name: 'Hala', kind: 'ARENA', capacity: 2, shareable: true, price: '60' });
const wash = await resource({ name: 'Myjka', kind: 'WASH', bufferMinutes: 15 });
const guest = await resource({ name: 'Boks gościnny', kind: 'GUEST_BOX' });
assert.equal((await a.call('POST', `/v1/orgs/${org}/resources`, { name: 'x', kind: 'CUSTOM' })).status, 403);

const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
const horseA = (await a.ok('POST', '/v1/horses', { name: 'As' })).id;
const booking = (over) => ({ resourceIds: [arena], start: `${day} 10:00`, minutes: 60, type: 'RIDE', ...over });

const first = await a.ok('POST', `/v1/orgs/${org}/bookings`, booking({ resourceIds: [arena, wash], horseIds: [horseA], requestKey: 'k1' }));
const retried = await a.ok('POST', `/v1/orgs/${org}/bookings`, booking({ resourceIds: [arena, wash], horseIds: [horseA], requestKey: 'k1' }));
assert.equal(retried.id, first.id);
step('rezerwacja hali, myjki i konia w jednej operacji; ponowienie nie dubluje');

const busy = await b.call('POST', `/v1/orgs/${org}/bookings`, booking({ resourceIds: [guest, wash] }));
assert.equal(busy.status, 409);
await c.ok('POST', `/v1/orgs/${org}/bookings`, booking({ resourceIds: [guest], start: `${day} 10:00` }));
step('konflikt jednego zasobu odrzuca całość (boks gościnny nie został zajęty)');

const buffered = await b.ok('POST', `/v1/orgs/${org}/bookings/check`, booking({ resourceIds: [wash], start: `${day} 11:00` }));
assert.equal(buffered.problems[0].code, 'SLOT_TAKEN');
assert.ok(buffered.nextSlots.length > 0);
assert.equal((await b.call('POST', `/v1/orgs/${org}/bookings`, booking({ exclusive: true }))).status, 403);
step('bufor, propozycje następnych terminów, wyłączność tylko dla personelu');

// Ostatnie miejsce w hali: dwie równoległe próby, jedna wygrywa.
const race = await Promise.all([b, boss].map((u) => u.call('POST', `/v1/orgs/${org}/bookings`, booking({}))));
assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
step('równoległa rezerwacja ostatniego miejsca: dokładnie jedna udana');

await d.ok('POST', `/v1/orgs/${org}/booking-waitlist`, booking({ resourceIds: [wash] }));
await a.ok('POST', `/v1/bookings/${first.id}/cancel`, {});
const [offer] = await d.ok('GET', `/v1/orgs/${org}/booking-waitlist`);
assert.equal(offer.status, 'OFFERED');
assert.equal((await b.call('POST', `/v1/booking-waitlist/${offer.id}/accept`)).status, 404);
await d.ok('POST', `/v1/booking-waitlist/${offer.id}/accept`);
step('anulowanie zwalnia zasoby; lista oczekujących dostaje ofertę i ją przyjmuje');

await a.ok('POST', `/v1/orgs/${org}/bookings`, booking({ horseIds: [horseA], start: `${day} 14:00` }));
step('koń zwolniony po anulowaniu');

await boss.ok('POST', '/v1/blocks', { resourceId: arena, start: `${day} 16:00`, end: `${day} 18:00`, reason: 'remont tajny' });
const blocked = await a.call('POST', `/v1/orgs/${org}/bookings`, booking({ start: `${day} 16:30` }));
assert.equal(blocked.data.code, 'RESOURCE_BLOCKED');
const range = `from=${day}&to=${day}&organizationId=${org}`;
const forClient = await a.ok('GET', `/v1/calendar?${range}`);
assert.ok(forClient.some((i) => i.source === 'BLOCK' && i.masked && !i.title.includes('tajny')));
assert.ok(forClient.some((i) => i.title === 'Zajęte' && !i.href));
assert.deepEqual(await stranger.ok('GET', `/v1/calendar?${range}`), []);
assert.equal((await stranger.call('GET', `/v1/orgs/${org}/resources`)).status, 404);
assert.equal((await stranger.call('GET', `/v1/bookings/${first.id}`)).status, 404);
step('kalendarz: cudze zajętości bez szczegółów i powodów, obcy nie widzi nic');

const { url } = await a.ok('GET', '/v1/calendar-export');
const ics = await (await fetch(`${API}${url}`)).text();
assert.ok(ics.startsWith('BEGIN:VCALENDAR') && ics.includes('SUMMARY:') && !ics.includes('tajny'));
step('eksport iCal');

const series = await boss.ok('POST', `/v1/orgs/${org}/bookings`, booking({ resourceIds: [guest], start: `${day} 18:00`, repeatWeeks: 3, exclusive: true }));
const detail = await boss.ok('GET', `/v1/bookings/${series.id}`);
assert.ok(detail.seriesId && detail.logs.length);
await boss.ok('POST', `/v1/bookings/${series.id}/cancel`, { series: true });
assert.ok((await boss.ok('GET', `/v1/orgs/${org}/utilization`)).length === 3);
step('seria cykliczna i jej anulowanie, historia, wykorzystanie');
