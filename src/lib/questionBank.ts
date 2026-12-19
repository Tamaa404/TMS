/**
 * Reusable Question Bank (Bank Data Soal) — shared constants, DTO types,
 * strict validators aligned with `src/lib/quiz.ts`, snapshot conversion with
 * fresh ID remapping, TSV parser, and D1-safe helpers.
 */

import {
  validateQuizQuestions,
  type MatchingQuestion,
  type McQuestion,
  type MsQuestion,
  type QuizOption,
  type QuizQuestion,
  type ShortAnswerQuestion,
} from './quiz';
import type { TpElement } from './tp';

export const QUESTION_BANK_TOPICS = [
  'Berpikir Komputasional',
  'TIK',
  'Sistem Komputer',
  'Jaringan',
  'Algoritma',
  'Analisis Data',
  'Dampak Sosial Informatika',
  'Praktik Lintas Bidang',
] as const;

export const TP_ELEMENT_TO_TOPIC: Record<TpElement, string> = {
  BK: 'Berpikir Komputasional',
  TIK: 'TIK',
  SK: 'Sistem Komputer',
  JKI: 'Jaringan',
  AD: 'Analisis Data',
  AP: 'Algoritma',
  DSI: 'Dampak Sosial Informatika',
  PLB: 'Praktik Lintas Bidang',
};

export const QUESTION_DIFFICULTIES = ['mudah', 'sedang', 'sulit'] as const;
export type QuestionDifficulty = (typeof QUESTION_DIFFICULTIES)[number];

export const QUESTION_VISIBILITIES = ['private', 'mgmp'] as const;
export type QuestionVisibility = (typeof QUESTION_VISIBILITIES)[number];

export const QUESTION_TYPES = ['mc', 'ms', 'matching', 'short_answer'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_GRADE_LEVELS = ['7', '8', '9'] as const;
export type QuestionGradeLevel = (typeof QUESTION_GRADE_LEVELS)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mc: 'Pilihan Ganda',
  ms: 'Pilihan Majemuk',
  matching: 'Menjodohkan',
  short_answer: 'Isian Singkat',
};

export const DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  mudah: 'Mudah',
  sedang: 'Sedang',
  sulit: 'Sulit',
};

/** Max rows per D1 INSERT statement (15 columns * 5 rows = 75 <= 100 bind params). */
export const D1_QUESTION_BANK_INSERT_CHUNK = 5;

export interface QuestionBankRow {
  id: string;
  owner_id: string;
  visibility: QuestionVisibility;
  grade_level: string | null;
  topic: string;
  difficulty: QuestionDifficulty;
  question_type: QuestionType;
  prompt: string;
  options_json: string | null;
  answer_key_json: string;
  points: number;
  tags: string;
  usage_count: number;
  created_at: number;
  updated_at: number;
}

export interface QuestionBankItem {
  id: string;
  ownerId: string;
  ownerName: string;
  visibility: QuestionVisibility;
  gradeLevel: string;
  topic: string;
  difficulty: QuestionDifficulty;
  questionType: QuizQuestion['type'];
  prompt: string;
  optionsJson: string | null;
  answerKeyJson: string;
  question: QuizQuestion;
  points: number;
  tags: string;
  usageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ValidatedQuestionBankRecord {
  visibility: QuestionVisibility;
  grade_level: string;
  topic: string;
  difficulty: QuestionDifficulty;
  question_type: QuestionType;
  prompt: string;
  options_json: string | null;
  answer_key_json: string;
  points: number;
  tags: string;
}

export interface TsvDefaultMetadata {
  topic?: string;
  difficulty?: QuestionDifficulty;
  gradeLevel?: string;
  visibility?: QuestionVisibility;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tryParseJson(value: unknown): { ok: true; value: unknown } | { ok: false } {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(trimmed) };
    } catch {
      return { ok: false };
    }
  }
  if (value !== undefined && value !== null && typeof value === 'object') {
    return { ok: true, value };
  }
  return { ok: false };
}

