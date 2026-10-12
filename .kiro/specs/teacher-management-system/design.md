# Design Document

## Teacher Management System

---

## Overview

The Personal Teacher Management System (TMS) is a local-first, single-teacher web application for managing academic data across multiple years, semesters, classrooms, and subjects. It delivers a spreadsheet-grade grade ledger, an automated remedial engine, dynamic assessment column management, and bulk TSV roster import.

The system is deployed as a server-side rendered (SSR) Astro application running on Cloudflare Pages Edge Runtime, backed by Cloudflare D1 (edge SQLite) via Drizzle ORM, and access-gated entirely by Cloudflare Zero Trust Email OTP — with no custom authentication tables or login forms in application code.

### Key Design Goals

- **Edge-first**: All compute and data access runs at the Cloudflare edge with minimal latency.
- **Spreadsheet-speed UX**: The grade ledger must feel like a native spreadsheet — instant keyboard navigation, inline editing, and no full-page reloads.
- **Zero auth complexity**: Authentication is entirely delegated to Cloudflare Zero Trust; the application only validates the inbound JWT.
- **Simplicity**: Single-tenant, no multi-user concurrency model needed.

---

## Architecture

### Deployment Topology

```
┌────────────────────────────────────────────────────────────────┐
│                    Cloudflare Network                          │
│                                                                │
│  ┌──────────────┐     ┌──────────────────────────────────┐    │
│  │ Cloudflare   │     │    Cloudflare Pages              │    │
│  │ Zero Trust   │────▶│    (SSR Edge Runtime)            │    │
│  │ (Email OTP)  │     │                                  │    │
│  └──────────────┘     │  ┌──────────────────────────┐   │    │
│         ▲             │  │  Astro + @astrojs/cloud-  │   │    │
│         │             │  │  flare adapter            │   │    │
│  Browser request      │  │  API Routes (.ts)         │   │    │
│  hits CF Access first │  │  Astro Pages (.astro)     │   │    │
│                       │  │  React Islands (.tsx)     │   │    │
│                       │  └────────────┬─────────────┘   │    │
│                       │               │ D1 binding       │    │
│                       │  ┌────────────▼─────────────┐   │    │
│                       │  │  Cloudflare D1 (SQLite)  │   │    │
│                       │  │  via Drizzle ORM         │   │    │
│                       │  └──────────────────────────┘   │    │
│                       └──────────────────────────────────┘    │
└────────────────────────────────────────────────────────────────┘
```

### Request Lifecycle

1. Browser issues a request to the custom domain.
2. Cloudflare Zero Trust intercepts the request. If the `CF_Authorization` cookie / `Cf-Access-Jwt-Assertion` header is absent or expired, the user is redirected to the Email OTP flow.
3. Once authenticated, Cloudflare forwards the request to the Pages Function with the signed JWT attached.
4. The Astro middleware (`src/middleware.ts`) validates the JWT signature against Cloudflare's public keys endpoint (`https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`). Any request that fails validation is rejected with HTTP 401.
5. Astro server pages and API route handlers run in the Cloudflare Pages Edge Runtime, retrieving the D1 binding from `Astro.locals.runtime.env.DB` (injected by `@astrojs/cloudflare`).
6. The Drizzle ORM client is instantiated per-request using the D1 binding and executes SQL against the D1 instance.
7. Rendered HTML (or JSON for API responses) is streamed back to the browser.

### Technology Stack

| Layer | Technology | Version |
|---|---|---|
| Frontend framework | Astro | ≥ 5.x |
| Cloudflare adapter | `@astrojs/cloudflare` | latest |
| Interactive islands | React | ≥ 19.x |
| ORM | Drizzle ORM | latest |
| DB driver | `@cloudflare/workers-types` D1 binding | — |
| Styling | Tailwind CSS | ≥ 4.x |
| TypeScript | TypeScript | ≥ 5.x |
| Migration tooling | `drizzle-kit` + `wrangler` | latest |
| Local dev | Wrangler dev + `@astrojs/cloudflare` local bindings | — |

---

## Components and Interfaces

### Astro Pages (SSR)

All pages use server-side rendering (`output: 'server'` in `astro.config.mjs`). Pages fetch data directly from D1 in their frontmatter and pass it to components as props.

