// Dalsze dane DEMONSTRACYJNE: trenerka/trener, jeździec i specjalistka/specjalista oraz
// operacje ośrodka, żeby każdą rolę i każdy ekran było na czym obejrzeć.
export async function extra({ demo, anna, julia, marek, marekId, org, base, joinCode, horses, stays, arena, day }) {
  const ola = await demo('Ola Zielińska', 'ola');
  const kuba = await demo('Kuba Lis', 'kuba');
  const ewa = await demo('Ewa Maj', 'ewa');
  const problems = [];
  // Brak jednego elementu nie może zatrzymać podglądu – ale ma być widoczny w konsoli.
  const add = async (who, method, path, body) => {
    const result = await who.call(method, path, body);
    if (result.status === 200) return result.data;
    problems.push(`${method} ${path} → ${result.status} ${JSON.stringify(result.data).slice(0, 160)}`);
    return null;
  };

  await add(ola, 'PUT', '/v1/me/onboarding', { intent: 'TRAINER' });
  await add(kuba, 'PUT', '/v1/me/onboarding', { intent: 'RIDE' });
  await add(ewa, 'PUT', '/v1/me/onboarding', { intent: 'SPECIALIST' });
  for (const [person, role] of [[ola, 'TRAINER'], [ewa, 'SPECIALIST']]) {
    await add(anna, 'POST', `${base}/invitations`, { email: person.email, role });
    const invites = await add(person, 'GET', '/v1/invitations');
    if (invites?.[0]) await add(person, 'POST', `/v1/invitations/${invites[0].id}/accept`, {});
  }
  await add(kuba, 'POST', '/v1/orgs/join', { joinCode });
  let members = await add(anna, 'GET', `${base}/members`);
  for (const m of members.filter((x) => x.status === 'PENDING')) await add(anna, 'PUT', `${base}/members/${m.id}`, { role: 'CLIENT' });
  members = await add(anna, 'GET', `${base}/members`);
  const userId = (name) => members.find((m) => m.name === name)?.userId;
  const olaId = userId('Ola Zielińska');
  const juliaId = userId('Julia Wiśniewska');
  const kubaId = userId('Kuba Lis');

  // Grafik i personel
  for (const offset of [0, 1, 2]) {
    await add(anna, 'POST', `${base}/shifts`, { userId: marekId, date: day(offset), startTime: '06:30', endTime: '14:30' });
    if (olaId) await add(anna, 'POST', `${base}/shifts`, { userId: olaId, date: day(offset), startTime: '12:00', endTime: '20:00' });
  }
  await add(anna, 'POST', `${base}/tasks`, { title: 'Posypać halę i wyrównać podłoże', type: 'OTHER', date: day(0), times: '15:00', assigneeId: marekId });
  await add(anna, 'POST', `${base}/tasks`, { title: 'Odebrać dostawę siana', type: 'OTHER', date: day(0), times: '10:00', priority: 'HIGH' });
  await add(anna, 'POST', `${base}/tasks`, { title: 'Przegląd ogrodzenia', type: 'OTHER', date: day(-1), times: '16:00', assigneeId: marekId });

  // Padoki i infrastruktura
  for (const paddock of [{ name: 'Padok północny', kind: 'PADDOCK', capacity: '4' }, { name: 'Łąka nad stawem', kind: 'PASTURE', capacity: '8' }]) {
    await add(anna, 'POST', `${base}/paddocks`, paddock);
  }
  const asset = await add(anna, 'POST', `${base}/assets`, { name: 'Ciągnik', kind: 'MACHINE', nextInspection: day(9), inspectionDays: '365' });
  if (asset) await add(marek, 'POST', `${base}/faults`, { assetId: asset.id, title: 'Cieknie przewód hydrauliczny', description: 'Zauważone przy porannym wywozie.' });

  // Szkółka
  const lessonType = await add(anna, 'POST', `${base}/lesson-types`, { name: 'Lekcja indywidualna', kind: 'INDIVIDUAL', price: '140', minutes: 45, resourceId: arena, needsHorse: true });
  const group = await add(anna, 'POST', `${base}/lesson-types`, { name: 'Grupa podstawowa', kind: 'GROUP', price: '90', minutes: 60, capacity: 4 });
  const rider = await add(anna, 'POST', `${base}/riders`, { name: 'Kuba Lis', guardianId: kubaId, birthYear: '2011', level: 2 });
  await add(anna, 'POST', `${base}/riders`, { name: 'Zosia Wrona', level: 1 });
  const passType = await add(anna, 'POST', `${base}/pass-types`, { name: 'Karnet 8 lekcji', entries: 8, price: '640' });
  if (passType && rider) await add(anna, 'POST', `${base}/passes`, { passTypeId: passType.id, riderId: rider.id });
  for (const [type, when] of [[lessonType, `${day(1)} 15:00`], [group, `${day(2)} 11:00`], [group, `${day(0)} 18:00`]]) {
    if (!type || !olaId) continue;
    const lesson = await add(anna, 'POST', `${base}/lessons`, { lessonTypeId: type.id, instructorId: olaId, start: when });
    const id = lesson?.id ?? lesson?.ids?.[0];
    if (id && rider) await add(anna, 'POST', `/v1/lessons/${id}/enroll`, { riderId: rider.id });
  }

  // Treningi i pary
  if (olaId) {
    await add(julia, 'POST', '/v1/pairs', { horseId: horses[0].id, riderId: juliaId, trainerId: olaId, discipline: 'Ujeżdżenie', level: 'L', goals: 'Równy kontakt i przejścia' });
  }
  for (const [offset, type, intensity] of [[-1, 'DRESSAGE', 3], [-3, 'LUNGE', 2], [-6, 'TRAIL', 2]]) {
    await add(julia, 'POST', '/v1/training', { horseId: horses[0].id, date: day(offset), minutes: '45', type, intensity: String(intensity), done: 'Spokojna praca, dobre rozluźnienie.' });
  }
  await add(julia, 'POST', '/v1/goals', { horseId: horses[0].id, title: 'Start w konkursie ujeżdżenia klasy L', kind: 'COMPETITION', targetDate: day(90) });

  // Rezerwacje i wydarzenia
  await add(julia, 'POST', `${base}/bookings`, { resourceIds: [arena], horseIds: [horses[1].id], start: `${day(2)} 09:00`, minutes: 60, title: 'Jazda na hali' });
  await add(anna, 'POST', '/v1/calendar/events', { type: 'STABLE', organizationId: org, title: 'Kowal w stajni', start: `${day(3)} 09:00`, end: `${day(3)} 13:00` });
  await add(anna, 'POST', '/v1/calendar/events', { type: 'STABLE', organizationId: org, title: 'Zebranie zespołu', start: `${day(0)} 13:00`, end: `${day(0)} 13:30` });

  // Rozliczenia ośrodka
  for (const stay of stays) {
    await add(anna, 'POST', `${base}/subscriptions`, { horseId: stay.horseId, clientId: juliaId, name: 'Pensjonat pełny', amount: '1400', unit: 'MONTH', startsOn: `${day(-75).slice(0, 7)}-01` });
  }
  for (const offset of [-62, -31, 0]) await add(anna, 'POST', `${base}/billing/run`, { period: day(offset).slice(0, 7) });
  await add(anna, 'POST', `${base}/charges`, { clientId: juliaId, horseId: horses[1].id, description: 'Derkowanie – dopłata', amount: '96', dueOn: day(-10) });
  await add(anna, 'POST', `${base}/payments`, { clientId: juliaId, amount: '2800', method: 'TRANSFER', paidOn: day(-20), requestKey: 'demo-wplata-1' });
  for (const [category, description, amount, offset] of [
    ['FEED', 'Dostawa owsa', '1850', -4],
    ['BEDDING', 'Słoma i pellet', '920', -12],
    ['LABOUR', 'Wynagrodzenia', '6400', -2],
    ['UTILITIES', 'Prąd i woda', '1120', -15],
    ['REPAIR', 'Naprawa ogrodzenia', '480', -34],
    ['FEED', 'Siano – bele', '2300', -40],
  ]) {
    await add(anna, 'POST', `${base}/expenses`, { category, description, amount, date: day(offset) });
  }

  // Wizyta specjalisty i wiadomości
  await add(anna, 'POST', '/v1/threads', { organizationId: org, kind: 'ANNOUNCEMENT', title: 'Kowal w czwartek', body: 'Proszę zgłaszać konie do kucia do jutra do 18:00.' });
  // Sport, własność, jazdy i wizyty – żeby te ekrany dało się obejrzeć z treścią.
  const paddocks = await add(anna, 'GET', `${base}/pastures`);
  if (paddocks?.paddocks?.[0]) await add(anna, 'POST', `${base}/turnout`, { paddockId: paddocks.paddocks[0].id, horseIds: [horses[0].id, horses[1].id] });

  await add(julia, 'POST', '/v1/training', { horseId: horses[0].id, date: day(0), time: '17:00', minutes: '45', type: 'DRESSAGE', plan: 'Przejścia kłus–galop, koła 15 m.', status: 'PLANNED' });
  await add(julia, 'POST', '/v1/training', { horseId: horses[1].id, date: day(2), time: '09:00', minutes: '40', type: 'JUMPING', plan: 'Drągi i niski szereg.', status: 'PLANNED' });

  const competition = await add(julia, 'POST', '/v1/competitions', { name: 'Zimowe Zawody Ujeżdżeniowe (demo)', discipline: 'DRESSAGE', startDate: day(4), entryDeadline: day(2), place: 'Ośrodek Dębina' });
  if (competition?.id) {
    await add(julia, 'POST', `/v1/competitions/${competition.id}/entries`, { horseId: horses[0].id, riderId: juliaId, className: 'L-1' });
    for (const title of ['Paszport konia', 'Ogłowie i siodło', 'Derka transportowa']) await add(julia, 'POST', '/v1/checklist', { refKey: `competition:${competition.id}`, title });
  }
  await add(julia, 'POST', '/v1/trips', { purpose: 'COMPETITION', competitionId: competition?.id, origin: 'Stajnia Pod Lipami', destination: 'Ośrodek Dębina', departAt: `${day(4)} 06:00`, returnAt: `${day(4)} 19:00`, horseIds: [horses[0].id] });
  await add(julia, 'POST', '/v1/checklist-templates', { name: 'Wyjazd na zawody', items: 'Paszport konia\nSiano na drogę\nWiadra i woda' });

  await add(julia, 'POST', '/v1/sales', { horseId: horses[2].id, price: '18000', description: 'Spokojny koń do rekreacji (ogłoszenie demonstracyjne).' });
  const sale = (await add(julia, 'GET', '/v1/ownership'))?.sales?.[0];
  if (sale?.id) await add(julia, 'POST', `/v1/sales/${sale.id}/leads`, { name: 'Marta K. (demo)', contact: '000 000 003', stage: 'INTERESTED' });
  await add(julia, 'POST', '/v1/leases', { horseId: horses[1].id, lesseeEmail: kuba.email, kind: 'SHARED', startsOn: day(0), days: [2, 4], fee: '300', duties: 'Czyszczenie po jeździe.' });

  const contact = await add(julia, 'POST', '/v1/contacts', { name: 'Piotr (demo)', phone: '000 000 002' });
  await add(julia, 'POST', '/v1/ride-plans', { horseId: horses[1].id, startPlace: 'Brama główna', route: 'Pętla przez las, ok. 8 km', departAt: `${day(1)} 10:00`, returnAt: `${day(1)} 12:00`, contactId: contact?.id });

  await add(ewa, 'PUT', '/v1/pro/profile', { kinds: ['VET'], headline: 'Opieka weterynaryjna w stajniach (demo)', areas: 'Kraków i okolice' });
  const practice = await add(ewa, 'POST', '/v1/orgs', { name: 'Gabinet Ewy Maj (demo)', type: 'PRACTICE' });
  if (practice?.id) {
    await add(ewa, 'POST', `/v1/orgs/${practice.id}/services`, { name: 'Wizyta kontrolna', price: '220', minutes: 60 });
    const visits = await add(ewa, 'GET', '/v1/visits');
    const mine = visits?.providing?.find((p) => p.id === practice.id);
    if (mine?.joinCode) await add(julia, 'POST', '/v1/pro/connect', { joinCode: mine.joinCode });
    const offer = (await add(julia, 'GET', '/v1/visits'))?.practices?.find((p) => p.id === practice.id);
    const service = offer?.services?.[0];
    if (service) {
      await add(julia, 'POST', '/v1/visits', { organizationId: practice.id, horseId: horses[0].id, serviceTypeId: service.id, start: `${day(5)} 10:00`, note: 'Kontrola przed sezonem.', share: ['BASIC', 'HEALTH'] });
    }
  }

  if (problems.length) console.log(`Uwaga – części danych demonstracyjnych nie udało się dodać:\n  ${problems.join('\n  ')}`);
}
