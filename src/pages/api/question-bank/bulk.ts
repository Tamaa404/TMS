import type { APIRoute } from 'astro';
import { createDb } from '../../../db/client';
import { questionBank } from '../../../db/schema';
import {
  D1_QUESTION_BANK_INSERT_CHUNK,
  chunkArray,
  isValidDifficulty,
  isValidQuestionGradeLevel,
  isValidVisibility,
  parseQuestionBankTsv,
  serializeQuestionBankRow,
  validateQuestionBankInput,
  type QuestionBankRow,
  type TsvDefaultMetadata,
} from '../../../lib/questionBank';

const MAX_BULK_ITEMS = 200;

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) {
    return Response.json(
      { error: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401 },
    );
  }
  if (!locals.user.isActive) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Account is inactive' },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 422 },
    );
  }

  let rawItems: unknown[] = [];

  if (Array.isArray(body)) {
    rawItems = body;
  } else if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    if (obj.format === 'tsv' || typeof obj.tsv === 'string') {
      const tsvText = typeof obj.tsv === 'string' ? obj.tsv : '';
      if (!tsvText.trim()) {
        return Response.json(
          { error: 'EMPTY_TSV', message: 'tsv content cannot be empty' },
          { status: 422 },
        );
      }

      const rawDefaults =
        obj.defaults && typeof obj.defaults === 'object' && !Array.isArray(obj.defaults)
          ? (obj.defaults as Record<string, unknown>)
          : {};

      const defaults: TsvDefaultMetadata = {};
      if (typeof rawDefaults.topic === 'string' && rawDefaults.topic.trim()) {
        defaults.topic = rawDefaults.topic.trim();
      }
      if (typeof rawDefaults.difficulty === 'string' && rawDefaults.difficulty.trim()) {
        const d = rawDefaults.difficulty.trim().toLowerCase();
        if (!isValidDifficulty(d)) {
          return Response.json(
            { error: 'INVALID_DIFFICULTY', message: "defaults.difficulty must be 'mudah', 'sedang', or 'sulit'" },
            { status: 422 },
          );
        }
        defaults.difficulty = d;
      }
      if (rawDefaults.gradeLevel !== undefined || rawDefaults.grade_level !== undefined) {
        const gl = String(rawDefaults.gradeLevel ?? rawDefaults.grade_level ?? '').trim();
        if (gl) {
          if (!isValidQuestionGradeLevel(gl)) {
            return Response.json(
              { error: 'INVALID_GRADE_LEVEL', message: "defaults.gradeLevel must be '7', '8', or '9'" },
              { status: 422 },
            );
          }
          defaults.gradeLevel = gl;
        }
      }
      if (typeof rawDefaults.visibility === 'string' && rawDefaults.visibility.trim()) {
        const v = rawDefaults.visibility.trim().toLowerCase();
        if (!isValidVisibility(v)) {
          return Response.json(
            { error: 'INVALID_VISIBILITY', message: "defaults.visibility must be 'private' or 'mgmp'" },
            { status: 422 },
          );
        }
        defaults.visibility = v;
      }

      const parsed = parseQuestionBankTsv(tsvText, defaults);
      if (parsed.errors.length > 0) {
        return Response.json(
          {
            error: 'VALIDATION_FAILED',
            message: `${parsed.errors.length} baris TSV memiliki kesalahan format`,
            details: parsed.errors.map((e) => ({ index: e.line - 1, line: e.line, error: e.message })),
          },
          { status: 422 },
        );
      }
      rawItems = parsed.items;
    } else if (Array.isArray(obj.questions)) {
      rawItems = obj.questions;
    } else if (Array.isArray(obj.items)) {
      rawItems = obj.items;
    } else {
      return Response.json(
        {
          error: 'INVALID_PAYLOAD',
          message: 'Provide a JSON array of questions, { questions: [...] }, { items: [...] }, or { format: "tsv", tsv: "..." }',
        },
        { status: 422 },
      );
    }
  } else {
    return Response.json(
      { error: 'INVALID_PAYLOAD', message: 'Body must be a JSON array or object' },
      { status: 422 },
    );
  }

  if (rawItems.length === 0) {
    return Response.json(
      { error: 'EMPTY_BATCH', message: 'At least one question is required' },
      { status: 422 },
    );
  }
  if (rawItems.length > MAX_BULK_ITEMS) {
    return Response.json(
      { error: 'BATCH_TOO_LARGE', message: `Maximum ${MAX_BULK_ITEMS} questions per bulk import` },
      { status: 422 },
    );
  }

  const now = Date.now();
  const ownerId = locals.user.id;
  const rowsToInsert: (typeof questionBank.$inferInsert)[] = [];
  const errors: { index: number; error: string }[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    const validated = validateQuestionBankInput(raw as Record<string, unknown>);
    if (!validated.ok) {
      errors.push({ index: i, error: validated.error });
      continue;
    }
    rowsToInsert.push({
      id: crypto.randomUUID(),
      owner_id: ownerId,
      visibility: validated.data.visibility,
      grade_level: validated.data.grade_level,
      topic: validated.data.topic,
      difficulty: validated.data.difficulty,
      question_type: validated.data.question_type,
      prompt: validated.data.prompt,
      options_json: validated.data.options_json,
      answer_key_json: validated.data.answer_key_json,
      points: validated.data.points,
      tags: validated.data.tags,
      usage_count: 0,
      created_at: now,
      updated_at: now,
    });
  }

  if (errors.length > 0) {
    return Response.json(
      {
        error: 'VALIDATION_FAILED',
        message: `${errors.length} dari ${rawItems.length} soal gagal validasi`,
        details: errors,
      },
      { status: 422 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const inserted: (typeof questionBank.$inferSelect)[] = [];
  for (const chunk of chunkArray(rowsToInsert, D1_QUESTION_BANK_INSERT_CHUNK)) {
    const part = await db.insert(questionBank).values(chunk).returning();
    inserted.push(...part);
  }

  const ownerName = locals.user.displayName || locals.user.username;
  const items = inserted.map((row) =>
    serializeQuestionBankRow(row as QuestionBankRow, ownerName),
  );

  return Response.json(
    {
      created: inserted.length,
      items,
    },
    { status: 201 },
  );
};
