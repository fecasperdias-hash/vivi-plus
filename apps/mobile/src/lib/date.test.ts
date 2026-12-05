import { describe, expect, it } from 'vitest';
import { ageFromBirth, formatDuration, isValidDate, timeAgo } from './date';

describe('date', () => {
  it('valida datas reais do calendário', () => {
    expect(isValidDate('2000-02-29')).toBe(true);
    expect(isValidDate('2001-02-29')).toBe(false);
    expect(isValidDate('2000-13-01')).toBe(false);
    expect(isValidDate('1800-01-01')).toBe(false);
    expect(isValidDate('01/01/2000')).toBe(false);
  });

  it('calcula idade respeitando o aniversário', () => {
    const ref = new Date('2026-06-15T12:00:00Z');
    expect(ageFromBirth('2008-06-15', ref)).toBe(18);
    expect(ageFromBirth('2008-06-16', ref)).toBe(17);
  });

  it('formata duração e tempo relativo', () => {
    expect(formatDuration(75)).toBe('01:15');
    expect(timeAgo(1000, 1000 + 30_000)).toBe('agora');
    expect(timeAgo(0, 5 * 60_000)).toBe('5 min');
    expect(timeAgo(0, 3 * 3600_000)).toBe('3 h');
  });
});
