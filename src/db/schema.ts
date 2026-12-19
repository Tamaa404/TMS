import { sql } from 'drizzle-orm';
import {
  sqliteTable,
  text,
  integer,
  real,
  unique,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';

// Users table
export const users = sqliteTable('users', {
  id:                   text('id').primaryKey(),
  username:             text('username', { length: 100 }).notNull().unique(),
  password_hash:        text('password_hash').notNull(),
  salt:                 text('salt').notNull(),
  created_at:           integer('created_at').notNull(),
  display_name:         text('display_name'),
  role:                 text('role').$type<'ADMIN' | 'TEACHER'>().notNull().default('TEACHER'),
  is_active:            integer('is_active', { mode: 'boolean' }).notNull().default(true),
  must_change_password: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
});

// Sessions table
export const sessions = sqliteTable('sessions', {
  id:         text('id').primaryKey(),
  user_id:    text('user_id').notNull().references(() => users.id),
  expires_at: integer('expires_at').notNull(),
});

// Academic Years table
export const academicYears = sqliteTable('academic_years', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  name:      text('name', { length: 20 }).notNull(),
  is_active: integer('is_active', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({
  unq: unique().on(t.name),
}));

// Semesters table
export const semesters = sqliteTable('semesters', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  academic_year_id: integer('academic_year_id').notNull().references(() => academicYears.id),
  name:             text('name').notNull(),           // 'Ganjil' | 'Genap'
  term_number:      integer('term_number').notNull(), // 1 | 2
  is_active:        integer('is_active', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({
  unq: unique().on(t.academic_year_id, t.name),
}));

// Learning Objectives (Tujuan Pembelajaran) table
export const learningObjectives = sqliteTable('learning_objectives', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  semester_id: integer('semester_id').notNull().references(() => semesters.id),
  grade_level: integer('grade_level').notNull(),
  code:        text('code').notNull(),
  element:     text('element').$type<'BK' | 'TIK' | 'SK' | 'JKI' | 'AD' | 'AP' | 'DSI' | 'PLB'>().notNull(),
  description: text('description').notNull(),
  kktp:        real('kktp').notNull().default(75),
  created_by:  text('created_by').notNull().references(() => users.id),
}, (t) => ({
  unq: unique().on(t.semester_id, t.grade_level, t.code),
}));

// Classrooms table
export const classrooms = sqliteTable('classrooms', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  semester_id: integer('semester_id').notNull().references(() => semesters.id),
  name:        text('name', { length: 100 }).notNull(),
  subject:     text('subject').notNull(),
  teacher_id:  text('teacher_id').references(() => users.id),
  grade_level: integer('grade_level').notNull().default(8),
}, (t) => ({
  unq: unique().on(t.semester_id, t.name, t.subject),
}));

// Students table
export const students = sqliteTable('students', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  nis:        text('nis', { length: 20 }).notNull().unique(),
  name:       text('name').notNull(),
  birth_date: text('birth_date'),
});

// Enrollments table
export const enrollments = sqliteTable('enrollments', {
  id:                integer('id').primaryKey({ autoIncrement: true }),
  classroom_id:      integer('classroom_id').notNull().references(() => classrooms.id),
  student_id:        integer('student_id').notNull().references(() => students.id),
  attendance_number: integer('attendance_number').notNull(),
}, (t) => ({
  unq_student:    unique().on(t.classroom_id, t.student_id),
  unq_attendance: unique().on(t.classroom_id, t.attendance_number),
}));

// Assessment Categories table
export const assessmentCategories = sqliteTable('assessment_categories', {
  id:     integer('id').primaryKey({ autoIncrement: true }),
  name:   text('name', { length: 100 }).notNull().unique(),
  weight: real('weight').notNull(),
});

// Assessments table
export const assessments = sqliteTable('assessments', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  classroom_id:  integer('classroom_id').notNull().references(() => classrooms.id),
  category_id:   integer('category_id').notNull().references(() => assessmentCategories.id),
  title:         text('title').notNull(),
  passing_score: real('passing_score').notNull().default(75.0),
  max_score:     real('max_score').notNull(),
  order_index:   integer('order_index').notNull(),
  tp_id:         integer('tp_id').references(() => learningObjectives.id),
  kind:          text('kind').$type<'TASK' | 'DAILY_EXAM'>().notNull().default('TASK'),
}, (t) => ({
  unq: unique().on(t.classroom_id, t.title),
  daily_exam_uq: uniqueIndex('assessments_classroom_tp_daily_exam_uq')
    .on(t.classroom_id, t.tp_id)
    .where(sql`kind = 'DAILY_EXAM' AND tp_id IS NOT NULL`),
}));

// Scores table
// Note: scores reference student_id directly (not via enrollment) to simplify
// score queries by (assessment_id, student_id) without a JOIN through enrollments.
export const scores = sqliteTable('scores', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  assessment_id:  integer('assessment_id').notNull().references(() => assessments.id),
  student_id:     integer('student_id').notNull().references(() => students.id),
  raw_score:      real('raw_score'),
  remedial_score: real('remedial_score'),
  final_score:    real('final_score'),
  is_remedial:    integer('is_remedial', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({
  unq: unique().on(t.assessment_id, t.student_id),
}));

// Schedules table
export const schedules = sqliteTable('schedules', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  teacher_id:   text('teacher_id').notNull().references(() => users.id),
  classroom_id: integer('classroom_id').notNull().references(() => classrooms.id),
  day_of_week:  integer('day_of_week').notNull(),
  start_time:   text('start_time').notNull(),
  end_time:     text('end_time').notNull(),
}, (t) => ({
  teacher_day_idx: index('schedules_teacher_day_idx').on(t.teacher_id, t.day_of_week),
}));