```
src/
  pages/
    index.astro                  # Dashboard — active semester overview
    academic-years/
      index.astro                # List all academic years
      [id].astro                 # Academic year detail / semester list
    semesters/
      [id].astro                 # Semester detail / classroom list
    classrooms/
      [id].astro                 # Classroom detail — roster + grade ledger
      [id]/roster.astro          # Bulk TSV import UI
    api/
      academic-years/
        index.ts                 # GET list, POST create
        [id]/activate.ts         # PATCH activate
      semesters/
        index.ts                 # GET list, POST create
        [id]/activate.ts         # PATCH activate
      classrooms/
        index.ts                 # GET list, POST create
      students/
        index.ts                 # GET, POST (upsert)
      enrollments/
        index.ts                 # GET (by classroom), POST
        [id].ts                  # DELETE
      enrollments/import.ts      # POST bulk TSV import
      assessment-categories/
        index.ts                 # GET list, POST create
        [id].ts                  # PUT update
      assessments/
        index.ts                 # GET (by classroom), POST create
        [id].ts                  # PUT update, DELETE
        [id]/reorder.ts          # PATCH reorder
      scores/
        index.ts                 # GET (by classroom), POST/PUT upsert
  middleware.ts                  # Cloudflare Access JWT validation
  db/
    client.ts                    # Drizzle client factory
    schema.ts                    # Drizzle schema definitions
    migrations/                  # Drizzle-generated SQL migration files
```

### React Islands

React is used exclusively for highly interactive components that require local state and DOM event handling not practical in Astro's static template model.

| Island Component | Purpose |
|---|---|
| `GradeLedger.tsx` | High-density spreadsheet grid — score entry, keyboard navigation, remedial indicators |
| `TSVImportDialog.tsx` | Paste-area modal with preview table and import summary |
| `AssessmentColumnManager.tsx` | Drag-to-reorder assessment columns, inline create/edit |
| `ScoreCell.tsx` | Individual editable cell within GradeLedger, manages edit/view state and inline validation |

Islands are mounted with `client:load` for immediate interactivity. All initial data is serialised from the server render and passed as props; mutations are performed via `fetch()` calls to the API routes.

### Middleware (`src/middleware.ts`)

The Astro middleware intercepts every request before page/API handlers run. Its sole responsibility is Cloudflare Access JWT validation.

```typescript
// src/middleware.ts (conceptual)
export const onRequest: MiddlewareHandler = async (context, next) => {
  const jwt = context.request.headers.get('Cf-Access-Jwt-Assertion')
             ?? getCookie(context.request, 'CF_Authorization');

  if (!jwt) return new Response(null, { status: 401 });

  const teamDomain = context.locals.runtime.env.CF_TEAM_DOMAIN;
  const isValid = await validateCloudflareAccessJWT(jwt, teamDomain);

  if (!isValid) return new Response(null, { status: 401 });

  return next();
};
```

JWT validation uses the RS256 public keys published at `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` and the Web Crypto API (available in the edge runtime). Keys are cached in-memory per isolate via a module-level `Map` to avoid a JWKS fetch on every request.

### Database Client (`src/db/client.ts`)

The Drizzle client is created per-request from the D1 binding, which is available on `context.locals.runtime.env.DB` when using `@astrojs/cloudflare` with `platformProxy: true` for local dev.

```typescript
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}
```

---

## Data Models

### Drizzle Schema (`src/db/schema.ts`)

```typescript
import { sqliteTable, text, integer, real, primaryKey, unique } from 'drizzle-orm/sqlite-core';

export const academicYears = sqliteTable('academic_years', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  name:      text('name', { length: 20 }).notNull(),
  is_active: integer('is_active', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({
  unq: unique().on(t.name),
}));

export const semesters = sqliteTable('semesters', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  academic_year_id: integer('academic_year_id').notNull().references(() => academicYears.id),
  name:             text('name').notNull(),              // 'Ganjil' | 'Genap'
  term_number:      integer('term_number').notNull(),    // 1 | 2
  is_active:        integer('is_active', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({
  unq: unique().on(t.academic_year_id, t.name),
}));

export const classrooms = sqliteTable('classrooms', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  semester_id: integer('semester_id').notNull().references(() => semesters.id),
  name:        text('name', { length: 100 }).notNull(),
  subject:     text('subject').notNull(),
}, (t) => ({
  unq: unique().on(t.semester_id, t.name, t.subject),
}));

export const students = sqliteTable('students', {
  id:   integer('id').primaryKey({ autoIncrement: true }),
  nis:  text('nis', { length: 20 }).notNull().unique(),
  name: text('name').notNull(),
});

export const enrollments = sqliteTable('enrollments', {
  id:                integer('id').primaryKey({ autoIncrement: true }),
  classroom_id:      integer('classroom_id').notNull().references(() => classrooms.id),
  student_id:        integer('student_id').notNull().references(() => students.id),
  attendance_number: integer('attendance_number').notNull(),
}, (t) => ({
  unq_student:     unique().on(t.classroom_id, t.student_id),
  unq_attendance:  unique().on(t.classroom_id, t.attendance_number),
}));

export const assessmentCategories = sqliteTable('assessment_categories', {
  id:     integer('id').primaryKey({ autoIncrement: true }),
  name:   text('name', { length: 100 }).notNull().unique(),
  weight: real('weight').notNull(),
});

export const assessments = sqliteTable('assessments', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  classroom_id: integer('classroom_id').notNull().references(() => classrooms.id),
  category_id:  integer('category_id').notNull().references(() => assessmentCategories.id),
  title:        text('title').notNull(),
  passing_score: real('passing_score').notNull().default(75.0),
  max_score:     real('max_score').notNull(),
  order_index:   integer('order_index').notNull(),
}, (t) => ({
  unq: unique().on(t.classroom_id, t.title),
}));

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
```

