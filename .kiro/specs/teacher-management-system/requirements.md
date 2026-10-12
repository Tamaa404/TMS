# Requirements Document

## Introduction

The Personal Teacher Management System is a single-teacher, local-first web application for managing academic data across multiple years, semesters, classrooms, and subjects. The system provides a spreadsheet-grade fast grade ledger with an automated remedial (remidi) engine, dynamic assessment column management, and bulk roster import. It is hosted on Cloudflare Pages (SSR Edge Runtime) with Cloudflare D1 as the storage layer (Edge SQLite via Drizzle ORM), and access is secured through Cloudflare Zero Trust Email OTP without custom authentication tables.

---

## Glossary

- **Academic_Year**: A grouping record representing a school year (e.g., `2025/2026`). Only one Academic_Year can be active at a time.
- **Semester**: A term division within an Academic_Year. Values are `Ganjil` (odd/first semester) or `Genap` (even/second semester). Only one Semester can be active at a time.
- **Classroom**: A class section record tied to a Semester, combining a class group and a subject (e.g., `8.10 - Informatika`).
- **Student**: A globally indexed student record identified by a unique NIS (Nomor Induk Siswa / student registration number) and full name.
- **Enrollment**: A mapping record linking a Student to a Classroom, including the student's attendance number (Absen/No) within that class.
- **Assessment_Category**: A named grouping for assessment types within a Classroom (e.g., `Tugas`, `Ulangan Harian`, `Praktik`), with a configurable weight.
- **Assessment**: An individual grade column within a Classroom belonging to an Assessment_Category (e.g., `Tugas 1`, `Ulhar 1`), with a configurable passing score (KKM) and maximum score.
- **KKM**: Kriteria Ketuntasan Minimal — the minimum passing score threshold for an Assessment. The system default is `75.0`.
- **Score**: A record holding a Student's grades for a specific Assessment, containing `raw_score`, `remedial_score`, `final_score`, and an `is_remedial` flag.
- **Raw_Score**: The initial score entered for a Student on an Assessment before any remedial consideration.
- **Remedial_Score**: The score entered after a Student completes a remedial task following a failing Raw_Score.
- **Final_Score**: The resolved score used for reporting. Set to Raw_Score when passing; recalculated from Remedial_Score when the Student is in remedial status.
- **Remedial_Flag** (`is_remedial`): A boolean indicator on a Score record that is `true` when the Raw_Score is below the KKM.
- **TSV**: Tab-Separated Values — a plain-text format produced by copying columns from Google Sheets or Microsoft Excel.
- **Grade_Ledger**: The high-density interactive grid UI component displaying Enrollments as rows and Assessments as columns for a single Classroom.
- **System**: The Personal Teacher Management System application as a whole.
- **Dashboard**: The authenticated web interface through which the teacher interacts with the System.
- **Cloudflare_Zero_Trust**: The external access control service used to authenticate the teacher via Email OTP before granting access to the Dashboard.

---

## Requirements

### Requirement 1: Academic Year Management

**User Story:** As a teacher, I want to create and switch between academic years, so that I can organize my class data by school year without mixing records from different years.

#### Acceptance Criteria

1. THE System SHALL store Academic_Year records with a `name` of 1–20 characters, an `is_active` flag, and an auto-generated `id`.
2. WHEN the teacher creates a new Academic_Year, THE System SHALL persist the record and set its `is_active` flag to `false` by default.
3. WHEN the teacher activates an Academic_Year, THE System SHALL set that Academic_Year's `is_active` flag to `true` and set all other Academic_Year records' `is_active` flags to `false`.
4. THE System SHALL allow the teacher to read all Academic_Year records regardless of active status.
5. IF the teacher attempts to create an Academic_Year with a name that already exists, THEN THE System SHALL return a validation error indicating that the name is already in use, and leave all existing records unchanged.
6. IF the teacher attempts to create an Academic_Year with a name that is empty or exceeds 20 characters, THEN THE System SHALL return a validation error indicating the name length constraint and leave all existing records unchanged.
7. WHEN the teacher activates an Academic_Year that is already active, THE System SHALL leave all `is_active` flags unchanged and return a success response.

