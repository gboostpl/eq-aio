import { db } from '../../db';
import { horseAccess, requireOrg, userNames } from '../access';
import { forbidden } from '../http';
import { stockOverview } from '../../modules/stock';
import { addDays, localDate, toUtc } from '../time';

export type Area = 'STABLE' | 'STOCK' | 'FINANCE' | 'TRAINING';
export type Insight = {
  ref: string;
  title: string;
  detail: string;
  estimate?: boolean;
  /** Propozycja rozwiązania – staje się szkicem, który zatwierdza człowiek. */
  action?: { type: 'TASK'; values: Record<string, string> };
};

const zl = (grosze: number) => `${(grosze / 100).toFixed(2).replace('.', ',')} zł`;
const num = (milli: number) => (Math.round(milli / 100) / 10).toString().replace('.', ',');

async function stable(organizationId: string): Promise<Insight[]> {
  const today = localDate();
  const tomorrow = addDays(today, 1);
  const [tasks, boxes, stays, visits, orders, absences, defects] = await Promise.all([
    db.task.findMany({ where: { organizationId, status: 'OPEN', date: { gte: addDays(today, -7), lte: tomorrow } } }),
    db.box.findMany({ where: { organizationId, blocked: false }, include: { assignments: { where: { endsAt: null } } } }),
    db.stay.count({ where: { organizationId, status: 'ACTIVE' } }),
    db.appointment.count({ where: { organizationId, status: 'ACCEPTED', startsAt: { gte: toUtc(`${today} 00:00`), lt: toUtc(`${addDays(today, 7)} 00:00`) } } }),
    db.purchaseOrder.findMany({ where: { organizationId, status: { in: ['APPROVED', 'DELIVERED'] } } }),
    db.leave.count({ where: { organizationId, status: 'REQUESTED' } }),
    db.fault.count({ where: { organizationId, status: { not: 'DONE' } } }),
  ]);
  const overdue = tasks.filter((t) => t.dueAt < new Date());
  const unassigned = tasks.filter((t) => t.date === tomorrow && !t.assigneeId);
  const places = boxes.reduce((s, b) => s + b.capacity, 0);
  const used = boxes.reduce((s, b) => s + b.assignments.length, 0);
  const out: Insight[] = [
    { ref: 'stable:today', title: 'Dzisiejsze obowiązki', detail: `Otwarte zadania na dziś: ${tasks.filter((t) => t.date === today).length}; konie w pensjonacie: ${stays}.` },
    { ref: 'stable:boxes', title: 'Obłożenie boksów', detail: `${used} z ${places} miejsc zajętych.` },
    { ref: 'stable:ahead', title: 'Najbliższe dni', detail: `Wizyty w 7 dni: ${visits}; zamówienia w drodze: ${orders.length}.` },
  ];
  if (overdue.length) {
    out.push({ ref: 'stable:overdue', title: `Zaległe zadania: ${overdue.length}`, detail: overdue.slice(0, 5).map((t) => t.title).join(', '), action: { type: 'TASK', values: { title: 'Nadrobić zaległe zadania', date: today, instructions: overdue.slice(0, 10).map((t) => t.title).join(', ') } } });
  }
  if (unassigned.length) {
    out.push({ ref: 'stable:unassigned', title: `Jutro bez osoby: ${unassigned.length}`, detail: unassigned.slice(0, 8).map((t) => `${t.time} ${t.title}`).join(', '), action: { type: 'TASK', values: { title: 'Przydzielić jutrzejsze zadania', date: today } } });
  }
  if (absences) out.push({ ref: 'stable:absences', title: 'Nieobecności do decyzji', detail: `${absences}` });
  if (defects) out.push({ ref: 'stable:defects', title: 'Otwarte usterki', detail: `${defects}` });
  return out;
}

