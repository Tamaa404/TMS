CREATE TABLE `attendance_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`classroom_id` integer NOT NULL,
	`student_id` integer NOT NULL,
	`meeting_date` text NOT NULL,
	`status` text DEFAULT 'H' NOT NULL,
	`note` text,
	`recorded_by` text NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_records_classroom_id_student_id_meeting_date_unique` ON `attendance_records` (`classroom_id`,`student_id`,`meeting_date`);--> statement-breakpoint
CREATE TABLE `learning_objectives` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`semester_id` integer NOT NULL,
	`grade_level` integer NOT NULL,
	`code` text NOT NULL,
	`element` text NOT NULL,
	`description` text NOT NULL,
	`kktp` real DEFAULT 75 NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`semester_id`) REFERENCES `semesters`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learning_objectives_semester_id_grade_level_code_unique` ON `learning_objectives` (`semester_id`,`grade_level`,`code`);--> statement-breakpoint
CREATE TABLE `quiz_assignments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`assignment_code` text NOT NULL,
	`template_id` integer NOT NULL,
	`classroom_id` integer NOT NULL,
	`assessment_id` integer,
	`access_token` text NOT NULL,
	`is_remedial` integer DEFAULT false NOT NULL,
	`max_score_cap` real,
	`expires_at` integer,
	`is_active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`template_id`) REFERENCES `quiz_templates`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assessment_id`) REFERENCES `assessments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_assignments_assignment_code_unique` ON `quiz_assignments` (`assignment_code`);--> statement-breakpoint
CREATE TABLE `quiz_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`assignment_id` integer NOT NULL,
	`student_id` integer NOT NULL,
	`answers_json` text NOT NULL,
	`objective_score` real DEFAULT 0 NOT NULL,
	`ai_score` real DEFAULT 0 NOT NULL,
	`final_score` real,
	`grading_status` text NOT NULL,
	`ai_feedback_json` text,
	`submitted_at` integer NOT NULL,
	`graded_at` integer,
	FOREIGN KEY (`assignment_id`) REFERENCES `quiz_assignments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `quiz_attempts_grading_status_idx` ON `quiz_attempts` (`grading_status`);--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_attempts_assignment_id_student_id_unique` ON `quiz_attempts` (`assignment_id`,`student_id`);--> statement-breakpoint
CREATE TABLE `quiz_templates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_by` text NOT NULL,
	`grade_level` integer NOT NULL,
	`tp_id` integer,
	`title` text NOT NULL,
	`questions_json` text NOT NULL,
	`has_short_answer` integer DEFAULT false NOT NULL,
	`is_shared` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tp_id`) REFERENCES `learning_objectives`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `schedules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`teacher_id` text NOT NULL,
	`classroom_id` integer NOT NULL,
	`day_of_week` integer NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `schedules_teacher_day_idx` ON `schedules` (`teacher_id`,`day_of_week`);--> statement-breakpoint
CREATE TABLE `teaching_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`classroom_id` integer NOT NULL,
	`teacher_id` text NOT NULL,
	`tp_id` integer,
	`meeting_date` text NOT NULL,
	`topic_covered` text NOT NULL,
	`active_assignment_note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tp_id`) REFERENCES `learning_objectives`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `teaching_logs_classroom_date_idx` ON `teaching_logs` (`classroom_id`,`meeting_date`);--> statement-breakpoint
ALTER TABLE `assessments` ADD `tp_id` integer REFERENCES learning_objectives(id);--> statement-breakpoint
ALTER TABLE `assessments` ADD `kind` text DEFAULT 'TASK' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `assessments_classroom_tp_daily_exam_uq` ON `assessments` (`classroom_id`,`tp_id`) WHERE kind = 'DAILY_EXAM' AND tp_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE `classrooms` ADD `teacher_id` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `classrooms` ADD `grade_level` integer DEFAULT 8 NOT NULL;--> statement-breakpoint
ALTER TABLE `students` ADD `birth_date` text;--> statement-breakpoint
ALTER TABLE `users` ADD `display_name` text;--> statement-breakpoint
ALTER TABLE `users` ADD `role` text DEFAULT 'TEACHER' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `is_active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `must_change_password` integer DEFAULT false NOT NULL;