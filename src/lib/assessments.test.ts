import { describe, test, expect } from 'vitest';
import * as fc from 'fast-check';
import { nextOrderIndex, reorderIndices } from './assessments';

/**
 * Property 16: Assessment Order Index Auto-Assignment
 * Validates: Requirements 7.2
 */
describe('nextOrderIndex', () => {
  test('returns 1 when array is empty', () => {
    expect(nextOrderIndex([])).toBe(1);
  });

  test('Property 16: returns max+1 for any non-empty array', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 1 }),
        (existing) => {
          const result = nextOrderIndex(existing);
          return result === Math.max(...existing) + 1;
        }
      ),
      { numRuns: 100 }
    );
  });

  test('Property 16: returns 1 for empty array', () => {
    fc.assert(
      fc.property(
        fc.constant([] as number[]),
        (existing) => nextOrderIndex(existing) === 1
      ),
      { numRuns: 100 }
    );
  });
});

/**
 * Feature: teacher-management-system, Property 17: Assessment Reorder Produces Distinct Contiguous Indices
 * Validates: Requirements 7.6
 */
describe('reorderIndices', () => {
  test('Property 17: Assessment Reorder Produces Distinct Contiguous Indices', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 50 }),
        (ids) => {
          const reordered = reorderIndices(ids);
          expect(reordered).toHaveLength(ids.length);

          const indices = reordered.map((r) => r.order_index);
          const expected = Array.from({ length: ids.length }, (_, i) => i + 1);

          expect(indices).toEqual(expected);
        }
      ),
      { numRuns: 100 }
    );
  });
});