export function isValidDifficulty(value: unknown): value is QuestionDifficulty {
  return (
    typeof value === 'string' &&
    (QUESTION_DIFFICULTIES as readonly string[]).includes(value)
  );
}

export function isValidVisibility(value: unknown): value is QuestionVisibility {
  return (
    typeof value === 'string' &&
    (QUESTION_VISIBILITIES as readonly string[]).includes(value)
  );
}

export function isValidQuestionType(value: unknown): value is QuestionType {
  return (
    typeof value === 'string' &&
    (QUESTION_TYPES as readonly string[]).includes(value)
  );
}

export function isValidQuestionGradeLevel(value: unknown): value is QuestionGradeLevel {
  return (
    typeof value === 'string' &&
    (QUESTION_GRADE_LEVELS as readonly string[]).includes(value)
  );
}

/**
 * Generate a short random identifier suitable for quiz question / option IDs.
 */
export function makeQuestionUid(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

/**
 * Convert a validated `QuizQuestion` into canonical `question_bank` JSON columns.
 */
export function quizQuestionToBankFields(q: QuizQuestion): {
  question_type: QuestionType;
  prompt: string;
  options_json: string | null;
  answer_key_json: string;
  points: number;
} {
  const points = Math.max(1, Math.round(q.points));
  if (q.type === 'mc') {
    return {
      question_type: 'mc',
      prompt: q.prompt,
      options_json: JSON.stringify(q.options),
      answer_key_json: JSON.stringify({ correctOptionId: q.correctOptionId }),
      points,
    };
  }
  if (q.type === 'ms') {
    return {
      question_type: 'ms',
      prompt: q.prompt,
      options_json: JSON.stringify(q.options),
      answer_key_json: JSON.stringify({ correctOptionIds: q.correctOptionIds }),
      points,
    };
  }
  if (q.type === 'matching') {
    return {
      question_type: 'matching',
      prompt: q.prompt,
      options_json: JSON.stringify({
        leftItems: q.leftItems,
        rightItems: q.rightItems,
      }),
      answer_key_json: JSON.stringify({ correctPairs: q.correctPairs }),
      points,
    };
  }
  return {
    question_type: 'short_answer',
    prompt: q.prompt,
    options_json: null,
    answer_key_json: JSON.stringify({ rubric: q.rubric ?? '' }),
    points,
  };
}

/**
 * Strictly validate an untrusted create/update payload for `question_bank`.
 * Accepts either structured quiz fields (`options`, `correctOptionId`, etc.)
 * OR raw `options_json`/`answer_key_json` (as strings or objects).
 */
export function validateQuestionBankInput(
  raw: Record<string, unknown>,
):
  | { ok: true; data: ValidatedQuestionBankRecord; question: QuizQuestion }
  | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Payload must be a JSON object' };
  }

  // Visibility
  const visRaw = raw.visibility !== undefined ? raw.visibility : 'private';
  const visibilityStr = typeof visRaw === 'string' ? visRaw.trim().toLowerCase() : '';
  if (!isValidVisibility(visibilityStr)) {
    return { ok: false, error: "visibility must be 'private' or 'mgmp'" };
  }

  // Grade level
  const glRaw =
    raw.gradeLevel !== undefined
      ? raw.gradeLevel
      : raw.grade_level !== undefined
        ? raw.grade_level
        : '8';
  const gradeLevelStr =
    typeof glRaw === 'number' && Number.isInteger(glRaw)
      ? String(glRaw)
      : typeof glRaw === 'string'
        ? glRaw.trim()
        : '';
  if (!isValidQuestionGradeLevel(gradeLevelStr)) {
    return { ok: false, error: "grade_level must be '7', '8', or '9'" };
  }

  // Topic
  const topic = typeof raw.topic === 'string' ? raw.topic.trim() : '';
  if (!topic || topic.length > 100) {
    return { ok: false, error: 'topic is required and must be 1–100 characters' };
  }

  // Difficulty
  const diffRaw = raw.difficulty !== undefined ? raw.difficulty : 'sedang';
  const difficultyStr = typeof diffRaw === 'string' ? diffRaw.trim().toLowerCase() : '';
  if (!isValidDifficulty(difficultyStr)) {
    return { ok: false, error: "difficulty must be 'mudah', 'sedang', or 'sulit'" };
  }

  // Question type
  const typeRaw =
    raw.questionType !== undefined
      ? raw.questionType
      : raw.question_type !== undefined
        ? raw.question_type
        : raw.type;
  const questionType = typeof typeRaw === 'string' ? typeRaw.trim() : '';
  if (!isValidQuestionType(questionType)) {
    return {
      ok: false,
      error: "question_type must be one of 'mc', 'ms', 'matching', 'short_answer'",
    };
  }

  // Prompt
  const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
  if (!prompt) {
    return { ok: false, error: 'prompt is required' };
  }

  // Points (positive integer, default 10)
  const pointsRaw = raw.points !== undefined && raw.points !== null && raw.points !== '' ? Number(raw.points) : 10;
  if (!Number.isInteger(pointsRaw) || pointsRaw <= 0 || pointsRaw > 1000) {
    return { ok: false, error: 'points must be a positive integer between 1 and 1000' };
  }

  // Tags
  const tagsRaw = raw.tags !== undefined && raw.tags !== null ? raw.tags : '';
  if (typeof tagsRaw !== 'string' && !Array.isArray(tagsRaw)) {
    return { ok: false, error: 'tags must be a string' };
  }
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter(Boolean)
        .join(', ')
    : tagsRaw.trim();
  if (tags.length > 300) {
    return { ok: false, error: 'tags must be at most 300 characters' };
  }

  // Resolve options_json / answer_key_json OR structured fields
  const rawOptionsField =
    raw.options_json !== undefined ? raw.options_json : raw.optionsJson;
  const rawAnswerField =
    raw.answer_key_json !== undefined ? raw.answer_key_json : raw.answerKeyJson;

  const candidateId =
    typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : 'qb_tmp';

  let candidate: Record<string, unknown>;

  if (questionType === 'mc') {
    let options: unknown = raw.options;
    if (options === undefined && rawOptionsField !== undefined && rawOptionsField !== null) {
      const parsed = tryParseJson(rawOptionsField);
      if (!parsed.ok) {
        return { ok: false, error: 'options_json must be valid JSON' };
      }
      options = parsed.value;
    }

    let correctOptionId: unknown = raw.correctOptionId;
    if (correctOptionId === undefined && rawAnswerField !== undefined && rawAnswerField !== null) {
      const parsed = tryParseJson(rawAnswerField);
      if (parsed.ok && isPlainObject(parsed.value)) {
        correctOptionId = parsed.value.correctOptionId;
      } else if (typeof rawAnswerField === 'string') {
        return { ok: false, error: 'answer_key_json must be valid JSON object containing correctOptionId' };
      }
    }

    candidate = {
      id: candidateId,
      type: 'mc',
      prompt,
      points: pointsRaw,
      options,
      correctOptionId,
    };
  } else if (questionType === 'ms') {
    let options: unknown = raw.options;
    if (options === undefined && rawOptionsField !== undefined && rawOptionsField !== null) {
      const parsed = tryParseJson(rawOptionsField);
      if (!parsed.ok) {
        return { ok: false, error: 'options_json must be valid JSON' };
      }
      options = parsed.value;
    }

    let correctOptionIds: unknown = raw.correctOptionIds;
    if (correctOptionIds === undefined && rawAnswerField !== undefined && rawAnswerField !== null) {
      const parsed = tryParseJson(rawAnswerField);
      if (parsed.ok && isPlainObject(parsed.value)) {
        correctOptionIds = parsed.value.correctOptionIds;
      } else if (typeof rawAnswerField === 'string') {
        return { ok: false, error: 'answer_key_json must be valid JSON object containing correctOptionIds' };
      }
    }

    candidate = {
      id: candidateId,
      type: 'ms',
      prompt,
      points: pointsRaw,
      options,
      correctOptionIds,
    };
  } else if (questionType === 'matching') {
    let leftItems: unknown = raw.leftItems;
    let rightItems: unknown = raw.rightItems;
    if (
      (leftItems === undefined || rightItems === undefined) &&
      rawOptionsField !== undefined &&
      rawOptionsField !== null
    ) {
      const parsed = tryParseJson(rawOptionsField);
      if (!parsed.ok || !isPlainObject(parsed.value)) {
        return {
          ok: false,
          error: 'options_json must be a valid JSON object containing leftItems and rightItems',
        };
      }
      if (leftItems === undefined) leftItems = parsed.value.leftItems;
      if (rightItems === undefined) rightItems = parsed.value.rightItems;
    }

    let correctPairs: unknown = raw.correctPairs;
    if (correctPairs === undefined && rawAnswerField !== undefined && rawAnswerField !== null) {
      const parsed = tryParseJson(rawAnswerField);
      if (parsed.ok && isPlainObject(parsed.value)) {
        correctPairs = parsed.value.correctPairs ?? parsed.value;
      } else {
        return {
          ok: false,
          error: 'answer_key_json must be a valid JSON object containing correctPairs',
        };
      }
    }

    candidate = {
      id: candidateId,
      type: 'matching',
      prompt,
      points: pointsRaw,
      leftItems,
      rightItems,
      correctPairs,
    };
  } else {
    let rubric: unknown = raw.rubric;
    if (rubric === undefined && rawAnswerField !== undefined && rawAnswerField !== null) {
      const parsed = tryParseJson(rawAnswerField);
      if (parsed.ok && isPlainObject(parsed.value)) {
        rubric = parsed.value.rubric ?? '';
      } else if (typeof rawAnswerField === 'string') {
        return {
          ok: false,
          error: 'answer_key_json must be a valid JSON object (e.g. {"rubric":"..."})',
        };
      }
    }

    candidate = {
      id: candidateId,
      type: 'short_answer',
      prompt,
      points: pointsRaw,
      ...(typeof rubric === 'string' && rubric.trim() ? { rubric: rubric.trim() } : {}),
    };
  }

  const validated = validateQuizQuestions([candidate]);
  if (!validated.ok) {
    return { ok: false, error: validated.error.replace(/^questions\[0\]\.?/, '') || validated.error };
  }

  const question = validated.questions[0];
  const encoded = quizQuestionToBankFields(question);

  return {
    ok: true,
    question,
    data: {
      visibility: visibilityStr,
      grade_level: gradeLevelStr,
      topic,
      difficulty: difficultyStr,
      question_type: encoded.question_type,
      prompt: encoded.prompt,
      options_json: encoded.options_json,
      answer_key_json: encoded.answer_key_json,
      points: encoded.points,
      tags,
    },
  };
}