---

### Requirement 2: Semester Management

**User Story:** As a teacher, I want to define and switch between Ganjil and Genap semesters within each academic year, so that my class rosters and grades are isolated per term.

#### Acceptance Criteria

1. THE System SHALL store Semester records linked to an Academic_Year, with a `name` value of either `Ganjil` or `Genap`, a `term_number` in the range 1–2 inclusive, an `is_active` flag, and an auto-generated `id`.
2. WHEN the teacher creates a Semester, THE System SHALL associate it with the specified Academic_Year and persist the record.
3. WHEN the teacher activates a Semester, THE System SHALL set that Semester's `is_active` flag to `true` and set all other Semester records' `is_active` flags to `false` across all Academic_Years.
4. IF the teacher requests Classroom or Score data for the active working context and no Semester has `is_active` set to `true`, THEN THE System SHALL return an empty result set and display a message indicating that no active semester is set.
5. IF a teacher attempts to create a Semester with a duplicate `name` within the same Academic_Year, THEN THE System SHALL return a validation error indicating the duplicate and leave existing records unchanged.
6. IF the teacher attempts to create a Semester referencing an Academic_Year `id` that does not exist, THEN THE System SHALL return a validation error indicating the Academic_Year was not found and leave existing records unchanged.

---

### Requirement 3: Classroom & Subject Management

**User Story:** As a teacher, I want to create classrooms linked to a semester and subject, so that I can manage separate grade ledgers for each class-subject combination I teach.

#### Acceptance Criteria

1. THE System SHALL store Classroom records with a `name` of 1–100 characters, a `subject`, a `semester_id` foreign key, and an auto-generated `id`.
2. WHEN the teacher creates a Classroom, THE System SHALL associate it with the specified Semester and persist the record.
3. WHILE an active Semester is set, THE System SHALL list all Classrooms belonging to that active Semester on the Dashboard.
4. WHEN the teacher navigates to a non-active Semester, THE System SHALL display that Semester's Classrooms in read-only mode without altering the active working context or the `is_active` flags of any Semester.
5. IF the teacher attempts to create a Classroom with a duplicate `name` and `subject` combination within the same Semester, THEN THE System SHALL return a validation error indicating that the name and subject combination already exists in that Semester.
6. IF no active Semester is set, THEN THE System SHALL display a message on the Dashboard indicating that no active semester is configured and suppress the Classroom list.

---

### Requirement 4: Student Roster Management

**User Story:** As a teacher, I want to maintain a global student index and enroll students into classrooms with attendance numbers, so that student identity is consistent across all my classes.

#### Acceptance Criteria

1. THE System SHALL store Student records with a globally unique `nis` of 1–20 non-empty characters, a `name`, and an auto-generated `id`.
2. THE System SHALL store Enrollment records that map a Student to a Classroom with an `attendance_number` that is an integer in the range 1–99 and is unique within that Classroom.
3. WHEN the teacher adds a Student to a Classroom, THE System SHALL match the Student by `nis`: if a Student record with that `nis` exists, reuse it and preserve its existing `name`; otherwise create a new Student record. In both cases, THE System SHALL create a new Enrollment record for that Classroom.
4. WHEN the teacher views a Classroom roster, THE System SHALL display the Enrollment list ordered by `attendance_number` ascending.
5. IF the teacher attempts to enroll a Student with a `nis` that is already enrolled in the same Classroom, THEN THE System SHALL display a validation error indicating the student is already enrolled and leave existing records unchanged.
6. IF the teacher attempts to assign an `attendance_number` that is already used in the same Classroom, THEN THE System SHALL display a validation error indicating the attendance number is already taken and leave existing records unchanged.

---

### Requirement 5: Bulk Roster Import via TSV Paste

