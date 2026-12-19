import type { APIRoute } from 'astro';
import { and, asc, desc, eq, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { questionBank, users } from '../../../db/schema';
import {
  escapeLikePattern,
  isValidDifficulty,
  isValidQuestionGradeLevel,
  isValidQuestionType,
  serializeQuestionBankRow,
  shuffleArray,
  validateQuestionBankInput,
  type QuestionBankRow,
} from '../../../lib/questionBank';

export const GET: APIRoute = async ({ locals, url }) => {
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

  const user = locals.user;
  const db = createDb(locals.runtime.env.TMS_DB);

  // Scope filter: 'mine' | 'mgmp' | 'all' (default 'all')
  const scopeRaw = (url.searchParams.get('scope') ?? 'all').trim().toLowerCase();
  if (scopeRaw !== 'mine' && scopeRaw !== 'mgmp' && scopeRaw !== 'all') {
    return Response.json(
      { error: 'INVALID_SCOPE', message: "scope must be 'mine', 'mgmp', or 'all'" },
      { status: 422 },
    );
  }

  const scopeClause =
    scopeRaw === 'mine'
      ? eq(questionBank.owner_id, user.id)
      : scopeRaw === 'mgmp'
        ? eq(questionBank.visibility, 'mgmp')
        : or(eq(questionBank.owner_id, user.id), eq(questionBank.visibility, 'mgmp'));

  const conditions: SQL[] = [scopeClause!];

  // Topic filter
  const topicParam = (url.searchParams.get('topic') ?? '').trim();
  if (topicParam) {
    conditions.push(eq(questionBank.topic, topicParam));
  }

  // Difficulty filter
  const diffParam = (url.searchParams.get('difficulty') ?? '').trim().toLowerCase();
  if (diffParam) {
    if (!isValidDifficulty(diffParam)) {
      return Response.json(
        { error: 'INVALID_DIFFICULTY', message: "difficulty must be 'mudah', 'sedang', or 'sulit'" },
        { status: 422 },
      );
    }
    conditions.push(eq(questionBank.difficulty, diffParam));
  }

  // Question type filter
  const typeParam = (
    url.searchParams.get('question_type') ??
    url.searchParams.get('questionType') ??
    ''
  ).trim();
  if (typeParam) {
    if (!isValidQuestionType(typeParam)) {
      return Response.json(
        {
          error: 'INVALID_QUESTION_TYPE',
          message: "question_type must be 'mc', 'ms', 'matching', or 'short_answer'",
        },
        { status: 422 },
      );
    }
    conditions.push(eq(questionBank.question_type, typeParam));
  }

  // Grade level filter
  const gradeParam = (
    url.searchParams.get('grade_level') ??
    url.searchParams.get('gradeLevel') ??
    ''
  ).trim();
  if (gradeParam) {
    if (!isValidQuestionGradeLevel(gradeParam)) {
      return Response.json(
        { error: 'INVALID_GRADE_LEVEL', message: "grade_level must be '7', '8', or '9'" },
        { status: 422 },
      );
    }
    conditions.push(eq(questionBank.grade_level, gradeParam));
  }

  // Keyword search on prompt, tags, or topic
  const qParam = (url.searchParams.get('q') ?? '').trim();
  if (qParam) {
    const pattern = escapeLikePattern(qParam);
    const searchClause = or(
      sql`lower(${questionBank.prompt}) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(${questionBank.tags}) LIKE ${pattern} ESCAPE '\\'`,
      sql`lower(${questionBank.topic}) LIKE ${pattern} ESCAPE '\\'`,
    );
    if (searchClause) conditions.push(searchClause);
  }

  // Optional excludeIds (for random draw without duplicating already picked items)
  const excludeIdsParam = (url.searchParams.get('excludeIds') ?? '').trim();
  if (excludeIdsParam) {
    const excludeIds = excludeIdsParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);
    if (excludeIds.length > 0) {
      conditions.push(notInArray(questionBank.id, excludeIds));
    }
  }

  const whereClause = conditions.length === 1 ? conditions[0] : and(...conditions);

  // Random draw mode ("Acak N Soal")
  const randomParam = url.searchParams.get('random');
  if (randomParam !== null && randomParam.trim() !== '') {
    const count = Number(randomParam);
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      return Response.json(
        { error: 'INVALID_RANDOM', message: 'random must be an integer between 1 and 100' },
        { status: 422 },
      );
    }

    const matchingRows = await db
      .select({
        bank: questionBank,
        ownerDisplayName: users.display_name,
        ownerUsername: users.username,
      })
      .from(questionBank)
      .leftJoin(users, eq(questionBank.owner_id, users.id))
      .where(whereClause);

    const picked = shuffleArray(matchingRows).slice(0, count);
    const items = picked.map((row) =>
      serializeQuestionBankRow(
        row.bank as QuestionBankRow,
        row.ownerDisplayName || row.ownerUsername || 'Unknown',
      ),
    );

    return Response.json({
      items,
      totalAvailable: matchingRows.length,
      requested: count,
    });
  }

  // Paginated list mode
  const pageRaw = url.searchParams.get('page');
  const limitRaw = url.searchParams.get('limit');
  const page = pageRaw !== null && pageRaw.trim() !== '' ? Number(pageRaw) : 1;
  const limit = limitRaw !== null && limitRaw.trim() !== '' ? Number(limitRaw) : 20;

  if (!Number.isInteger(page) || page < 1) {
    return Response.json(
      { error: 'INVALID_PAGE', message: 'page must be a positive integer' },
      { status: 422 },
    );
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return Response.json(
      { error: 'INVALID_LIMIT', message: 'limit must be an integer between 1 and 100' },
      { status: 422 },
    );
  }

  const offset = (page - 1) * limit;

  const [countResult] = await db
    .select({ total: sql<number>`count(*)` })
    .from(questionBank)
    .where(whereClause);

  const total = Number(countResult?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const rows = await db
    .select({
      bank: questionBank,
      ownerDisplayName: users.display_name,
      ownerUsername: users.username,
    })
    .from(questionBank)
    .leftJoin(users, eq(questionBank.owner_id, users.id))
    .where(whereClause)
    .orderBy(desc(questionBank.updated_at), desc(questionBank.created_at))
    .limit(limit)
    .offset(offset);

  const topicRows = await db
    .selectDistinct({ topic: questionBank.topic })
    .from(questionBank)
    .where(or(eq(questionBank.owner_id, user.id), eq(questionBank.visibility, 'mgmp')))
    .orderBy(asc(questionBank.topic));

  const items = rows.map((row) =>
    serializeQuestionBankRow(
      row.bank as QuestionBankRow,
      row.ownerDisplayName || row.ownerUsername || 'Unknown',
    ),
  );

  return Response.json({
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages,
    },
    topics: topicRows.map((t) => t.topic).filter(Boolean),
  });
};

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

  const validated = validateQuestionBankInput(body);
  if (!validated.ok) {
    return Response.json(
      { error: 'VALIDATION_FAILED', message: validated.error },
      { status: 422 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const now = Date.now();
  const id = crypto.randomUUID();

  const [created] = await db
    .insert(questionBank)
    .values({
      id,
      owner_id: locals.user.id,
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
    })
    .returning();

  return Response.json(
    serializeQuestionBankRow(
      created as QuestionBankRow,
      locals.user.displayName || locals.user.username,
    ),
    { status: 201 },
  );
};