### Entity Relationship Diagram

```mermaid
erDiagram
    ACADEMIC_YEARS {
        int id PK
        text name
        bool is_active
    }
    SEMESTERS {
        int id PK
        int academic_year_id FK
        text name
        int term_number
        bool is_active
    }
    CLASSROOMS {
        int id PK
        int semester_id FK
        text name
        text subject
    }
    STUDENTS {
        int id PK
        text nis UK
        text name
    }
    ENROLLMENTS {
        int id PK
        int classroom_id FK
        int student_id FK
        int attendance_number
    }
    ASSESSMENT_CATEGORIES {
        int id PK
        text name UK
        real weight
    }
    ASSESSMENTS {
        int id PK
        int classroom_id FK
        int category_id FK
        text title
        real passing_score
        real max_score
        int order_index
    }
    SCORES {
        int id PK
        int assessment_id FK
        int student_id FK
        real raw_score
        real remedial_score
        real final_score
        bool is_remedial
    }

    ACADEMIC_YEARS ||--o{ SEMESTERS : "has"
    SEMESTERS ||--o{ CLASSROOMS : "contains"
    CLASSROOMS ||--o{ ENROLLMENTS : "has"
    STUDENTS ||--o{ ENROLLMENTS : "enrolled in"
    CLASSROOMS ||--o{ ASSESSMENTS : "has"
    ASSESSMENT_CATEGORIES ||--o{ ASSESSMENTS : "categorises"
    ASSESSMENTS ||--o{ SCORES : "records"
    STUDENTS ||--o{ SCORES : "has"
```

### Key Data Model Decisions

**`is_active` activation pattern**: Both `academic_years` and `semesters` use a single `is_active` boolean with a constraint enforced at the application layer (not a DB unique partial index on SQLite due to limited constraint expression support). The `activate` API handler uses a single transaction: `UPDATE ... SET is_active = false WHERE id != ?; UPDATE ... SET is_active = true WHERE id = ?`. This is safe because D1 serialises writes per database.

**`scores.student_id` denormalisation**: Scores reference `student_id` directly (not via enrollment) to simplify score queries and allow scores to be looked up by `(assessment_id, student_id)` without a JOIN through enrollments.

**`final_score` computed at write time**: Rather than a computed column (not supported in D1), `final_score` is calculated at every score write in application code and stored. This avoids recalculating on every read and keeps the grade ledger query simple.

**`order_index` as integer sequence**: Assessment columns are ordered by a mutable `order_index`. On reorder, all affected rows in the same classroom are updated in a single transaction using a temporary offset trick to avoid UNIQUE constraint violations during intermediate states (if a unique constraint were present — in this design no unique constraint on `order_index` is applied, so bulk updates are safe).

---

## Grade Ledger Design

The grade ledger is the most complex UI component, implemented as a React island (`GradeLedger.tsx`).

### State Model

```typescript
type CellAddress = { rowIdx: number; colIdx: number };

type LedgerState = {
  focusedCell: CellAddress | null;
  editingCell: CellAddress | null;
  editValue: string;
  scores: Record<string, ScoreRecord>;  // key: `${studentId}_${assessmentId}`
  pendingSave: Set<string>;
  errors: Record<string, string>;
};
```