/**
 * Convert a stored `question_bank` row into a `QuizQuestion`.
 * When `freshIds: true` (used for Snapshot-on-Import), every question, option,
 * leftItem, and rightItem receives a freshly generated ID with answer keys remapped.
 */
export function bankRowToQuizQuestion(
  row: Pick<
    QuestionBankRow,
    'id' | 'question_type' | 'prompt' | 'options_json' | 'answer_key_json' | 'points'
  >,
  options: { freshIds?: boolean } = {},
): QuizQuestion {
  const freshIds = Boolean(options.freshIds);
  const qId = freshIds ? makeQuestionUid('q') : row.id;

  const parsedOptions = row.options_json ? tryParseJson(row.options_json) : { ok: false as const };
  const parsedAnswer = tryParseJson(row.answer_key_json);
  const answerObj = parsedAnswer.ok && isPlainObject(parsedAnswer.value) ? parsedAnswer.value : {};

  if (row.question_type === 'mc') {
    const rawOpts = parsedOptions.ok && Array.isArray(parsedOptions.value)
      ? (parsedOptions.value as QuizOption[])
      : [];
    const idMap = new Map<string, string>();
    const opts: QuizOption[] = rawOpts.map((o) => {
      const nextId = freshIds ? makeQuestionUid('opt') : o.id;
      idMap.set(o.id, nextId);
      return { id: nextId, text: o.text };
    });
    const origCorrect = typeof answerObj.correctOptionId === 'string' ? answerObj.correctOptionId : '';
    const q: McQuestion = {
      id: qId,
      type: 'mc',
      prompt: row.prompt,
      points: row.points,
      options: opts,
      correctOptionId: idMap.get(origCorrect) ?? opts[0]?.id ?? '',
    };
    return q;
  }

  if (row.question_type === 'ms') {
    const rawOpts = parsedOptions.ok && Array.isArray(parsedOptions.value)
      ? (parsedOptions.value as QuizOption[])
      : [];
    const idMap = new Map<string, string>();
    const opts: QuizOption[] = rawOpts.map((o) => {
      const nextId = freshIds ? makeQuestionUid('opt') : o.id;
      idMap.set(o.id, nextId);
      return { id: nextId, text: o.text };
    });
    const origIds = Array.isArray(answerObj.correctOptionIds)
      ? answerObj.correctOptionIds.filter((v): v is string => typeof v === 'string')
      : [];
    const mappedIds = origIds
      .map((id) => idMap.get(id))
      .filter((id): id is string => typeof id === 'string');
    const q: MsQuestion = {
      id: qId,
      type: 'ms',
      prompt: row.prompt,
      points: row.points,
      options: opts,
      correctOptionIds: mappedIds.length > 0 ? mappedIds : opts[0] ? [opts[0].id] : [],
    };
    return q;
  }

  if (row.question_type === 'matching') {
    const optObj = parsedOptions.ok && isPlainObject(parsedOptions.value) ? parsedOptions.value : {};
    const rawLeft = Array.isArray(optObj.leftItems) ? (optObj.leftItems as QuizOption[]) : [];
    const rawRight = Array.isArray(optObj.rightItems) ? (optObj.rightItems as QuizOption[]) : [];
    const leftMap = new Map<string, string>();
    const rightMap = new Map<string, string>();

    const leftItems: QuizOption[] = rawLeft.map((item) => {
      const nextId = freshIds ? makeQuestionUid('l') : item.id;
      leftMap.set(item.id, nextId);
      return { id: nextId, text: item.text };
    });
    const rightItems: QuizOption[] = rawRight.map((item) => {
      const nextId = freshIds ? makeQuestionUid('r') : item.id;
      rightMap.set(item.id, nextId);
      return { id: nextId, text: item.text };
    });

    const origPairs = isPlainObject(answerObj.correctPairs)
      ? (answerObj.correctPairs as Record<string, string>)
      : {};
    const correctPairs: Record<string, string> = {};
    for (const [origL, origR] of Object.entries(origPairs)) {
      const nextL = leftMap.get(origL);
      const nextR = rightMap.get(origR);
      if (nextL && nextR) {
        correctPairs[nextL] = nextR;
      }
    }

    const q: MatchingQuestion = {
      id: qId,
      type: 'matching',
      prompt: row.prompt,
      points: row.points,
      leftItems,
      rightItems,
      correctPairs,
    };
    return q;
  }

  const rubric = typeof answerObj.rubric === 'string' ? answerObj.rubric.trim() : '';
  const q: ShortAnswerQuestion = {
    id: qId,
    type: 'short_answer',
    prompt: row.prompt,
    points: row.points,
    ...(rubric ? { rubric } : {}),
  };
  return q;
}

