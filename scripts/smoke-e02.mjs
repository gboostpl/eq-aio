// Smoke E02: koń → stajnia → wybrane dane → odwołanie; izolacja osób i organizacji.
import assert from 'node:assert/strict';
import { account, API, step } from './lib.mjs';

const owner = await account('Ola');
const stable = await account('Stas');
const other = await account('Obcy');

const horse = (
  await owner.ok('POST', '/v1/horses', { name: 'Kasztan', breed: 'sp', ueln: 'PL-1', privateNotes: 'sekret' })
).id;
await owner.ok('POST', `/v1/horses/${horse}/events`, {
  category: 'HEALTH', title: 'Szczepienie', occurredAt: '2026-12-01 10:00',
});
await owner.ok('POST', `/v1/horses/${horse}/events`, {
  category: 'HEALTH', title: 'Moja obserwacja', occurredAt: '2026-12-02 10:00', isPrivate: true,
});
const form = new FormData();
form.append('title', 'Paszport');
form.append('category', 'DOCUMENTS');
form.append('file', new Blob([Buffer.from('%PDF-1.4 test')]), 'paszport.pdf');
const doc = (await owner.ok('POST', `/v1/horses/${horse}/documents`, form)).id;
step('właściciel tworzy konia, wpisy i dokument (bez żadnej stajni)');

const org = (await stable.ok('POST', '/v1/orgs', { name: 'Stajnia B', type: 'BOARDING' })).id;
const org2 = (await other.ok('POST', '/v1/orgs', { name: 'Stajnia C', type: 'BOARDING' })).id;
assert.equal((await stable.call('GET', `/v1/horses/${horse}`)).status, 404);

await stable.ok('POST', `/v1/orgs/${org}/stay-invitations`, { email: owner.email });
const [invite] = await owner.ok('GET', '/v1/invitations');
assert.equal((await other.call('POST', `/v1/invitations/${invite.id}/accept`, {})).status, 404);
await owner.ok('POST', `/v1/invitations/${invite.id}/accept`, {
  horseId: horse, read: ['BASIC', 'HEALTH'], write: ['HEALTH'],
});
assert.equal((await owner.call('POST', `/v1/invitations/${invite.id}/accept`, {})).status, 404);
step('stajnia zaprasza, właściciel dołącza istniejącego konia (jednorazowo)');

let seen = await stable.ok('GET', `/v1/horses/${horse}`);
assert.equal(seen.breed, 'sp');
assert.equal(seen.ueln, null);
assert.equal(seen.privateNotes, null);
const titles = (await stable.ok('GET', `/v1/horses/${horse}/events`)).map((e) => e.title);
assert.deepEqual(titles, ['Szczepienie']);
assert.deepEqual(await stable.ok('GET', `/v1/horses/${horse}/documents`), []);
assert.equal((await stable.call('GET', `/v1/documents/${doc}/url`)).status, 404);
assert.equal((await stable.call('GET', `/v1/horses/${horse}/access`)).status, 403);
assert.equal((await stable.call('PUT', `/v1/horses/${horse}`, { name: 'X' })).status, 403);
step('stajnia widzi tylko udostępnione kategorie, bez wpisów i plików prywatnych');

await stable.ok('POST', `/v1/horses/${horse}/events`, {
  organizationId: org, category: 'HEALTH', title: 'Kontrola w stajni', occurredAt: '2026-12-03 08:00',
});
await stable.ok('POST', `/v1/horses/${horse}/events`, {
  organizationId: org, category: 'HEALTH', title: 'Wewnętrzne', occurredAt: '2026-12-03 09:00', isPrivate: true,
});
const forOwner = (await owner.ok('GET', `/v1/horses/${horse}/events`)).map((e) => e.title);
assert.ok(forOwner.includes('Kontrola w stajni') && !forOwner.includes('Wewnętrzne'));
step('rekordy ośrodka oddzielone: właściciel widzi tylko udostępnione');

