/**
 * Shared constants and validators for the MGMP Informatika TP Bank and Grade Levels.
 */

export const TP_ELEMENTS = ['BK', 'TIK', 'SK', 'JKI', 'AD', 'AP', 'DSI', 'PLB'] as const;

export type TpElement = (typeof TP_ELEMENTS)[number];

export const TP_ELEMENT_LABELS: Record<TpElement, string> = {
  BK: 'Berpikir Komputasional',
  TIK: 'Teknologi Informasi dan Komunikasi',
  SK: 'Sistem Komputer',
  JKI: 'Jaringan Komputer dan Internet',
  AD: 'Analisis Data',
  AP: 'Algoritma dan Pemrograman',
  DSI: 'Dampak Sosial Informatika',
  PLB: 'Praktik Lintas Bidang',
};

export const GRADE_LEVELS = [7, 8, 9] as const;

export type GradeLevel = (typeof GRADE_LEVELS)[number];

export const GRADE_ROMAN: Record<number, string> = {
  7: 'VII',
  8: 'VIII',
  9: 'IX',
};

export function isValidTpElement(val: unknown): val is TpElement {
  return typeof val === 'string' && (TP_ELEMENTS as readonly string[]).includes(val);
}

export function isValidGradeLevel(val: unknown): val is GradeLevel {
  return typeof val === 'number' && Number.isInteger(val) && (GRADE_LEVELS as readonly number[]).includes(val);
}
