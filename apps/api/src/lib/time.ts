export const DEFAULT_TZ = 'Europe/Warsaw';

function offsetMs(utc: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(utc)
      .map((p) => [p.type, p.value]),
  );
  return (
    Date.UTC(
      +parts.year!,
      +parts.month! - 1,
      +parts.day!,
      +parts.hour!,
      +parts.minute!,
      +parts.second!,
    ) - Math.floor(utc / 1000) * 1000
  );
}

/** "RRRR-MM-DD GG:MM" w strefie obiektu → chwila w UTC (z uwzględnieniem czasu letniego). */
export function toUtc(local: string, timeZone = DEFAULT_TZ): Date {
  const [date, time = '00:00'] = local.split(' ');
  const guess = Date.parse(`${date}T${time}:00Z`);
  const first = guess - offsetMs(guess, timeZone);
  return new Date(guess - offsetMs(first, timeZone));
}

export function toLocal(date: Date, timeZone = DEFAULT_TZ) {
  return new Date(date.getTime() + offsetMs(date.getTime(), timeZone))
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ');
}

export const localDate = (date = new Date(), timeZone = DEFAULT_TZ) =>
  toLocal(date, timeZone).slice(0, 10);

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** 1 = poniedziałek … 7 = niedziela. */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
