/**
 * MGMP Quiz Engine — schema types, runtime validators, deterministic Edge scorer,
 * answer-key stripping, score ledger synchronization, and public access verification.
 */

import { and, eq } from 'drizzle-orm';
import type { DB } from '../db/client';
import {
  assessments,
  classrooms,
  enrollments,
  quizAssignments,
  quizTemplates,
  scores,
  students,
} from '../db/schema';
import { parseBirthDate } from './tsv';

export interface QuizOption {
  id: string;
  text: string;
}

export interface McQuestion {
  id: string;
  type: 'mc';
  prompt: string;
  points: number;
  options: QuizOption[];
  correctOptionId: string;
}

export interface MsQuestion {
  id: string;
  type: 'ms';
  prompt: string;
  points: number;
  options: QuizOption[];
  correctOptionIds: string[];
}

export interface MatchingQuestion {
  id: string;
  type: 'matching';
  prompt: string;
  points: number;
  leftItems: QuizOption[];
  rightItems: QuizOption[];
  correctPairs: Record<string, string>; // leftId -> rightId
}

export interface ShortAnswerQuestion {
  id: string;
  type: 'short_answer';
  prompt: string;
  points: number;
  rubric?: string;
}

export type QuizQuestion =
  | McQuestion
  | MsQuestion
  | MatchingQuestion
  | ShortAnswerQuestion;

export interface PublicMcQuestion {
  id: string;
  type: 'mc';
  prompt: string;
  points: number;
  options: QuizOption[];
}

export interface PublicMsQuestion {
  id: string;
  type: 'ms';
  prompt: string;
  points: number;
  options: QuizOption[];
}

export interface PublicMatchingQuestion {
  id: string;
  type: 'matching';
  prompt: string;
  points: number;
  leftItems: QuizOption[];
  rightItems: QuizOption[];
}

export interface PublicShortAnswerQuestion {
  id: string;
  type: 'short_answer';
  prompt: string;
  points: number;
}

export type PublicQuizQuestion =
  | PublicMcQuestion
  | PublicMsQuestion
  | PublicMatchingQuestion
  | PublicShortAnswerQuestion;

export type QuizAnswers = Record<string, unknown>;

export interface ScoreResult {
  objectiveScore: number;
  finalScore: number | null;
  gradingStatus: 'AUTO_GRADED' | 'PENDING_AI';
  hasShortAnswer: boolean;
  earnedObjectivePoints: number;
  totalPossiblePoints: number;
  perQuestionEarned: Record<string, number>;
}

export interface ManualGradeResult {
  objectiveScore: number;
  aiScore: number;
  finalScore: number;
  earnedObjectivePoints: number;
  earnedShortAnswerPoints: number;
  totalPossiblePoints: number;
}

export const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
} as const;

const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Inspect both err.message and err.cause.message for Drizzle / D1 constraint errors.
 */
export function getDrizzleErrorMessage(err: unknown): string {
  const e = err as { message?: string; cause?: { message?: string } };
  return `${e?.message ?? ''} ${e?.cause?.message ?? ''}`;
}

/**
 * Generate a random uppercase alphanumeric token/code using Web Crypto.
 */
function randomFromAlphabet(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (let i = 0; i < length; i++) {
    out += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  }
  return out;
}

export function generateAccessToken(length = 6): string {
  return randomFromAlphabet(length);
}

export function generateAssignmentCode(length = 8): string {
  return randomFromAlphabet(length);
}

/**
 * Validate an array of options (or leftItems/rightItems).
 */
function validateOptions(
  raw: unknown,
  label: string,
  minCount = 2,
): { ok: true; items: QuizOption[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length < minCount) {
    return { ok: false, error: `${label} must be an array with at least ${minCount} items` };
  }

  const seenIds = new Set<string>();
  const items: QuizOption[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `${label}[${i}] must be an object` };
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!id) {
      return { ok: false, error: `${label}[${i}].id is required` };
    }
    if (seenIds.has(id)) {
      return { ok: false, error: `${label} contains duplicate id "${id}"` };
    }
    if (!text) {
      return { ok: false, error: `${label}[${i}].text is required` };
    }
    seenIds.add(id);
    items.push({ id, text });
  }

  return { ok: true, items };
}