async function stock(organizationId: string): Promise<Insight[]> {
  const today = localDate();
  const [rows, moves, arriving] = await Promise.all([
    stockOverview(organizationId),
    db.stockMove.findMany({ where: { organizationId, createdAt: { gte: new Date(Date.now() - 180 * 86_400_000) } }, orderBy: { createdAt: 'asc' } }),
    db.stay.count({ where: { organizationId, status: 'PENDING' } }),
  ]);
  const horses = await db.stay.count({ where: { organizationId, status: 'ACTIVE' } });
  const out: Insight[] = [];
  if (arriving) out.push({ ref: 'stock:arrivals', title: 'Planowane przyjęcia koni', detail: `${arriving} zgłoszeń przy ${horses} koniach – zużycie może wzrosnąć.`, estimate: true });
  const used = (productId: string, days: number) =>
    moves.filter((m) => m.productId === productId && ['CONSUMPTION', 'ISSUE', 'LOSS'].includes(m.type) && m.createdAt > new Date(Date.now() - days * 86_400_000)).reduce((s, m) => s - m.qtyMilli, 0);
  for (const row of rows) {
    if (row.low || (row.depletion && row.daysLeft !== null && row.daysLeft <= 30)) {
      const orderBy = row.depletion ? addDays(row.depletion, -(row.leadDays + row.safetyDays)) : today;
      out.push({
        ref: `product:${row.id}`,
        title: row.depletion ? `${row.name}: wystarczy do ${row.depletion}` : `${row.name}: niski stan`,
        detail: `Stan ${row.stock} ${row.unit}; zamów do ${orderBy > today ? orderBy : today}${row.suggested ? `, ok. ${row.suggested} ${row.unit}` : ''}.`,
        estimate: true,
        action: { type: 'TASK', values: { title: `Zamówić: ${row.name}`, date: orderBy > today ? orderBy : today } },
      });
    }
    const week = used(row.id, 7) / 7;
    const month = used(row.id, 30) / 30;
    if (month > 0 && week > month * 1.4) out.push({ ref: `usage:${row.id}`, title: `${row.name}: zużycie powyżej średniej`, detail: `Ostatni tydzień ${num(week)} ${row.unit}/dzień wobec ${num(month)} w 30 dniach – sprawdź straty i wydania.`, estimate: true });
    const prices = moves.filter((m) => m.productId === row.id && m.type === 'RECEIPT' && m.unitGrosze).map((m) => m.unitGrosze!);
    const [before, last] = [prices.at(-2), prices.at(-1)];
    if (before && last && before !== last) out.push({ ref: `price:${row.id}`, title: `${row.name}: zmiana ceny`, detail: `${zl(before)} → ${zl(last)} za ${row.unit}.` });
  }
  return out;
}

/** Miesiąc do miesiąca; model nie liczy kwot i niczego nie zmienia. */
async function finance(userId: string, organizationId: string | null): Promise<Insight[]> {
  const month = localDate().slice(0, 7);
  const previous = addDays(`${month}-01`, -1).slice(0, 7);
  const rows = organizationId
    ? await db.expense.findMany({ where: { organizationId, date: { gte: `${previous}-01`, lte: `${month}-31` } } })
    : await db.personalExpense.findMany({ where: { memberIds: { has: userId }, date: { gte: `${previous}-01`, lte: `${month}-31` } } });
  const sum = (m: string, category?: string) => rows.filter((r) => r.date.startsWith(m) && (!category || r.category === category)).reduce((s, r) => s + r.amountGrosze, 0);
  const ref = organizationId ? 'expense' : 'personal';
  const out: Insight[] = [{ ref: `${ref}:total`, title: `Koszty ${month}: ${zl(sum(month))}`, detail: `Poprzedni miesiąc: ${zl(sum(previous))}; różnica ${zl(sum(month) - sum(previous))}.` }];
  for (const category of new Set(rows.map((r) => r.category))) {
    const diff = sum(month, category) - sum(previous, category);
    if (diff > 0) {
      const biggest = rows.filter((r) => r.date.startsWith(month) && r.category === category).sort((a, b) => b.amountGrosze - a.amountGrosze)[0]!;
      out.push({ ref: `${ref}:${biggest.id}`, title: `Wzrost: ${category} +${zl(diff)}`, detail: `Największa pozycja: ${biggest.description} (${zl(biggest.amountGrosze)}).` });
    }
  }
  const seen = new Map<string, string>();
  for (const r of rows) {
    const key = `${r.date}|${r.amountGrosze}`;
    if (seen.has(key)) out.push({ ref: `${ref}:${r.id}`, title: 'Możliwy duplikat kosztu', detail: `${r.date}, ${zl(r.amountGrosze)}: ${seen.get(key)} / ${r.description}` });
    seen.set(key, r.description);
  }
  if (organizationId) {
    const [open, paid] = await Promise.all([
      db.charge.aggregate({ where: { organizationId, status: 'OPEN', dueOn: { lt: localDate() } }, _sum: { amountGrosze: true } }),
      db.payment.aggregate({ where: { organizationId }, _sum: { amountGrosze: true } }),
    ]);
    out.push({ ref: 'charge:due', title: 'Należności po terminie (przed rozliczeniem wpłat)', detail: `Naliczone po terminie: ${zl(open._sum.amountGrosze ?? 0)}; wszystkie wpłaty: ${zl(paid._sum.amountGrosze ?? 0)}. Salda klientów są w Rozliczeniach.` });
  }
  return out;
}

