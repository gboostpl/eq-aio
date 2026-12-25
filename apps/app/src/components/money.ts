import { locale } from '@eq/i18n';

export const money = (grosze: number | null) =>
  grosze === null ? null : new Intl.NumberFormat(locale, { style: 'currency', currency: 'PLN' }).format(grosze / 100);

export const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

export const shiftDate = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
