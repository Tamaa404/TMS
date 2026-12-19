import type { APIRoute } from 'astro';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import {
  academicYears,
  assessmentCategories,
  assessments,
  classrooms,
  enrollments,
  learningObjectives,
  quizAssignments,
  quizAttempts,
  quizTemplates,
  scores,
  semesters,
  students,
  teachingLogs,
  users,
} from '../../../db/schema';
import { getStudentClassroomAttendance } from '../../../lib/attendance';
import { NO_STORE_HEADERS } from '../../../lib/quiz';
import { computeStudentMastery, type MasteryScore } from '../../../lib/tpMastery';
import { parseBirthDate } from '../../../lib/tsv';

export const POST: APIRoute = async ({ locals, request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      {
        error: 'INVALID_INPUT',
        code: 'INVALID_INPUT',
        message: 'NIS dan Tanggal Lahir (DDMMYYYY) harus diisi dengan format yang benar.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const nis = typeof body?.nis === 'string' ? body.nis.trim() : '';
  const rawDob = typeof body?.birthDate === 'string' ? body.birthDate : '';
  const normalizedBirthDate = parseBirthDate(rawDob);

  if (!nis || !normalizedBirthDate) {
    return Response.json(
      {
        error: 'INVALID_INPUT',
        code: 'INVALID_INPUT',
        message: 'NIS dan Tanggal Lahir (DDMMYYYY) harus diisi dengan format yang benar.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const [student] = await db
    .select({
      id: students.id,
      nis: students.nis,
      name: students.name,
      birth_date: students.birth_date,
    })
    .from(students)
    .where(eq(students.nis, nis))
    .limit(1);

  if (!student) {
    return Response.json(
      {
        error: 'INVALID_CREDENTIALS',
        code: 'INVALID_CREDENTIALS',
        message: 'NIS atau Tanggal Lahir tidak sesuai.',
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  if (!student.birth_date || student.birth_date.trim() === '') {
    return Response.json(
      {
        error: 'DOB_NOT_CONFIGURED',
        code: 'DOB_NOT_CONFIGURED',
        message: 'Tanggal lahir belum terdaftar. Hubungi guru Informatika.',
      },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const storedBirthDate = parseBirthDate(student.birth_date) ?? student.birth_date.trim();
  if (storedBirthDate !== normalizedBirthDate) {
    return Response.json(
      {
        error: 'INVALID_CREDENTIALS',
        code: 'INVALID_CREDENTIALS',
        message: 'NIS atau Tanggal Lahir tidak sesuai.',
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const [activeSem] = await db
    .select({
      id: semesters.id,
      name: semesters.name,
      academicYearName: academicYears.name,
    })
    .from(semesters)
    .innerJoin(academicYears, eq(semesters.academic_year_id, academicYears.id))
    .where(eq(semesters.is_active, true))
    .limit(1);

  if (!activeSem) {
    return Response.json(
      {
        student: {
          nis: student.nis,
          name: student.name,
        },
        enrollments: [],
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }

  const activeEnrollments = await db
    .select({
      classroomId: classrooms.id,
      classroomName: classrooms.name,
      gradeLevel: classrooms.grade_level,
      subject: classrooms.subject,
      teacherDisplayName: users.display_name,
      teacherUsername: users.username,
      attendanceNumber: enrollments.attendance_number,
    })
    .from(enrollments)
    .innerJoin(classrooms, eq(enrollments.classroom_id, classrooms.id))
    .leftJoin(users, eq(classrooms.teacher_id, users.id))
    .where(
      and(
        eq(enrollments.student_id, student.id),
        eq(classrooms.semester_id, activeSem.id),
      ),
    )
    .orderBy(asc(classrooms.name));

  const enrollmentPayloads = [];

  for (const enr of activeEnrollments) {
    const [classroomAssessments, gradeTps, attendance, latestLogRows, classroomQuizzes] =
      await Promise.all([
        db
          .select({
            id: assessments.id,
            title: assessments.title,
            categoryName: assessmentCategories.name,
            categoryWeight: assessmentCategories.weight,
            kind: assessments.kind,
            tpId: assessments.tp_id,
            tpCode: learningObjectives.code,
            maxScore: assessments.max_score,
            passingScore: assessments.passing_score,
          })
          .from(assessments)
          .innerJoin(assessmentCategories, eq(assessments.category_id, assessmentCategories.id))
          .leftJoin(learningObjectives, eq(assessments.tp_id, learningObjectives.id))
          .where(eq(assessments.classroom_id, enr.classroomId))
          .orderBy(asc(assessments.order_index), asc(assessments.id)),
        db
          .select({
            id: learningObjectives.id,
            code: learningObjectives.code,
            element: learningObjectives.element,
            description: learningObjectives.description,
            kktp: learningObjectives.kktp,
          })
          .from(learningObjectives)
          .where(
            and(
              eq(learningObjectives.semester_id, activeSem.id),
              eq(learningObjectives.grade_level, enr.gradeLevel),
            ),
          )
          .orderBy(asc(learningObjectives.code)),
        getStudentClassroomAttendance(db, enr.classroomId, student.id),
        db
          .select({
            meetingDate: teachingLogs.meeting_date,
            tpCode: learningObjectives.code,
            topicCovered: teachingLogs.topic_covered,
            activeAssignmentNote: teachingLogs.active_assignment_note,
          })
          .from(teachingLogs)
          .leftJoin(learningObjectives, eq(teachingLogs.tp_id, learningObjectives.id))
          .where(eq(teachingLogs.classroom_id, enr.classroomId))
          .orderBy(desc(teachingLogs.meeting_date), desc(teachingLogs.id))
          .limit(1),
        // SECURITY CRITICAL: Never select access_token or questions_json
        db
          .select({
            id: quizAssignments.id,
            assignmentCode: quizAssignments.assignment_code,
            title: quizTemplates.title,
            isRemedial: quizAssignments.is_remedial,
            isActive: quizAssignments.is_active,
            expiresAt: quizAssignments.expires_at,
          })
          .from(quizAssignments)
          .innerJoin(quizTemplates, eq(quizAssignments.template_id, quizTemplates.id))
          .where(eq(quizAssignments.classroom_id, enr.classroomId))
          .orderBy(desc(quizAssignments.id)),
      ]);

    const assessmentIds = classroomAssessments.map((a) => a.id);
    const studentScoreRows =
      assessmentIds.length > 0
        ? await db
            .select({
              assessmentId: scores.assessment_id,
              rawScore: scores.raw_score,
              remedialScore: scores.remedial_score,
              finalScore: scores.final_score,
              isRemedial: scores.is_remedial,
            })
            .from(scores)
            .where(
              and(
                eq(scores.student_id, student.id),
                inArray(scores.assessment_id, assessmentIds),
              ),
            )
        : [];

    const scoreMap: Record<string, MasteryScore> = {};
    const scoreByAssessment = new Map<number, (typeof studentScoreRows)[number]>();
    for (const s of studentScoreRows) {
      scoreByAssessment.set(s.assessmentId, s);
      scoreMap[`${student.id}_${s.assessmentId}`] = {
        raw_score: s.rawScore,
        remedial_score: s.remedialScore,
        final_score: s.finalScore,
        is_remedial: Boolean(s.isRemedial),
      };
    }

    const mastery = computeStudentMastery(
      student.id,
      classroomAssessments.map((a) => ({
        id: a.id,
        tpId: a.tpId,
        kind: a.kind,
        categoryWeight: a.categoryWeight,
      })),
      scoreMap,
      gradeTps,
    );

    const quizIds = classroomQuizzes.map((q) => q.id);
    const studentAttemptRows =
      quizIds.length > 0
        ? await db
            .select({
              assignmentId: quizAttempts.assignment_id,
              gradingStatus: quizAttempts.grading_status,
              finalScore: quizAttempts.final_score,
            })
            .from(quizAttempts)
            .where(
              and(
                eq(quizAttempts.student_id, student.id),
                inArray(quizAttempts.assignment_id, quizIds),
              ),
            )
        : [];

    const attemptByAssignment = new Map<number, (typeof studentAttemptRows)[number]>();
    for (const att of studentAttemptRows) {
      attemptByAssignment.set(att.assignmentId, att);
    }

    const quizzes = classroomQuizzes
      .filter((q) => Boolean(q.isActive) || attemptByAssignment.has(q.id))
      .map((q) => {
        const att = attemptByAssignment.get(q.id);
        return {
          assignmentCode: q.assignmentCode,
          title: q.title,
          isRemedial: Boolean(q.isRemedial),
          isActive: Boolean(q.isActive),
          expiresAt: q.expiresAt,
          submitted: Boolean(att),
          gradingStatus: att?.gradingStatus ?? null,
          finalScore: att?.finalScore ?? null,
        };
      });

    const latestRow = latestLogRows[0];
    const latestLog = latestRow
      ? {
          meetingDate: latestRow.meetingDate,
          tpCode: latestRow.tpCode ?? null,
          topicCovered: latestRow.topicCovered,
          activeAssignmentNote: latestRow.activeAssignmentNote ?? null,
        }
      : null;

    enrollmentPayloads.push({
      classroomName: enr.classroomName,
      gradeLevel: enr.gradeLevel,
      subject: enr.subject,
      teacherName: enr.teacherDisplayName || enr.teacherUsername || 'Guru Informatika',
      semesterName: activeSem.name,
      academicYearName: activeSem.academicYearName,
      attendanceNumber: enr.attendanceNumber,
      assessments: classroomAssessments.map((a) => {
        const sc = scoreByAssessment.get(a.id);
        return {
          title: a.title,
          categoryName: a.categoryName,
          kind: a.kind,
          tpCode: a.tpCode ?? null,
          maxScore: a.maxScore,
          passingScore: a.passingScore,
          rawScore: sc?.rawScore ?? null,
          remedialScore: sc?.remedialScore ?? null,
          finalScore: sc?.finalScore ?? null,
          isRemedial: Boolean(sc?.isRemedial ?? false),
        };
      }),
      tpMastery: mastery.tpMasteries.map((m) => ({
        tpCode: m.tpCode,
        tpElement: m.tpElement ?? null,
        tpDescription: m.tpDescription,
        kktp: m.kktp,
        average: m.average,
        scoredCount: m.scoredCount,
        totalAssessments: m.totalAssessments,
        status: m.status,
      })),
      semesterAverage: mastery.semesterAverage,
      pendingRemedialCount: mastery.pendingRemedialCount,
      attendance,
      latestLog,
      quizzes,
    });
  }

  return Response.json(
    {
      student: {
        nis: student.nis,
        name: student.name,
      },
      enrollments: enrollmentPayloads,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
};
