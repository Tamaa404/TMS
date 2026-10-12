# Implementation Plan: Teacher Management System

## Overview

Implement the Personal Teacher Management System as an Astro SSR application on Cloudflare Pages Edge Runtime, backed by Cloudflare D1 via Drizzle ORM, with Cloudflare Zero Trust JWT validation, React islands for interactive UI, and a full property-based test suite covering all 22 correctness properties.

The implementation follows a bottom-up approach: project scaffolding → database schema → middleware/auth → API routes → Astro pages → React islands → tests.

---

## Tasks

- [x] 1. Scaffold project and configure tooling
  - [x] 1.1 Initialise Astro project with SSR output and Cloudflare adapter
    - Run `npm create astro@latest` with `output: 'server'` and install `@astrojs/cloudflare`, configure `astro.config.mjs` with `adapter: cloudflare({ platformProxy: { enabled: true } })`
    - Install and configure Tailwind CSS v4 via `@astrojs/tailwind`
    - Install React integration (`@astrojs/react`) and add to `astro.config.mjs`
    - Create `wrangler.toml` with D1 binding name `TMS_DB` and Pages project settings
    - _Requirements: 12.1, 12.2, 12.4_
  - [x] 1.2 Install and configure Drizzle ORM and tooling
    - Install `drizzle-orm`, `drizzle-kit`, and `@cloudflare/workers-types`
    - Add `drizzle.config.ts` pointing at `src/db/migrations/` and the D1 binding
    - Add `npm` scripts: `db:generate`, `db:migrate:local`, `db:migrate:remote`
    - _Requirements: 12.2, 12.5_
  - [x] 1.3 Install and configure testing frameworks
    - Install `vitest`, `@vitest/coverage-v8`, `fast-check`, and `@playwright/test`
    - Create `vitest.config.ts` with environment set to `node` and coverage thresholds
    - Create `playwright.config.ts` targeting the local dev server
    - _Requirements: (testing infrastructure)_

- [x] 2. Define database schema and generate migrations
  - [x] 2.1 Write Drizzle schema (`src/db/schema.ts`)
    - Define all eight tables: `academic_years`, `semesters`, `classrooms`, `students`, `enrollments`, `assessment_categories`, `assessments`, `scores` exactly as specified in the design
    - Include all `unique()` constraints, FK references, and column defaults
    - _Requirements: 1.1, 2.1, 3.1, 4.1, 4.2, 6.1, 7.1, 8.4_
  - [x] 2.2 Create Drizzle DB client factory (`src/db/client.ts`)
    - Export `createDb(d1: D1Database)` factory using `drizzle(d1, { schema })`
    - _Requirements: 12.2_
  - [x] 2.3 Generate and verify initial migration
    - Run `drizzle-kit generate` to produce the first migration SQL file under `src/db/migrations/`
    - Verify the generated SQL contains all tables and constraints
    - _Requirements: 12.5, 12.6_

