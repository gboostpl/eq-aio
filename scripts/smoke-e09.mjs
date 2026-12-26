// Smoke E09: zawody → transport i koszty → checklista → wynik → rodowód → współdzierżawa → przekazanie.
import assert from 'node:assert/strict';
import { account, API, step } from './lib.mjs';

const anna = await account('Anna');
const bea = await account('Beata');
const cela = await account('Cela');
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const season = day(20).slice(0, 4);
const horse = (await anna.ok('POST', '/v1/horses', { name: 'Iskra', sex: 'MARE' })).id;
const stallion = (await anna.ok('POST', '/v1/horses', { name: 'Grom', sex: 'STALLION' })).id;
await anna.ok('POST', `/v1/horses/${horse}/events`, { category: 'HEALTH', title: 'Prywatna notatka Anny', body: 'x', occurredAt: `${day(-5)} 10:00`, isPrivate: true });
await anna.ok('POST', `/v1/horses/${horse}/events`, { category: 'TRAINING', title: 'Trening przed sezonem', body: 'x', occurredAt: `${day(-4)} 10:00`, isPrivate: false });
await anna.ok('POST', '/v1/budget/expenses', { category: 'OTHER', description: 'Sekretny wydatek Anny', amount: '500', date: day(-3), horseIds: [horse] });

const competition = (await anna.ok('POST', '/v1/competitions', { name: 'Puchar Wiosny', discipline: 'JUMPING', startDate: day(20) })).id;
const entry = (await anna.ok('POST', `/v1/competitions/${competition}/entries`, { horseId: horse, className: 'L klasa' })).id;
assert.equal((await bea.call('POST', `/v1/competitions/${competition}/entries`, { horseId: horse, className: 'x' })).status, 404);
step('zawody z parą koń–jeździec; obcy nie dopisze startu');

const trip = await anna.ok('POST', '/v1/trips', { purpose: 'COMPETITION', competitionId: competition, origin: 'Stajnia', destination: 'Hipodrom', departAt: `${day(20)} 06:00`, returnAt: `${day(20)} 20:00`, horseIds: [horse, stallion] });
await anna.ok('POST', '/v1/checklist-templates', { name: 'Wyjazd', items: 'Paszport\nSiodło\nSiano' });
const view = (u) => u.ok('GET', `/v1/sport?season=${season}`);
const template = (await view(anna)).templates[0].id;
await anna.ok('POST', '/v1/checklist', { refKey: `trip:${trip.id}`, templateId: template });
await anna.ok('POST', '/v1/checklist', { refKey: `trip:${trip.id}`, templateId: template });
assert.equal((await view(anna)).trips[0].checklist.length, 3);
step('transport dwóch koni i checklista z szablonu bez duplikatów');

await anna.ok('POST', '/v1/event-costs', { refKey: `trip:${trip.id}`, kind: 'TRANSPORT', description: 'Paliwo', amount: '400', date: day(0) });
assert.equal((await anna.call('POST', '/v1/event-costs', { refKey: `trip:${trip.id}`, kind: 'OTHER', description: 'x', amount: '100', date: day(0), method: 'PERCENT', shares: `${bea.email}=100` })).data.code, 'BAD_SHARES');
assert.equal((await view(anna)).trips[0].costs[0].mine, 40000);
step('koszt wyjazdu w budżecie; obcy nie może zostać obciążony');

await anna.ok('PUT', `/v1/entries/${entry}`, { status: 'DONE', place: '2', score: '68,5' });
await anna.ok('PUT', `/v1/entries/${entry}`, { status: 'DONE', place: '1' });
const results = (await anna.ok('GET', `/v1/horses/${horse}/events`)).filter((e) => e.title.startsWith('Puchar Wiosny'));
assert.equal(results.length, 1);
assert.ok(results[0].body.includes('Miejsce: 1'));
step('wynik w historii konia – jeden wpis mimo poprawki');

await anna.ok('PUT', `/v1/horses/${horse}/pedigree`, { path: 'S', parentHorseId: stallion });
await anna.ok('PUT', `/v1/horses/${horse}/pedigree`, { path: 'DS', name: 'Dziadek spoza systemu' });
assert.equal((await anna.call('PUT', `/v1/horses/${stallion}/pedigree`, { path: 'S', parentHorseId: horse })).data.code, 'PEDIGREE_CYCLE');
await anna.ok('POST', `/v1/horses/${horse}/breeding`, { kind: 'FOALING', date: day(-1), sireId: stallion, foalName: 'Iskierka' });
const breeding = await anna.ok('GET', `/v1/horses/${horse}/breeding`);
assert.equal(breeding.pedigree.length, 2);
assert.equal(breeding.offspring[0].name, 'Iskierka');
step('rodowód z powiązaniem i przodkiem ręcznym; źrebię z wyźrebienia');

// Współdzierżawa: tylko poniedziałki, środy i piątki, bez zdrowia.
await anna.ok('POST', '/v1/leases', { horseId: horse, lesseeEmail: bea.email, kind: 'SHARED', startsOn: day(0), days: [1, 3, 5], fee: '300', read: ['BASIC', 'TRAINING'], write: ['TRAINING'] });
const [lease] = (await bea.ok('GET', '/v1/ownership')).leases;
await bea.ok('POST', `/v1/leases/${lease.id}/accept`);
const lessee = await bea.ok('GET', `/v1/horses/${horse}`);
assert.ok(lessee.read.includes('TRAINING') && !lessee.read.includes('HEALTH'));
assert.equal((await bea.call('POST', '/v1/sales', { horseId: horse })).status, 403);
step('współdzierżawca: uzgodnione dane, bez praw właściciela');

await anna.ok('POST', '/v1/sales', { horseId: horse, price: '20000', description: 'Spokojna klacz' });
const sale = (await anna.ok('GET', '/v1/ownership')).sales[0].id;
const { path } = await anna.ok('POST', `/v1/sales/${sale}/links`, { fields: ['name', 'price'] });
const offer = await (await fetch(`${API}/v1/public${path}`)).json();
assert.equal(offer.priceGrosze, 2000000);
assert.equal(offer.description, null);
step('link sprzedażowy pokazuje tylko wybrane pola');

await anna.ok('POST', '/v1/transfers', { horseId: horse, toEmail: cela.email, categories: ['BASIC', 'TRAINING'] });
const [transfer] = (await cela.ok('GET', '/v1/ownership')).transfers;
await cela.ok('POST', `/v1/transfers/${transfer.id}/accept`);
const events = JSON.stringify(await cela.ok('GET', `/v1/horses/${horse}/events`));
assert.ok(events.includes('Trening przed sezonem') && !events.includes('Prywatna notatka'));
assert.ok(!JSON.stringify(await cela.ok('GET', '/v1/budget')).includes('Sekretny'));
assert.ok(JSON.stringify(await anna.ok('GET', '/v1/budget')).includes('Sekretny'));
assert.equal((await anna.call('GET', `/v1/horses/${horse}`)).status, 404);
assert.equal((await bea.call('GET', `/v1/horses/${horse}`)).status, 404);
assert.equal((await fetch(`${API}/v1/public${path}`)).status, 404);
step('przekazanie: nowy właściciel bez prywatnych zapisów i finansów poprzedniego; dostępy wygaszone');
