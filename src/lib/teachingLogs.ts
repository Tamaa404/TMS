import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/client';
import {
  classrooms,
  learningObjectives,
  semesters,
  teachingLogs,
  users,
} from '../db/schema';
import type { TpElement } from './tp';

export interface TeachingLogItem {
  id: number;
  classroomId: number;
  teacherId: string;
  teacherName: string | null;
  tpId: number | null;
  tpCode: string | null;
  tpElement: TpElement | null;
  tpDescription: string | null;
  meetingDate: string;
  topicCovered: string;
  activeAssignmentNote: string | null;
  createdAt: number;
}

export interface ParallelClassProgressItem {
  classroomId: number;
  name: string;
  subject: string;
  gradeLevel: number;
  teacherName: string | null;
  totalMeetings: number;
  latestDate: string | null;
  latestTpCode: string | null;
  latestTpElement: TpElement | null;
  latestTopic: string | null;
  activeAssignmentNote: string | null;
}

export async function getTeachingLogById(
  db: DB,
  logId: number,
): Promise<TeachingLogItem | null> {
  const [row] = await db
    .select({
      id: teachingLogs.id,
      classroomId: teachingLogs.classroom_id,
      teacherId: teachingLogs.teacher_id,
      teacherDisplayName: users.display_name,
      teacherUsername: users.username,
      tpId: teachingLogs.tp_id,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
      tpDescription: learningObjectives.description,
      meetingDate: teachingLogs.meeting_date,
      topicCovered: teachingLogs.topic_covered,
      activeAssignmentNote: teachingLogs.active_assignment_note,
      createdAt: teachingLogs.created_at,
    })
    .from(teachingLogs)
    .leftJoin(learningObjectives, eq(teachingLogs.tp_id, learningObjectives.id))
    .leftJoin(users, eq(teachingLogs.teacher_id, users.id))
    .where(eq(teachingLogs.id, logId))
    .limit(1);

  if (!row) return null;

  return {
    id: row.id,
    classroomId: row.classroomId,
    teacherId: row.teacherId,
    teacherName: row.teacherDisplayName || row.teacherUsername || null,
    tpId: row.tpId,
    tpCode: row.tpCode ?? null,
    tpElement: (row.tpElement as TpElement | null) ?? null,
    tpDescription: row.tpDescription ?? null,
    meetingDate: row.meetingDate,
    topicCovered: row.topicCovered,
    activeAssignmentNote: row.activeAssignmentNote ?? null,
    createdAt: row.createdAt,
  };
}

export async function getClassroomTeachingLogs(
  db: DB,
  classroomId: number,
): Promise<TeachingLogItem[]> {
  const rows = await db
    .select({
      id: teachingLogs.id,
      classroomId: teachingLogs.classroom_id,
      teacherId: teachingLogs.teacher_id,
      teacherDisplayName: users.display_name,
      teacherUsername: users.username,
      tpId: teachingLogs.tp_id,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
      tpDescription: learningObjectives.description,
      meetingDate: teachingLogs.meeting_date,
      topicCovered: teachingLogs.topic_covered,
      activeAssignmentNote: teachingLogs.active_assignment_note,
      createdAt: teachingLogs.created_at,
    })
    .from(teachingLogs)
    .leftJoin(learningObjectives, eq(teachingLogs.tp_id, learningObjectives.id))
    .leftJoin(users, eq(teachingLogs.teacher_id, users.id))
    .where(eq(teachingLogs.classroom_id, classroomId))
    .orderBy(desc(teachingLogs.meeting_date), desc(teachingLogs.id));

  return rows.map((row) => ({
    id: row.id,
    classroomId: row.classroomId,
    teacherId: row.teacherId,
    teacherName: row.teacherDisplayName || row.teacherUsername || null,
    tpId: row.tpId,
    tpCode: row.tpCode ?? null,
    tpElement: (row.tpElement as TpElement | null) ?? null,
    tpDescription: row.tpDescription ?? null,
    meetingDate: row.meetingDate,
    topicCovered: row.topicCovered,
    activeAssignmentNote: row.activeAssignmentNote ?? null,
    createdAt: row.createdAt,
  }));
}

