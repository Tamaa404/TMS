import { sqliteTable, text, integer, real, unique } from 'drizzle-orm/sqlite-core';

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

// Classrooms table
export const classrooms = sqliteTable('classrooms', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  semester_id: integer('semester_id').notNull().references(() => semesters.id),
  name:        text('name', { length: 100 }).notNull(),
  subject:     text('subject').notNull(),
}, (t) => ({
  unq: unique().on(t.semester_id, t.name, t.subject),
}));

// Students table
export const students = sqliteTable('students', {
  id:   integer('id').primaryKey({ autoIncrement: true }),
  nis:  text('nis', { length: 20 }).notNull().unique(),
  name: text('name').notNull(),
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
}, (t) => ({
  unq: unique().on(t.classroom_id, t.title),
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

// Users table
export const users = sqliteTable('users', {
  id:            text('id').primaryKey(),
  username:      text('username', { length: 100 }).notNull().unique(),
  password_hash: text('password_hash').notNull(),
  salt:          text('salt').notNull(),
  created_at:    integer('created_at').notNull(),
});

// Sessions table
export const sessions = sqliteTable('sessions', {
  id:         text('id').primaryKey(),
  user_id:    text('user_id').notNull().references(() => users.id),
  expires_at: integer('expires_at').notNull(),
});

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
};

