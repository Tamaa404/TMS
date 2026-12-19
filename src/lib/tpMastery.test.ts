import { describe, test, expect } from 'vitest';
import {
  computeWeightedAverage,
  generateRaporDescription,
  getActiveClassroomTps,
  computeStudentMastery,
  computeClassroomMastery,
  type MasteryTp,
  type MasteryAssessment,
  type MasteryScore,
  type StudentTpMastery,
} from './tpMastery';

describe('computeWeightedAverage', () => {
  test('returns null for empty list', () => {
    expect(computeWeightedAverage([])).toBeNull();
  });

  test('computes weighted average rounded to 2 decimals', () => {
    const avg = computeWeightedAverage([
      { score: 80, weight: 25 },
      { score: 90, weight: 50 },
      { score: 70, weight: 25 },
    ]);
    // (80*25 + 90*50 + 70*25) / 100 = (2000 + 4500 + 1750) / 100 = 82.5
    expect(avg).toBe(82.5);

    const rounded = computeWeightedAverage([
      { score: 80, weight: 1 },
      { score: 90, weight: 2 },
    ]);
    // (80 + 180) / 3 = 86.6666... -> 86.67
    expect(rounded).toBe(86.67);
  });

  test('falls back to unweighted mean when total weight is 0', () => {
    const avg = computeWeightedAverage([
      { score: 70, weight: 0 },
      { score: 80, weight: 0 },
      { score: 95, weight: 0 },
    ]);
    expect(avg).toBe(81.67);
  });
});

describe('generateRaporDescription', () => {
  const mkMastery = (
    tpId: number,
    tpDescription: string,
    average: number | null,
    kktp = 75,
  ): StudentTpMastery => ({
    tpId,
    tpCode: `INF-8.${tpId}`,
    tpDescription,
    kktp,
    average,
    scoredCount: average === null ? 0 : 1,
    totalAssessments: 1,
    status: average === null ? 'BELUM_DINILAI' : average >= kktp ? 'TUNTAS' : 'BELUM_TUNTAS',
  });

  test('returns empty string when 0 TPs are scored', () => {
    expect(generateRaporDescription([])).toBe('');
    expect(
      generateRaporDescription([mkMastery(1, 'Berpikir komputasional', null)]),
    ).toBe('');
  });

  test('returns single sentence for 1 scored TUNTAS TP', () => {
    const desc = generateRaporDescription([
      mkMastery(1, 'memahami algoritma dasar.', 88, 75),
    ]);
    expect(desc).toBe(
      'Menunjukkan penguasaan yang sangat baik dalam memahami algoritma dasar.',
    );
  });

  test('returns single sentence for 1 scored BELUM_TUNTAS TP', () => {
    const desc = generateRaporDescription([
      mkMastery(1, 'menerapkan struktur percabangan', 60, 75),
    ]);
    expect(desc).toBe(
      'Perlu bimbingan lebih lanjut dalam menerapkan struktur percabangan.',
    );
  });

  test('multi-TP all TUNTAS produces sangat baik + cukup baik', () => {
    const desc = generateRaporDescription([
      mkMastery(1, 'berpikir komputasional', 92, 75),
      mkMastery(2, 'sistem komputer', 80, 75),
      mkMastery(3, 'jaringan komputer', 76, 75),
    ]);
    expect(desc).toBe(
      'Menunjukkan penguasaan yang sangat baik dalam berpikir komputasional. Sudah cukup baik dalam jaringan komputer.',
    );
  });

  test('multi-TP all TUNTAS with tied scores picks distinct TPs', () => {
    const desc = generateRaporDescription([
      mkMastery(1, 'berpikir komputasional', 85, 75),
      mkMastery(2, 'analisis data', 85, 75),
    ]);
    expect(desc).toBe(
      'Menunjukkan penguasaan yang sangat baik dalam berpikir komputasional. Sudah cukup baik dalam analisis data.',
    );
  });

  test('multi-TP mixed TUNTAS and BELUM_TUNTAS highlights both', () => {
    const desc = generateRaporDescription([
      mkMastery(1, 'berpikir komputasional', 90, 75),
      mkMastery(2, 'algoritma dan pemrograman', 68, 75),
      mkMastery(3, 'analisis data', 82, 75),
    ]);
    expect(desc).toBe(
      'Menunjukkan penguasaan yang sangat baik dalam berpikir komputasional. Perlu bimbingan lebih lanjut dalam algoritma dan pemrograman.',
    );
  });

  test('multi-TP all BELUM_TUNTAS reports only lowest needing guidance', () => {
    const desc = generateRaporDescription([
      mkMastery(1, 'sistem komputer', 70, 75),
      mkMastery(2, 'jaringan internet', 55, 75),
    ]);
    expect(desc).toBe(
      'Perlu bimbingan lebih lanjut dalam jaringan internet.',
    );
  });
});

