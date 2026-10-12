import { describe, test, expect } from 'vitest';
import * as fc from 'fast-check';
import { parseTSV, serializeEnrollmentsToTSV, type EnrollmentRow } from './tsv';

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
});