**User Story:** As a teacher, I want to paste TSV data copied from Google Sheets or Excel to instantly populate or update a classroom roster, so that I can set up a new class in seconds without manual row-by-row entry.

#### Acceptance Criteria

1. THE System SHALL accept a pasted TSV payload with an optional header row followed by data rows containing exactly three tab-separated columns in the order: `No` (positive integer, attendance number), `No Induk` (NIS, non-empty, ≤ 20 characters), `Nama Siswa` (student name, non-empty, ≤ 100 characters), with a maximum of 100 data rows per paste.
2. WHEN the teacher pastes a valid TSV payload into the bulk import interface, THE System SHALL parse each data row and upsert the corresponding Student and Enrollment records for the active Classroom.
3. WHEN a TSV row contains a `nis` matching an existing global Student record, THE System SHALL update the Student's `name` and `attendance_number` to the values in the TSV row and upsert the Enrollment without creating a duplicate Student record.
4. WHEN the full TSV payload has been processed, THE System SHALL display a summary indicating the count of records created, updated, and skipped, with a list of per-row errors for any skipped rows.
5. IF a TSV row is malformed (missing a required column, non-positive or non-integer `No`, empty `No Induk`, or `Nama Siswa` exceeding 100 characters), THEN THE System SHALL skip that row, record an error message indicating the row number and the nature of the violation, and continue processing remaining rows.
6. IF a TSV paste contains two or more rows with the same `No Induk`, THEN THE System SHALL process the first occurrence and skip all subsequent duplicate rows, recording an error for each skipped duplicate indicating the row number and the conflicting `No Induk`.
7. FOR ALL valid TSV payloads, THE System SHALL be able to serialize the resulting Enrollment list back into a TSV string such that re-parsing the serialized output produces an Enrollment list with identical `attendance_number`, `nis`, and `name` values for every record.

---

### Requirement 6: Assessment Category Management

**User Story:** As a teacher, I want to create and configure assessment categories with weights, so that I can define how different task types contribute to a student's overall grade.

#### Acceptance Criteria

1. THE System SHALL store Assessment_Category records with a `name` of 1–100 non-empty characters, a `weight` numeric value in the range 0.01–100.00 inclusive, and an auto-generated `id`.
2. WHEN the teacher creates an Assessment_Category, THE System SHALL persist the record with the provided name and weight.
3. WHEN the teacher updates an existing Assessment_Category's `name` or `weight`, THE System SHALL persist the changes without modifying any existing Score records associated with Assessments in that category.
4. IF the teacher provides a `weight` value that is not a number, is zero, or is negative, THEN THE System SHALL return a validation error indicating that weight must be a positive number between 0.01 and 100.00, and leave the Assessment_Category record unchanged.
5. IF the teacher provides an Assessment_Category `name` that is empty or exceeds 100 characters, THEN THE System SHALL return a validation error indicating the name length constraint and leave the record unchanged.
6. IF the teacher attempts to create an Assessment_Category with a `name` that already exists, THEN THE System SHALL return a validation error indicating the name is already in use.
7. IF the teacher attempts to update an Assessment_Category that does not exist, THEN THE System SHALL return a validation error indicating the category was not found.

---

### Requirement 7: Dynamic Assessment Column Management

**User Story:** As a teacher, I want to add individual assessment columns to a classroom at any time without schema changes or breaking existing grade data, so that I can reflect the actual assessment schedule as it unfolds.

#### Acceptance Criteria

