import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../../../db/client';
import { quizTemplates } from '../../../../../db/schema';
import { parseQuestionsJson } from '../../../../../lib/quiz';

export const POST: APIRoute = async ({ locals, params, request }) => {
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

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid template ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [source] = await db
    .select()
    .from(quizTemplates)
    .where(eq(quizTemplates.id, id))
    .limit(1);

  if (!source) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz template not found' },
      { status: 404 },
    );
  }

  if (
    locals.user.role !== 'ADMIN' &&
    source.created_by !== locals.user.id &&
    !source.is_shared
  ) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'You cannot clone a private template owned by another teacher' },
      { status: 403 },
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const rawText = await request.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText) as Record<string, unknown>;
    }
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 422 },
    );
  }

  const customTitle = typeof body?.title === 'string' ? body.title.trim() : '';
  const clonedTitle = customTitle || `${source.title} (Salinan)`;
  const isShared = body?.isShared !== undefined ? Boolean(body.isShared) : false;

  const [cloned] = await db
    .insert(quizTemplates)
    .values({
      created_by: locals.user.id,
      grade_level: source.grade_level,
      tp_id: source.tp_id,
      title: clonedTitle.slice(0, 200),
      questions_json: source.questions_json,
      has_short_answer: source.has_short_answer,
      is_shared: isShared,
      created_at: Date.now(),
    })
    .returning();

  const questions = parseQuestionsJson(cloned.questions_json);
  return Response.json(
    {
      id: cloned.id,
      createdBy: cloned.created_by,
      creatorName: locals.user.displayName || locals.user.username,
      gradeLevel: cloned.grade_level,
      tpId: cloned.tp_id,
      title: cloned.title,
      questions,
      questionCount: questions.length,
      totalPoints: questions.reduce((s, q) => s + q.points, 0),
      hasShortAnswer: Boolean(cloned.has_short_answer),
      isShared: Boolean(cloned.is_shared),
      createdAt: cloned.created_at,
    },
    { status: 201 },
  );
};
