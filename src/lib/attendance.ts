import { and, asc, desc, eq } from 'drizzle-orm';
import type { DB } from '../db/client';
import {
  academicYears,
  attendanceRecords,
  classrooms,
  enrollments,
  semesters,
  students,
  teachingLogs,
} from '../db/schema';

export const ATTENDANCE_STATUSES = ['H', 'S', 'I', 'A'] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export function isValidAttendanceStatus(val: unknown): val is AttendanceStatus {
  return typeof val === 'string' && (ATTENDANCE_STATUSES as readonly string[]).includes(val);
}

export interface StudentAttendanceSummary {
  totalMeetings: number;
  H: number;
  S: number;
  I: number;
  A: number;
}

export interface StudentAttendanceException {
  meetingDate: string;
  status: 'S' | 'I' | 'A';
  note: string;
}

export interface StudentAttendanceDetail {
  summary: StudentAttendanceSummary;
  exceptions: StudentAttendanceException[];
}

export interface RosterAttendanceItem {
  studentId: number;
  nis: string;
  name: string;
  attendanceNumber: number;
  status: AttendanceStatus;
  note: string;
  summary: StudentAttendanceSummary;
}

export interface ClassroomAttendancePayload {
  classroom: {
    id: number;
    name: string;
    subject: string;
    gradeLevel: number;
    semesterId: number;
    semesterName: string;
    academicYearName: string;
    isArchived: boolean;
  };
  date: string;
  recordedDates: string[];
  totalMeetings: number;
  roster: RosterAttendanceItem[];
}

export async function getClassroomAttendanceData(
  db: DB,
  classroomId: number,
  date: string,
): Promise<ClassroomAttendancePayload | null> {
  const [cls] = await db
    .select({
      id: classrooms.id,
      name: classrooms.name,
      subject: classrooms.subject,
      gradeLevel: classrooms.grade_level,
      semesterId: classrooms.semester_id,
      semesterName: semesters.name,
      semesterIsActive: semesters.is_active,
      academicYearName: academicYears.name,
    })
    .from(classrooms)
    .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
    .innerJoin(academicYears, eq(semesters.academic_year_id, academicYears.id))
    .where(eq(classrooms.id, classroomId))
    .limit(1);

  if (!cls) {
    return null;
  }

  const [enrolled, allAttendance, logDates] = await Promise.all([
    db
      .select({
        studentId: students.id,
        nis: students.nis,
        name: students.name,
        attendanceNumber: enrollments.attendance_number,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.student_id, students.id))
      .where(eq(enrollments.classroom_id, classroomId))
      .orderBy(asc(enrollments.attendance_number)),
    db
      .select({
        studentId: attendanceRecords.student_id,
        meetingDate: attendanceRecords.meeting_date,
        status: attendanceRecords.status,
        note: attendanceRecords.note,
      })
      .from(attendanceRecords)
      .where(eq(attendanceRecords.classroom_id, classroomId)),
    db
      .select({
        meetingDate: teachingLogs.meeting_date,
      })
      .from(teachingLogs)
      .where(eq(teachingLogs.classroom_id, classroomId)),
  ]);

  const dateSet = new Set<string>();
  const dateRecordByStudent = new Map<number, { status: AttendanceStatus; note: string }>();
  const countsByStudent = new Map<number, { S: number; I: number; A: number }>();

  for (const row of logDates) {
    if (row.meetingDate) {
      dateSet.add(row.meetingDate);
    }
  }

  for (const row of allAttendance) {
    if (row.meetingDate) {
      dateSet.add(row.meetingDate);
    }
    if (row.meetingDate === date) {
      dateRecordByStudent.set(row.studentId, {
        status: row.status,
        note: row.note ?? '',
      });
    }
    if (row.status === 'S' || row.status === 'I' || row.status === 'A') {
      const current = countsByStudent.get(row.studentId) ?? { S: 0, I: 0, A: 0 };
      current[row.status] += 1;
      countsByStudent.set(row.studentId, current);
    }
  }

  const recordedDates = Array.from(dateSet).sort((a, b) => b.localeCompare(a));
  const totalMeetings = recordedDates.length;

  const roster: RosterAttendanceItem[] = enrolled.map((stu) => {
    const rec = dateRecordByStudent.get(stu.studentId);
    const counts = countsByStudent.get(stu.studentId) ?? { S: 0, I: 0, A: 0 };
    const H = Math.max(0, totalMeetings - (counts.S + counts.I + counts.A));

    return {
      studentId: stu.studentId,
      nis: stu.nis,
      name: stu.name,
      attendanceNumber: stu.attendanceNumber,
      status: rec?.status ?? 'H',
      note: rec?.note ?? '',
      summary: {
        totalMeetings,
        H,
        S: counts.S,
        I: counts.I,
        A: counts.A,
      },
    };
  });

  return {
    classroom: {
      id: cls.id,
      name: cls.name,
      subject: cls.subject,
      gradeLevel: cls.gradeLevel,
      semesterId: cls.semesterId,
      semesterName: cls.semesterName,
      academicYearName: cls.academicYearName,
      isArchived: !cls.semesterIsActive,
    },
    date,
    recordedDates,
    totalMeetings,
    roster,
  };
}

/**
 * Privacy-safe single-student attendance helper.
 * Never selects peer student IDs, names, or exception notes.
 */
export async function getStudentClassroomAttendance(
  db: DB,
  classroomId: number,
  studentId: number,
): Promise<StudentAttendanceDetail> {
  const [logDates, attendanceDates, studentRows] = await Promise.all([
    db
      .select({ meetingDate: teachingLogs.meeting_date })
      .from(teachingLogs)
      .where(eq(teachingLogs.classroom_id, classroomId)),
    db
      .select({ meetingDate: attendanceRecords.meeting_date })
      .from(attendanceRecords)
      .where(eq(attendanceRecords.classroom_id, classroomId)),
    db
      .select({
        meetingDate: attendanceRecords.meeting_date,
        status: attendanceRecords.status,
        note: attendanceRecords.note,
      })
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.classroom_id, classroomId),
          eq(attendanceRecords.student_id, studentId),
        ),
      )
      .orderBy(desc(attendanceRecords.meeting_date)),
  ]);

  const dateSet = new Set<string>();
  for (const row of logDates) {
    if (row.meetingDate) dateSet.add(row.meetingDate);
  }
  for (const row of attendanceDates) {
    if (row.meetingDate) dateSet.add(row.meetingDate);
  }

  const totalMeetings = dateSet.size;
  let S = 0;
  let I = 0;
  let A = 0;
  const exceptions: StudentAttendanceException[] = [];

  for (const row of studentRows) {
    if (row.status === 'S' || row.status === 'I' || row.status === 'A') {
      if (row.status === 'S') S += 1;
      else if (row.status === 'I') I += 1;
      else if (row.status === 'A') A += 1;
      exceptions.push({
        meetingDate: row.meetingDate,
        status: row.status,
        note: row.note ?? '',
      });
    }
  }

  const H = Math.max(0, totalMeetings - (S + I + A));

  return {
    summary: {
      totalMeetings,
      H,
      S,
      I,
      A,
    },
    exceptions,
  };
}