1. THE System SHALL store Assessment records linked to a Classroom and an Assessment_Category, with a `title`, a `passing_score` (KKM), a `max_score`, an `order_index`, and an auto-generated `id`.
2. WHEN the teacher creates an Assessment for a Classroom, THE System SHALL assign it an `order_index` equal to one more than the current highest `order_index` among Assessments in that Classroom, or `1` if no Assessments exist yet.
3. IF the teacher does not specify a `passing_score` when creating an Assessment, THEN THE System SHALL set the `passing_score` to `75.0`.
4. WHEN the teacher creates an Assessment, THE System SHALL accept a `max_score` greater than `0` and a `passing_score` in the range `0.0` to `max_score` inclusive.
5. WHEN the teacher edits an Assessment, THE System SHALL accept an updated `max_score` greater than `0` and an updated `passing_score` in the range `0.0` to the updated `max_score` inclusive.
6. WHEN the teacher reorders Assessment columns within a Classroom, THE System SHALL update the `order_index` of every Assessment in that Classroom whose position changes as a result of the reorder.
7. THE System SHALL display Assessment columns in the Grade_Ledger in ascending `order_index` order.
8. IF the teacher attempts to create or edit an Assessment with a `max_score` less than or equal to `0`, THEN THE System SHALL return a validation error indicating that `max_score` must be greater than `0`.
9. IF the teacher attempts to create or edit an Assessment with a `passing_score` less than `0` or greater than `max_score`, THEN THE System SHALL return a validation error indicating that `passing_score` must be between `0.0` and `max_score` inclusive.
10. IF the teacher attempts to create an Assessment with a `title` that already exists within the same Classroom, THEN THE System SHALL return a validation error indicating that the `title` must be unique within the Classroom.

---

### Requirement 8: Score Entry and Grade Ledger

**User Story:** As a teacher, I want to enter and edit raw scores in a spreadsheet-like grade ledger with keyboard navigation, so that I can record grades quickly without leaving the keyboard.

#### Acceptance Criteria

1. THE Grade_Ledger SHALL display each enrolled Student as a row and each Assessment as a column for the active Classroom.
2. WHEN the teacher presses the `Enter` key while a score cell is focused, THE Grade_Ledger SHALL advance focus to the score cell in the next row of the same Assessment column; if the current row is the last row, THE Grade_Ledger SHALL retain focus on the current cell.
3. WHEN the teacher presses the `Tab` key while a score cell is focused, THE Grade_Ledger SHALL advance focus to the score cell in the next Assessment column of the same row; if the current column is the last column, THE Grade_Ledger SHALL retain focus on the current cell.
4. WHEN the teacher commits a cell edit (via `Enter`, `Tab`, or moving focus away), THE System SHALL persist the `raw_score` value and update the `final_score` and `is_remedial` flag in the same database transaction.
5. IF the teacher enters a `raw_score` outside the range `[0, max_score]`, THEN THE System SHALL display an inline validation error on that cell, retain focus on the cell, and reject the entry without persisting the value.
6. IF the teacher commits a cell with an empty value, THEN THE System SHALL leave the existing `raw_score` for that cell unchanged.
7. WHILE a Score cell has `is_remedial` set to `true`, THE System SHALL render that cell with a background color that is visually distinct from cells where `is_remedial` is `false`.
8. WHEN a `raw_score` is committed, THE System SHALL derive `is_remedial` as `true` if `raw_score` is less than the Assessment's `passing_score`, and `false` otherwise.
9. WHEN the teacher commits a cell edit and the cell currently has no Score record, THE System SHALL create a new Score record for that Student and Assessment with the entered `raw_score`.

---

### Requirement 9: Remedial (Remidi) Engine

**User Story:** As a teacher, I want the system to automatically flag students who score below the KKM and recalculate their final score when a remedial score is entered, so that I don't have to manually track or compute remedial outcomes.

#### Acceptance Criteria

