import { db } from '../db';
import { entitlements, requireLimit, requireOrgModule, requireUserModule, usage } from './entitlements';
import { HttpError } from './http';
import { settings } from './settings';

// Bramka tylko dla TWORZENIA nowych rzeczy. Odczyt, eksport, wykonanie zadań, zdrowie, usterki,
// plany bezpieczeństwa i rozliczanie istniejących należności zawsze działają.

const org = (path: string, module: string) => [new RegExp(`^/v1/orgs/:id/(${path})$`), module] as const;
const orgRules = [
  org('boxes|waitlist|stay-invitations|packages', 'M01'),
  org('tasks', 'M02'),
  org('products|moves|counts|reservations|purchases', 'M03'),
  org('resources|bookings|booking-waitlist', 'M04'),
  org('lessons|riders|passes', 'M05'),
  org('shifts|shift-templates|worklogs', 'M06'),
  org('billing/run|billing/remind|charges|price-rules|subscriptions|expenses', 'M07'),
  org('lesson-types|pass-types|school-horses|rider-groups', 'M05'),
  org('warehouses|suppliers', 'M03'),
  org('turnout|paddocks|groups|assets', 'M08'),
];

const userRules: [RegExp, string[]][] = [
  [/^\/v1\/budget\/(expenses|settlements)$/, ['M11']],
  [/^\/v1\/(training|pairs|goals)$/, ['M12']],
  [/^\/v1\/pro\/profile$/, ['M13', 'M14']],
  [/^\/v1\/(competitions|trips|checklist-templates)$/, ['M15']],
  [/^\/v1\/horses\/:id\/(pedigree|breeding)$/, ['M16']],
  [/^\/v1\/(sales|leases)$/, ['M17']],
  [/^\/v1\/(rides|favourite-routes)$/, ['M18']],
];

type Input = { method: string; url: string; userId: string; params: Record<string, string> };

/** Miejsce na pliki: pracownik korzysta z limitu ośrodka, pozostali z własnego. */
async function requireStorage(userId: string) {
  if (!(await settings()).enforcement) return;
  const staff = await db.membership.findMany({ where: { userId, status: 'ACTIVE', role: { not: 'CLIENT' } }, select: { organizationId: true } });
  const scopes = staff.length ? staff.map((s) => ({ organizationId: s.organizationId })) : [{ userId }];
  for (const scope of scopes) {
    const limit = (await entitlements(scope)).limits.storageMb;
    if (limit === undefined || (await usage(scope, 'storageMb')) < limit) return;
  }
  throw new HttpError(402, 'LIMIT_REACHED');
}

export async function gate({ method, url, userId, params }: Input) {
  if (method !== 'POST' && method !== 'PUT') return;
  if (method === 'PUT' && url !== '/v1/pro/profile' && url !== '/v1/horses/:id/pedigree') return;
  if (method === 'POST' && /\/(documents|attachments|media)$/.test(url)) return requireStorage(userId);
  if (url === '/v1/horses') return requireLimit({ userId }, 'horses');
  if (url === '/v1/orgs') return requireLimit({ userId }, 'organizations');
  if (url === '/v1/orgs/:id/locations') return requireLimit({ organizationId: params.id! }, 'locations');
  for (const [pattern, module] of orgRules) {
    if (!pattern.test(url)) continue;
    await requireOrgModule(userId, params.id!, module);
    if (url === '/v1/orgs/:id/stay-invitations') await requireLimit({ organizationId: params.id! }, 'horses');
    if (url === '/v1/orgs/:id/riders') await requireLimit({ organizationId: params.id! }, 'students');
    return;
  }
  for (const [pattern, modules] of userRules) if (pattern.test(url)) return requireUserModule(userId, ...modules);
}
