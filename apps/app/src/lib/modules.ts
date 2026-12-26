import type { Membership } from '@eq/contracts';
import type { MessageKey } from '@eq/i18n';
import type { Href } from 'expo-router';
import type { IconName } from '../components/ui';

export type NavGroup = 'daily' | 'stable' | 'mine' | 'more';
export type NavEntry = { href: Href & string; label: MessageKey; icon: IconName; group: NavGroup };

type Module = NavEntry & {
  /** Kiedy moduł jest w menu; `null` = kontekst osobisty. */
  visible: (membership: Membership | null) => boolean;
};

const can = (m: Membership | null, permission: string) =>
  Boolean(m?.permissions.includes(permission as never));
const personal = (m: Membership | null) => m === null;

// Rejestr modułów: kolejne etapy dopisują tu pozycje; pakiety (E12) dołożą warunek entitlement.
const registry: Module[] = [
  { href: '/', icon: 'home-outline', group: 'daily', label: 'nav.home', visible: () => true },
  {
    href: '/tasks', icon: 'checkbox-outline', group: 'daily',
    label: 'nav.tasks',
    visible: (m) => can(m, 'tasks.execute') || can(m, 'tasks.manage'),
  },
  { href: '/horses', icon: 'paw-outline', group: 'daily', label: 'nav.horses', visible: (m) => !m || can(m, 'horses.view') },
  { href: '/calendar', icon: 'calendar-outline', group: 'daily', label: 'nav.calendar', visible: () => true },
  { href: '/bookings', icon: 'time-outline', group: 'daily', label: 'nav.bookings', visible: () => true },
  { href: '/resources', icon: 'business-outline', group: 'stable', label: 'nav.resources', visible: (m) => can(m, 'bookings.manage') || m?.role === 'TRAINER' },
  { href: '/rides', icon: 'navigate-outline', group: 'mine', label: 'nav.rides', visible: () => true },
  { href: '/training', icon: 'barbell-outline', group: 'mine', label: 'nav.training', visible: () => true },
  { href: '/visits', icon: 'medkit-outline', group: 'mine', label: 'nav.visits', visible: () => true },
  { href: '/sport', icon: 'trophy-outline', group: 'mine', label: 'nav.sport', visible: (m) => m === null || m.role !== 'STAFF' },
  { href: '/ownership', icon: 'swap-horizontal-outline', group: 'mine', label: 'nav.ownership', visible: personal },
  { href: '/school', icon: 'school-outline', group: 'stable', label: 'nav.school', visible: (m) => m !== null },
  { href: '/stable', icon: 'grid-outline', group: 'stable', label: 'nav.stable', visible: (m) => can(m, 'horses.view') },
  { href: '/services', icon: 'construct-outline', group: 'stable', label: 'nav.services', visible: (m) => !m || can(m, 'stable.manage') },
  { href: '/stock', icon: 'cube-outline', group: 'stable', label: 'nav.stock', visible: (m) => can(m, 'stock.manage') || can(m, 'tasks.execute') },
  { href: '/staff', icon: 'people-outline', group: 'stable', label: 'nav.staff', visible: (m) => m !== null && m.role !== 'CLIENT' },
  { href: '/pastures', icon: 'leaf-outline', group: 'stable', label: 'nav.pastures', visible: (m) => m !== null && m.role !== 'CLIENT' },
  { href: '/infrastructure', icon: 'hammer-outline', group: 'stable', label: 'nav.assets', visible: (m) => m !== null && m.role !== 'CLIENT' },
  { href: '/emergency', icon: 'medical-outline', group: 'stable', label: 'emergency.title', visible: (m) => can(m, 'tasks.execute') },
  { href: '/billing', icon: 'receipt-outline', group: 'stable', label: 'nav.billing', visible: () => true },
  { href: '/budget', icon: 'wallet-outline', group: 'mine', label: 'nav.budget', visible: personal },
  { href: '/assistant', icon: 'sparkles-outline', group: 'daily', label: 'nav.assistant', visible: () => true },
  { href: '/plans', icon: 'layers-outline', group: 'more', label: 'nav.plans', visible: () => true },
  { href: '/messages', icon: 'chatbubbles-outline', group: 'daily', label: 'nav.messages', visible: () => true },
  { href: '/notifications', icon: 'notifications-outline', group: 'daily', label: 'nav.notifications', visible: () => true },
  { href: '/moderation', icon: 'shield-outline', group: 'stable', label: 'nav.moderation', visible: (m) => can(m, 'messages.moderate') },
  { href: '/orgs', icon: 'business-outline', group: 'more', label: 'nav.orgs', visible: personal },
  { href: '/organization', icon: 'home-outline', group: 'stable', label: 'nav.organization', visible: (m) => m !== null },
  { href: '/invitations', icon: 'mail-outline', group: 'more', label: 'nav.invitations', visible: () => true },
  { href: '/profile', icon: 'person-outline', group: 'more', label: 'nav.profile', visible: () => true },
  { href: '/settings', icon: 'settings-outline', group: 'more', label: 'nav.settings', visible: () => true },
];

export const navGroups: NavGroup[] = ['daily', 'stable', 'mine', 'more'];
export const navFor = (membership: Membership | null): NavEntry[] =>
  registry.filter((module) => module.visible(membership));