/**
 * Strictly validate an untrusted `questions` payload.
 */
export function validateQuizQuestions(
  input: unknown,
): { ok: true; questions: QuizQuestion[]; hasShortAnswer: boolean } | { ok: false; error: string } {
  if (!Array.isArray(input) || input.length === 0) {
    return { ok: false, error: 'questions must be a non-empty array' };
  }

  const seenQuestionIds = new Set<string>();
  const questions: QuizQuestion[] = [];
  let hasShortAnswer = false;

  for (let i = 0; i < input.length; i++) {
    const raw = input[i];
    const prefix = `questions[${i}]`;
    if (!isPlainObject(raw)) {
      return { ok: false, error: `${prefix} must be an object` };
    }

    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) {
      return { ok: false, error: `${prefix}.id is required` };
    }
    if (seenQuestionIds.has(id)) {
      return { ok: false, error: `${prefix}.id "${id}" is duplicated` };
    }
    seenQuestionIds.add(id);

    const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
    if (!prompt) {
      return { ok: false, error: `${prefix}.prompt is required` };
    }

    const points = Number(raw.points);
    if (!Number.isFinite(points) || points <= 0) {
      return { ok: false, error: `${prefix}.points must be a positive finite number` };
    }

    const type = raw.type;
    if (type === 'mc') {
      const opts = validateOptions(raw.options, `${prefix}.options`, 2);
      if (!opts.ok) return opts;
      const correctOptionId =
        typeof raw.correctOptionId === 'string' ? raw.correctOptionId.trim() : '';
      if (!correctOptionId || !opts.items.some((o) => o.id === correctOptionId)) {
        return {
          ok: false,
          error: `${prefix}.correctOptionId must match one of the option ids`,
        };
      }
      questions.push({
        id,
        type: 'mc',
        prompt,
        points,
        options: opts.items,
        correctOptionId,
      });
    } else if (type === 'ms') {
      const opts = validateOptions(raw.options, `${prefix}.options`, 2);
      if (!opts.ok) return opts;
      if (!Array.isArray(raw.correctOptionIds) || raw.correctOptionIds.length === 0) {
        return {
          ok: false,
          error: `${prefix}.correctOptionIds must be a non-empty array`,
        };
      }
      const optionIds = new Set(opts.items.map((o) => o.id));
      const seenCorrect = new Set<string>();
      const correctOptionIds: string[] = [];
      for (const rawCid of raw.correctOptionIds) {
        const cid = typeof rawCid === 'string' ? rawCid.trim() : '';
        if (!cid || !optionIds.has(cid)) {
          return {
            ok: false,
            error: `${prefix}.correctOptionIds contains invalid option id "${String(rawCid)}"`,
          };
        }
        if (seenCorrect.has(cid)) {
          return {
            ok: false,
            error: `${prefix}.correctOptionIds contains duplicate id "${cid}"`,
          };
        }
        seenCorrect.add(cid);
        correctOptionIds.push(cid);
      }
      questions.push({
        id,
        type: 'ms',
        prompt,
        points,
        options: opts.items,
        correctOptionIds,
      });
    } else if (type === 'matching') {
      const left = validateOptions(raw.leftItems, `${prefix}.leftItems`, 2);
      if (!left.ok) return left;
      const right = validateOptions(raw.rightItems, `${prefix}.rightItems`, 2);
      if (!right.ok) return right;
      if (!isPlainObject(raw.correctPairs)) {
        return { ok: false, error: `${prefix}.correctPairs must be an object` };
      }

      const leftIds = new Set(left.items.map((l) => l.id));
      const rightIds = new Set(right.items.map((r) => r.id));
      const pairKeys = Object.keys(raw.correctPairs);

      for (const key of pairKeys) {
        if (!leftIds.has(key)) {
          return {
            ok: false,
            error: `${prefix}.correctPairs contains unknown left id "${key}"`,
          };
        }
      }

      const correctPairs: Record<string, string> = {};
      for (const leftItem of left.items) {
        const rawTarget = raw.correctPairs[leftItem.id];
        const target = typeof rawTarget === 'string' ? rawTarget.trim() : '';
        if (!target || !rightIds.has(target)) {
          return {
            ok: false,
            error: `${prefix}.correctPairs["${leftItem.id}"] must reference a valid rightItem id`,
          };
        }
        correctPairs[leftItem.id] = target;
      }

      questions.push({
        id,
        type: 'matching',
        prompt,
        points,
        leftItems: left.items,
        rightItems: right.items,
        correctPairs,
      });
    } else if (type === 'short_answer') {
      const rubricRaw = typeof raw.rubric === 'string' ? raw.rubric.trim() : '';
      const q: ShortAnswerQuestion = {
        id,
        type: 'short_answer',
        prompt,
        points,
      };
      if (rubricRaw) {
        q.rubric = rubricRaw;
      }
      hasShortAnswer = true;
      questions.push(q);
    } else {
      return {
        ok: false,
        error: `${prefix}.type must be one of mc, ms, matching, short_answer`,
      };
    }
  }

  return { ok: true, questions, hasShortAnswer };
}

