// Smoke E07: karnet → rezerwacja → koń i instruktor → obecność → dokładnie jedno wejście.
import assert from 'node:assert/strict';
import { account, API, step } from './lib.mjs';

const boss = await account('Dorota');
const trainer = await account('Tomek');
const parent = await account('Agata');
const other = await account('Piotr');

const org = (await boss.ok('POST', '/v1/orgs', { name: 'Szkółka E07', type: 'RIDING_SCHOOL' })).id;
const base = `/v1/orgs/${org}`;
const { joinCode } = await boss.ok('GET', base);
for (const u of [trainer, parent, other]) await u.ok('POST', '/v1/orgs/join', { joinCode });
let trainerId;
for (const m of await boss.ok('GET', `${base}/members`)) {
  if (m.status !== 'PENDING') continue;
  if (m.name === 'Tomek') trainerId = m.userId;
  await boss.ok('PUT', `${base}/members/${m.id}`, { role: m.name === 'Tomek' ? 'TRAINER' : 'CLIENT' });
}
const horse = (await boss.ok('POST', '/v1/horses', { name: 'Siwek', organizationId: org })).id;
await boss.ok('POST', `${base}/school-horses`, { horseId: horse, maxLessonsDay: '2' });
await boss.ok('POST', `${base}/resources`, { name: 'Plac', kind: 'YARD', shareable: true, capacity: '3' });
const [arena] = await boss.ok('GET', `${base}/resources`);
await boss.ok('POST', `${base}/lesson-types`, { name: 'Jazda indywidualna', kind: 'INDIVIDUAL', price: '90', resourceId: arena.id });
await boss.ok('POST', `${base}/pass-types`, { name: 'Karnet 4', entries: '4', price: '320' });
const school = () => boss.ok('GET', `${base}/school`);
let data = await school();
const type = data.types[0].id;
// Rodzaj bez placu: test obecności działa o każdej porze doby.
await boss.ok('POST', `${base}/lesson-types`, { name: 'Teren', kind: 'TRAIL', price: '90' });
const trail = (await school()).types.find((x) => x.name === 'Teren').id;

await parent.ok('POST', `${base}/riders`, { name: 'Zosia', birthYear: '2016', emergencyContact: '600 000 000' });
await other.ok('POST', `${base}/riders`, { name: 'Kuba' });
data = await school();
const zosia = data.riders.find((r) => r.name === 'Zosia').id;
const kuba = data.riders.find((r) => r.name === 'Kuba').id;
await boss.ok('POST', `${base}/passes`, { riderId: zosia, passTypeId: data.passTypes[0].id });
const left = async () => (await school()).passes[0];

const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
const plan = (time, instructorId = trainerId) => boss.call('POST', `${base}/lessons`, { lessonTypeId: type, instructorId, start: `${day} ${time}` });
const first = (await plan('10:00')).data.id;
assert.equal((await plan('10:30')).status, 409);
step('zajęcia zajmują instruktora w silniku rezerwacji – kolizja odrzucona');

await parent.ok('POST', `/v1/lessons/${first}/enroll`, { riderId: zosia });
await parent.ok('POST', `/v1/lessons/${first}/enroll`, { riderId: zosia });
let lesson = (await school()).lessons.find((l) => l.id === first);
const [enrollment] = lesson.enrollments;
assert.equal(enrollment.horse, 'Siwek');
assert.equal(enrollment.horseConfirmed, false);
assert.equal((await left()).left, 3);
assert.equal((await left()).used, 0);
step('zapis: jedno wejście zarezerwowane, koń zaproponowany do zatwierdzenia');

assert.equal((await parent.call('PUT', `/v1/enrollments/${enrollment.id}/horse`, { horseId: horse })).status, 403);
assert.equal((await other.call('POST', `/v1/enrollments/${enrollment.id}/cancel`)).status, 404);
const otherView = await other.ok('GET', `${base}/school`);
assert.ok(!JSON.stringify(otherView).includes('Zosia'));
assert.equal((await other.call('POST', `/v1/lessons/${first}/enroll`, { riderId: zosia })).status, 404);
await trainer.ok('PUT', `/v1/enrollments/${enrollment.id}/horse`, { horseId: horse });
step('instruktor zatwierdza konia; inni klienci nie widzą dziecka ani go nie zapiszą');

