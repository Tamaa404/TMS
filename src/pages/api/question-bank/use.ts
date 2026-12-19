import type { APIRoute } from 'astro';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { questionBank } from '../../../db/schema';
import {
  bankRowToQuizQuestion,
  chunkArray,
  type QuestionBankRow,
} from '../../../lib/questionBank';

const MAX_USE_IDS = 100;
const IN_ARRAY_CHUNK = 50;

/**
 * Snapshot-on-Import endpoint:
 * Copies selected question_bank items into standalone QuizQuestion objects with
 * freshly generated IDs (and remapped answer keys), while atomically incrementing
 * `usage_count` on each matched bank row.
 */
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 422 },
    );
  }

  const rawIds = body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return Response.json(
      { error: 'INVALID_IDS', message: 'ids must be a non-empty array of question IDs' },
      { status: 422 },
    );
  }

  const uniqueIds = Array.from(
    new Set(
      rawIds
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );

  if (uniqueIds.length === 0) {
    return Response.json(
      { error: 'INVALID_IDS', message: 'ids must contain at least one valid ID string' },
      { status: 422 },
    );
  }
  if (uniqueIds.length > MAX_USE_IDS) {
    return Response.json(
      { error: 'TOO_MANY_IDS', message: `Maximum ${MAX_USE_IDS} questions may be imported at once` },
      { status: 422 },
    );
  }

  const user = locals.user;
  const db = createDb(locals.runtime.env.TMS_DB);
  const accessClause = or(
    eq(questionBank.owner_id, user.id),
    eq(questionBank.visibility, 'mgmp'),
  );

  const matchedRows: QuestionBankRow[] = [];
  for (const idChunk of chunkArray(uniqueIds, IN_ARRAY_CHUNK)) {
    const part = await db
      .select()
      .from(questionBank)
      .where(and(inArray(questionBank.id, idChunk), accessClause));
    matchedRows.push(...(part as QuestionBankRow[]));
  }

  if (matchedRows.length === 0) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'No accessible questions found for the given IDs' },
      { status: 404 },
    );
  }

  const byId = new Map(matchedRows.map((r) => [r.id, r]));
  const orderedRows = uniqueIds
    .map((id) => byId.get(id))
    .filter((r): r is QuestionBankRow => Boolean(r));
  const matchedIds = orderedRows.map((r) => r.id);

  // Atomically increment usage_count for all matched bank questions
  for (const idChunk of chunkArray(matchedIds, IN_ARRAY_CHUNK)) {
    await db
      .update(questionBank)
      .set({
        usage_count: sql`${questionBank.usage_count} + 1`,
      })
      .where(inArray(questionBank.id, idChunk));
  }

  // Generate independent snapshot copies with fresh IDs and remapped answer keys
  const snapshots = orderedRows.map((row) =>
    bankRowToQuizQuestion(row, { freshIds: true }),
  );

  return Response.json({
    imported: snapshots.length,
    bankIds: matchedIds,
    questions: snapshots,
  });
};