/**
 * Safely parse stored `questions_json` from D1.
 */
export function parseQuestionsJson(json: string): QuizQuestion[] {
  try {
    const parsed = JSON.parse(json);
    const validated = validateQuizQuestions(parsed);
    return validated.ok ? validated.questions : [];
  } catch {
    return [];
  }
}

/**
 * Deterministic string hash (FNV-1a 32-bit).
 */
function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic PRNG (Mulberry32).
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const copy = items.slice();
  const rng = mulberry32(hashString(seedStr));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * SECURITY CRITICAL: Strip all answer keys and grading rubrics before sending
 * quiz questions to public student endpoints.
 * Constructs fresh plain objects containing ONLY allowed public fields.
 */
export function stripAnswerKeys(
  questions: QuizQuestion[],
  seed: string | number = 'quiz',
): PublicQuizQuestion[] {
  return questions.map((q) => {
    if (q.type === 'mc') {
      return {
        id: q.id,
        type: 'mc',
        prompt: q.prompt,
        points: q.points,
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
      };
    }
    if (q.type === 'ms') {
      return {
        id: q.id,
        type: 'ms',
        prompt: q.prompt,
        points: q.points,
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
      };
    }
    if (q.type === 'matching') {
      const rightCopy = q.rightItems.map((r) => ({ id: r.id, text: r.text }));
      const shuffled = deterministicShuffle(rightCopy, `${seed}:${q.id}`);
      if (
        shuffled.length >= 2 &&
        q.leftItems.length === shuffled.length &&
        q.leftItems.every((l, idx) => q.correctPairs[l.id] === shuffled[idx].id)
      ) {
        const tmp = shuffled[0];
        shuffled[0] = shuffled[1];
        shuffled[1] = tmp;
      }
      return {
        id: q.id,
        type: 'matching',
        prompt: q.prompt,
        points: q.points,
        leftItems: q.leftItems.map((l) => ({ id: l.id, text: l.text })),
        rightItems: shuffled,
      };
    }
    return {
      id: q.id,
      type: 'short_answer',
      prompt: q.prompt,
      points: q.points,
    };
  });
}

/**
 * Deterministic Edge scorer for MC, MS (partial credit with anti-guess floor),
 * Matching (proportional credit), and Short Answer (marks PENDING_AI).
 */
