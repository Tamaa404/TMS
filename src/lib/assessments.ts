/**
 * Returns the next order index for an assessment.
 * If the existing array is empty, returns 1.
 * Otherwise returns max(existing) + 1.
 *
 * Requirements: 7.2
 */
export function nextOrderIndex(existing: number[]): number {
  if (existing.length === 0) return 1;
  return Math.max(...existing) + 1;
}

/**
 * Reorders assessment IDs to produce contiguous 1-indexed order indices.
 *
 * Requirements: 7.6
 */
export function reorderIndices(orderedIds: number[]): { id: number; order_index: number }[] {
  return orderedIds.map((id, index) => ({
    id,
    order_index: index + 1,
  }));
}