// Teaching Logs table
export const teachingLogs = sqliteTable('teaching_logs', {
  id:                     integer('id').primaryKey({ autoIncrement: true }),
  classroom_id:           integer('classroom_id').notNull().references(() => classrooms.id),
  teacher_id:             text('teacher_id').notNull().references(() => users.id),
  tp_id:                  integer('tp_id').references(() => learningObjectives.id),
  meeting_date:           text('meeting_date').notNull(),
  topic_covered:          text('topic_covered').notNull(),
  active_assignment_note: text('active_assignment_note'),
  created_at:             integer('created_at').notNull(),
}, (t) => ({
  classroom_date_idx: index('teaching_logs_classroom_date_idx').on(t.classroom_id, t.meeting_date),
}));

// Attendance Records table
export const attendanceRecords = sqliteTable('attendance_records', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  classroom_id: integer('classroom_id').notNull().references(() => classrooms.id),
  student_id:   integer('student_id').notNull().references(() => students.id),
  meeting_date: text('meeting_date').notNull(),
  status:       text('status').$type<'H' | 'S' | 'I' | 'A'>().notNull().default('H'),
  note:         text('note'),
  recorded_by:  text('recorded_by').notNull().references(() => users.id),
}, (t) => ({
  unq: unique().on(t.classroom_id, t.student_id, t.meeting_date),
}));

// Quiz Templates table
export const quizTemplates = sqliteTable('quiz_templates', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  created_by:       text('created_by').notNull().references(() => users.id),
  grade_level:      integer('grade_level').notNull(),
  tp_id:            integer('tp_id').references(() => learningObjectives.id),
  title:            text('title').notNull(),
  questions_json:   text('questions_json').notNull(),
  has_short_answer: integer('has_short_answer', { mode: 'boolean' }).notNull().default(false),
  is_shared:        integer('is_shared', { mode: 'boolean' }).notNull().default(true),
  created_at:       integer('created_at').notNull(),
});

// Quiz Assignments table
export const quizAssignments = sqliteTable('quiz_assignments', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  assignment_code: text('assignment_code').notNull().unique(),
  template_id:     integer('template_id').notNull().references(() => quizTemplates.id),
  classroom_id:    integer('classroom_id').notNull().references(() => classrooms.id),
  assessment_id:   integer('assessment_id').references(() => assessments.id),
  access_token:    text('access_token').notNull(),
  is_remedial:     integer('is_remedial', { mode: 'boolean' }).notNull().default(false),
  max_score_cap:   real('max_score_cap'),
  expires_at:      integer('expires_at'),
  is_active:       integer('is_active', { mode: 'boolean' }).notNull().default(true),
});

// Quiz Attempts table
export const quizAttempts = sqliteTable('quiz_attempts', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  assignment_id:    integer('assignment_id').notNull().references(() => quizAssignments.id),
  student_id:       integer('student_id').notNull().references(() => students.id),
  answers_json:     text('answers_json').notNull(),
  objective_score:  real('objective_score').notNull().default(0),
  ai_score:         real('ai_score').notNull().default(0),
  final_score:      real('final_score'),
  grading_status:   text('grading_status').$type<'AUTO_GRADED' | 'PENDING_AI' | 'GRADED'>().notNull(),
  ai_feedback_json: text('ai_feedback_json'),
  submitted_at:     integer('submitted_at').notNull(),
  graded_at:        integer('graded_at'),
}, (t) => ({
  unq: unique().on(t.assignment_id, t.student_id),
  grading_status_idx: index('quiz_attempts_grading_status_idx').on(t.grading_status),
}));

// Reusable Question Bank table
export const questionBank = sqliteTable('question_bank', {
  id:              text('id').primaryKey(),
  owner_id:        text('owner_id').notNull().references(() => users.id),
  visibility:      text('visibility').$type<'private' | 'mgmp'>().notNull().default('private'),
  grade_level:     text('grade_level').default('8'),
  topic:           text('topic').notNull(),
  difficulty:      text('difficulty').$type<'mudah' | 'sedang' | 'sulit'>().notNull().default('sedang'),
  question_type:   text('question_type').$type<'mc' | 'ms' | 'matching' | 'short_answer'>().notNull(),
  prompt:          text('prompt').notNull(),
  options_json:    text('options_json'),
  answer_key_json: text('answer_key_json').notNull(),
  points:          integer('points').notNull().default(10),
  tags:            text('tags').notNull().default(''),
  usage_count:     integer('usage_count').notNull().default(0),
  created_at:      integer('created_at').notNull(),
  updated_at:      integer('updated_at').notNull(),
}, (t) => ({
  owner_visibility_idx: index('question_bank_owner_visibility_idx').on(t.owner_id, t.visibility),
  topic_difficulty_type_idx: index('question_bank_topic_difficulty_type_idx').on(
    t.topic,
    t.difficulty,
    t.question_type,
  ),
}));

// Combined schema object for use with Drizzle client
export const schema = {
  academicYears,
  semesters,
  classrooms,
  students,
  enrollments,
  assessmentCategories,
  assessments,
  scores,
  users,
  sessions,
  learningObjectives,
  schedules,
  teachingLogs,
  attendanceRecords,
  quizTemplates,
  quizAssignments,
  quizAttempts,
  questionBank,
};
