import type { APIRoute } from 'astro';
import { and, desc, eq, or } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { learningObjectives, quizTemplates, users } from '../../../../db/schema';
import { parseQuestionsJson, validateQuizQuestions } from '../../../../lib/quiz';
import { isValidGradeLevel } from '../../../../lib/tp';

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

  const db = createDb(locals.runtime.env.TMS_DB);
  const visibilityClause = or(
    eq(quizTemplates.created_by, locals.user.id),
    eq(quizTemplates.is_shared, true),
  );

  const conditions = [visibilityClause];

  const gradeLevelParam =
    url.searchParams.get('gradeLevel') ?? url.searchParams.get('grade_level');
  if (gradeLevelParam !== null && gradeLevelParam.trim() !== '') {
    const gl = Number(gradeLevelParam);
    if (!isValidGradeLevel(gl)) {
      return Response.json(
        { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
        { status: 422 },
      );
    }
    conditions.push(eq(quizTemplates.grade_level, gl));
  }

  const tpIdParam = url.searchParams.get('tpId') ?? url.searchParams.get('tp_id');
  if (tpIdParam !== null && tpIdParam.trim() !== '') {
    const tpId = Number(tpIdParam);
    if (!Number.isInteger(tpId) || tpId <= 0) {
      return Response.json(
        { error: 'INVALID_TP', message: 'tpId must be a positive integer' },
        { status: 422 },
      );
    }
    conditions.push(eq(quizTemplates.tp_id, tpId));
  }

  const rows = await db
    .select({
      id: quizTemplates.id,
      createdBy: quizTemplates.created_by,
      gradeLevel: quizTemplates.grade_level,
      tpId: quizTemplates.tp_id,
      title: quizTemplates.title,
      questionsJson: quizTemplates.questions_json,
      hasShortAnswer: quizTemplates.has_short_answer,
      isShared: quizTemplates.is_shared,
      createdAt: quizTemplates.created_at,
      creatorDisplayName: users.display_name,
      creatorUsername: users.username,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
      tpDescription: learningObjectives.description,
    })
    .from(quizTemplates)
    .leftJoin(users, eq(quizTemplates.created_by, users.id))
    .leftJoin(learningObjectives, eq(quizTemplates.tp_id, learningObjectives.id))
    .where(conditions.length === 1 ? conditions[0] : and(...conditions))
    .orderBy(desc(quizTemplates.created_at), desc(quizTemplates.id));

  const payload = rows.map((row) => {
    const questions = parseQuestionsJson(row.questionsJson);
    return {
      id: row.id,
      createdBy: row.createdBy,
      creatorName: row.creatorDisplayName || row.creatorUsername || 'Unknown',
      gradeLevel: row.gradeLevel,
      tpId: row.tpId,
      tpCode: row.tpCode ?? null,
      tpElement: row.tpElement ?? null,
      tpDescription: row.tpDescription ?? null,
      title: row.title,
      questions,
      questionCount: questions.length,
      totalPoints: questions.reduce((s, q) => s + q.points, 0),
      hasShortAnswer: Boolean(row.hasShortAnswer),
      isShared: Boolean(row.isShared),
      createdAt: row.createdAt,
    };
  });

  return Response.json(payload);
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

  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 200) {
    return Response.json(
      { error: 'INVALID_TITLE', message: 'title must be 1–200 characters' },
      { status: 422 },
    );
  }

  const gradeLevel = Number(body?.gradeLevel ?? body?.grade_level);
  if (!isValidGradeLevel(gradeLevel)) {
    return Response.json(
      { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
      { status: 422 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  let tpId: number | null = null;
  const tpRaw = body?.tpId !== undefined ? body.tpId : body?.tp_id;
  if (tpRaw !== undefined && tpRaw !== null && String(tpRaw).trim() !== '') {
    const parsedTp = Number(tpRaw);
    if (!Number.isInteger(parsedTp) || parsedTp <= 0) {
      return Response.json(
        { error: 'INVALID_TP', message: 'tpId must be a positive integer' },
        { status: 422 },
      );
    }
    const [tpRow] = await db
      .select({ id: learningObjectives.id })
      .from(learningObjectives)
      .where(eq(learningObjectives.id, parsedTp))
      .limit(1);
    if (!tpRow) {
      return Response.json(
        { error: 'INVALID_TP', message: 'Learning objective not found' },
        { status: 422 },
      );
    }
    tpId = tpRow.id;
  }

  const rawQuestions =
    body?.questions !== undefined
      ? body.questions
      : typeof body?.questions_json === 'string'
        ? (() => {
            try {
              return JSON.parse(body.questions_json);
            } catch {
              return null;
            }
          })()
        : undefined;

  const validated = validateQuizQuestions(rawQuestions);
  if (!validated.ok) {
    return Response.json(
      { error: 'INVALID_QUESTIONS', message: validated.error },
      { status: 422 },
    );
  }

  const isSharedRaw = body?.isShared !== undefined ? body.isShared : body?.is_shared;
  const isShared = isSharedRaw === undefined ? true : Boolean(isSharedRaw);

  const [created] = await db
    .insert(quizTemplates)
    .values({
      created_by: locals.user.id,
      grade_level: gradeLevel,
      tp_id: tpId,
      title,
      questions_json: JSON.stringify(validated.questions),
      has_short_answer: validated.hasShortAnswer,
      is_shared: isShared,
      created_at: Date.now(),
    })
    .returning();

  return Response.json(
    {
      id: created.id,
      createdBy: created.created_by,
      creatorName: locals.user.displayName || locals.user.username,
      gradeLevel: created.grade_level,
      tpId: created.tp_id,
      title: created.title,
      questions: validated.questions,
      questionCount: validated.questions.length,
      totalPoints: validated.questions.reduce((s, q) => s + q.points, 0),
      hasShortAnswer: Boolean(created.has_short_answer),
      isShared: Boolean(created.is_shared),
      createdAt: created.created_at,
    },
    { status: 201 },
  );
};