export function scoreQuizSubmission(
  questions: QuizQuestion[],
  answers: QuizAnswers,
  maxScore = 100,
): ScoreResult {
  const safeAnswers = isPlainObject(answers) ? answers : {};
  let totalPossiblePoints = 0;
  let earnedObjectivePoints = 0;
  let hasShortAnswer = false;
  const perQuestionEarned: Record<string, number> = {};

  for (const q of questions) {
    totalPossiblePoints += q.points;
    const ans = safeAnswers[q.id];
    let earned = 0;

    if (q.type === 'mc') {
      if (typeof ans === 'string' && ans === q.correctOptionId) {
        earned = q.points;
      }
    } else if (q.type === 'ms') {
      const picked = Array.isArray(ans)
        ? Array.from(new Set(ans.filter((v): v is string => typeof v === 'string')))
        : [];
      const correctSet = new Set(q.correctOptionIds);
      let correctPicked = 0;
      let wrongPicked = 0;
      for (const id of picked) {
        if (correctSet.has(id)) {
          correctPicked++;
        } else {
          wrongPicked++;
        }
      }
      const ratio = correctSet.size > 0
        ? Math.max(0, (correctPicked - wrongPicked) / correctSet.size)
        : 0;
      earned = ratio * q.points;
    } else if (q.type === 'matching') {
      const entries = Object.entries(q.correctPairs);
      const ansObj = isPlainObject(ans) ? ans : {};
      let correctPairsCount = 0;
      for (const [leftId, rightId] of entries) {
        if (ansObj[leftId] === rightId) {
          correctPairsCount++;
        }
      }
      earned = entries.length > 0 ? (correctPairsCount / entries.length) * q.points : 0;
    } else if (q.type === 'short_answer') {
      hasShortAnswer = true;
      earned = 0;
    }

    perQuestionEarned[q.id] = round2(earned);
    if (q.type !== 'short_answer') {
      earnedObjectivePoints += earned;
    }
  }

  const objectiveScore =
    totalPossiblePoints > 0
      ? round2((earnedObjectivePoints / totalPossiblePoints) * maxScore)
      : 0;

  const gradingStatus: 'AUTO_GRADED' | 'PENDING_AI' = hasShortAnswer
    ? 'PENDING_AI'
    : 'AUTO_GRADED';

  const finalScore = hasShortAnswer ? null : objectiveScore;

  return {
    objectiveScore,
    finalScore,
    gradingStatus,
    hasShortAnswer,
    earnedObjectivePoints: round2(earnedObjectivePoints),
    totalPossiblePoints: round2(totalPossiblePoints),
    perQuestionEarned,
  };
}

/**
 * Compute updated objective, short-answer (`ai_score`), and normalized final score
 * when a teacher manually grades short-answer items.
 */
export function computeManualGradedScores(
  questions: QuizQuestion[],
  answers: QuizAnswers,
  shortAnswerScores: Record<string, unknown>,
  maxScore = 100,
): { ok: true; result: ManualGradeResult } | { ok: false; error: string } {
  const shortQuestions = questions.filter(
    (q): q is ShortAnswerQuestion => q.type === 'short_answer',
  );

  let earnedShortAnswerPoints = 0;
  for (const q of shortQuestions) {
    const raw = shortAnswerScores[q.id];
    const num = Number(raw);
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(num) || num < 0 || num > q.points) {
      return {
        ok: false,
        error: `Score for short answer "${q.id}" must be between 0 and ${q.points}`,
      };
    }
    earnedShortAnswerPoints += num;
  }

  const base = scoreQuizSubmission(questions, answers, maxScore);
  // Use unrounded objective sum for precision before final rounding
  let rawObjective = 0;
  const safeAnswers = isPlainObject(answers) ? answers : {};
  for (const q of questions) {
    if (q.type === 'short_answer') continue;
    const ans = safeAnswers[q.id];
    if (q.type === 'mc') {
      if (typeof ans === 'string' && ans === q.correctOptionId) rawObjective += q.points;
    } else if (q.type === 'ms') {
      const picked = Array.isArray(ans)
        ? Array.from(new Set(ans.filter((v): v is string => typeof v === 'string')))
        : [];
      const correctSet = new Set(q.correctOptionIds);
      let c = 0;
      let w = 0;
      for (const id of picked) {
        if (correctSet.has(id)) c++;
        else w++;
      }
      rawObjective += correctSet.size > 0 ? Math.max(0, (c - w) / correctSet.size) * q.points : 0;
    } else if (q.type === 'matching') {
      const entries = Object.entries(q.correctPairs);
      const ansObj = isPlainObject(ans) ? ans : {};
      let c = 0;
      for (const [l, r] of entries) {
        if (ansObj[l] === r) c++;
      }
      rawObjective += entries.length > 0 ? (c / entries.length) * q.points : 0;
    }
  }

  const total = base.totalPossiblePoints;
  const objectiveScore = total > 0 ? round2((rawObjective / total) * maxScore) : 0;
  const aiScore = total > 0 ? round2((earnedShortAnswerPoints / total) * maxScore) : 0;
  const finalScore =
    total > 0
      ? Math.min(maxScore, round2(((rawObjective + earnedShortAnswerPoints) / total) * maxScore))
      : 0;

  return {
    ok: true,
    result: {
      objectiveScore,
      aiScore,
      finalScore,
      earnedObjectivePoints: round2(rawObjective),
      earnedShortAnswerPoints: round2(earnedShortAnswerPoints),
      totalPossiblePoints: total,
    },
  };
}

