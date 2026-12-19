import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import {
  assessments,
  classrooms,
  quizAssignments,
  quizTemplates,
} from '../../../../db/schema';
import { checkClassroomActive, requireClassroomAccess } from '../../../../lib/guards';

function parseExpiresAt(raw: unknown): { ok: true; value: number | null } | { ok: false } {
  if (raw === null || String(raw ?? '').trim() === '') {
    return { ok: true, value: null };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return { ok: false };
    return { ok: true, value: Math.round(raw) };
  }
  const str = String(raw).trim();
  const asNum = Number(str);
  if (Number.isFinite(asNum) && asNum > 0) {
    return { ok: true, value: Math.round(asNum) };
  }
  const parsedMs = Date.parse(str);
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) {
    return { ok: false };
  }
  return { ok: true, value: parsedMs };
}

export const GET: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid assignment ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [row] = await db
    .select({
      assignment: quizAssignments,
      templateTitle: quizTemplates.title,
      hasShortAnswer: quizTemplates.has_short_answer,
      gradeLevel: quizTemplates.grade_level,
      classroomName: classrooms.name,
      classroomSubject: classrooms.subject,
      assessmentTitle: assessments.title,
    })
    .from(quizAssignments)
    .innerJoin(quizTemplates, eq(quizAssignments.template_id, quizTemplates.id))
    .innerJoin(classrooms, eq(quizAssignments.classroom_id, classrooms.id))
    .leftJoin(assessments, eq(quizAssignments.assessment_id, assessments.id))
    .where(eq(quizAssignments.id, id))
    .limit(1);

  if (!row) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz assignment not found' },
      { status: 404 },
    );
  }

  const denied = await requireClassroomAccess(locals, db, row.assignment.classroom_id);
  if (denied) return denied;

  const a = row.assignment;
  return Response.json({
    id: a.id,
    assignmentCode: a.assignment_code,
    templateId: a.template_id,
    templateTitle: row.templateTitle,
    hasShortAnswer: Boolean(row.hasShortAnswer),
    gradeLevel: row.gradeLevel,
    classroomId: a.classroom_id,
    classroomName: row.classroomName,
    classroomSubject: row.classroomSubject,
    assessmentId: a.assessment_id,
    assessmentTitle: row.assessmentTitle ?? null,
    accessToken: a.access_token,
    isRemedial: Boolean(a.is_remedial),
    maxScoreCap: a.max_score_cap,
    expiresAt: a.expires_at,
    isActive: Boolean(a.is_active),
  });
};

export const PATCH: APIRoute = async ({ locals, params, request }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid assignment ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [existing] = await db
    .select()
    .from(quizAssignments)
    .where(eq(quizAssignments.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz assignment not found' },
      { status: 404 },
    );
  }

  const denied = await requireClassroomAccess(locals, db, existing.classroom_id);
  if (denied) return denied;

  const activeGuard = await checkClassroomActive(db, existing.classroom_id);
  if (activeGuard.archived) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify quiz assignment in an archived semester',
      },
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

  const updates: Partial<typeof quizAssignments.$inferInsert> = {};

  if ('isActive' in body || 'is_active' in body) {
    updates.is_active = Boolean('isActive' in body ? body.isActive : body.is_active);
  }

  if ('accessToken' in body || 'access_token' in body) {
    const token = String('accessToken' in body ? body.accessToken : body.access_token ?? '')
      .trim()
      .toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(token)) {
      return Response.json(
        {
          error: 'INVALID_TOKEN',
          message: 'accessToken must be 4–20 alphanumeric characters (or hyphens)',
        },
        { status: 422 },
      );
    }
    updates.access_token = token;
  }

  if ('expiresAt' in body || 'expires_at' in body) {
    const parsed = parseExpiresAt('expiresAt' in body ? body.expiresAt : body.expires_at);
    if (!parsed.ok) {
      return Response.json(
        { error: 'INVALID_EXPIRES_AT', message: 'expiresAt must be a valid timestamp or date' },
        { status: 422 },
      );
    }
    updates.expires_at = parsed.value;
  }

  if ('maxScoreCap' in body || 'max_score_cap' in body) {
    const raw = 'maxScoreCap' in body ? body.maxScoreCap : body.max_score_cap;
    if (raw === null || String(raw ?? '').trim() === '') {
      updates.max_score_cap = null;
    } else {
      const cap = Number(raw);
      if (!Number.isFinite(cap) || cap <= 0) {
        return Response.json(
          { error: 'INVALID_MAX_SCORE_CAP', message: 'maxScoreCap must be a positive number' },
          { status: 422 },
        );
      }
      updates.max_score_cap = cap;
    }
  }

  if (Object.keys(updates).length === 0) {
    return Response.json(
      { error: 'NO_CHANGES', message: 'No fields to update' },
      { status: 422 },
    );
  }

  const [updated] = await db
    .update(quizAssignments)
    .set(updates)
    .where(eq(quizAssignments.id, id))
    .returning();

  return Response.json({
    id: updated.id,
    assignmentCode: updated.assignment_code,
    templateId: updated.template_id,
    classroomId: updated.classroom_id,
    assessmentId: updated.assessment_id,
    accessToken: updated.access_token,
    isRemedial: Boolean(updated.is_remedial),
    maxScoreCap: updated.max_score_cap,
    expiresAt: updated.expires_at,
    isActive: Boolean(updated.is_active),
  });
};