export async function getParallelClassProgress(
  db: DB,
  user: Pick<NonNullable<App.Locals['user']>, 'id' | 'role'>,
  options?: { gradeLevel?: number },
): Promise<ParallelClassProgressItem[]> {
  const [activeSem] = await db
    .select({ id: semesters.id })
    .from(semesters)
    .where(eq(semesters.is_active, true))
    .limit(1);

  if (!activeSem) {
    return [];
  }

  const conditions = [eq(classrooms.semester_id, activeSem.id)];
  if (user.role !== 'ADMIN') {
    conditions.push(eq(classrooms.teacher_id, user.id));
  }
  if (options?.gradeLevel !== undefined) {
    conditions.push(eq(classrooms.grade_level, options.gradeLevel));
  }

  const clsRows = await db
    .select({
      id: classrooms.id,
      name: classrooms.name,
      subject: classrooms.subject,
      gradeLevel: classrooms.grade_level,
      teacherDisplayName: users.display_name,
      teacherUsername: users.username,
    })
    .from(classrooms)
    .leftJoin(users, eq(classrooms.teacher_id, users.id))
    .where(and(...conditions))
    .orderBy(asc(classrooms.grade_level), asc(classrooms.name));

  if (clsRows.length === 0) {
    return [];
  }

  const classroomIds = clsRows.map((c) => c.id);
  const logRows = await db
    .select({
      id: teachingLogs.id,
      classroomId: teachingLogs.classroom_id,
      meetingDate: teachingLogs.meeting_date,
      topicCovered: teachingLogs.topic_covered,
      activeAssignmentNote: teachingLogs.active_assignment_note,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
    })
    .from(teachingLogs)
    .leftJoin(learningObjectives, eq(teachingLogs.tp_id, learningObjectives.id))
    .where(inArray(teachingLogs.classroom_id, classroomIds))
    .orderBy(desc(teachingLogs.meeting_date), desc(teachingLogs.id));

  const logsByClassroom = new Map<
    number,
    Array<(typeof logRows)[number]>
  >();
  for (const log of logRows) {
    const list = logsByClassroom.get(log.classroomId) ?? [];
    list.push(log);
    logsByClassroom.set(log.classroomId, list);
  }

  return clsRows.map((cls) => {
    const logs = logsByClassroom.get(cls.id) ?? [];
    const latest = logs[0] ?? null;

    return {
      classroomId: cls.id,
      name: cls.name,
      subject: cls.subject,
      gradeLevel: cls.gradeLevel,
      teacherName: cls.teacherDisplayName || cls.teacherUsername || null,
      totalMeetings: logs.length,
      latestDate: latest?.meetingDate ?? null,
      latestTpCode: latest?.tpCode ?? null,
      latestTpElement: (latest?.tpElement as TpElement | null) ?? null,
      latestTopic: latest?.topicCovered ?? null,
      activeAssignmentNote: latest?.activeAssignmentNote ?? null,
    };
  });
}

/**
 * Validates that a TP exists in `learning_objectives` and matches the classroom's
 * `semester_id` and `grade_level`.
 */
export async function validateTpForClassroom(
  db: DB,
  tpId: number,
  classroomId: number,
): Promise<boolean> {
  const [cls] = await db
    .select({
      semesterId: classrooms.semester_id,
      gradeLevel: classrooms.grade_level,
    })
    .from(classrooms)
    .where(eq(classrooms.id, classroomId))
    .limit(1);

  if (!cls) return false;

  const [tp] = await db
    .select({
      id: learningObjectives.id,
      semesterId: learningObjectives.semester_id,
      gradeLevel: learningObjectives.grade_level,
    })
    .from(learningObjectives)
    .where(eq(learningObjectives.id, tpId))
    .limit(1);

  if (!tp) return false;

  return tp.semesterId === cls.semesterId && tp.gradeLevel === cls.gradeLevel;
}
