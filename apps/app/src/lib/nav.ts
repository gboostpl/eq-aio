import type { Membership } from '@eq/contracts';
import type { MessageKey } from '@eq/i18n';
import type { Href } from 'expo-router';
import type { IconName } from '../components/ui';

export type Role = 'manager' | 'staff' | 'trainer' | 'rider' | 'specialist' | 'owner';
export type NavItem = { href: Href & string; label: MessageKey };
export type Area = { key: string; label: MessageKey; icon: IconName; items: NavItem[] };

export function roleOf(membership: Membership | null, intent: string | null | undefined): Role {
  if (membership) {
    return membership.role === 'STAFF' ? 'staff' : membership.role === 'TRAINER' ? 'trainer' : membership.role === 'SPECIALIST' ? 'specialist' : membership.role === 'CLIENT' ? 'rider' : 'manager';
  }
  return intent === 'RIDE' ? 'rider' : intent === 'TRAINER' ? 'trainer' : intent === 'SPECIALIST' ? 'specialist' : 'owner';
}

type Rule = (m: Membership | null) => boolean;
const can = (permission: string): Rule => (m) => Boolean(m?.permissions.includes(permission as never));
const any = (...rules: Rule[]): Rule => (m) => rules.some((r) => r(m));
const personal: Rule = (m) => m === null;
const inOrg: Rule = (m) => m !== null;
const team: Rule = (m) => m !== null && m.role !== 'CLIENT';

/** Widoczność ekranu zależy od kontekstu i uprawnień (serwer i tak je sprawdza). */
const rules: Record<string, Rule> = {
  '/tasks': any(can('tasks.execute'), can('tasks.manage')),
  '/emergency': can('tasks.execute'),
  '/horses': any(personal, can('horses.view')),
  '/resources': (m) => can('bookings.manage')(m) || m?.role === 'TRAINER',
  '/sport': (m) => m === null || m.role !== 'STAFF',
  '/ownership': personal,
  '/school': inOrg,
  '/stable': can('horses.view'),
  '/services': any(personal, can('stable.manage')),
  '/stock': any(can('stock.manage'), can('tasks.execute')),
  '/staff': team,
  '/pastures': team,
  '/infrastructure': team,
  '/budget': personal,
  '/moderation': can('messages.moderate'),
  '/orgs': personal,
  '/organization': inOrg,
};
const visible = (item: NavItem, m: Membership | null) => {
  const [path, query] = item.href.split('?');
  // Zakładki zarządzania finansami wymagają uprawnienia; własne rozliczenia widzi każdy.
  if (path === '/billing' && query && query !== 'tab=mine') return can('finance.manage')(m);
  if (item.href === '/billing') return !can('finance.manage')(m);
  return rules[path!]?.(m) ?? true;
};

const n = (href: string, label: MessageKey): NavItem => ({ href: href as NavItem['href'], label });
const area = (key: string, label: MessageKey, icon: IconName, ...items: NavItem[]): Area => ({ key, label, icon, items });

const home = (label: MessageKey) => area('home', label, 'grid-outline', n('/', label));
const messages = area('messages', 'nav.messages', 'chatbubble-outline', n('/messages', 'nav.messages'), n('/notifications', 'nav.notifications'));
const calendar = area('calendar', 'nav.calendar', 'calendar-clear-outline', n('/calendar', 'area.allEvents'), n('/bookings', 'nav.bookings'), n('/training', 'nav.training'), n('/visits', 'area.visits'), n('/rides', 'nav.rides'), n('/resources', 'nav.resources'));
const tasks = area('tasks', 'nav.tasks', 'checkbox-outline', n('/tasks', 'nav.tasks'), n('/emergency', 'emergency.title'));
const stableHorses = area('horses', 'nav.horses', 'paw-outline', n('/horses', 'area.horseList'), n('/emergency', 'emergency.title'), n('/visits', 'area.health'));
const finance = area('finance', 'area.finance', 'card-outline', n('/billing?tab=clients', 'area.receivables'), n('/billing?tab=expenses', 'area.expenses'), n('/billing?tab=report', 'area.revenue'), n('/billing?tab=prices', 'area.prices'), n('/billing?tab=packages', 'area.boardingPackages'), n('/billing?tab=mine', 'area.myPayments'), n('/billing', 'area.myPayments'));

