import { locale } from '@eq/i18n';

export const money = (grosze: number | null) =>
  grosze === null ? null : new Intl.NumberFormat(locale, { style: 'currency', currency: 'PLN' }).format(grosze / 100);

/** Godziny są zawsze czasem obiektu (jak na serwerze), niezależnie od strefy urządzenia. */
export const timeZone = 'Europe/Warsaw';

/** "RRRR-MM-DD GG:MM" czasu obiektu. */
export const localStamp = (iso: string | number | Date = Date.now()) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

export const localDay = (iso: string) => localStamp(iso).slice(0, 10);
export const time = (iso: string) => localStamp(iso).slice(11, 16);
export const today = () => localStamp().slice(0, 10);

export const shiftDate = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(locale, { timeZone, dateStyle: 'short', timeStyle: 'short' });
export const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'long' });

/** „2017-04-12” → „12.04.2017”; inne teksty bez zmian. */
export const plDate = (value: string) => value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1');