for (const [method, path, body] of [
  ['GET', `/v1/horses/${horse}`],
  ['GET', `/v1/horses/${horse}/events`],
  ['GET', `/v1/horses/${horse}/documents`],
  ['GET', `/v1/documents/${doc}/url`],
  ['PUT', `/v1/horses/${horse}`, { name: 'Włam' }],
  ['GET', `/v1/orgs/${org}`],
  ['GET', `/v1/orgs/${org}/stays`],
  ['GET', `/v1/horses?organizationId=${org}`],
]) {
  assert.equal((await other.call(method, path, body)).status, 404, `${method} ${path}`);
}
assert.equal((await stable.call('GET', `/v1/orgs/${org2}`)).status, 404);
assert.deepEqual(await other.ok('GET', '/v1/horses'), []);
step('obcy użytkownik i inna organizacja: brak dostępu do rekordów i plików');

const { url } = await owner.ok('GET', `/v1/documents/${doc}/url`);
assert.equal((await fetch(`${API}${url}`)).status, 200);
assert.equal((await fetch(`${API}${url.slice(0, -2)}xx`)).status, 404);
await owner.ok('PUT', `/v1/horses/${horse}/grants/${(await owner.ok('GET', `/v1/horses/${horse}/access`)).grants[0].id}`, {
  read: ['BASIC', 'DOCUMENTS'], write: [],
});
const staffUrl = (await stable.ok('GET', `/v1/documents/${doc}/url`)).url;
assert.equal((await fetch(`${API}${staffUrl}`)).status, 200);
const access = await owner.ok('GET', `/v1/horses/${horse}/access`);
await owner.ok('DELETE', `/v1/horses/${horse}/grants/${access.grants[0].id}`);
assert.equal((await stable.call('GET', `/v1/horses/${horse}`)).status, 404);
assert.equal((await fetch(`${API}${staffUrl}`)).status, 404, 'stary podpisany link po odwołaniu');
const orgRecords = (await stable.ok('GET', `/v1/horses/${horse}/events`)).map((e) => e.title);
assert.deepEqual(orgRecords.sort(), ['Kontrola w stajni', 'Wewnętrzne']);
step('odwołanie działa natychmiast (także dla linków); stajnia zachowuje tylko własne rekordy');

await owner.ok('POST', `/v1/horses/${horse}/invitations`, {
  email: other.email, relationship: 'SHARE', read: ['HEALTH'], accessUntil: '2099-01-01 00:00',
});
const [share] = await other.ok('GET', '/v1/invitations');
await other.ok('POST', `/v1/invitations/${share.id}/accept`, {});
seen = await other.ok('GET', `/v1/horses/${horse}`);
assert.equal(seen.breed, null);
assert.equal((await other.call('POST', `/v1/horses/${horse}/invitations`, { email: 'x@example.test', relationship: 'SHARE', read: ['BASIC'] })).status, 403);
step('czasowy dostęp specjalisty do wybranej kategorii, bez prawa dalszego udostępniania');

// Członkostwo nie daje dostępu do cudzych koni; usunięcie członka odbiera uprawnienia.
await stable.ok('POST', `/v1/orgs/${org}/invitations`, { email: other.email, role: 'STAFF' });
const [member] = await other.ok('GET', '/v1/invitations');
await other.ok('POST', `/v1/invitations/${member.id}/accept`, {});
const work = (await stable.ok('POST', '/v1/horses', { name: 'Roboczy', organizationId: org })).id;
await other.ok('GET', `/v1/horses/${work}`);
assert.equal((await other.call('POST', `/v1/orgs/${org}/invitations`, { email: 'x@example.test', role: 'STAFF' })).status, 403);
const members = await stable.ok('GET', `/v1/orgs/${org}/members`);
await stable.ok('DELETE', `/v1/orgs/${org}/members/${members.find((m) => m.email === other.email).id}`);
assert.equal((await other.call('GET', `/v1/horses/${work}`)).status, 404);
assert.equal((await stable.call('DELETE', `/v1/orgs/${org}/members/${members.find((m) => m.role === 'OWNER').id}`)).status, 409);
step('rola w ośrodku i jej odebranie; ostatni właściciel chroniony');

const evil = await fetch(`${API}/v1/horses`, {
  method: 'POST',
  headers: { cookie: owner.cookie, origin: 'https://evil.example', 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'csrf' }),
});
assert.equal(evil.status, 403);
step('obcy Origin odrzucony (CSRF)');
