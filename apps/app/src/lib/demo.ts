import type { MessageKey } from '@eq/i18n';

/** Tryb demonstracyjny (`pnpm demo:local`). Włączany wyłącznie przy budowaniu. */
export const DEMO = process.env.EXPO_PUBLIC_DEMO === '1';

export type DemoAccount = { email: string; name: string; role: MessageKey; inStable: boolean };
const account = (login: string, name: string, role: MessageKey, inStable: boolean): DemoAccount => ({ email: `${login}@demo.test`, name, role, inStable });

/** Zmyślone konta zakładane przez `scripts/demo-seed.mjs` w osobnej bazie podglądu. */
export const demoAccounts = [
  account('anna', 'Anna Kowalska', 'demo.manager', true),
  account('julia', 'Julia Wiśniewska', 'demo.owner', false),
  account('marek', 'Marek Nowak', 'demo.staff', true),
  account('ola', 'Ola Zielińska', 'demo.trainer', true),
  account('kuba', 'Kuba Lis', 'demo.rider', true),
  account('ewa', 'Ewa Maj', 'demo.specialist', true),
];
export const demoPassword = 'demo-haslo-1';
