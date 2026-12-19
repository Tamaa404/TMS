import { describe, expect, test } from 'vitest';
import {
  computeManualGradedScores,
  scoreQuizSubmission,
  stripAnswerKeys,
  validateQuizQuestions,
  type QuizQuestion,
} from './quiz';
import { generateQrMatrix, generateQrSvg } from './qrcode';

const SAMPLE_OBJECTIVE_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q1',
    type: 'mc',
    prompt: 'Apa kepanjangan CPU?',
    points: 25,
    options: [
      { id: 'a', text: 'Central Processing Unit' },
      { id: 'b', text: 'Computer Personal Unit' },
    ],
    correctOptionId: 'a',
  },
  {
    id: 'q2',
    type: 'ms',
    prompt: 'Pilih perangkat input:',
    points: 25,
    options: [
      { id: 'k', text: 'Keyboard' },
      { id: 'm', text: 'Mouse' },
      { id: 'p', text: 'Printer' },
      { id: 's', text: 'Speaker' },
    ],
    correctOptionIds: ['k', 'm'],
  },
  {
    id: 'q3',
    type: 'matching',
    prompt: 'Pasangkan konsep Informatika:',
    points: 50,
    leftItems: [
      { id: 'l1', text: 'RAM' },
      { id: 'l2', text: 'SSD' },
    ],
    rightItems: [
      { id: 'r1', text: 'Memori sementara' },
      { id: 'r2', text: 'Penyimpanan permanen' },
    ],
    correctPairs: {
      l1: 'r1',
      l2: 'r2',
    },
  },
];

const SAMPLE_MIXED_QUESTIONS: QuizQuestion[] = [
  ...SAMPLE_OBJECTIVE_QUESTIONS,
  {
    id: 'q4',
    type: 'short_answer',
    prompt: 'Jelaskan perbedaan algoritma dan program.',
    points: 50,
    rubric: 'SECRET_RUBRIC_TOKEN: harus menyebutkan langkah logis vs implementasi bahasa pemrograman',
  },
];

describe('Quiz Schema Validator', () => {
  test('accepts valid mixed 4-type quiz and detects hasShortAnswer', () => {
    const res = validateQuizQuestions(SAMPLE_MIXED_QUESTIONS);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.questions).toHaveLength(4);
      expect(res.hasShortAnswer).toBe(true);
    }

    const objRes = validateQuizQuestions(SAMPLE_OBJECTIVE_QUESTIONS);
    expect(objRes.ok).toBe(true);
    if (objRes.ok) {
      expect(objRes.hasShortAnswer).toBe(false);
    }
  });

  test('rejects invalid questions payloads', () => {
    expect(validateQuizQuestions([]).ok).toBe(false);
    expect(
      validateQuizQuestions([
        {
          id: 'bad-mc',
          type: 'mc',
          prompt: 'Q?',
          points: 10,
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          correctOptionId: 'missing',
        },
      ]).ok,
    ).toBe(false);
    expect(
      validateQuizQuestions([
        {
          id: 'bad-ms',
          type: 'ms',
          prompt: 'Q?',
          points: 10,
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          correctOptionIds: [],
        },
      ]).ok,
    ).toBe(false);
    expect(
      validateQuizQuestions([
        {
          id: 'bad-match',
          type: 'matching',
          prompt: 'Q?',
          points: 10,
          leftItems: [
            { id: 'l1', text: 'L1' },
            { id: 'l2', text: 'L2' },
          ],
          rightItems: [
            { id: 'r1', text: 'R1' },
            { id: 'r2', text: 'R2' },
          ],
          correctPairs: { l1: 'r1' }, // missing l2
        },
      ]).ok,
    ).toBe(false);
    expect(
      validateQuizQuestions([
        { id: 'q1', type: 'short_answer', prompt: 'Q1', points: 0 },
      ]).ok,
    ).toBe(false);
  });
});

describe('stripAnswerKeys (Security Critical)', () => {
  test('never leaks correctOptionId, correctOptionIds, correctPairs, or rubric', () => {
    const stripped = stripAnswerKeys(SAMPLE_MIXED_QUESTIONS, 'CODE1234:7');
    const serialized = JSON.stringify(stripped);

    expect(serialized).not.toContain('correctOptionId');
    expect(serialized).not.toContain('correctOptionIds');
    expect(serialized).not.toContain('correctPairs');
    expect(serialized).not.toContain('rubric');
    expect(serialized).not.toContain('SECRET_RUBRIC_TOKEN');

    for (const q of stripped) {
      expect(Object.keys(q)).not.toContain('correctOptionId');
      expect(Object.keys(q)).not.toContain('correctOptionIds');
      expect(Object.keys(q)).not.toContain('correctPairs');
      expect(Object.keys(q)).not.toContain('rubric');
    }

    // Matching rightItems preserved with same set of items and deterministic order
    const matchingA = stripped.find((q) => q.type === 'matching');
    const matchingB = stripAnswerKeys(SAMPLE_MIXED_QUESTIONS, 'CODE1234:7').find(
      (q) => q.type === 'matching',
    );
    expect(matchingA?.type).toBe('matching');
    if (matchingA?.type === 'matching' && matchingB?.type === 'matching') {
      expect(matchingA.rightItems).toEqual(matchingB.rightItems);
      expect(matchingA.rightItems.map((r) => r.id).sort()).toEqual(['r1', 'r2']);
      // Not trivially aligned 1:1
      expect(matchingA.rightItems.map((r) => r.id)).toEqual(['r2', 'r1']);
    }
  });
});

