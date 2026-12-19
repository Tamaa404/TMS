import { describe, expect, it } from 'vitest';
import { getWitaDayOfWeek, getWitaToday, isValidIsoDate, isValidTimeHHMM } from './date';

describe('WITA date utilities', () => {
  describe('getWitaToday', () => {
    it('formats UTC timestamps using Asia/Makassar (UTC+8)', () => {
      // 15:59:59Z is 23:59:59 WITA on the same day
      expect(getWitaToday(new Date('2026-03-01T15:59:59Z'))).toBe('2026-03-01');
      // 16:00:00Z is 00:00:00 WITA on the next day
      expect(getWitaToday(new Date('2026-03-01T16:00:00Z'))).toBe('2026-03-02');
      // Early morning Bali time (07:30 WITA = 23:30Z previous day)
      expect(getWitaToday(new Date('2026-06-14T23:30:00Z'))).toBe('2026-06-15');
    });

    it('handles year rollover cleanly', () => {
      expect(getWitaToday(new Date('2025-12-31T15:59:59Z'))).toBe('2025-12-31');
      expect(getWitaToday(new Date('2025-12-31T17:00:00Z'))).toBe('2026-01-01');
    });
  });

  describe('getWitaDayOfWeek', () => {
    it('returns 1..7 (Monday=1 .. Sunday=7) in WITA', () => {
      // 2026-03-02 is Monday, 2026-03-08 is Sunday
      expect(getWitaDayOfWeek(new Date('2026-03-02T04:00:00Z'))).toBe(1); // Mon
      expect(getWitaDayOfWeek(new Date('2026-03-03T04:00:00Z'))).toBe(2); // Tue
      expect(getWitaDayOfWeek(new Date('2026-03-04T04:00:00Z'))).toBe(3); // Wed
      expect(getWitaDayOfWeek(new Date('2026-03-05T04:00:00Z'))).toBe(4); // Thu
      expect(getWitaDayOfWeek(new Date('2026-03-06T04:00:00Z'))).toBe(5); // Fri
      expect(getWitaDayOfWeek(new Date('2026-03-07T04:00:00Z'))).toBe(6); // Sat
      expect(getWitaDayOfWeek(new Date('2026-03-08T04:00:00Z'))).toBe(7); // Sun
    });

    it('rolls over weekday correctly across UTC-to-WITA midnight', () => {
      // Sunday 2026-03-01 16:30Z -> Monday 2026-03-02 00:30 WITA
      expect(getWitaDayOfWeek(new Date('2026-03-01T16:30:00Z'))).toBe(1);
      // Saturday 2026-02-28 16:30Z -> Sunday 2026-03-01 00:30 WITA
      expect(getWitaDayOfWeek(new Date('2026-02-28T16:30:00Z'))).toBe(7);
    });
  });

  describe('isValidIsoDate', () => {
    it('accepts real YYYY-MM-DD calendar dates including valid leap days', () => {
      expect(isValidIsoDate('2026-12-19')).toBe(true);
      expect(isValidIsoDate('2024-02-29')).toBe(true);
      expect(isValidIsoDate('2000-02-29')).toBe(true);
      expect(isValidIsoDate('2026-01-31')).toBe(true);
      expect(isValidIsoDate('2026-04-30')).toBe(true);
    });

    it('rejects non-leap Feb 29, overflow days, invalid months, and malformed inputs', () => {
      expect(isValidIsoDate('2023-02-29')).toBe(false);
      expect(isValidIsoDate('1900-02-29')).toBe(false);
      expect(isValidIsoDate('2026-04-31')).toBe(false);
      expect(isValidIsoDate('2026-00-10')).toBe(false);
      expect(isValidIsoDate('2026-13-01')).toBe(false);
      expect(isValidIsoDate('2026-01-00')).toBe(false);
      expect(isValidIsoDate('2026-1-5')).toBe(false);
      expect(isValidIsoDate('19-12-2026')).toBe(false);
      expect(isValidIsoDate('')).toBe(false);
      expect(isValidIsoDate(null)).toBe(false);
      expect(isValidIsoDate(undefined)).toBe(false);
      expect(isValidIsoDate('bad')).toBe(false);
    });
  });

  describe('isValidTimeHHMM', () => {
    it('accepts valid 24-hour HH:MM strings', () => {
      expect(isValidTimeHHMM('00:00')).toBe(true);
      expect(isValidTimeHHMM('07:30')).toBe(true);
      expect(isValidTimeHHMM('13:45')).toBe(true);
      expect(isValidTimeHHMM('23:59')).toBe(true);
    });

    it('rejects invalid time strings', () => {
      expect(isValidTimeHHMM('7:30')).toBe(false);
      expect(isValidTimeHHMM('24:00')).toBe(false);
      expect(isValidTimeHHMM('12:60')).toBe(false);
      expect(isValidTimeHHMM('08:30:00')).toBe(false);
      expect(isValidTimeHHMM('')).toBe(false);
      expect(isValidTimeHHMM(null)).toBe(false);
    });
  });
});