// Konflikt konia: drugie zajęcia w tym samym czasie u innego instruktora.
const bossId = (await school()).me;
const boss2 = (await plan('10:00', bossId));
assert.equal(boss2.status, 200, JSON.stringify(boss2.data));
await other.ok('POST', `/v1/lessons/${boss2.data.id}/enroll`, { riderId: kuba });
const conflicting = (await school()).lessons.find((l) => l.id === boss2.data.id).enrollments[0];
assert.equal(conflicting.horse, null);
assert.equal((await boss.call('PUT', `/v1/enrollments/${conflicting.id}/horse`, { horseId: horse })).data.code, 'HORSE_BUSY');
step('koń zajęty w tym czasie nie zostanie przypisany drugi raz');

// Lista rezerwowa i anulowanie w terminie: wejście wraca.
assert.equal((await other.ok('POST', `/v1/lessons/${first}/enroll`, { riderId: kuba })).status, 'WAITLIST');
await parent.ok('POST', `/v1/enrollments/${enrollment.id}/cancel`);
assert.equal((await left()).left, 4);
lesson = (await school()).lessons.find((l) => l.id === first);
assert.equal(lesson.enrollments.find((e) => e.riderId === kuba).status, 'ENROLLED');
step('anulowanie w terminie zwraca wejście, pierwszy z rezerwy wchodzi');

// Obecność: zajęcia zaraz po teraźniejszości.
const soon = new Date(Date.now() + 10 * 60_000);
const start = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(soon);
const next = await boss.call('POST', `${base}/lessons`, { lessonTypeId: trail, instructorId: trainerId, start });
if (next.status === 200) {
  await parent.ok('POST', `/v1/lessons/${next.data.id}/enroll`, { riderId: zosia });
  const e = (await school()).lessons.find((l) => l.id === next.data.id).enrollments[0];
  await trainer.ok('POST', `/v1/enrollments/${e.id}/attendance`, { present: true });
  await trainer.ok('POST', `/v1/enrollments/${e.id}/attendance`, { present: true });
  await trainer.ok('PUT', `/v1/enrollments/${e.id}/note`, { topic: 'Dosiad', nextGoal: 'Kłus anglezowany' });
  const pass = await left();
  assert.deepEqual([pass.left, pass.used, pass.reserved], [3, 1, 0]);
  const [statement] = await parent.ok('GET', '/v1/billing');
  assert.equal(statement.balance, 32000);
  const mine = (await parent.ok('GET', `${base}/school`)).lessons.flatMap((l) => l.enrollments).find((x) => x.id === e.id);
  assert.equal(mine.topic, 'Dosiad');
  const events = await boss.ok('GET', `/v1/horses/${horse}/events`);
  assert.ok(JSON.stringify(events).includes('Teren') && !JSON.stringify(events).includes('Zosia'));
  step('obecność: dokładnie jedno wejście, historia jeźdźca i konia, rozliczenie tylko za karnet');
} else {
  throw new Error(`Nie można zaplanować zajęć za 10 minut: ${JSON.stringify(next.data)}`);
}

const report = await boss.ok('GET', `${base}/school-report`);
assert.ok(report.entriesUsed >= 1 && report.types.length);
assert.equal((await parent.call('GET', `${base}/school-report`)).status, 403);
assert.equal((await fetch(`${API}/v1/public/schools/${joinCode}`)).status, 404);
await boss.ok('PUT', `${base}/school-settings`, { publicBooking: true, autoApprove: true });
const open = await (await fetch(`${API}/v1/public/schools/${joinCode}`)).json();
assert.ok(open.name && !JSON.stringify(open).includes('Zosia'));
step('raport z historii; publiczny formularz tylko po włączeniu i bez danych uczestników');