/**
 * Sync a graded quiz score into the unified `scores` ledger.
 */
export async function syncQuizScoreToLedger(
  db: DB,
  params: {
    assignment: {
      assessmentId: number | null;
      isRemedial: boolean;
      maxScoreCap: number | null;
    };
    studentId: number;
    finalScore: number | null;
  },
): Promise<{ synced: boolean; score?: number }> {
  const { assignment, studentId, finalScore } = params;
  if (assignment.assessmentId == null || finalScore == null) {
    return { synced: false };
  }

  const [assessment] = await db
    .select({
      id: assessments.id,
      passing_score: assessments.passing_score,
      max_score: assessments.max_score,
    })
    .from(assessments)
    .where(eq(assessments.id, assignment.assessmentId))
    .limit(1);

  if (!assessment) {
    return { synced: false };
  }

  const clampedScore = Math.min(
    assessment.max_score,
    Math.max(0, round2(finalScore)),
  );

  if (!assignment.isRemedial) {
    const isRemedialFlag = clampedScore < assessment.passing_score;
    await db
      .insert(scores)
      .values({
        assessment_id: assessment.id,
        student_id: studentId,
        raw_score: clampedScore,
        remedial_score: null,
        final_score: clampedScore,
        is_remedial: isRemedialFlag,
      })
      .onConflictDoUpdate({
        target: [scores.assessment_id, scores.student_id],
        set: {
          raw_score: clampedScore,
          remedial_score: null,
          final_score: clampedScore,
          is_remedial: isRemedialFlag,
        },
      });
  } else {
    const cap = assignment.maxScoreCap ?? assessment.passing_score;
    const cappedFinal = Math.min(clampedScore, cap);

    const [existing] = await db
      .select({
        id: scores.id,
        final_score: scores.final_score,
      })
      .from(scores)
      .where(
        and(
          eq(scores.assessment_id, assessment.id),
          eq(scores.student_id, studentId),
        ),
      )
      .limit(1);

    if (existing) {
      await db
        .update(scores)
        .set({
          remedial_score: clampedScore,
          final_score: Math.max(existing.final_score ?? 0, cappedFinal),
        })
        .where(eq(scores.id, existing.id));
    } else {
      await db.insert(scores).values({
        assessment_id: assessment.id,
        student_id: studentId,
        raw_score: 0,
        remedial_score: clampedScore,
        final_score: cappedFinal,
        is_remedial: true,
      });
    }
  }

  return { synced: true, score: clampedScore };
}

export interface VerifiedPublicQuizContext {
  assignment: typeof quizAssignments.$inferSelect;
  template: typeof quizTemplates.$inferSelect;
  classroom: { id: number; name: string; subject: string; grade_level: number };
  assessment: { id: number; title: string; max_score: number; passing_score: number } | null;
  student: typeof students.$inferSelect;
}

