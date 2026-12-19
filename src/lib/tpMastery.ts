/**
 * Pure Kurikulum Merdeka TP Mastery & Draft Deskripsi Rapor calculation helpers.
 * Shared by Grade Ledger UI and Excel export.
 */

export type TpMasteryStatus = 'TUNTAS' | 'BELUM_TUNTAS' | 'BELUM_DINILAI';

export interface MasteryTp {
  id: number;
  code: string;
  element?: string;
  description: string;
  kktp: number;
}

export interface MasteryAssessment {
  id: number;
  tpId?: number | null;
  kind?: 'TASK' | 'DAILY_EXAM';
  categoryWeight?: number;
  category_weight?: number;
}

export interface MasteryScore {
  raw_score: number | null;
  remedial_score: number | null;
  final_score: number | null;
  is_remedial: boolean;
}

export interface MasteryStudent {
  id: number;
}

export interface StudentTpMastery {
  tpId: number;
  tpCode: string;
  tpElement?: string;
  tpDescription: string;
  kktp: number;
  average: number | null;
  scoredCount: number;
  totalAssessments: number;
  status: TpMasteryStatus;
}

export interface StudentMasterySummary {
  studentId: number;
  tpMasteries: StudentTpMastery[];
  semesterAverage: number | null;
  pendingRemedialCount: number;
  draftDescription: string;
}

export function roundTo2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function cleanDescription(desc: string): string {
  return desc.trim().replace(/\.+$/, '');
}

/**
 * Computes weighted average using positive item weights.
 * Falls back to unweighted arithmetic mean if total weight is 0.
 */
export function computeWeightedAverage(
  items: Array<{ score: number; weight: number }>,
): number | null {
  if (items.length === 0) return null;

  let totalWeight = 0;
  let weightedSum = 0;
  for (const item of items) {
    if (Number.isFinite(item.weight) && item.weight > 0) {
      totalWeight += item.weight;
      weightedSum += item.score * item.weight;
    }
  }

  if (totalWeight > 0) {
    return roundTo2(weightedSum / totalWeight);
  }

  let sum = 0;
  for (const item of items) {
    sum += item.score;
  }
  return roundTo2(sum / items.length);
}

/**
 * Generates Draft Deskripsi Rapor (Kurikulum Merdeka) from a student's TP masteries.
 */
export function generateRaporDescription(tpMasteries: StudentTpMastery[]): string {
  const scored = tpMasteries.filter(
    (m): m is StudentTpMastery & { average: number } => m.average !== null,
  );
  if (scored.length === 0) return '';

  const sentences: string[] = [];

  // Highest-scoring TP with average >= kktp (first wins on tie)
  let highestTuntas: (StudentTpMastery & { average: number }) | null = null;
  for (const m of scored) {
    if (m.average >= m.kktp) {
      if (!highestTuntas || m.average > highestTuntas.average) {
        highestTuntas = m;
      }
    }
  }

  if (highestTuntas) {
    sentences.push(
      `Menunjukkan penguasaan yang sangat baik dalam ${cleanDescription(highestTuntas.tpDescription)}.`,
    );
  }

  // Lowest-scoring TP distinct from highestTuntas (or any scored TP if none passed)
  const candidates = highestTuntas
    ? scored.filter((m) => m.tpId !== highestTuntas!.tpId)
    : scored;

  if (candidates.length > 0) {
    let lowest = candidates[0];
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].average < lowest.average) {
        lowest = candidates[i];
      }
    }

    if (lowest.average < lowest.kktp) {
      sentences.push(
        `Perlu bimbingan lebih lanjut dalam ${cleanDescription(lowest.tpDescription)}.`,
      );
    } else if (highestTuntas) {
      sentences.push(
        `Sudah cukup baik dalam ${cleanDescription(lowest.tpDescription)}.`,
      );
    }
  }

  return sentences.join(' ');
}

/**
 * Returns TPs (preserving order) that have at least one linked assessment in the classroom.
 */
export function getActiveClassroomTps(
  tps: MasteryTp[],
  assessments: MasteryAssessment[],
): MasteryTp[] {
  const linkedTpIds = new Set<number>();
  for (const asm of assessments) {
    if (asm.tpId !== null && asm.tpId !== undefined) {
      linkedTpIds.add(asm.tpId);
    }
  }
  return tps.filter((tp) => linkedTpIds.has(tp.id));
}

function getEffectiveScore(score: MasteryScore | undefined): number | null {
  if (!score) return null;
  const val = score.final_score !== null && score.final_score !== undefined
    ? score.final_score
    : score.raw_score;
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return null;
  }
  return val;
}

/**
 * Computes TP mastery breakdown, overall semester average, pending remedial count,
 * and drafted Rapor description for a single student.
 */
export function computeStudentMastery(
  studentId: number,
  assessments: MasteryAssessment[],
  scores: Record<string, MasteryScore>,
  tps: MasteryTp[],
): StudentMasterySummary {
  const activeTps = getActiveClassroomTps(tps, assessments);

  const tpMasteries: StudentTpMastery[] = activeTps.map((tp) => {
    const tpAssessments = assessments.filter((a) => a.tpId === tp.id);
    const scoredItems: Array<{ score: number; weight: number }> = [];

    for (const asm of tpAssessments) {
      const effective = getEffectiveScore(scores[`${studentId}_${asm.id}`]);
      if (effective !== null) {
        const weight = asm.categoryWeight ?? asm.category_weight ?? 0;
        scoredItems.push({ score: effective, weight });
      }
    }

    const average = computeWeightedAverage(scoredItems);
    let status: TpMasteryStatus = 'BELUM_DINILAI';
    if (average !== null) {
      status = average >= tp.kktp ? 'TUNTAS' : 'BELUM_TUNTAS';
    }

    return {
      tpId: tp.id,
      tpCode: tp.code,
      tpElement: tp.element,
      tpDescription: tp.description,
      kktp: tp.kktp,
      average,
      scoredCount: scoredItems.length,
      totalAssessments: tpAssessments.length,
      status,
    };
  });

  const allScoredItems: Array<{ score: number; weight: number }> = [];
  let pendingRemedialCount = 0;

  for (const asm of assessments) {
    const score = scores[`${studentId}_${asm.id}`];
    const effective = getEffectiveScore(score);
    if (effective !== null) {
      const weight = asm.categoryWeight ?? asm.category_weight ?? 0;
      allScoredItems.push({ score: effective, weight });
    }
    if (
      score?.is_remedial === true &&
      (score.remedial_score === null || score.remedial_score === undefined)
    ) {
      pendingRemedialCount += 1;
    }
  }

  const semesterAverage = computeWeightedAverage(allScoredItems);
  const draftDescription = generateRaporDescription(tpMasteries);

  return {
    studentId,
    tpMasteries,
    semesterAverage,
    pendingRemedialCount,
    draftDescription,
  };
}

/**
 * Computes mastery summaries for all students in a classroom, keyed by studentId.
 */
export function computeClassroomMastery(
  students: MasteryStudent[],
  assessments: MasteryAssessment[],
  scores: Record<string, MasteryScore>,
  tps: MasteryTp[],
): Record<number, StudentMasterySummary> {
  const result: Record<number, StudentMasterySummary> = {};
  for (const student of students) {
    result[student.id] = computeStudentMastery(student.id, assessments, scores, tps);
  }
  return result;
}
