// Smoke E08: trener i para koń–jeździec, dziennik, specjalista z ograniczonym dostępem, rozliczenia.
import assert from 'node:assert/strict';
import { account, step } from './lib.mjs';

const trainer = await account('Tomek');
const rider = await account('Agata');
const stranger = await account('Obcy');
const vet = await account('Weronika');

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const horse = (await rider.ok('POST', '/v1/horses', { name: 'Kasztan' })).id;
await rider.ok('POST', `/v1/horses/${horse}/events`, { category: 'HEALTH', title: 'Poufna kolka', body: 'tylko dla właściciela', occurredAt: `${day(-10)} 10:00`, isPrivate: false });

async function practice(user, type, name) {
  const id = (await user.ok('POST', '/v1/orgs', { name, type })).id;
  const { joinCode } = await user.ok('GET', `/v1/orgs/${id}`);
  return { id, joinCode };
}
const studio = await practice(trainer, 'TRAINING', 'Trener Tomek');
await trainer.ok('PUT', '/v1/pro/profile', { kinds: ['TRAINER'], disciplines: 'skoki' });
await rider.ok('POST', '/v1/pro/connect', { joinCode: studio.joinCode });

const view = (u, q = '') => u.ok('GET', `/v1/training${q}`);
const riderId = (await view(rider)).me;
const pairId = (await trainer.ok('POST', '/v1/pairs', { horseId: horse, riderId, discipline: 'Skoki' })).id;
assert.equal((await trainer.call('POST', '/v1/training', { pairId, date: day(0), type: 'JUMPING' })).status, 409);
await rider.ok('POST', `/v1/pairs/${pairId}/confirm`);
const task = (await trainer.ok('POST', '/v1/training', { pairId, date: day(0), time: '17:00', type: 'POLES', status: 'PLANNED', plan: 'Drągi 4x' })).id;
assert.equal((await trainer.call('GET', `/v1/horses/${horse}`)).status, 404);
step('niezależny trener przypisuje trening parze; para nie otwiera mu kartoteki');

await rider.ok('POST', `/v1/training/${task}/confirm`, { status: 'DONE', done: 'Zrobione 4x', intensity: '3' });
assert.equal((await rider.call('POST', `/v1/training/${task}/confirm`, { status: 'DONE' })).status, 409);
const journal = (await view(rider)).sessions.find((s) => s.id === task);
assert.equal(journal.status, 'DONE');
const events = await rider.ok('GET', `/v1/horses/${horse}/events`);
assert.equal(events.filter((e) => e.title.startsWith('Drągi')).length, 1);
assert.equal((await view(trainer)).sessions.find((s) => s.id === task).done, 'Zrobione 4x');
assert.ok(!(await view(stranger)).sessions.length);
assert.equal((await stranger.call('POST', `/v1/training/${task}/confirm`, { status: 'DONE' })).status, 404);
step('jeździec potwierdza; sesja w dzienniku i historii konia, obcy nic nie widzi');

// Płatny trening: wniosek → propozycja → akceptacja → wykonanie → należność.
await trainer.ok('POST', `/v1/orgs/${studio.id}/services`, { name: 'Trening skokowy', price: '150', minutes: '45' });
const [service] = await trainer.ok('GET', `/v1/orgs/${studio.id}/services`);
const soon = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(new Date(Date.now() + 10 * 60_000));
const lesson = (await rider.ok('POST', '/v1/visits', { organizationId: studio.id, horseId: horse, serviceTypeId: service.id })).id;
await trainer.ok('POST', `/v1/visits/${lesson}/propose`, { start: soon, travel: '30' });
await rider.ok('POST', `/v1/visits/${lesson}/accept`, {});
await trainer.ok('POST', `/v1/visits/${lesson}/report`, { report: 'Dobra praca na drągach' });
assert.equal((await trainer.call('POST', `/v1/visits/${lesson}/report`, { report: 'x' })).status, 409);
let [statement] = await rider.ok('GET', '/v1/billing');
assert.equal(statement.balance, 18000);
step('koszt treningu z dojazdem na rozliczeniu – naliczony raz');

const clinic = await practice(vet, 'PRACTICE', 'Gabinet Weroniki');
await vet.ok('PUT', '/v1/pro/profile', { kinds: ['VET'] });
await rider.ok('POST', '/v1/pro/connect', { joinCode: clinic.joinCode });
await vet.ok('POST', `/v1/orgs/${clinic.id}/services`, { name: 'Badanie', price: '200' });
const [exam] = await vet.ok('GET', `/v1/orgs/${clinic.id}/services`);
assert.equal((await vet.call('GET', `/v1/horses/${horse}`)).status, 404);
const visit = (await rider.ok('POST', '/v1/visits', { organizationId: clinic.id, horseId: horse, serviceTypeId: exam.id, share: ['BASIC', 'HEALTH'] })).id;
const shared = await vet.ok('GET', `/v1/horses/${horse}`);
assert.ok(shared.read.includes('HEALTH') && !shared.read.includes('DOCUMENTS') && !shared.write.length);
await vet.ok('POST', `/v1/visits/${visit}/propose`, { start: soon });
await rider.ok('POST', `/v1/visits/${visit}/accept`, {});
await vet.ok('POST', `/v1/visits/${visit}/report`, { report: 'Koń w dobrej formie', recommendations: 'Kontrola za miesiąc', followUpOn: day(30) });
const mine = (await rider.ok('GET', '/v1/visits')).appointments.find((a) => a.id === visit);
assert.equal(mine.report, 'Koń w dobrej formie');
assert.equal(mine.priceGrosze, 20000);
[statement] = (await rider.ok('GET', '/v1/billing')).filter((s) => s.organizationId === clinic.id || s.balance === 20000);
assert.equal(statement.balance, 20000);
assert.ok((await stranger.ok('GET', '/v1/visits')).appointments.length === 0);
const grants = await rider.ok('GET', `/v1/horses/${horse}/access`);
const grant = grants.grants.at(-1);
await rider.ok('DELETE', `/v1/horses/${horse}/grants/${grant.id}`);
assert.equal((await vet.call('GET', `/v1/horses/${horse}`)).status, 404);
step('specjalista: ograniczony dostęp, raport i koszt u właściciela; dostęp cofnięty');

// Dzień kowala w stajni: właściciel dostaje własny termin.
const stable = await practice(stranger, 'BOARDING', 'Stajnia E08');
await rider.ok('POST', `/v1/horses/${horse}/stays`, { joinCode: stable.joinCode, read: ['BASIC', 'CARE'], write: [] });
const [stay] = await stranger.ok('GET', `/v1/orgs/${stable.id}/stays`);
await stranger.ok('POST', `/v1/stays/${stay.id}/decide`, { accept: true });
await stranger.ok('POST', `/v1/orgs/${stable.id}/visit-day`, { joinCode: clinic.joinCode, serviceTypeId: exam.id, start: `${day(5)} 09:00`, horseIds: [horse] });
assert.ok((await rider.ok('GET', '/v1/visits')).appointments.some((a) => a.status === 'PROPOSED' && a.horseId === horse));
step('dzień wizyt w stajni: indywidualny termin do akceptacji');