### Keyboard Navigation

The ledger implements the following navigation model, consistent with Requirements 8.2 and 8.3:

| Key | Behaviour |
|---|---|
| `Enter` (non-edit mode) | Enter edit mode on focused cell |
| `Enter` (edit mode) | Commit edit; move focus to next row, same column (clamp at last row) |
| `Tab` (edit mode) | Commit edit; move focus to next column, same row (clamp at last column) |
| `Escape` | Cancel edit; restore previous value; return to navigation mode |
| `Arrow keys` (navigation) | Move focus without editing |

### Cell Commit Flow

1. User commits a cell value (Enter / Tab / blur).
2. Client-side validation: `0 ≤ raw_score ≤ max_score`. On failure, set `errors[key]`, retain focus, do not call API.
3. Optimistic update: update local `scores` state immediately.
4. `fetch('POST /api/scores', { assessment_id, student_id, raw_score })`.
5. Server: upsert score record, compute `is_remedial` and `final_score`, return updated score.
6. Replace optimistic value with server-confirmed value. On server error, revert and show error.

### Remedial Cell Rendering

- `is_remedial = true`, no `remedial_score` entered: yellow background (`bg-yellow-100`) + pending indicator icon.
- `is_remedial = true`, `remedial_score` recorded: orange background (`bg-orange-100`) + remedial score displayed.
- `is_remedial = false`: default background.

### TSV Bulk Import Flow (`TSVImportDialog.tsx`)

```
Paste raw text
    ↓
Parse rows (split on \n, then \t)
    ↓
Validate each row (col count, No positive int, NIS non-empty ≤20, Name non-empty ≤100)
    ↓
Deduplicate NIS (first occurrence wins; skip subsequent)
    ↓
Show preview table with per-row error annotations
    ↓
Teacher clicks "Import"
    ↓
POST /api/enrollments/import  { rows: ValidRow[] }
    ↓
Server: upsert students + enrollments in a single transaction
    ↓
Return summary { created, updated, skipped, errors: RowError[] }
    ↓
Display summary in dialog
```

---

## API Interface

All API routes live under `/api/` and return JSON. Error responses use the shape:
```json
{ "error": "Human-readable message", "code": "SNAKE_CASE_CODE" }
```

### Score Upsert (`POST /api/scores`)

```typescript
// Request body
type ScoreUpsertRequest = {
  assessment_id: number;
  student_id: number;
  raw_score: number;
};

// Response
type ScoreUpsertResponse = {
  id: number;
  raw_score: number;
  final_score: number;
  is_remedial: boolean;
};
```

The server applies the remedial engine logic in this order:
1. Fetch the assessment's `passing_score`.
2. `is_remedial = raw_score < passing_score`.
3. `final_score = raw_score` (initial; remedial score is a separate operation).
4. Upsert the score record.

### Remedial Score Submit (`PATCH /api/scores/:id/remedial`)

```typescript
type RemedialScoreRequest = { remedial_score: number };
type RemedialScoreResponse = { id: number; final_score: number; remedial_score: number };
```

Server validation:
- Score record must have `is_remedial = true`; otherwise return 422.
- `final_score = remedial_score >= passing_score ? passing_score : remedial_score`.

### Bulk TSV Import (`POST /api/enrollments/import`)

```typescript
type ImportRow = { no: number; nis: string; name: string };
type ImportRequest = { classroom_id: number; rows: ImportRow[] };
type ImportResponse = {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
};
```

---

## Migrations

Drizzle Kit generates SQL migration files in `src/db/migrations/`. These are applied to D1 via Wrangler:

```bash
# Generate migration after schema change
npx drizzle-kit generate

# Apply to local D1 (dev)
npx wrangler d1 migrations apply TMS_DB --local

# Apply to production D1
npx wrangler d1 migrations apply TMS_DB --remote
```

Migrations are applied sequentially and are idempotent. If a step fails, Wrangler halts and does not apply subsequent steps, leaving the schema at the last successful migration (satisfying Requirement 12.6).

---

## Error Handling

### Validation Layer

