import { describe, expect, it } from 'vitest';
import { addWorkingHours, isWorkingTime } from './index.js';

const HOURS = { start: '09:00', end: '21:00', timezone: 'Europe/Minsk' };
const MAX_HOURS = 24 * 365;

describe('рабочее время в Минске', () => {
  it('принимает верхнюю границу и отклоняет превышение', () => {
    const from = new Date('2026-01-01T09:00:00+03:00');
    expect(addWorkingHours(from, MAX_HOURS, HOURS)).toEqual(
      new Date('2027-12-31T21:00:00+03:00'),
    );
    expect(() => addWorkingHours(from, MAX_HOURS + 0.5, HOURS)).toThrow(
      RangeError,
    );
  });

  it.each([
    ['08:59', false],
    ['09:00', true],
    ['20:59', true],
    ['21:00', false],
  ] as const)('для %s возвращает %s', (time, expected) => {
    const at = new Date(`2026-12-10T${time}:00+03:00`);
    expect(isWorkingTime(at, HOURS)).toBe(expected);
  });

  it('переносит оставшиеся полтора часа на следующее утро', () => {
    const from = new Date('2026-12-10T20:30:00+03:00');
    expect(addWorkingHours(from, 2, HOURS)).toEqual(
      new Date('2026-12-11T10:30:00+03:00'),
    );
  });
});
