// Smoke E03: przyjęcie konia → instrukcja opieki → zadanie → wykonanie → widok właściciela.
import assert from 'node:assert/strict';
import { account, step } from './lib.mjs';

const owner = await account('Ewa');
const boss = await account('Borys');
const worker = await account('Wiktor');
const stranger = await account('Zenek');

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());

const org = (await boss.ok('POST', '/v1/orgs', { name: 'Pensjonat', type: 'BOARDING' })).id;
const horse = (await owner.ok('POST', '/v1/horses', { name: 'Iskra' })).id;
const horse2 = (await owner.ok('POST', '/v1/horses', { name: 'Grom' })).id;
const { joinCode, locations } = await boss.ok('GET', `/v1/orgs/${org}`);
for (const id of [horse, horse2]) {
  await owner.ok('POST', `/v1/horses/${id}/stays`, {
    joinCode, read: ['BASIC', 'CARE', 'HEALTH', 'CONTACTS'], write: ['CARE', 'HEALTH'],
  });
}
const stays = await boss.ok('GET', `/v1/orgs/${org}/stays`);
for (const s of stays) await boss.ok('POST', `/v1/stays/${s.id}/decide`, { accept: true });
const stay = stays.find((s) => s.horseId === horse).id;
const stay2 = stays.find((s) => s.horseId === horse2).id;

await boss.ok('POST', `/v1/orgs/${org}/boxes`, { locationId: locations[0].id, name: 'B1', capacity: 1 });
const [box] = await boss.ok('GET', `/v1/orgs/${org}/boxes`);
const both = await Promise.all(
  [stay, stay2].map((s) => boss.call('POST', `/v1/stays/${s}/box`, { boxId: box.id })),
);
assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
step('przyjęcie koni; równoległy przydział jednego boksu – tylko jeden wygrywa');

await boss.ok('POST', `/v1/orgs/${org}/invitations`, { email: worker.email, role: 'STAFF' });
const [invite] = await worker.ok('GET', '/v1/invitations');
await worker.ok('POST', `/v1/invitations/${invite.id}/accept`, {});

await boss.ok('POST', `/v1/stays/${stay}/plans`);
let [plan] = await boss.ok('GET', `/v1/stays/${stay}/plans`);
await boss.ok('POST', `/v1/plans/${plan.id}/items`, {
  type: 'FEED', title: 'Pasza wieczorna', instructions: '1 miarka', times: '23:59',
});
assert.equal((await worker.call('POST', `/v1/plans/${plan.id}/approve`)).status, 403);
assert.deepEqual(await owner.ok('GET', `/v1/stays/${stay}/plans`), []);
await boss.ok('POST', `/v1/plans/${plan.id}/approve`);
step('instrukcja: szkic niewidoczny, zatwierdza tylko uprawniony');

const list = await worker.ok('GET', `/v1/orgs/${org}/tasks`);
const again = await worker.ok('GET', `/v1/orgs/${org}/tasks`);
const task = list.find((t) => t.title === 'Pasza wieczorna' && t.date === today);
assert.ok(task, 'zadanie z planu');
assert.equal(again.length, list.length);
assert.equal((await stranger.call('GET', `/v1/orgs/${org}/tasks`)).status, 404);
assert.equal((await owner.call('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE' })).status, 403);
assert.equal((await worker.call('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE', planVersion: 99 })).status, 409);
const body = { status: 'DONE', planVersion: task.planVersion, note: 'zjadła' };
const runs = await Promise.all([1, 2, 3].map(() => worker.call('POST', `/v1/tasks/${task.id}/execute`, body)));
assert.deepEqual(runs.map((r) => r.status), [200, 200, 200]);
step('zadanie powstaje raz; potrójne potwierdzenie = jedno wykonanie; stara wersja planu odrzucona');

const events = (await owner.ok('GET', `/v1/horses/${horse}/events`)).filter((e) => e.title.startsWith('Pasza'));
assert.equal(events.length, 1);
assert.equal((await stranger.call('GET', `/v1/horses/${horse}/events`)).status, 404);
assert.ok((await owner.ok('GET', '/v1/notifications')).some((n) => n.title === 'Nowa instrukcja opieki'));
step('właściciel widzi wykonanie w historii konia; obcy nie');

await boss.ok('POST', `/v1/orgs/${org}/services`, { name: 'Lonża', price: '40', active: true });
const [option] = await owner.ok('GET', `/v1/horses/${horse}/service-options`);
const order = (
  await owner.ok('POST', `/v1/horses/${horse}/orders`, {
    organizationId: org, serviceTypeId: option.services[0].id, dates: today, time: '23:58',
  })
).id;
assert.equal((await worker.call('POST', `/v1/orders/${order}/decide`, { accept: true })).status, 403);
await boss.ok('POST', `/v1/orders/${order}/decide`, { accept: true });
const service = (await worker.ok('GET', `/v1/orgs/${org}/tasks`)).find((t) => t.title === 'Lonża');
await worker.ok('POST', `/v1/tasks/${service.id}/execute`, { status: 'DONE' });
assert.equal((await owner.ok('GET', `/v1/horses/${horse}/orders`))[0].status, 'DONE');
step('usługa: zamówienie → akceptacja → zadanie → wykonanie → historia');

await owner.ok('POST', `/v1/horses/${horse}/health`, {
  kind: 'VACCINATION', title: 'Grypa', date: today, nextDueDate: today,
});
await worker.call('POST', `/v1/horses/${horse}/health`, { kind: 'VET', title: 'x', date: today, organizationId: org })
  .then((r) => assert.equal(r.status, 403));
assert.equal((await boss.ok('GET', `/v1/horses/${horse}/health`)).length, 1);
assert.equal((await stranger.call('GET', `/v1/horses/${horse}/health`)).status, 404);
assert.equal((await owner.ok('GET', '/v1/reminders')).length, 1);
step('zdrowie: wpis, przypomnienie, brak dostępu dla obcych i pracownika bez prawa zapisu');

const thread = (
  await owner.ok('POST', '/v1/threads', {
    organizationId: org, kind: 'HORSE', horseId: horse, body: 'Jak się czuje?',
  })
).id;
assert.equal((await stranger.call('GET', `/v1/threads/${thread}`)).status, 404);
await worker.ok('POST', `/v1/threads/${thread}/messages`, { body: 'Dobrze' });
const form = new FormData();
form.append('file', new Blob([Buffer.from('%PDF-1.4 x')]), 'wynik.pdf');
await worker.ok('POST', `/v1/threads/${thread}/attachments`, form);
const detail = await owner.ok('GET', `/v1/threads/${thread}`);
assert.equal(detail.messages.length, 3);
const attachment = detail.messages.at(-1).documentId;
await owner.ok('GET', `/v1/documents/${attachment}/url`);
assert.equal((await stranger.call('GET', `/v1/documents/${attachment}/url`)).status, 404);
await boss.ok('POST', `/v1/stays/${stay}/end`);
assert.equal((await boss.call('GET', `/v1/horses/${horse}`)).status, 404);
assert.equal((await worker.call('GET', `/v1/orgs/${org}/care/${horse}`)).status, 404);
step('wątek konia z załącznikiem tylko dla uczestników; koniec pobytu odbiera dostęp');
