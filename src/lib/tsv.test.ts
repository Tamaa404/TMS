import { describe, test, expect } from 'vitest';
import * as fc from 'fast-check';
import { parseTSV, parseBirthDate, serializeEnrollmentsToTSV, type EnrollmentRow } from './tsv';

describe('TSV Parser and Serializer', () => {
  // Feature: teacher-management-system, Property 10: TSV Serialization Round-Trip
  // Validates: Requirements 5.7
  test('Property 10: TSV Serialization Round-Trip', () => {
    // Generate valid enrollment rows without tab or newline in strings, non-empty, unique NIS
    const validRowArb = fc.record({
      attendance_number: fc.integer({ min: 1, max: 99 }),
      nis: fc.stringMatching(/^[A-Za-z0-9]{1,20}$/),
      name: fc.stringMatching(/^[A-Za-z0-9 ]{1,100}$/).map(s => s.trim() || 'A'),
    });

    fc.assert(
      fc.property(
        fc.uniqueArray(validRowArb, {
          selector: (r) => r.nis,
          minLength: 1,
          maxLength: 30,
        }),
        (list: EnrollmentRow[]) => {
          const tsv = serializeEnrollmentsToTSV(list);
          const { valid, errors } = parseTSV(tsv);
          expect(errors).toEqual([]);
          expect(valid).toHaveLength(list.length);
          for (let i = 0; i < list.length; i++) {
            expect(valid[i].no).toBe(list[i].attendance_number);
            expect(valid[i].nis).toBe(list[i].nis);
            expect(valid[i].name).toBe(list[i].name.trim());
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: teacher-management-system, Property 13: TSV Duplicate NIS — First Occurrence Wins
  // Validates: Requirements 5.6
  test('Property 13: TSV Duplicate NIS — First Occurrence Wins', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9]{1,15}$/),
        fc.stringMatching(/^[A-Za-z]{1,20}$/),
        fc.stringMatching(/^[A-Za-z]{1,20}$/),
        (nis, name1, name2) => {
          const raw = `No\tNo Induk\tNama Siswa\n1\t${nis}\t${name1}\n2\t${nis}\t${name2}`;
          const { valid, errors } = parseTSV(raw);
          expect(valid).toHaveLength(1);
          expect(valid[0].nis).toBe(nis);
          expect(valid[0].name).toBe(name1);
          expect(errors).toHaveLength(1);
          expect(errors[0].reason).toContain('duplicate NIS');
        }
      ),
      { numRuns: 100 }
    );
  });

  test('handles malformed rows and skips header', () => {
    const raw = `No\tNo Induk\tNama Siswa
1\t1001\tBudi Santoso
invalid-row-with-no-tabs
2\t1002\tSiti Rahma`;

    const { valid, errors } = parseTSV(raw);
    expect(valid).toHaveLength(2);
    expect(valid[0].nis).toBe('1001');
    expect(valid[1].nis).toBe('1002');
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(3);
  });

  test('parseBirthDate normalizes DDMMYYYY, DD/MM/YYYY, DD-MM-YYYY, and YYYY-MM-DD', () => {
    expect(parseBirthDate('15082012')).toBe('15082012');
    expect(parseBirthDate('15/08/2012')).toBe('15082012');
    expect(parseBirthDate('5/8/2012')).toBe('05082012');
    expect(parseBirthDate('15-08-2012')).toBe('15082012');
    expect(parseBirthDate('5-8-2012')).toBe('05082012');
    expect(parseBirthDate('2012-08-15')).toBe('15082012');
    expect(parseBirthDate('2012-8-5')).toBe('05082012');
    // Leap day valid
    expect(parseBirthDate('29022012')).toBe('29022012');
    expect(parseBirthDate('29/02/2012')).toBe('29022012');
  });

  test('parseBirthDate rejects invalid calendar dates and malformed strings', () => {
    expect(parseBirthDate('32132010')).toBeNull();
    expect(parseBirthDate('29022011')).toBeNull();
    expect(parseBirthDate('31/04/2012')).toBeNull();
    expect(parseBirthDate('00/01/2012')).toBeNull();
    expect(parseBirthDate('15/13/2012')).toBeNull();
    expect(parseBirthDate('not-a-date')).toBeNull();
    expect(parseBirthDate('')).toBeNull();
  });

  test('parseTSV supports 4-column Student+DOB rows, blank DOB, and invalid DOB errors', () => {
    const raw = [
      'No\tNo Induk\tNama Siswa\tTanggal Lahir',
      '1\t2001\tBudi Santoso\t15/08/2012',
      '2\t2002\tSiti Rahma\t2012-03-21',
      '3\t2003\tAndi Wijaya\t05112011',
      '4\t2004\tDewi Lestari\t29022011',
      '5\t2005\tRina Putri\t',
    ].join('\n');

    const { valid, errors } = parseTSV(raw);
    expect(valid).toHaveLength(4);
    expect(valid[0]).toEqual({ no: 1, nis: '2001', name: 'Budi Santoso', birthDate: '15082012' });
    expect(valid[1]).toEqual({ no: 2, nis: '2002', name: 'Siti Rahma', birthDate: '21032012' });
    expect(valid[2]).toEqual({ no: 3, nis: '2003', name: 'Andi Wijaya', birthDate: '05112011' });
    expect(valid[3]).toEqual({ no: 5, nis: '2005', name: 'Rina Putri' });
    expect(valid[3].birthDate).toBeUndefined();

    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(5);
    expect(errors[0].reason).toContain('invalid birth date');
  });

  test('serializeEnrollmentsToTSV emits 4 columns when any birth_date is present', () => {
    const tsv = serializeEnrollmentsToTSV([
      { attendance_number: 1, nis: '3001', name: 'Eko', birth_date: '01022012' },
      { attendance_number: 2, nis: '3002', name: 'Fina', birth_date: null },
    ]);
    expect(tsv).toBe('No\tNIS\tNama\tTanggal Lahir\n1\t3001\tEko\t01022012\n2\t3002\tFina\t');
    const parsed = parseTSV(tsv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.valid).toEqual([
      { no: 1, nis: '3001', name: 'Eko', birthDate: '01022012' },
      { no: 2, nis: '3002', name: 'Fina' },
    ]);
  });
});
