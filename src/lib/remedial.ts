/**
 * Remedial engine — pure functions with no side effects.
 *
 * Requirements: 9.1, 9.2, 9.3, 9.4
 */

/**
 * Derives the remedial flag and initial final score from a raw score.
 *
 * - `is_remedial` is `true` when `rawScore < passingScore` (Req 9.1, 9.2)
 * - `final_score` is set to `rawScore` at the point of initial score entry (Req 9.1)
 */
export function deriveRemedialFlags(
  rawScore: number,
  passingScore: number,
): { is_remedial: boolean; final_score: number } {
  return {
    is_remedial: rawScore < passingScore,
    final_score: rawScore,
  };
}

/**
 * Computes the final score after a remedial attempt.
 *
 * - If `remedialScore >= passingScore`, the final score is capped at `passingScore` (Req 9.3)
 * - Otherwise the final score equals `remedialScore` (Req 9.4)
 */
export function computeFinalScoreAfterRemedial(
  remedialScore: number,
  passingScore: number,
): number {
  return remedialScore >= passingScore ? passingScore : remedialScore;
}
