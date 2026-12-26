import type { Lang } from './i18n/index.ts';

// These strings are calendar days. UTC arithmetic keeps midnight and DST out of navigation.
export function inputDate(iso: string | null, lang: Lang): string {
  if (!iso) return '';
  const [year, month, day] = iso.split('-');
  return lang === 'pl' ? `${day}.${month}.${year}` : `${month}/${day}/${year}`;
}

/** Empty means clear. An incomplete or impossible date must never clear a task's due date. */
export function readDate(text: string, lang: Lang): string | null | undefined {
  const value = text.trim();
  if (!value) return null;
  const local =
    lang === 'pl' ? /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/ : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
  const parts = value.match(local);
  let iso = value;
  if (parts) {
    const month = parts[lang === 'pl' ? 2 : 1]!.padStart(2, '0');
    const day = parts[lang === 'pl' ? 1 : 2]!.padStart(2, '0');
    iso = `${parts[3]}-${month}-${day}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000')) return undefined;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : undefined;
}

function dayKey(date: Date) {
  const year = date.getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  return date.toISOString().slice(0, 10);
}

export function offsetDay(day: string, delta: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + delta);
  return dayKey(date);
}

export function offsetMonth(day: string, delta: number) {
  const date = new Date(day);
  const number = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + delta + 1, 0);
  date.setUTCDate(Math.min(number, date.getUTCDate()));
  return dayKey(date);
}

export function weekday(day: string) {
  return (new Date(day).getUTCDay() + 6) % 7;
}

export function monthDays(day: string) {
  const first = day.slice(0, 8) + '01';
  const start = weekday(first);
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const count = 7 * Math.ceil((start + last.getUTCDate()) / 7);
  return Array.from({ length: count }, (_, i) => offsetDay(first, i - start));
}