describe('scoreQuizSubmission', () => {
  test('scores MC, MS, and Matching accurately for a full score', () => {
    const res = scoreQuizSubmission(SAMPLE_OBJECTIVE_QUESTIONS, {
      q1: 'a',
      q2: ['k', 'm'],
      q3: { l1: 'r1', l2: 'r2' },
    });
    expect(res.gradingStatus).toBe('AUTO_GRADED');
    expect(res.hasShortAnswer).toBe(false);
    expect(res.objectiveScore).toBe(100);
    expect(res.finalScore).toBe(100);
  });

  test('applies MS partial credit with anti-guess floor at 0 and deduplicates picks', () => {
    // 1 right, 0 wrong -> 0.5 * 25 = 12.5
    const partial = scoreQuizSubmission(SAMPLE_OBJECTIVE_QUESTIONS, {
      q1: 'b',
      q2: ['k', 'k'],
      q3: {},
    });
    expect(partial.perQuestionEarned.q2).toBe(12.5);
    expect(partial.objectiveScore).toBe(12.5);

    // Selecting all 4 boxes (2 right, 2 wrong) -> (2 - 2)/2 = 0
    const checkAll = scoreQuizSubmission(SAMPLE_OBJECTIVE_QUESTIONS, {
      q1: 'b',
      q2: ['k', 'm', 'p', 's'],
      q3: {},
    });
    expect(checkAll.perQuestionEarned.q2).toBe(0);

    // Only wrong picks -> clamped to 0 (never negative)
    const allWrong = scoreQuizSubmission(SAMPLE_OBJECTIVE_QUESTIONS, {
      q1: 'b',
      q2: ['p', 's'],
      q3: {},
    });
    expect(allWrong.perQuestionEarned.q2).toBe(0);
    expect(allWrong.objectiveScore).toBe(0);
  });

  test('applies proportional credit for matching questions', () => {
    const res = scoreQuizSubmission(SAMPLE_OBJECTIVE_QUESTIONS, {
      q1: 'a', // 25
      q2: ['k', 'm'], // 25
      q3: { l1: 'r1', l2: 'r1' }, // 1/2 * 50 = 25
    });
    expect(res.perQuestionEarned.q3).toBe(25);
    expect(res.objectiveScore).toBe(75);
    expect(res.finalScore).toBe(75);
  });

  test('marks submission PENDING_AI with null finalScore when short_answer exists', () => {
    const res = scoreQuizSubmission(SAMPLE_MIXED_QUESTIONS, {
      q1: 'a', // 25
      q2: ['k', 'm'], // 25
      q3: { l1: 'r1', l2: 'r2' }, // 50
      q4: 'Algoritma adalah langkah-langkah logis.',
    });
    // 100 / 150 * 100 = 66.67
    expect(res.hasShortAnswer).toBe(true);
    expect(res.gradingStatus).toBe('PENDING_AI');
    expect(res.finalScore).toBeNull();
    expect(res.objectiveScore).toBe(66.67);
    expect(res.totalPossiblePoints).toBe(150);
  });

  test('normalizes scores to custom maxScore', () => {
    const res = scoreQuizSubmission(
      SAMPLE_OBJECTIVE_QUESTIONS,
      { q1: 'a', q2: ['k', 'm'], q3: { l1: 'r1', l2: 'r2' } },
      50,
    );
    expect(res.objectiveScore).toBe(50);
    expect(res.finalScore).toBe(50);
  });

  test('computeManualGradedScores validates range and combines objective + short-answer', () => {
    const invalid = computeManualGradedScores(
      SAMPLE_MIXED_QUESTIONS,
      { q1: 'a', q2: ['k', 'm'], q3: { l1: 'r1', l2: 'r2' }, q4: 'ans' },
      { q4: 99 },
      100,
    );
    expect(invalid.ok).toBe(false);

    const valid = computeManualGradedScores(
      SAMPLE_MIXED_QUESTIONS,
      { q1: 'a', q2: ['k', 'm'], q3: { l1: 'r1', l2: 'r2' }, q4: 'ans' },
      { q4: 35 },
      100,
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      // obj = 100/150*100 = 66.67, ai = 35/150*100 = 23.33, final = 135/150*100 = 90
      expect(valid.result.objectiveScore).toBe(66.67);
      expect(valid.result.aiScore).toBe(23.33);
      expect(valid.result.finalScore).toBe(90);
    }
  });
});

describe('Pure-TS QR Code Generator', () => {
  test('generates valid square matrix with ISO finder patterns and crisp SVG', () => {
    const url = 'https://tms.example.com/quiz/ABCD1234';
    const matrix = generateQrMatrix(url);
    expect(matrix.length).toBeGreaterThanOrEqual(25);
    expect(matrix[0].length).toBe(matrix.length);

    // Top-left finder corners are dark
    expect(matrix[0][0]).toBe(true);
    expect(matrix[0][6]).toBe(true);
    expect(matrix[6][0]).toBe(true);
    expect(matrix[6][6]).toBe(true);
    expect(matrix[3][3]).toBe(true);
    expect(matrix[1][1]).toBe(false);

    const svg = generateQrSvg(url);
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('<path d="M');
  });
});