async function training(userId: string, organizationId: string | null): Promise<Insight[]> {
  const from = addDays(localDate(), -7);
  const to = addDays(localDate(), 7);
  const sessions = await db.trainingSession.findMany({
    where: { date: { gte: from, lte: to }, sealed: false, ...(organizationId ? { organizationId } : { OR: [{ riderId: userId }, { trainerId: userId }, { createdById: userId }] }) },
    take: 500,
  });
  const horses = await db.horse.findMany({ where: { id: { in: sessions.map((s) => s.horseId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true } });
  const visible = new Set<string>();
  for (const h of horses) if ((await horseAccess(userId, h.id))?.read.has('TRAINING')) visible.add(h.id);
  const name = await userNames(sessions.map((s) => s.riderId));
  const past = sessions.filter((s) => s.date <= localDate());
  const out: Insight[] = [{ ref: 'training:week', title: 'Ostatnie 7 dni', detail: `Wykonane: ${past.filter((s) => s.status === 'DONE').length}, niewykonane z planu: ${past.filter((s) => s.status !== 'DONE').length}, zaplanowane na kolejne dni: ${sessions.length - past.length}.` }];
  for (const h of horses.filter((x) => visible.has(x.id))) {
    const own = past.filter((s) => s.horseId === h.id && s.status === 'DONE');
    if (own.length) out.push({ ref: `horse:${h.id}`, title: h.name, detail: `${own.length} treningów, ${own.reduce((s, x) => s + x.minutes, 0)} min.` });
  }
  const slots = new Map<string, number>();
  for (const s of sessions.filter((x) => x.date >= localDate() && x.status === 'PLANNED' && x.horseId && x.time)) slots.set(`${s.horseId}|${s.date}|${s.time}`, (slots.get(`${s.horseId}|${s.date}|${s.time}`) ?? 0) + 1);
  for (const [key, count] of slots) {
    const [horseId, date, time] = key.split('|');
    if (count > 1) out.push({ ref: `collision:${key}`, title: 'Kolizja planu', detail: `${horses.find((h) => h.id === horseId)?.name ?? ''}: ${count} treningi ${date} ${time}.` });
  }
  const behind = new Map<string, number>();
  for (const s of past.filter((x) => x.status === 'PLANNED' && x.date < localDate() && x.riderId)) behind.set(s.riderId!, (behind.get(s.riderId!) ?? 0) + 1);
  for (const [riderId, count] of behind) out.push({ ref: `rider:${riderId}`, title: `${name(riderId)}: niepotwierdzone zadania`, detail: `${count} z ostatnich 7 dni.` });
  return out;
}

export async function insights(userId: string, organizationId: string | null, area: Area): Promise<Insight[]> {
  if (organizationId) {
    const my = await requireOrg(userId, organizationId);
    const need = { STABLE: 'tasks.manage', STOCK: 'stock.manage', FINANCE: 'finance.manage', TRAINING: 'tasks.execute' }[area];
    if (my.role === 'CLIENT' || !my.permissions.includes(need)) throw forbidden();
  } else if (area === 'STABLE' || area === 'STOCK') {
    return [];
  }
  if (area === 'STABLE') return stable(organizationId!);
  if (area === 'STOCK') return stock(organizationId!);
  if (area === 'FINANCE') return finance(userId, organizationId);
  return training(userId, organizationId);
}
