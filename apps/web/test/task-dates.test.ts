import { describe, expect, it } from 'vitest';
import { inputDate, monthDays, offsetDay, offsetMonth, readDate } from '../src/taskDates.ts';

describe('task due dates', () => {
  it('distinguishes the language formats and accepts an ISO date in either language', () => {
    for (const lang of ['en', 'pl'] as const) {
      const iso = '2028-02-29';
      expect(readDate(inputDate(iso, lang), lang)).toBe(iso);
      expect(readDate(iso, lang)).toBe(iso);
      expect(readDate('', lang)).toBeNull();
      for (const value of ['2026-02-29', '2026-02-3', '0000-01-01', '2026-13-05']) {
        expect(readDate(value, lang)).toBeUndefined();
      }
    }
    expect(readDate('12.03.2026', 'pl')).toBe('2026-03-12');
    expect(readDate('12/03/2026', 'en')).toBe('2026-12-03');
    expect(readDate('31.04.2026', 'pl')).toBeUndefined();
    expect(readDate('02/30/2026', 'en')).toBeUndefined();
  });

  it('navigates across daylight saving, leap days and year boundaries', () => {
    expect(offsetDay('2026-03-07', 7)).toBe('2026-03-14');
    expect(offsetDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(offsetMonth('2028-01-31', 1)).toBe('2028-02-29');
    expect(offsetMonth('2028-02-29', -12)).toBe('2027-02-28');
    expect(offsetMonth('0001-01-01', -1)).toBeNull();
    expect(offsetDay('9999-12-31', 1)).toBeNull();
  });

  it('fills whole weeks from Monday to Sunday, including a sixth row when needed', () => {
    const days = monthDays('2026-03-07');
    expect(days).toHaveLength(42);
    expect(days[0]).toBe('2026-02-23');
    expect(days.at(-1)).toBe('2026-04-05');
    expect(new Set(days).size).toBe(42);
  });
});