1. WHEN a `raw_score` is persisted and the value is less than the Assessment's `passing_score` (KKM), THE System SHALL set the Score's `is_remedial` flag to `true` and set `final_score` equal to `raw_score`.
2. WHEN a `raw_score` is persisted and the value is greater than or equal to the Assessment's `passing_score` (KKM), THE System SHALL set the Score's `is_remedial` flag to `false` and set `final_score` equal to `raw_score`.
3. WHEN a `remedial_score` is entered for a Score where `is_remedial` is `true` and the `remedial_score` is greater than or equal to the Assessment's `passing_score` (KKM), THE System SHALL set `final_score` to the Assessment's `passing_score`.
4. WHEN a `remedial_score` is entered for a Score where `is_remedial` is `true` and the `remedial_score` is less than the Assessment's `passing_score` (KKM), THE System SHALL set `final_score` to the `remedial_score` value.
5. WHEN a Score's `is_remedial` flag is `true` and no `remedial_score` has been entered, THE System SHALL display a pending-remedial indicator on that Score's cell distinct from the indicator shown when a `remedial_score` has been recorded.
6. IF a `remedial_score` is entered for a Score where `is_remedial` is `false`, THEN THE System SHALL reject the input, leave `final_score` unchanged, and display an error message indicating that the student does not have a pending remedial status.

---

### Requirement 10: Historical Data Access

**User Story:** As a teacher, I want to view archived class rosters and grade data from past semesters without affecting my current working context, so that I can reference previous records at any time.

#### Acceptance Criteria

1. WHEN the teacher selects a non-active Academic_Year or Semester, THE System SHALL display its Classroom, Enrollment, and Score records.
2. WHILE the teacher is viewing an archived Semester, THE System SHALL display the Grade_Ledger in a read-only mode; IF the teacher attempts to edit a Score, Enrollment, or Assessment record, THEN THE System SHALL reject the action and display an error message indicating that the archived semester cannot be modified.
3. WHILE the teacher is viewing an archived Semester, THE System SHALL display a persistent read-only banner in the page header indicating the archived context.
4. WHEN a new Semester is activated, THE System SHALL preserve all Score, Enrollment, Assessment, and Classroom records from prior Semesters without modification.

---

### Requirement 11: Access Control via Username and Password Authentication

**User Story:** As a teacher, I want access to the dashboard to be protected by a secure, self-contained username and password authentication system, so that only authenticated users can access or modify grade data.

#### Acceptance Criteria

1. THE System SHALL require an active, unexpired session token, transmitted as an HTTP-only cookie, before serving any protected Dashboard page or API route.
2. WHEN an unauthenticated request reaches a protected page route, THE System SHALL respond with an HTTP redirect to `/login`.
3. WHEN an unauthenticated request reaches a protected API route (`/api/*`), THE System SHALL respond with HTTP 401 Unauthorized.
4. THE System SHALL store user credentials in Cloudflare D1 with salted password hashes computed using the Web Crypto API (`crypto.subtle` with PBKDF2/SHA-256).
5. THE System SHALL maintain sessions in the Cloudflare D1 `sessions` table, associating each valid session token with a user ID and expiration timestamp.
6. WHEN a user successfully logs in via `POST /api/auth/login`, THE System SHALL generate a cryptographically secure session token, record it in D1 with a 30-day expiration, and set an `HttpOnly`, `SameSite=Lax`, `Path=/` session cookie.
7. WHEN a user logs out via `POST /api/auth/logout`, THE System SHALL delete the session record from D1 and clear the session cookie.

---

### Requirement 12: Edge Deployment on Cloudflare Pages + D1

**User Story:** As a teacher, I want the system deployed on Cloudflare Pages with D1 storage under my personal domain, so that I get zero-cost edge hosting without managing servers.

#### Acceptance Criteria

1. THE System SHALL run on the Cloudflare Pages SSR Edge Runtime with Astro as the frontend framework.
2. THE System SHALL use Cloudflare D1 as the exclusive storage layer, accessed via Drizzle ORM.
3. THE System SHALL serve all routes under a personal custom domain configured in Cloudflare Pages and enforce HTTPS on that domain.
4. THE System SHALL NOT require any always-on server infrastructure outside Cloudflare's edge network.
5. WHEN a database migration is executed, THE System SHALL apply schema changes to the Cloudflare D1 instance without manual SQL edits, using Drizzle ORM migration tooling.
6. IF a database migration step fails, THEN THE System SHALL halt the migration, surface an error indicating which step failed, and leave the existing database schema unchanged.