/**
 * Shared security gate for public student quiz endpoints (`/enter` and `/submit`).
 * Every error response includes `Cache-Control: private, no-store`.
 */
export async function verifyPublicQuizAccess(
  db: DB,
  code: string,
  body: Record<string, unknown>,
): Promise<
  | { ok: true; context: VerifiedPublicQuizContext }
  | { ok: false; response: Response }
> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) {
    return {
      ok: false,
      response: Response.json(
        { error: 'NOT_FOUND', code: 'NOT_FOUND', message: 'Kuis tidak ditemukan' },
        { status: 404, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const [row] = await db
    .select({
      assignment: quizAssignments,
      template: quizTemplates,
      classroom: {
        id: classrooms.id,
        name: classrooms.name,
        subject: classrooms.subject,
        grade_level: classrooms.grade_level,
      },
      assessment: {
        id: assessments.id,
        title: assessments.title,
        max_score: assessments.max_score,
        passing_score: assessments.passing_score,
      },
    })
    .from(quizAssignments)
    .innerJoin(quizTemplates, eq(quizAssignments.template_id, quizTemplates.id))
    .innerJoin(classrooms, eq(quizAssignments.classroom_id, classrooms.id))
    .leftJoin(assessments, eq(quizAssignments.assessment_id, assessments.id))
    .where(eq(quizAssignments.assignment_code, cleanCode))
    .limit(1);

  if (!row) {
    return {
      ok: false,
      response: Response.json(
        { error: 'NOT_FOUND', code: 'NOT_FOUND', message: 'Kuis tidak ditemukan' },
        { status: 404, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const { assignment } = row;
  if (
    !assignment.is_active ||
    (assignment.expires_at !== null && assignment.expires_at <= Date.now())
  ) {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'QUIZ_CLOSED',
          code: 'QUIZ_CLOSED',
          message: 'Sesi kuis sudah ditutup atau kedaluwarsa',
        },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const candidateToken = String(body?.accessToken ?? '').trim().toUpperCase();
  if (!candidateToken || candidateToken !== assignment.access_token.trim().toUpperCase()) {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'INVALID_TOKEN',
          code: 'INVALID_TOKEN',
          message: 'Token sesi kuis tidak sesuai',
        },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const nis = String(body?.nis ?? '').trim();
  const normalizedDob = parseBirthDate(String(body?.birthDate ?? ''));
  if (!nis) {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'INVALID_CREDENTIALS',
          code: 'INVALID_CREDENTIALS',
          message: 'NIS atau tanggal lahir tidak cocok',
        },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const [student] = await db
    .select()
    .from(students)
    .where(eq(students.nis, nis))
    .limit(1);

  if (!student) {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'INVALID_CREDENTIALS',
          code: 'INVALID_CREDENTIALS',
          message: 'NIS atau tanggal lahir tidak cocok',
        },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  if (!student.birth_date || student.birth_date.trim() === '') {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'DOB_NOT_CONFIGURED',
          code: 'DOB_NOT_CONFIGURED',
          message: 'Tanggal lahir siswa belum diisi oleh guru. Silakan hubungi guru Anda.',
        },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const storedDob = parseBirthDate(student.birth_date) ?? student.birth_date.trim();
  if (!normalizedDob || storedDob !== normalizedDob) {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'INVALID_CREDENTIALS',
          code: 'INVALID_CREDENTIALS',
          message: 'NIS atau tanggal lahir tidak cocok',
        },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const [enrollment] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.classroom_id, assignment.classroom_id),
        eq(enrollments.student_id, student.id),
      ),
    )
    .limit(1);

  if (!enrollment) {
    return {
      ok: false,
      response: Response.json(
        {
          error: 'NOT_ENROLLED',
          code: 'NOT_ENROLLED',
          message: 'Anda tidak terdaftar di kelas ini',
        },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
  }

  return {
    ok: true,
    context: {
      assignment: row.assignment,
      template: row.template,
      classroom: row.classroom,
      assessment: row.assessment?.id ? row.assessment : null,
      student,
    },
  };
}