/**
 * Serialize a D1 `question_bank` row + owner display name into the API DTO.
 */
export function serializeQuestionBankRow(
  row: QuestionBankRow,
  ownerName: string,
): QuestionBankItem {
  const question = bankRowToQuizQuestion(row, { freshIds: false });
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName,
    visibility: row.visibility === 'mgmp' ? 'mgmp' : 'private',
    gradeLevel: row.grade_level ?? '8',
    topic: row.topic,
    difficulty: isValidDifficulty(row.difficulty) ? row.difficulty : 'sedang',
    questionType: question.type,
    prompt: row.prompt,
    optionsJson: row.options_json,
    answerKeyJson: row.answer_key_json,
    question,
    points: row.points,
    tags: row.tags ?? '',
    usageCount: row.usage_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resolveOptionIdFromToken(token: string, options: QuizOption[]): string | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  // Match letter A..Z
  if (/^[A-Za-z]$/.test(trimmed)) {
    const idx = trimmed.toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      return options[idx].id;
    }
  }

  // Match 1-based index
  if (/^\d+$/.test(trimmed)) {
    const idx = Number(trimmed) - 1;
    if (idx >= 0 && idx < options.length) {
      return options[idx].id;
    }
  }

  // Match exact option id or text (case-insensitive)
  const lower = trimmed.toLowerCase();
  const byId = options.find((o) => o.id.toLowerCase() === lower);
  if (byId) return byId.id;

  const byText = options.find((o) => o.text.toLowerCase() === lower);
  if (byText) return byText.id;

  return null;
}

