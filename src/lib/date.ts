/**
 * WITA (Asia/Makassar, UTC+8) date and time utilities.
 *
 * Always prefer these helpers over raw UTC `new Date().toISOString().slice(0, 10)`
 * so early-morning Bali classes default to the correct local calendar date and day.
 */

export const WITA_TIMEZONE = 'Asia/Makassar';

export const SCHEDULE_DAYS = [1, 2, 3, 4, 5, 6] as const;

export const DAY_NAMES_ID: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu',
};

const witaDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: WITA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Returns the current calendar date in Asia/Makassar (WITA, UTC+8) as `YYYY-MM-DD`.
 */
export function getWitaToday(now: Date = new Date()): string {
  const parts = witaDateFormatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

/**
 * Returns the ISO day of week in Asia/Makassar (WITA, UTC+8):
 * Monday = 1, ..., Saturday = 6, Sunday = 7.
 */
export function getWitaDayOfWeek(now: Date = new Date()): number {
  const [y, m, d] = getWitaToday(now).split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/**
 * Validates that a value is a real calendar date string in `YYYY-MM-DD` format.
 */
export function isValidIsoDate(str: unknown): str is string {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return false;
  }
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Validates that a value is a 24-hour time string in `HH:MM` format.
 */
export function isValidTimeHHMM(str: unknown): str is string {
  return typeof str === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(str);
}