describe('computeStudentMastery & computeClassroomMastery', () => {
  const tps: MasteryTp[] = [
    { id: 10, code: 'INF-8.1', element: 'BK', description: 'berpikir komputasional', kktp: 75 },
    { id: 20, code: 'INF-8.2', element: 'AP', description: 'algoritma dan pemrograman', kktp: 80 },
    { id: 30, code: 'INF-8.3', element: 'AD', description: 'analisis data', kktp: 75 },
  ];

  const assessments: MasteryAssessment[] = [
    { id: 1, tpId: 10, kind: 'TASK', category_weight: 20 },
    { id: 2, tpId: 10, kind: 'DAILY_EXAM', category_weight: 80 },
    { id: 3, tpId: 20, kind: 'TASK', category_weight: 50 },
    { id: 4, tpId: 20, kind: 'DAILY_EXAM', category_weight: 50 },
    { id: 5, tpId: null, kind: 'TASK', category_weight: 20 }, // unlinked assessment
  ];

  test('getActiveClassroomTps includes only TPs linked to assessments', () => {
    const active = getActiveClassroomTps(tps, assessments);
    expect(active.map((t) => t.id)).toEqual([10, 20]);
  });

  test('computes weighted TP averages, KKTP boundary (== kktp is TUNTAS), and pending remedial count', () => {
    const scores: Record<string, MasteryScore> = {
      // Student 1: TP 10 -> (75*20 + 75*80)/100 = 75 (exactly KKTP -> TUNTAS)
      '1_1': { raw_score: 75, remedial_score: null, final_score: 75, is_remedial: false },
      '1_2': { raw_score: 60, remedial_score: 85, final_score: 75, is_remedial: true }, // resolved remedial
      // Student 1: TP 20 -> (70*50 + 80*50)/100 = 75 (< 80 -> BELUM_TUNTAS)
      '1_3': { raw_score: 70, remedial_score: null, final_score: 70, is_remedial: true }, // pending remedial
      '1_4': { raw_score: 80, remedial_score: null, final_score: 80, is_remedial: false },
      // Student 1: unlinked assessment 5 -> pending remedial
      '1_5': { raw_score: 50, remedial_score: null, final_score: 50, is_remedial: true },
    };

    const summary = computeStudentMastery(1, assessments, scores, tps);

    expect(summary.tpMasteries).toHaveLength(2);
    expect(summary.tpMasteries[0]).toMatchObject({
      tpId: 10,
      tpCode: 'INF-8.1',
      average: 75,
      status: 'TUNTAS',
      scoredCount: 2,
      totalAssessments: 2,
    });
    expect(summary.tpMasteries[1]).toMatchObject({
      tpId: 20,
      tpCode: 'INF-8.2',
      average: 75,
      status: 'BELUM_TUNTAS',
      scoredCount: 2,
      totalAssessments: 2,
    });

    // Overall weighted average:
    // (75*20 + 75*80 + 70*50 + 80*50 + 50*20) / (20+80+50+50+20) = 16000 / 220 = 72.73
    expect(summary.semesterAverage).toBe(72.73);
    expect(summary.pendingRemedialCount).toBe(2);
    expect(summary.draftDescription).toBe(
      'Menunjukkan penguasaan yang sangat baik dalam berpikir komputasional. Perlu bimbingan lebih lanjut dalam algoritma dan pemrograman.',
    );

    const classroomMap = computeClassroomMastery(
      [{ id: 1 }, { id: 2 }],
      assessments,
      scores,
      tps,
    );
    expect(classroomMap[2].semesterAverage).toBeNull();
    expect(classroomMap[2].pendingRemedialCount).toBe(0);
    expect(classroomMap[2].draftDescription).toBe('');
    expect(classroomMap[2].tpMasteries.every((m) => m.status === 'BELUM_DINILAI')).toBe(true);
  });
});