All API routes validate input using hand-written guards (or a lightweight schema library such as [Zod](https://zod.dev)) before touching the database. Validation errors return HTTP 422 with `{ error, code }`.

### Database Constraint Violations

Drizzle surfaces D1 constraint violation errors as JavaScript `Error` objects. The API handlers catch these and map them to appropriate HTTP 409 (conflict) responses with descriptive messages, so the client can surface human-readable errors.

### Optimistic UI Rollback

The `GradeLedger` and `TSVImportDialog` components use optimistic state updates. On any non-2xx API response, the local state is rolled back to its pre-mutation snapshot and an error message is displayed inline.

### Archived Semester Guard

Every mutating API route (score upsert, enrollment, assessment CRUD) fetches the semester's `is_active` status and returns HTTP 403 with code `SEMESTER_ARCHIVED` if the classroom belongs to an inactive semester. The frontend checks for this code and shows the appropriate banner message (Requirement 10.2).

### Missing Active Semester

Read routes that operate in the "active context" (classroom list, grade ledger) check for an active semester before executing main queries. If none exists, they return an empty array with a `meta.no_active_semester: true` flag, which the page renders as a call-to-action message.

---

## Testing Strategy

### Unit Tests

Vitest is used as the test runner. Unit tests cover:

- **Remedial engine logic** (`src/lib/remedial.ts`): pure functions computing `is_remedial` and `final_score` from `raw_score`, `remedial_score`, and `passing_score`.
- **TSV parser** (`src/lib/tsv.ts`): parsing, row validation, deduplication logic.
- **Assessment `order_index` assignment** (`src/lib/assessments.ts`): logic for computing the next `order_index`.
- **JWT validation utility** (`src/lib/auth.ts`): mocked JWKS fetch, valid/expired/invalid token cases.

Unit tests focus on specific examples, edge cases, and error conditions. Property-based tests (below) cover the universal correctness properties.

### Property-Based Tests

[fast-check](https://fast-check.io) is used as the property-based testing library (well-maintained, TypeScript-native, works in Vitest). Each property test is configured to run a minimum of **100 iterations**.

Each test is tagged with a comment referencing its design property:
```typescript
// Feature: teacher-management-system, Property N: <property text>
```

### Integration Tests

Integration tests use a Wrangler-managed local D1 instance via `@miniflare/d1` or the Wrangler dev environment. They verify:

- Full CRUD lifecycle for each entity (academic years, semesters, classrooms, students, enrollments, assessments, scores).
- Activation exclusivity (only one active academic year / semester at a time).
- Migration applies cleanly from scratch.
- Archived semester write-protection (Requirement 10.2).

### End-to-End Tests

Playwright tests cover the critical user journeys:
- Activating an academic year and semester, creating a classroom, importing a roster via TSV, adding assessments, entering scores, entering a remedial score.
- Viewing an archived semester in read-only mode.
- Attempting to edit an archived record and seeing the rejection message.


---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: New Academic Year Defaults to Inactive

*For any* valid name string (1–20 characters), creating an Academic Year record and then reading it back must yield a record where `is_active` is `false`.

**Validates: Requirements 1.2**

---

### Property 2: Academic Year Activation Exclusivity

*For any* collection of Academic Year records and any choice of which one to activate, after the activation operation exactly one Academic Year in the system must have `is_active = true`, and that one must be the activated record. Activating an already-active Academic Year is idempotent and produces the same single-active state.

**Validates: Requirements 1.3, 1.7**

---

### Property 3: Duplicate Academic Year Name Is Rejected

*For any* valid Academic Year name, creating an Academic Year with that name a second time must return a validation error, and the total count of Academic Year records must remain unchanged.

**Validates: Requirements 1.5**

---

### Property 4: Semester Activation Global Exclusivity

*For any* set of Semester records spanning any number of Academic Years, activating one Semester must result in exactly one Semester with `is_active = true` across the entire `semesters` table, and that one must be the activated Semester.

**Validates: Requirements 2.3**

---

### Property 5: Semester Creation Associates Correct Academic Year

*For any* existing Academic Year `id` and valid Semester name (`Ganjil` or `Genap`), creating a Semester and reading it back must show `academic_year_id` equal to the supplied `id`.

**Validates: Requirements 2.2**

---

### Property 6: Duplicate Semester Name Within Same Academic Year Is Rejected

*For any* Academic Year `id` and valid Semester name, creating a Semester with that name a second time within the same Academic Year must return a validation error and leave existing records unchanged.

**Validates: Requirements 2.5**

---

### Property 7: Classroom Creation Round-Trip

*For any* valid `semester_id`, classroom `name`, and `subject`, creating a Classroom and reading it back must return a record with the same `semester_id`, `name`, and `subject`.

**Validates: Requirements 3.2**

---

### Property 8: Student Upsert Preserves Global Identity

*For any* NIS value that already exists in the `students` table, adding that NIS to any Classroom must reuse the existing Student record (no duplicate Student created) and create exactly one new Enrollment record for that Classroom.

**Validates: Requirements 4.3**

---

### Property 9: Enrollment List Is Ordered by Attendance Number

*For any* Classroom with any number of Enrollments, querying the enrollment list for that Classroom must return records in strictly ascending `attendance_number` order.

**Validates: Requirements 4.4**

---

### Property 10: TSV Serialization Round-Trip

*For any* valid list of enrollment records (each with `attendance_number`, `nis`, and `name`), serializing that list to a TSV string and then parsing the resulting TSV must produce an enrollment list with identical `attendance_number`, `nis`, and `name` values for every record.

**Validates: Requirements 5.7**

---

### Property 11: TSV Import Completeness

*For any* valid TSV payload (no malformed rows, no duplicate NIS values), after a successful import every row's `nis` and `attendance_number` must appear in the Classroom's enrollment list with the correct `name`.

**Validates: Requirements 5.2**

---

### Property 12: TSV Import Summary Counts Are Accurate

*For any* valid TSV payload, the import summary must satisfy: `created + updated + skipped = total data rows processed`, and the `skipped` count must equal the number of rows with recorded errors.

**Validates: Requirements 5.4**

---

### Property 13: TSV Duplicate NIS — First Occurrence Wins

*For any* TSV payload containing two or more rows with the same NIS, after import the resulting enrollment for that NIS must reflect the values from the first occurrence, and all subsequent duplicate rows must appear in the error list.

**Validates: Requirements 5.6**

---

### Property 14: Assessment Category Creation Round-Trip

*For any* valid category name (1–100 characters) and weight (0.01–100.00), creating an Assessment Category and reading it back must return a record with the same `name` and `weight`.

**Validates: Requirements 6.2**

---

### Property 15: Assessment Category Update Does Not Affect Scores

*For any* set of existing Score records and any valid update to an Assessment Category's `name` or `weight`, the `raw_score`, `remedial_score`, `final_score`, and `is_remedial` values of all Score records must remain unchanged after the update.

**Validates: Requirements 6.3**

---

### Property 16: Assessment Order Index Auto-Assignment

*For any* Classroom with any number of existing Assessments, creating a new Assessment must assign it an `order_index` equal to the current maximum `order_index` in that Classroom plus one, or `1` if no Assessments exist yet.

**Validates: Requirements 7.2**

---

### Property 17: Assessment Reorder Produces Distinct Contiguous Indices

*For any* Classroom with N Assessments, after any reorder operation the resulting set of `order_index` values across all Assessments in that Classroom must be exactly `{1, 2, …, N}` — no duplicates, no gaps — and the Assessments must appear in the new intended order when sorted by `order_index` ascending.

**Validates: Requirements 7.6**

---

### Property 18: Remedial Score Derivation

*For any* `raw_score` in `[0, max_score]` and any `passing_score` in `[0, max_score]`, when a raw score is committed the system must derive:
- `is_remedial = (raw_score < passing_score)`
- `final_score = raw_score`

This holds for both new Score record creation and updates.

**Validates: Requirements 8.4, 8.8, 9.1, 9.2**

---

### Property 19: Remedial Final Score Computation

*For any* Score with `is_remedial = true`, `passing_score` P, and any entered `remedial_score` R:
- If `R >= P`, then `final_score = P` (capped at passing score).
- If `R < P`, then `final_score = R` (remedial score passed through as-is).

**Validates: Requirements 9.3, 9.4**

---

### Property 20: Remedial Entry Rejected for Non-Remedial Scores

*For any* Score record where `is_remedial = false`, attempting to submit a `remedial_score` must be rejected, and `final_score` must remain unchanged.

**Validates: Requirements 9.6**

---

### Property 21: Archived Semester Write Protection

*For any* Score, Enrollment, or Assessment record that belongs to a Classroom in a non-active (archived) Semester, any mutation operation (create, update, delete) must be rejected with an appropriate error, and the record must remain unchanged.

**Validates: Requirements 10.2**

---

### Property 22: JWT Validation Correctness

*For any* JWT signed with the correct Cloudflare Access RS256 private key and a non-expired `exp` claim, the JWT validation utility must return a passing result. *For any* JWT with an incorrect signature, an expired `exp`, or an invalid `iss` / `aud`, the validation utility must return a failing result.

**Validates: Requirements 11.1, 11.5**