/**
 * Parse TSV-pasted bulk questions into candidate input objects for `validateQuestionBankInput`.
 *
 * Column layout (tab-separated):
 *   type | topic | difficulty | grade_level | points | prompt | options | answer_key | tags
 *
 * Header row is automatically skipped when col 0 is `type` or `tipe`.
 */
export function parseQuestionBankTsv(
  tsvText: string,
  defaults: TsvDefaultMetadata = {},
): { items: Record<string, unknown>[]; errors: { line: number; message: string }[] } {
  const lines = tsvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const items: Record<string, unknown>[] = [];
  const errors: { line: number; message: string }[] = [];

  const defaultTopic = defaults.topic?.trim() || 'Berpikir Komputasional';
  const defaultDifficulty = defaults.difficulty ?? 'sedang';
  const defaultGradeLevel = defaults.gradeLevel ?? '8';
  const defaultVisibility = defaults.visibility ?? 'private';

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    if (!rawLine.trim()) continue;

    const cols = rawLine.split('\t').map((c) => c.trim());
    const col0Lower = (cols[0] ?? '').toLowerCase();

    // Skip optional header line
    if (i === 0 && (col0Lower === 'type' || col0Lower === 'tipe' || col0Lower === 'question_type')) {
      continue;
    }

    const type = col0Lower;
    if (!isValidQuestionType(type)) {
      errors.push({
        line: lineNum,
        message: `Tipe soal tidak valid "${cols[0] ?? ''}" (gunakan: mc, ms, matching, short_answer)`,
      });
      continue;
    }

    const topic = cols[1] || defaultTopic;
    const difficulty = (cols[2] || defaultDifficulty).toLowerCase();
    const gradeLevel = cols[3] || defaultGradeLevel;
    const points = cols[4] ? Number(cols[4]) : 10;
    const prompt = cols[5] ?? '';
    const optionsRaw = cols[6] ?? '';
    const answerKeyRaw = cols[7] ?? '';
    const tags = cols[8] ?? '';

    if (!prompt) {
      errors.push({ line: lineNum, message: 'Kolom prompt (pertanyaan) wajib diisi' });
      continue;
    }

    if (!Number.isInteger(points) || points <= 0) {
      errors.push({ line: lineNum, message: `Poin tidak valid "${cols[4]}" (harus bilangan bulat positif)` });
      continue;
    }

    const base: Record<string, unknown> = {
      question_type: type,
      topic,
      difficulty,
      grade_level: gradeLevel,
      visibility: defaultVisibility,
      points,
      prompt,
      tags,
    };

    if (type === 'mc') {
      const optTexts = optionsRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      if (optTexts.length < 2) {
        errors.push({ line: lineNum, message: 'Soal MC membutuhkan minimal 2 opsi yang dipisah karakter |' });
        continue;
      }
      const options: QuizOption[] = optTexts.map((text, idx) => ({
        id: String.fromCharCode(97 + idx), // a, b, c, d...
        text,
      }));
      const correctOptionId = resolveOptionIdFromToken(answerKeyRaw, options);
      if (!correctOptionId) {
        errors.push({
          line: lineNum,
          message: `Kunci jawaban MC "${answerKeyRaw}" tidak cocok dengan opsi yang ada (gunakan A/B/C/D, angka, atau teks persis)`,
        });
        continue;
      }
      items.push({ ...base, options, correctOptionId });
    } else if (type === 'ms') {
      const optTexts = optionsRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      if (optTexts.length < 2) {
        errors.push({ line: lineNum, message: 'Soal MS membutuhkan minimal 2 opsi yang dipisah karakter |' });
        continue;
      }
      const options: QuizOption[] = optTexts.map((text, idx) => ({
        id: String.fromCharCode(97 + idx),
        text,
      }));
      const tokens = answerKeyRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (tokens.length === 0) {
        errors.push({
          line: lineNum,
          message: 'Soal MS membutuhkan minimal 1 kunci jawaban (contoh: A,C)',
        });
        continue;
      }
      const resolvedIds: string[] = [];
      let badToken: string | null = null;
      for (const tok of tokens) {
        const id = resolveOptionIdFromToken(tok, options);
        if (!id) {
          badToken = tok;
          break;
        }
        if (!resolvedIds.includes(id)) {
          resolvedIds.push(id);
        }
      }
      if (badToken) {
        errors.push({
          line: lineNum,
          message: `Kunci jawaban MS "${badToken}" tidak cocok dengan opsi yang ada`,
        });
        continue;
      }
      items.push({ ...base, options, correctOptionIds: resolvedIds });
    } else if (type === 'matching') {
      const pairTokens = optionsRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      const leftItems: QuizOption[] = [];
      const rightItems: QuizOption[] = [];
      const correctPairs: Record<string, string> = {};
      let parseErr: string | null = null;

      for (const tok of pairTokens) {
        const eqIdx = tok.indexOf('=');
        if (eqIdx === -1) {
          parseErr = `Pasangan menjodohkan "${tok}" harus memakai format Kiri=Kanan`;
          break;
        }
        const leftText = tok.slice(0, eqIdx).trim();
        const rightText = tok.slice(eqIdx + 1).trim();
        if (!rightText) {
          parseErr = `Sisi kanan pasangan "${tok}" tidak boleh kosong`;
          break;
        }
        const rId = `r${rightItems.length + 1}`;
        rightItems.push({ id: rId, text: rightText });
        if (leftText) {
          const lId = `l${leftItems.length + 1}`;
          leftItems.push({ id: lId, text: leftText });
          correctPairs[lId] = rId;
        }
      }

      if (parseErr) {
        errors.push({ line: lineNum, message: parseErr });
        continue;
      }
      if (leftItems.length < 2 || rightItems.length < 2) {
        errors.push({
          line: lineNum,
          message: 'Soal Menjodohkan membutuhkan minimal 2 pasangan Kiri=Kanan yang dipisah |',
        });
        continue;
      }
      items.push({ ...base, leftItems, rightItems, correctPairs });
    } else {
      items.push({
        ...base,
        ...(answerKeyRaw ? { rubric: answerKeyRaw } : {}),
      });
    }
  }

  return { items, errors };
}

/**
 * Escape `%`, `_`, and `\` for SQLite `LIKE ... ESCAPE '\'`.
 */
export function escapeLikePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, '\\$&').toLowerCase()}%`;
}

/**
 * Split an array into fixed-size chunks (for D1 parameter limits).
 */
export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * In-place-safe Fisher-Yates shuffle returning a new array.
 */
export function shuffleArray<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}
