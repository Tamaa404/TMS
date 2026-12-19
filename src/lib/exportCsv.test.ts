import { describe, test, expect } from 'vitest';
import { escapeCsvCell } from './exportCsv';

describe('escapeCsvCell', () => {
  test('handles null and undefined', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  test('escapes numbers and plain strings without quotes', () => {
    expect(escapeCsvCell(42)).toBe('42');
    expect(escapeCsvCell('Budi')).toBe('Budi');
  });

  test('encloses in quotes when comma or newline is present', () => {
    expect(escapeCsvCell('Hello, World')).toBe('"Hello, World"');
    expect(escapeCsvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
  });

  test('doubles internal quotes per RFC 4180', () => {
    expect(escapeCsvCell('Say "Hello"')).toBe('"Say ""Hello"""');
  });

  test('mitigates CSV formula injection by prepending single quote', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCsvCell('+SUM(A1:B1)')).toBe("'+SUM(A1:B1)");
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('-2')).toBe("'-2");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('@foo')).toBe("'@foo");
    expect(escapeCsvCell('\tfoo')).toBe("'\tfoo");
    expect(escapeCsvCell('\rfoo')).toBe('"\'\rfoo"');
  });

  test('keeps valid numeric scores including negative numbers untouched', () => {
    expect(escapeCsvCell(0)).toBe('0');
    expect(escapeCsvCell(85.5)).toBe('85.5');
    expect(escapeCsvCell(-10)).toBe('-10');
    expect(escapeCsvCell(-2.5)).toBe('-2.5');
  });
});
