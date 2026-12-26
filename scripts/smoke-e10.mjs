// Smoke E10: jazda → punkty (także ponowione) → zapis w dzienniku → udostępnienie → cofnięcie.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { account, API, step } from './lib.mjs';

const rider = await account('Julia');
const other = await account('Obcy');
const horse = (await rider.ok('POST', '/v1/horses', { name: 'Wiatr' })).id;

const id = randomUUID();
const t0 = Date.now() - 600_000;
const ride = { id, horseId: horse, type: 'TRAIL', startedAt: t0 };
await rider.ok('POST', '/v1/rides', ride);
await rider.ok('POST', '/v1/rides', ride);
assert.equal((await other.call('POST', '/v1/rides', ride)).status, 404);
const point = (seq, segment, sec, north, extra = {}) => ({ seq, segment, t: t0 + sec * 1000, lat: 52 + north / 111_195, lng: 21, accuracy: 5, altitude: null, altitudeAccuracy: null, speed: null, ...extra });
const first = [point(0, 0, 0, 0), point(1, 0, 10, 30), point(2, 0, 20, 60), point(3, 0, 21, 5000), point(4, 0, 30, 90, { accuracy: 500 })];
await rider.ok('POST', `/v1/rides/${id}/points`, { points: first });
await rider.ok('POST', `/v1/rides/${id}/points`, { points: first });
// Po pauzie: nowy odcinek, przerwa w trasie nie liczy się do dystansu.
await rider.ok('POST', `/v1/rides/${id}/points`, { points: [point(5, 1, 300, 1000), point(6, 1, 310, 1030)] });
let detail = await rider.ok('GET', `/v1/rides/${id}`);
assert.equal(detail.points.length, 7);
assert.ok(Math.abs(detail.distanceM - 90) <= 2, `dystans ${detail.distanceM}`);
step('punkty bez duplikatów; skok i niedokładny odczyt odfiltrowane, pauza poza dystansem');

await rider.ok('POST', '/v1/contacts', { name: 'Mama', email: other.email });
const { contacts } = await rider.ok('GET', '/v1/rides');
const share = await rider.ok('POST', '/v1/live-shares', { rideId: id, recipients: [contacts[0].id], hours: 1 });
const publicUrl = `${API}/v1/public${share.path}`;
const live = await (await fetch(publicUrl)).json();
assert.ok(live.position && live.status === 'RECORDING');
assert.equal((await other.call('GET', `/v1/rides/${id}`)).status, 404);
assert.equal((await other.call('DELETE', `/v1/live-shares/${share.id}`)).status, 404);
await rider.ok('DELETE', `/v1/live-shares/${share.id}`);
assert.equal((await fetch(publicUrl)).status, 404);
assert.equal((await fetch(`${API}/v1/public/live/zly-token`)).status, 404);
step('link pokazuje ostatnią pozycję tylko do cofnięcia; inni nie widzą śladu');

await rider.ok('POST', `/v1/rides/${id}/finish`, { endedAt: t0 + 320_000, totalSeconds: 40 });
const saved = await rider.ok('POST', `/v1/rides/${id}/save`, { note: 'Spokojny teren', intensity: '2' });
assert.equal((await rider.ok('POST', `/v1/rides/${id}/save`, {})).sessionId, saved.sessionId);
const journal = (await rider.ok('GET', '/v1/training')).sessions.filter((s) => s.horseId === horse);
assert.equal(journal.length, 1);
assert.equal((await rider.ok('GET', `/v1/horses/${horse}/events`)).filter((e) => e.title.startsWith('Jazda z GPS')).length, 1);
step('jazda zapisana raz w dzienniku i historii konia');

// Plan z terminem powrotu w przeszłości: worker alarmuje kontakt (tu sam zapis i potwierdzenie).
const local = (ms) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(new Date(Date.now() + ms));
const plan = (await rider.ok('POST', '/v1/ride-plans', { horseId: horse, startPlace: 'Las', departAt: local(-7_200_000), returnAt: local(-3_600_000), contactId: contacts[0].id, sharedWith: [] })).id;
await rider.ok('POST', `/v1/ride-plans/${plan}/start`);
assert.equal((await other.call('POST', `/v1/ride-plans/${plan}/safe`)).status, 404);
for (let i = 0; i < 40; i++) {
  if ((await rider.ok('GET', '/v1/rides')).plans[0].alertStatus) break;
  await new Promise((r) => setTimeout(r, 1000));
}
const status = (await rider.ok('GET', '/v1/rides')).plans[0].alertStatus;
if (status) step(`worker: powiadomienie po terminie (${status})`);
else console.log('· worker nie działa – alarm po terminie niesprawdzony');
await rider.ok('POST', `/v1/ride-plans/${plan}/safe`);

await rider.ok('DELETE', `/v1/rides/${id}`);
assert.equal((await rider.call('GET', `/v1/rides/${id}`)).status, 404);
assert.equal((await rider.ok('GET', '/v1/training')).sessions.filter((s) => s.horseId === horse).length, 0);
step('usunięcie jazdy kasuje ślad i wpis');