const layouts: Record<Role, Area[]> = {
  manager: [
    home('area.overview'),
    stableHorses,
    area('organization', 'area.organization', 'business-outline', n('/tasks', 'nav.tasks'), n('/staff', 'nav.staff'), n('/stock', 'nav.stock'), n('/stable', 'area.boxes'), n('/pastures', 'nav.pastures'), n('/infrastructure', 'nav.assets'), n('/organization', 'area.settingsOrg'), n('/moderation', 'nav.moderation')),
    calendar,
    area('clients', 'area.clients', 'people-outline', n('/school', 'area.school'), n('/services', 'nav.services'), n('/sport', 'nav.sport'), n('/invitations', 'nav.invitations')),
    finance,
    messages,
  ],
  staff: [
    home('area.today'),
    tasks,
    area('horses', 'nav.horses', 'paw-outline', n('/horses', 'area.horseList'), n('/visits', 'area.health')),
    area('work', 'area.schedule', 'time-outline', n('/staff', 'area.schedule'), n('/calendar', 'nav.calendar'), n('/bookings', 'nav.bookings')),
    area('resources', 'area.stableWork', 'cube-outline', n('/stock', 'nav.stock'), n('/stable', 'area.boxes'), n('/pastures', 'nav.pastures'), n('/infrastructure', 'nav.assets'), n('/school', 'area.school'), n('/rides', 'nav.rides')),
    messages,
  ],
  trainer: [
    home('area.today'),
    area('training', 'nav.training', 'barbell-outline', n('/training', 'nav.training'), n('/school', 'area.lessons'), n('/sport', 'nav.sport'), n('/rides', 'nav.rides')),
    area('calendar', 'nav.calendar', 'calendar-clear-outline', n('/calendar', 'area.allEvents'), n('/bookings', 'nav.bookings'), n('/resources', 'nav.resources'), n('/visits', 'area.visits')),
    area('horses', 'nav.horses', 'paw-outline', n('/horses', 'area.horseList')),
    area('finance', 'area.finance', 'card-outline', n('/billing', 'nav.billing'), n('/budget', 'nav.budget'), n('/services', 'nav.services')),
    messages,
  ],
  rider: [
    home('area.today'),
    area('calendar', 'nav.calendar', 'calendar-clear-outline', n('/calendar', 'area.allEvents'), n('/bookings', 'nav.bookings')),
    area('lessons', 'area.lessons', 'school-outline', n('/school', 'area.lessons'), n('/training', 'nav.training'), n('/rides', 'nav.rides'), n('/sport', 'nav.sport'), n('/visits', 'area.visits')),
    area('horses', 'area.myHorses', 'paw-outline', n('/horses', 'area.horseList'), n('/ownership', 'nav.ownership'), n('/services', 'nav.services')),
    area('finance', 'area.payments', 'card-outline', n('/billing', 'nav.billing'), n('/budget', 'nav.budget')),
    messages,
  ],
  specialist: [
    home('area.today'),
    area('visits', 'area.visits', 'medkit-outline', n('/visits', 'area.visits')),
    area('calendar', 'nav.calendar', 'calendar-clear-outline', n('/calendar', 'area.allEvents'), n('/bookings', 'nav.bookings'), n('/training', 'nav.training')),
    area('horses', 'nav.horses', 'paw-outline', n('/horses', 'area.horseList')),
    area('finance', 'area.finance', 'card-outline', n('/billing', 'nav.billing'), n('/budget', 'nav.budget'), n('/services', 'nav.services')),
    messages,
  ],
  owner: [
    home('area.today'),
    area('horses', 'area.myHorses', 'paw-outline', n('/horses', 'area.horseList'), n('/visits', 'area.health'), n('/services', 'nav.services'), n('/ownership', 'nav.ownership')),
    area('calendar', 'nav.calendar', 'calendar-clear-outline', n('/calendar', 'area.allEvents'), n('/bookings', 'nav.bookings')),
    area('training', 'nav.training', 'barbell-outline', n('/training', 'nav.training'), n('/rides', 'nav.rides'), n('/sport', 'nav.sport')),
    area('finance', 'area.spending', 'wallet-outline', n('/budget', 'nav.budget'), n('/billing', 'area.stableBills')),
    messages,
  ],
};

/** Ustawienia, profil, pomoc i rzadsze ekrany konta. */
const account: NavItem[] = [
  n('/settings', 'nav.settings'),
  n('/profile', 'nav.profile'),
  n('/orgs', 'nav.orgs'),
  n('/invitations', 'nav.invitations'),
  n('/assistant', 'nav.assistant'),
  n('/plans', 'nav.plans'),
  n('/legal/support', 'area.help'),
];

/** Żaden ekran dostępny w danym kontekście nie może zniknąć – reszta trafia do „Pozostałe”. */
const everything = [
  ...Object.values(layouts).flatMap((areas) => areas.flatMap((a) => a.items)),
  ...account,
];

export function navigation(role: Role, membership: Membership | null) {
  const areas = layouts[role]
    .map((a) => ({ ...a, items: a.items.filter((i) => visible(i, membership)) }))
    .filter((a) => a.items.length);
  const secondary = account.filter((i) => visible(i, membership));
  const used = new Set([...areas.flatMap((a) => a.items), ...secondary].map((i) => i.href.split('?')[0]));
  const rest: NavItem[] = [];
  for (const item of everything) {
    const path = item.href.split('?')[0]!;
    if (!used.has(path) && !item.href.includes('?') && visible(item, membership)) {
      used.add(path);
      rest.push(item);
    }
  }
  return { areas, secondary, rest };
}

export function isActive(href: string, path: string, tab?: string) {
  const [base, query] = href.split('?');
  if (base === '/') return path === '/';
  if (path !== base && !path.startsWith(`${base}/`)) return false;
  return query ? (tab ?? 'clients') === query.slice(4) : true;
}
