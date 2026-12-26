// Dane DEMONSTRACYJNE do lokalnego podglądu. Zmyślone osoby i konie; tylko przeciw localhost.
import { account, API, ORIGIN } from './lib.mjs';

if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(`${API}/`)) throw new Error('Seed demonstracyjny działa tylko lokalnie.');
const password = 'demo-haslo-1';
const demo = (name, login) => account(name, { email: `${login}@demo.test`, password });

const exists = await fetch(`${API}/v1/auth/sign-in/email`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: ORIGIN },
  body: JSON.stringify({ email: 'anna@demo.test', password }),
});
if (exists.ok) {
  console.log(`Dane demonstracyjne już są. Logowanie: anna@demo.test / julia@demo.test / marek@demo.test, hasło ${password}`);
  process.exit(0);
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
const today = day(0);

const anna = await demo('Anna Kowalska', 'anna');
const julia = await demo('Julia Wiśniewska', 'julia');
const marek = await demo('Marek Nowak', 'marek');
await julia.ok('PUT', '/v1/me/onboarding', { intent: 'OWN_HORSE' });
await anna.ok('PUT', '/v1/me/onboarding', { intent: 'RUN_STABLE' });
// Numery z zakresu fikcyjnego – tylko do podglądu karty awaryjnej.
await julia.ok('PUT', '/v1/me/contact', { phone: '000 000 001', emergencyName: 'Piotr (demo)', emergencyPhone: '000 000 002' });

const org = (await anna.ok('POST', '/v1/orgs', { name: 'Stajnia Pod Lipami (demo)', type: 'BOARDING' })).id;
const base = `/v1/orgs/${org}`;
const { joinCode, locations } = await anna.ok('GET', base);

await anna.ok('POST', `${base}/invitations`, { email: marek.email, role: 'STAFF' });
const [invite] = await marek.ok('GET', '/v1/invitations');
await marek.ok('POST', `/v1/invitations/${invite.id}/accept`, {});
const marekId = (await anna.ok('GET', `${base}/members`)).find((m) => m.name === 'Marek Nowak').userId;

const horses = [];
for (const h of [
  { name: 'Iskra', breed: 'Małopolska', sex: 'MARE', birthDate: '2017-04-12', color: 'Gniada', heightCm: '162' },
  { name: 'Grom', breed: 'Wielkopolski', sex: 'GELDING', birthDate: '2014-05-30', color: 'Kary', heightCm: '170' },
  { name: 'Bursztyn', breed: 'Śląski', sex: 'GELDING', birthDate: '2019-03-08', color: 'Kasztanowaty', heightCm: '165' },
  { name: 'Malwa', breed: 'Konik polski', sex: 'MARE', birthDate: '2012-06-21', color: 'Myszata', heightCm: '138' },
]) {
  const id = (await julia.ok('POST', '/v1/horses', h)).id;
  await julia.ok('POST', `/v1/horses/${id}/stays`, { joinCode, read: ['BASIC', 'CARE', 'HEALTH', 'CONTACTS'], write: ['CARE', 'HEALTH'] });
  horses.push({ id, ...h });
}
const stays = await anna.ok('GET', `${base}/stays`);
for (const s of stays) await anna.ok('POST', `/v1/stays/${s.id}/decide`, { accept: true });

for (let i = 1; i <= 6; i++) await anna.ok('POST', `${base}/boxes`, { locationId: locations[0].id, name: `B${i}`, capacity: 1 });
const boxes = await anna.ok('GET', `${base}/boxes`);
for (const [i, s] of stays.entries()) await anna.ok('POST', `/v1/stays/${s.id}/box`, { boxId: boxes[i].id });

const stayOf = (horse) => stays.find((s) => s.horseId === horse.id).id;
for (const [horse, items] of [
  [horses[0], [['FEED', 'Śniadanie', '1,5 kg owsa i siano', '07:00'], ['FEED', 'Kolacja', 'Mesz z witaminami', '19:00'], ['TURNOUT', 'Wyjście na padok', 'Padok północny, z Malwą', '09:30']]],
  [horses[1], [['FEED', 'Śniadanie', '2 kg owsa i siano', '07:00'], ['MEDICATION', 'Suplement na stawy', 'Jedna miarka do paszy', '19:00']]],
]) {
  await anna.ok('POST', `/v1/stays/${stayOf(horse)}/plans`);
  const [plan] = await anna.ok('GET', `/v1/stays/${stayOf(horse)}/plans`);
  for (const [type, title, instructions, times] of items) {
    await anna.ok('POST', `/v1/plans/${plan.id}/items`, { type, title, instructions, times });
  }
  await anna.ok('POST', `/v1/plans/${plan.id}/approve`);
}
await anna.ok('POST', `${base}/tasks`, { title: 'Sprawdzić poidła na padokach', type: 'OTHER', date: today, times: '12:00', assigneeId: marekId, priority: 'HIGH' });
const tasks = await marek.ok('GET', `${base}/tasks?date=${today}`);
for (const task of tasks.filter((t) => t.time === '07:00')) {
  await marek.ok('POST', `/v1/tasks/${task.id}/execute`, { status: 'DONE', planVersion: task.planVersion });
}

await julia.ok('POST', `/v1/horses/${horses[0].id}/health`, { kind: 'VACCINATION', title: 'Szczepienie przeciw grypie', date: day(-170), nextDueDate: day(12), provider: 'lek. wet. (demo)' });
await julia.ok('POST', `/v1/horses/${horses[1].id}/health`, { kind: 'VET', title: 'Kontrola zębów', date: day(-40), nextDueDate: day(5) });

await anna.ok('POST', `${base}/services`, { name: 'Lonżowanie', price: '40' });
await anna.ok('POST', `${base}/services`, { name: 'Derkowanie', price: '8' });
const [options] = await julia.ok('GET', `/v1/horses/${horses[0].id}/service-options`);
await julia.ok('POST', `/v1/horses/${horses[0].id}/orders`, { organizationId: org, serviceTypeId: options.services[0].id, dates: day(1), time: '16:00' });

await anna.ok('POST', `${base}/warehouses`, { name: 'Paszarnia' });
const [{ id: store }] = await anna.ok('GET', `${base}/warehouses`);
for (const [name, unit, min, qty] of [['Owies', 'kg', '100', '240'], ['Siano', 'kg', '300', '180'], ['Mesz', 'kg', '20', '45']]) {
  const product = (await anna.ok('POST', `${base}/products`, { name, category: 'FEED', unit, min })).id;
  await anna.ok('POST', `${base}/moves`, { type: 'RECEIPT', productId: product, warehouseId: store, qty, requestKey: `demo-${name}` });
}

const arena = (await anna.ok('POST', `${base}/resources`, { name: 'Hala', kind: 'ARENA' })).id;
await anna.ok('POST', `${base}/resources`, { name: 'Myjka', kind: 'WASH' });
await julia.ok('POST', '/v1/orgs/join', { joinCode }).catch(() => {});
const pending = (await anna.ok('GET', `${base}/members`)).find((m) => m.name === 'Julia Wiśniewska' && m.status === 'PENDING');
if (pending) await anna.ok('PUT', `${base}/members/${pending.id}`, { role: 'CLIENT' });
await julia.ok('POST', `${base}/bookings`, { resourceIds: [arena], horseIds: [horses[0].id], start: `${day(1)} 17:00`, minutes: 60, title: 'Trening ujeżdżeniowy' });

await julia.ok('POST', '/v1/threads', { organizationId: org, kind: 'HORSE', horseId: horses[0].id, body: 'Dzień dobry, czy Iskra dobrze dziś jadła?' });
for (const [category, description, amount] of [['FARRIER', 'Kucie', '280'], ['VET', 'Kontrola weterynaryjna', '350'], ['FEED', 'Smakołyki i suplementy', '120']]) {
  await julia.ok('POST', '/v1/budget/expenses', { category, description, amount, date: today, horseIds: [horses[0].id] });
}

await (await import('./demo-extra.mjs')).extra({ demo, anna, julia, marek, marekId, org, base, joinCode, horses, stays, arena, day });

console.log(`Gotowe. Konta demonstracyjne (hasło ${password}):`);
console.log('  anna@demo.test  – właścicielka/właściciel ośrodka');
console.log('  julia@demo.test – właścicielka/właściciel koni');
console.log('  marek@demo.test – pracownik stajni');
console.log('  ola@demo.test   – trenerka/trener');
console.log('  kuba@demo.test  – jeździec');
console.log('  ewa@demo.test   – specjalistka/specjalista (weterynaria)');
