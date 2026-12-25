import { pl } from './pl';

export type MessageKey = keyof typeof pl;
export const locale = 'pl-PL';

/** Na razie tylko polski; kolejny język to drugi słownik o tych samych kluczach. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let text: string = pl[key];
  for (const [name, value] of Object.entries(params ?? {})) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

export function isMessageKey(value: string): value is MessageKey {
  return Object.hasOwn(pl, value);
}
