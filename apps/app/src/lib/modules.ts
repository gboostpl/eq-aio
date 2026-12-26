import type { Membership } from '@eq/contracts';
import type { MessageKey } from '@eq/i18n';
import type { Href } from 'expo-router';

export type NavEntry = { href: Href & string; label: MessageKey };

type Module = NavEntry & {
  /** Kiedy moduł jest w menu; `null` = kontekst osobisty. */
  visible: (membership: Membership | null) => boolean;
};

const can = (m: Membership | null, permission: string) =>
  Boolean(m?.permissions.includes(permission as never));
const personal = (m: Membership | null) => m === null;

// Rejestr modułów: kolejne etapy dopisują tu pozycje; pakiety (E12) dołożą warunek entitlement.
const registry: Module[] = [
  { href: '/', label: 'nav.home', visible: () => true },
  {
    href: '/tasks',
    label: 'nav.tasks',
    visible: (m) => can(m, 'tasks.execute') || can(m, 'tasks.manage'),
  },
  { href: '/horses', label: 'nav.horses', visible: (m) => !m || can(m, 'horses.view') },
  { href: '/calendar', label: 'nav.calendar', visible: () => true },
  { href: '/bookings', label: 'nav.bookings', visible: () => true },
  { href: '/resources', label: 'nav.resources', visible: (m) => can(m, 'bookings.manage') || m?.role === 'TRAINER' },
  { href: '/rides', label: 'nav.rides', visible: () => true },
  { href: '/training', label: 'nav.training', visible: () => true },
  { href: '/visits', label: 'nav.visits', visible: () => true },
  { href: '/sport', label: 'nav.sport', visible: (m) => m === null || m.role !== 'STAFF' },
  { href: '/ownership', label: 'nav.ownership', visible: personal },
  { href: '/school', label: 'nav.school', visible: (m) => m !== null },
  { href: '/stable', label: 'nav.stable', visible: (m) => can(m, 'horses.view') },
  { href: '/services', label: 'nav.services', visible: (m) => !m || can(m, 'stable.manage') },
  { href: '/stock', label: 'nav.stock', visible: (m) => can(m, 'stock.manage') || can(m, 'tasks.execute') },
  { href: '/staff', label: 'nav.staff', visible: (m) => m !== null && m.role !== 'CLIENT' },
  { href: '/pastures', label: 'nav.pastures', visible: (m) => m !== null && m.role !== 'CLIENT' },
  { href: '/infrastructure', label: 'nav.assets', visible: (m) => m !== null && m.role !== 'CLIENT' },
  { href: '/billing', label: 'nav.billing', visible: () => true },
  { href: '/budget', label: 'nav.budget', visible: personal },
  { href: '/assistant', label: 'nav.assistant', visible: () => true },
  { href: '/plans', label: 'nav.plans', visible: () => true },
  { href: '/messages', label: 'nav.messages', visible: () => true },
  { href: '/notifications', label: 'nav.notifications', visible: () => true },
  { href: '/moderation', label: 'nav.moderation', visible: (m) => can(m, 'messages.moderate') },
  { href: '/orgs', label: 'nav.orgs', visible: personal },
  { href: '/organization', label: 'nav.organization', visible: (m) => m !== null },
  { href: '/invitations', label: 'nav.invitations', visible: () => true },
  { href: '/profile', label: 'nav.profile', visible: () => true },
  { href: '/settings', label: 'nav.settings', visible: () => true },
];

export const navFor = (membership: Membership | null): NavEntry[] =>
  registry.filter((module) => module.visible(membership));