- [x] 3. Implement Cloudflare Access JWT validation middleware
  - [x] 3.1 Implement JWT validation utility (`src/lib/auth.ts`)
    - Write `validateCloudflareAccessJWT(jwt: string, teamDomain: string): Promise<boolean>`
    - Fetch RS256 public keys from `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, cache in a module-level `Map` keyed by `kid`
    - Validate signature, `exp`, `iss`, and `aud` claims using the Web Crypto API
    - _Requirements: 11.1, 11.5_
  - [ ]* 3.2 Write unit tests for JWT validation utility
    - Test valid JWT returns `true`; expired JWT returns `false`; wrong signature returns `false`; invalid `iss`/`aud` returns `false`
    - Mock the JWKS fetch to avoid network calls
    - **Property 22: JWT Validation Correctness**
    - **Validates: Requirements 11.1, 11.5**
  - [x] 3.3 Implement Astro middleware (`src/middleware.ts`)
    - Extract JWT from `Cf-Access-Jwt-Assertion` header or `CF_Authorization` cookie
    - Reject with HTTP 401 if missing or invalid; call `next()` on success
    - Read `CF_TEAM_DOMAIN` from `context.locals.runtime.env`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_

- [x] 4. Checkpoint — schema, client, and auth baseline
  - Ensure `db:migrate:local` runs without error, the DB client factory imports correctly, and the middleware unit tests pass. Ask the user if anything is unclear before continuing.

- [x] 5. Implement core business logic libraries
  - [x] 5.1 Implement remedial engine (`src/lib/remedial.ts`)
    - Export pure functions: `deriveRemedialFlags(rawScore, passingScore)` → `{ is_remedial, final_score }` and `computeFinalScoreAfterRemedial(remedialScore, passingScore)` → `final_score`
    - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - [x]* 5.2 Write property-based test for remedial score derivation
    - **Property 18: Remedial Score Derivation** — for any `raw_score ∈ [0, max_score]` and `passing_score ∈ [0, max_score]`, assert `is_remedial = (raw_score < passing_score)` and `final_score = raw_score`
    - **Validates: Requirements 8.4, 8.8, 9.1, 9.2**
  - [x]* 5.3 Write property-based test for remedial final score computation
    - **Property 19: Remedial Final Score Computation** — for any `is_remedial = true` score, assert `final_score = passing_score` when `remedial_score >= passing_score`, else `final_score = remedial_score`
    - **Validates: Requirements 9.3, 9.4**
  - [x] 5.4 Implement TSV parser and serializer (`src/lib/tsv.ts`)
    - Export `parseTSV(raw: string): { valid: ImportRow[]; errors: RowError[] }` with header-row detection, per-row validation (col count, positive-int `No`, NIS ≤20, name ≤100), and first-occurrence-wins NIS deduplication
    - Export `serializeEnrollmentsToTSV(enrollments: EnrollmentRow[]): string`
    - _Requirements: 5.1, 5.5, 5.6, 5.7_
  - [x]* 5.5 Write property-based test for TSV serialization round-trip
    - **Property 10: TSV Serialization Round-Trip** — for any valid enrollment list, `parseTSV(serializeEnrollmentsToTSV(list)).valid` must equal `list`
    - **Validates: Requirements 5.7**
  - [x]* 5.6 Write unit tests for TSV parser edge cases
    - Test malformed rows, duplicate NIS, empty NIS, name > 100 chars, non-integer No, zero/negative No
    - _Requirements: 5.1, 5.5, 5.6_
  - [x] 5.7 Implement assessment order-index helper (`src/lib/assessments.ts`)
    - Export `nextOrderIndex(existing: number[]): number` — returns `max + 1` or `1` if empty
    - _Requirements: 7.2_
  - [x] 5.8 Write property-based test for assessment order index auto-assignment
    - **Property 16: Assessment Order Index Auto-Assignment** — for any list of existing `order_index` values, `nextOrderIndex` must equal `max + 1` or `1` if empty
    - **Validates: Requirements 7.2**

- [x] 6. Checkpoint — business logic libraries
  - Ensure all property-based tests and unit tests in `src/lib/` pass with `vitest --run`. Ask the user if questions arise.

- [x] 7. Implement Academic Year API routes
  - [x] 7.1 Implement `GET /api/academic-years` and `POST /api/academic-years` (`src/pages/api/academic-years/index.ts`)
    - GET: return all academic year records ordered by name
    - POST: validate name (1–20 chars, unique); insert with `is_active = false`; return 422 on validation failure or 409 on duplicate
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6_
  - [x] 7.2 Implement `PATCH /api/academic-years/[id]/activate` (`src/pages/api/academic-years/[id]/activate.ts`)
    - In a single transaction: `UPDATE SET is_active = false WHERE id != ?`, then `UPDATE SET is_active = true WHERE id = ?`
    - Idempotent — return success even if already active
    - _Requirements: 1.3, 1.7_
  - [ ]* 7.3 Write property-based test for new academic year defaults to inactive
    - **Property 1: New Academic Year Defaults to Inactive** — for any valid name, created academic year must have `is_active = false`
    - **Validates: Requirements 1.2**
  - [ ]* 7.4 Write property-based test for academic year activation exclusivity
    - **Property 2: Academic Year Activation Exclusivity** — after any activation, exactly one record has `is_active = true` and it is the activated one; idempotent activation preserves this invariant
    - **Validates: Requirements 1.3, 1.7**
  - [ ]* 7.5 Write property-based test for duplicate academic year name rejection
    - **Property 3: Duplicate Academic Year Name Is Rejected** — creating a second academic year with the same name must fail and leave the record count unchanged
    - **Validates: Requirements 1.5**

- [x] 8. Implement Semester API routes
  - [x] 8.1 Implement `GET /api/semesters` and `POST /api/semesters` (`src/pages/api/semesters/index.ts`)
    - GET: return semesters filtered by `academic_year_id` query param
    - POST: validate name (`Ganjil`|`Genap`), `term_number` (1|2), existence of `academic_year_id`; insert with `is_active = false`; return 422/409 on error
    - _Requirements: 2.1, 2.2, 2.5, 2.6_
  - [x] 8.2 Implement `PATCH /api/semesters/[id]/activate`
    - Global exclusivity: set all semesters `is_active = false`, then set target `is_active = true` in one transaction
    - _Requirements: 2.3_
  - [ ]* 8.3 Write property-based test for semester activation global exclusivity
    - **Property 4: Semester Activation Global Exclusivity** — across any set of semesters spanning multiple academic years, after activation exactly one semester has `is_active = true`
    - **Validates: Requirements 2.3**
  - [ ]* 8.4 Write property-based test for semester creation associates correct academic year
    - **Property 5: Semester Creation Associates Correct Academic Year** — created semester's `academic_year_id` must equal the supplied id
    - **Validates: Requirements 2.2**
  - [ ]* 8.5 Write property-based test for duplicate semester name within same academic year
    - **Property 6: Duplicate Semester Name Within Same Academic Year Is Rejected** — second creation with the same name in the same academic year must fail and leave existing records unchanged
    - **Validates: Requirements 2.5**

- [x] 9. Implement Classroom, Student, and Enrollment API routes
  - [x] 9.1 Implement `GET /api/classrooms` and `POST /api/classrooms` (`src/pages/api/classrooms/index.ts`)
    - GET: return classrooms for the given `semester_id`
    - POST: validate name (1–100 chars), subject, unique `(semester_id, name, subject)`; insert and return
    - _Requirements: 3.1, 3.2, 3.5_
  - [x] 9.2 Implement `GET /api/students` and `POST /api/students` (`src/pages/api/students/index.ts`)
    - POST: upsert student by NIS — if NIS exists reuse record, else create; always create enrollment; return 409 if student already enrolled in classroom
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6_
  - [x] 9.3 Implement `GET /api/enrollments` and `POST /api/enrollments` (`src/pages/api/enrollments/index.ts`)
    - GET: return enrollments for `classroom_id` ordered by `attendance_number` ascending
    - POST: create enrollment record with uniqueness checks
    - _Requirements: 4.2, 4.4, 4.5, 4.6_
  - [x] 9.4 Implement `DELETE /api/enrollments/[id]` (`src/pages/api/enrollments/[id].ts`)
    - Delete enrollment by id; check archived semester guard (return 403 `SEMESTER_ARCHIVED` if semester inactive)
    - _Requirements: 10.2_
  - [x] 9.5 Implement `POST /api/enrollments/import` (`src/pages/api/enrollments/import.ts`)
    - Accept `{ classroom_id, rows: ImportRow[] }`; upsert students and enrollments in a single transaction; return `{ created, updated, skipped, errors }`
    - Apply archived semester guard
    - _Requirements: 5.2, 5.3, 5.4, 10.2_
  - [ ]* 9.6 Write property-based test for student upsert preserves global identity
    - **Property 8: Student Upsert Preserves Global Identity** — adding an existing NIS to any classroom must reuse the student record and create exactly one new enrollment
    - **Validates: Requirements 4.3**
  - [ ]* 9.7 Write property-based test for enrollment list ordering
    - **Property 9: Enrollment List Is Ordered by Attendance Number** — for any classroom with N enrollments, the query result must be in strictly ascending `attendance_number` order
    - **Validates: Requirements 4.4**
  - [ ]* 9.8 Write property-based test for TSV import completeness
    - **Property 11: TSV Import Completeness** — after a valid import, every row's NIS and `attendance_number` must appear in the classroom's enrollment list with the correct name
    - **Validates: Requirements 5.2**
  - [ ]* 9.9 Write property-based test for TSV import summary counts
    - **Property 12: TSV Import Summary Counts Are Accurate** — `created + updated + skipped = total rows processed` and `skipped = rows with errors`
    - **Validates: Requirements 5.4**
  - [x]* 9.10 Write property-based test for TSV duplicate NIS first-occurrence-wins
    - **Property 13: TSV Duplicate NIS — First Occurrence Wins** — enrollment for a duplicated NIS must reflect the first row's values; all subsequent duplicate rows appear in the error list
    - **Validates: Requirements 5.6**

- [x] 10. Implement Assessment Category and Assessment API routes
  - [x] 10.1 Implement `GET /api/assessment-categories`, `POST /api/assessment-categories`, `PUT /api/assessment-categories/[id]` (`src/pages/api/assessment-categories/`)
    - POST: validate name (1–100 chars, unique), weight (0.01–100.00); insert
    - PUT: validate and update name/weight; return 404 if not found; score records must remain unchanged
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [x] 10.2 Implement `GET /api/assessments`, `POST /api/assessments`, `PUT /api/assessments/[id]`, `DELETE /api/assessments/[id]` (`src/pages/api/assessments/`)
    - POST: validate title (unique within classroom), `max_score > 0`, `passing_score ∈ [0, max_score]`; auto-assign `order_index` using `nextOrderIndex`; default `passing_score = 75.0`
    - PUT: same validations for updates; apply archived semester guard
    - DELETE: apply archived semester guard
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.8, 7.9, 7.10, 10.2_
  - [x] 10.3 Implement `PATCH /api/assessments/[id]/reorder` (`src/pages/api/assessments/[id]/reorder.ts`)
    - Accept new ordered list of assessment IDs; update all `order_index` values in a single transaction; apply archived semester guard
    - _Requirements: 7.6, 10.2_
  - [ ]* 10.4 Write property-based test for assessment category creation round-trip
    - **Property 14: Assessment Category Creation Round-Trip** — for any valid name and weight, reading back the created record must return the same name and weight
    - **Validates: Requirements 6.2**
  - [ ]* 10.5 Write property-based test for assessment category update does not affect scores
    - **Property 15: Assessment Category Update Does Not Affect Scores** — updating a category's name or weight must leave all score `raw_score`, `remedial_score`, `final_score`, and `is_remedial` values unchanged
    - **Validates: Requirements 6.3**
  - [x]* 10.6 Write property-based test for assessment reorder produces distinct contiguous indices
    - **Property 17: Assessment Reorder Produces Distinct Contiguous Indices** — after any reorder, the set of `order_index` values across all assessments in the classroom must be exactly `{1, 2, …, N}`
    - **Validates: Requirements 7.6**

- [x] 11. Implement Score API routes
  - [x] 11.1 Implement `POST /api/scores` (`src/pages/api/scores/index.ts`)
    - Accept `{ assessment_id, student_id, raw_score }`; validate `raw_score ∈ [0, max_score]`; use `deriveRemedialFlags` from `src/lib/remedial.ts`; upsert score; apply archived semester guard
    - Return `{ id, raw_score, final_score, is_remedial }`
    - _Requirements: 8.4, 8.5, 8.8, 8.9, 9.1, 9.2, 10.2_
  - [x] 11.2 Implement `GET /api/scores` (`src/pages/api/scores/index.ts`)
    - GET: return all scores for a given `classroom_id`, keyed by `${student_id}_${assessment_id}`
    - _Requirements: 8.1_
  - [x] 11.3 Implement `PATCH /api/scores/[id]/remedial` (`src/pages/api/scores/[id]/remedial.ts`)
    - Validate `is_remedial = true` on the score record (422 otherwise); use `computeFinalScoreAfterRemedial`; update and return `{ id, final_score, remedial_score }`; apply archived semester guard
    - _Requirements: 9.3, 9.4, 9.6, 10.2_

- [x] 12. Checkpoint — all API routes complete
  - Ensure all API route unit tests and property-based tests pass with `vitest --run`. Ask the user if questions arise before building the UI.

- [x] 13. Implement Astro SSR pages
  - [x] 13.1 Implement Dashboard (`src/pages/index.astro`)
    - Fetch active semester from D1; if none, render "no active semester" CTA; otherwise list classrooms for active semester
    - _Requirements: 3.3, 3.6, 2.4_
  - [x] 13.2 Implement Academic Year list and detail pages (`src/pages/academic-years/index.astro`, `[id].astro`)
    - List page: fetch and display all academic years with activate button
    - Detail page: list semesters for the academic year with activate button
    - _Requirements: 1.4, 2.3_
  - [x] 13.3 Implement Semester detail page (`src/pages/semesters/[id].astro`)
    - Fetch semester and its classrooms; detect active vs. archived; if archived show persistent read-only banner
    - _Requirements: 3.4, 10.1, 10.3_
  - [x] 13.4 Implement Classroom detail page (`src/pages/classrooms/[id].astro`)
    - Fetch classroom, enrollments, assessments, and scores from D1; pass as props to `GradeLedger` island
    - Show archived banner if semester is inactive
    - _Requirements: 8.1, 10.1, 10.3_
  - [x] 13.5 Implement Classroom roster import page (`src/pages/classrooms/[id]/roster.astro`)
    - Mount `TSVImportDialog` island; pass `classroomId` as prop
    - _Requirements: 5.1_

- [x] 14. Implement React islands
  - [x] 14.1 Implement `ScoreCell.tsx` (`src/components/ScoreCell.tsx`)
    - Manage edit/view state; render with correct background per `is_remedial` and `remedial_score` presence (yellow/orange/default per design); inline validation error display
    - _Requirements: 8.5, 8.7, 9.5_
  - [x] 14.2 Implement `GradeLedger.tsx` (`src/components/GradeLedger.tsx`)
    - Render enrolled students as rows and assessments as columns; compose `ScoreCell` components
    - Implement keyboard navigation: `Enter` (commit + next row), `Tab` (commit + next column), `Escape` (cancel), arrow keys (move focus)
    - Optimistic state update on cell commit; revert on API error; call `POST /api/scores` or `PATCH /api/scores/:id/remedial`
    - Display per-cell inline error messages
    - Read-only mode when `isArchived` prop is true
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 10.2_
  - [x] 14.3 Implement `TSVImportDialog.tsx` (`src/components/TSVImportDialog.tsx`)
    - Paste-area textarea; parse using `parseTSV` from `src/lib/tsv.ts` on change; render preview table with per-row error annotations
    - On "Import" click, `POST /api/enrollments/import`; display summary `{ created, updated, skipped, errors }`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [x] 14.4 Implement `AssessmentColumnManager.tsx` (`src/components/AssessmentColumnManager.tsx`)
    - List assessment columns for classroom; drag-to-reorder (HTML5 drag API or pointer events); inline create form (title, category, passing score, max score); inline edit
    - On reorder, call `PATCH /api/assessments/:id/reorder`; on create, call `POST /api/assessments`; on edit, call `PUT /api/assessments/:id`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

- [x] 15. Checkpoint — UI complete
  - Ensure all Astro pages render without errors against the local D1 instance (`wrangler pages dev`). Ask the user if questions arise before writing integration and E2E tests.

- [x] 16. Write integration tests
  - [x] 16.1 Write integration tests for Academic Year and Semester CRUD and activation exclusivity
    - Full create → list → activate → verify exclusivity lifecycle using Wrangler local D1
    - Test archived semester write-protection (expect 403 `SEMESTER_ARCHIVED`)
    - **Property 2 (integration): Academic Year Activation Exclusivity**
    - **Property 4 (integration): Semester Activation Global Exclusivity**
    - _Requirements: 1.3, 1.7, 2.3, 10.2_
  - [x] 16.2 Write integration tests for Classroom, Enrollment, and Student lifecycle
    - Create academic year → semester → classroom → enroll students → verify ordering
    - Test duplicate NIS upsert and duplicate attendance number rejection
    - _Requirements: 3.2, 4.3, 4.4, 4.5, 4.6_
  - [x] 16.3 Write integration tests for Assessment lifecycle and reorder
    - Create assessments → verify `order_index` auto-assignment → reorder → verify contiguous indices
    - **Property 17 (integration): Reorder produces `{1,…,N}`**
    - _Requirements: 7.2, 7.6_
  - [x] 16.4 Write integration tests for Score entry and remedial engine
    - Commit raw score → verify `is_remedial` and `final_score`; submit remedial score → verify capped `final_score`
    - Test rejection of remedial entry on non-remedial score
    - **Property 18 (integration)** and **Property 19 (integration)**
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6_
  - [x] 16.5 Write integration test for migration applies cleanly from scratch
    - Apply migration to a fresh local D1 instance; verify all tables exist with correct columns
    - _Requirements: 12.5, 12.6_
  - [x]* 16.6 Write property-based test for classroom creation round-trip
    - **Property 7: Classroom Creation Round-Trip** — for any valid semester_id, name, and subject, the created classroom read back must have identical values
    - **Validates: Requirements 3.2**

- [x] 17. Write Playwright E2E tests
  - [x] 17.1 Write E2E test: full happy-path user journey
    - Activate academic year and semester → create classroom → import roster via TSV paste → add assessments → enter scores → enter remedial score → verify ledger display
    - _Requirements: 1.3, 2.3, 3.2, 5.2, 7.2, 8.4, 9.3_
  - [x]* 17.2 Write E2E test: archived semester read-only mode
    - Navigate to archived semester → verify read-only banner present → attempt score edit → verify rejection message
    - _Requirements: 10.1, 10.2, 10.3_
  - [x]* 17.3 Write E2E test: no active semester CTA
    - Load dashboard with no active semester → verify CTA message is shown and classroom list is suppressed
    - _Requirements: 2.4, 3.6_

- [x] 18. Configure Cloudflare deployment
  - [x] 18.1 Configure `wrangler.toml` for production D1 binding and Pages project
    - Set `name`, `compatibility_date`, `d1_databases` binding with production DB id
    - Document `npx wrangler d1 migrations apply TMS_DB --remote` in `README.md`
    - _Requirements: 12.1, 12.3, 12.4, 12.5_
  - [x] 18.2 Configure Cloudflare Zero Trust access policy environment variable
    - Document required `CF_TEAM_DOMAIN` environment variable in Pages project settings
    - Add type declaration for `CF_TEAM_DOMAIN` in `env.d.ts` under `App.Locals`
    - _Requirements: 11.1, 11.4_

- [x] 19. Final checkpoint — all tests pass
  - Run `vitest --run` (unit + property-based tests) and verify all 22 properties are covered. Ask the user if any questions arise before marking the feature complete.

---

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP; core functionality is unaffected
- Property-based tests use `fast-check` with a minimum of 100 iterations per property; each test file carries a comment `// Feature: teacher-management-system, Property N: <text>`
- All 22 correctness properties from the design document are covered: Properties 1–9 in tasks 7–9, Properties 10–13 in tasks 5 and 9, Properties 14–17 in task 10, Properties 18–21 in tasks 5 and 11, Property 22 in task 3
- The archived semester guard (Property 21) is applied at the API layer in tasks 9, 10, and 11
- Integration tests in task 16 use `@miniflare/d1` or `wrangler dev` local D1; they complement rather than replace property tests
- Checkpoints at tasks 4, 6, 12, 15, and 19 ensure incremental validation throughout

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3"] },
    { "id": 3, "tasks": ["3.1", "5.1", "5.4", "5.7"] },
    { "id": 4, "tasks": ["3.2", "3.3", "5.2", "5.3", "5.5", "5.6", "5.8"] },
    { "id": 5, "tasks": ["7.1", "8.1", "9.1", "9.2", "9.3", "9.4", "10.1", "11.2"] },
    { "id": 6, "tasks": ["7.2", "8.2", "9.5", "10.2", "10.3", "11.1", "11.3"] },
    { "id": 7, "tasks": ["7.3", "7.4", "7.5", "8.3", "8.4", "8.5", "9.6", "9.7", "9.8", "9.9", "9.10", "10.4", "10.5", "10.6"] },
    { "id": 8, "tasks": ["13.1", "13.2", "13.3"] },
    { "id": 9, "tasks": ["13.4", "13.5"] },
    { "id": 10, "tasks": ["14.1"] },
    { "id": 11, "tasks": ["14.2", "14.3", "14.4"] },
    { "id": 12, "tasks": ["16.1", "16.2", "16.3", "16.4", "16.5", "16.6"] },
    { "id": 13, "tasks": ["17.1", "18.1", "18.2"] },
    { "id": 14, "tasks": ["17.2", "17.3"] }
  ]
}
```
