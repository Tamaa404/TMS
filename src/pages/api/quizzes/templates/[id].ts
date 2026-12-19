import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import {
  learningObjectives,
  quizAssignments,
  quizTemplates,
  users,
} from '../../../../db/schema';
import {
  getDrizzleErrorMessage,
  parseQuestionsJson,
  validateQuizQuestions,
} from '../../../../lib/quiz';
import { isValidGradeLevel } from '../../../../lib/tp';

export const GET: APIRoute = async ({ locals, params }) => {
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
  const [row] = await db
    .select({
      template: quizTemplates,
      creatorDisplayName: users.display_name,
      creatorUsername: users.username,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
      tpDescription: learningObjectives.description,
    })
    .from(quizTemplates)
    .leftJoin(users, eq(quizTemplates.created_by, users.id))
    .leftJoin(learningObjectives, eq(quizTemplates.tp_id, learningObjectives.id))
    .where(eq(quizTemplates.id, id))
    .limit(1);

  if (!row) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz template not found' },
      { status: 404 },
    );
  }

  const tpl = row.template;
  if (
    locals.user.role !== 'ADMIN' &&
    tpl.created_by !== locals.user.id &&
    !tpl.is_shared
  ) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'You do not have access to this template' },
      { status: 403 },
    );
  }

  const questions = parseQuestionsJson(tpl.questions_json);
  return Response.json({
    id: tpl.id,
    createdBy: tpl.created_by,
    creatorName: row.creatorDisplayName || row.creatorUsername || 'Unknown',
    gradeLevel: tpl.grade_level,
    tpId: tpl.tp_id,
    tpCode: row.tpCode ?? null,
    tpElement: row.tpElement ?? null,
    tpDescription: row.tpDescription ?? null,
    title: tpl.title,
    questions,
    questionCount: questions.length,
    totalPoints: questions.reduce((s, q) => s + q.points, 0),
    hasShortAnswer: Boolean(tpl.has_short_answer),
    isShared: Boolean(tpl.is_shared),
    createdAt: tpl.created_at,
  });
};

export const PATCH: APIRoute = async ({ locals, params, request }) => {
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
  const [existing] = await db
    .select()
    .from(quizTemplates)
    .where(eq(quizTemplates.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz template not found' },
      { status: 404 },
    );
  }

  if (locals.user.role !== 'ADMIN' && existing.created_by !== locals.user.id) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Only the template owner or Admin may edit this template' },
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

  const updates: Partial<typeof quizTemplates.$inferInsert> = {};

  if ('title' in body) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 200) {
      return Response.json(
        { error: 'INVALID_TITLE', message: 'title must be 1–200 characters' },
        { status: 422 },
      );
    }
    updates.title = title;
  }

  if ('gradeLevel' in body || 'grade_level' in body) {
    const gl = Number('gradeLevel' in body ? body.gradeLevel : body.grade_level);
    if (!isValidGradeLevel(gl)) {
      return Response.json(
        { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
        { status: 422 },
      );
    }
    updates.grade_level = gl;
  }

  if ('tpId' in body || 'tp_id' in body) {
    const tpRaw = 'tpId' in body ? body.tpId : body.tp_id;
    if (tpRaw === null || String(tpRaw ?? '').trim() === '') {
      updates.tp_id = null;
    } else {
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
      updates.tp_id = tpRow.id;
    }
  }

  if ('isShared' in body || 'is_shared' in body) {
    updates.is_shared = Boolean('isShared' in body ? body.isShared : body.is_shared);
  }

  if ('questions' in body || 'questions_json' in body) {
    const [inUse] = await db
      .select({ id: quizAssignments.id })
      .from(quizAssignments)
      .where(eq(quizAssignments.template_id, id))
      .limit(1);

    if (inUse) {
      return Response.json(
        {
          error: 'TEMPLATE_IN_USE',
          code: 'TEMPLATE_IN_USE',
          message: 'Template sudah ditugaskan ke kelas. Duplikat (Clone) template untuk mengubah soal.',
        },
        { status: 409 },
      );
    }

    const rawQuestions =
      'questions' in body
        ? body.questions
        : typeof body.questions_json === 'string'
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
    updates.questions_json = JSON.stringify(validated.questions);
    updates.has_short_answer = validated.hasShortAnswer;
  }

  if (Object.keys(updates).length === 0) {
    return Response.json(
      { error: 'NO_CHANGES', message: 'No fields to update' },
      { status: 422 },
    );
  }

  const [updated] = await db
    .update(quizTemplates)
    .set(updates)
    .where(eq(quizTemplates.id, id))
    .returning();

  const questions = parseQuestionsJson(updated.questions_json);
  return Response.json({
    id: updated.id,
    createdBy: updated.created_by,
    gradeLevel: updated.grade_level,
    tpId: updated.tp_id,
    title: updated.title,
    questions,
    questionCount: questions.length,
    totalPoints: questions.reduce((s, q) => s + q.points, 0),
    hasShortAnswer: Boolean(updated.has_short_answer),
    isShared: Boolean(updated.is_shared),
    createdAt: updated.created_at,
  });
};

export const DELETE: APIRoute = async ({ locals, params }) => {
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
  const [existing] = await db
    .select()
    .from(quizTemplates)
    .where(eq(quizTemplates.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz template not found' },
      { status: 404 },
    );
  }

  if (locals.user.role !== 'ADMIN' && existing.created_by !== locals.user.id) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Only the template owner or Admin may delete this template' },
      { status: 403 },
    );
  }

  const [inUse] = await db
    .select({ id: quizAssignments.id })
    .from(quizAssignments)
    .where(eq(quizAssignments.template_id, id))
    .limit(1);

  if (inUse) {
    return Response.json(
      {
        error: 'TEMPLATE_IN_USE',
        code: 'TEMPLATE_IN_USE',
        message: 'Template sudah digunakan pada penugasan kelas dan tidak dapat dihapus',
      },
      { status: 409 },
    );
  }

  try {
    await db.delete(quizTemplates).where(eq(quizTemplates.id, id));
    return Response.json({ success: true });
  } catch (err) {
    const msg = getDrizzleErrorMessage(err);
    if (msg.includes('FOREIGN KEY')) {
      return Response.json(
        {
          error: 'TEMPLATE_IN_USE',
          code: 'TEMPLATE_IN_USE',
          message: 'Template sudah digunakan pada penugasan kelas dan tidak dapat dihapus',
        },
        { status: 409 },
      );
    }
    throw err;
  }
};
