// Smoke E13: karta awaryjna (ACL), preferencje, prośba o usunięcie konta, eksport.
import assert from 'node:assert/strict';
import { account, API, step } from './lib.mjs';

const boss = await account('Halina');
const owner = await account('Olek');
const stranger = await account('Zyta');

const org = (await boss.ok('POST', '/v1/orgs', { name: 'Stajnia E13', type: 'BOARDING' })).id;
const horse = (await owner.ok('POST', '/v1/horses', { name: 'Kometa' })).id;
const { joinCode } = await boss.ok('GET', `/v1/orgs/${org}`);
await owner.ok('POST', `/v1/horses/${horse}/stays`, { joinCode, read: ['CARE'], write: [] });
const [request] = await boss.ok('GET', `/v1/orgs/${org}/stays`);
await boss.ok('POST', `/v1/stays/${request.id}/decide`, { accept: true });

const sheet = await boss.ok('GET', `/v1/orgs/${org}/emergency`);
assert.deepEqual(sheet.horses.map((h) => h.horseName), ['Kometa']);
assert.equal((await stranger.call('GET', `/v1/orgs/${org}/emergency`)).status, 404);
step('karta awaryjna: personel widzi konie ośrodka, obcy nie');

const prefs = { emailNotifications: false, pushNotifications: true, quietFrom: '22:00', quietTo: '07:00' };
await owner.ok('PUT', '/v1/me/preferences', prefs);
assert.deepEqual(await owner.ok('GET', '/v1/me/preferences'), prefs);
assert.equal((await owner.call('PUT', '/v1/me/preferences', { ...prefs, quietFrom: '29:00' })).status, 400);
step('preferencje powiadomień i godziny ciszy zapisują się, błędna godzina odrzucona');

await owner.ok('POST', '/v1/me/deletion-request');
await owner.ok('POST', '/v1/me/deletion-request');
const exported = await owner.ok('GET', '/v1/me/export');
assert.equal(exported.reports.filter((r) => r.kind === 'DELETION').length, 1);
assert.ok(exported.horses.some((h) => h.name === 'Kometa'));
assert.equal((await stranger.ok('GET', '/v1/me/export')).horses.length, 0);
await owner.ok('DELETE', '/v1/me/deletion-request');
assert.equal((await owner.ok('GET', '/v1/me/deletion-request')).requestedAt, null);
assert.equal((await fetch(`${API}/v1/me/export`)).status, 401);
step('usunięcie konta: jedna prośba, można wycofać; eksport tylko własnych danych');
