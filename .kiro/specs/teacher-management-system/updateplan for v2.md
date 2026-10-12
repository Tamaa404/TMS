Implement the V2 feature update for the Teacher Management System across our Astro, React, and Cloudflare Pages/D1 stack.

### 1. View Architecture & Routing

- **Teacher Desktop View (Full Matrix):**
  - Route: `/classes/[classId]` (Protected by session authentication).
  - Maintain the full 2D spreadsheet matrix for keyboard-driven grading (`Tab`/`Enter`), bulk roster imports, and column management.
  - Add an "Export Excel / CSV" button in the teacher control bar.

- **Teacher Mobile View (Responsive Matrix Editor):**
  - Active on viewport `< 768px` when authenticated as teacher.
  - Freeze `No` and `Nama Siswa` columns (`position: sticky; left: 0; z-index: 10`) with opaque backgrounds.
  - Enable smooth horizontal scrolling (`overflow-x: auto`) for assignment columns.
  - Increase input touch targets to at least 44px height for mobile keyboard entry without zooming.

- **Student Card View (Public Read-Only):**
  - Route: `/view/[classId]` (Publicly accessible, no authentication required).
  - Pure vertical portrait layout:
    - Top search input (filter by Name, NIS, or Absen number).
    - Vertical list of student cards.
    - Tapping a card expands a vertical checklist of assignments showing title, KKM, raw score, remedial score, and remedial status tag.
  - Security & Permissions:
    - Strictly read-only: Render values as plain text (no `<input>`, no mutation triggers).
    - Strip all administrative buttons (no roster import, no column creation).
    - STRICTLY NO download/export buttons on this view or route.

### 2. CSV / Excel Export (Teacher View Only)

- Implement a client-side export utility triggered from the teacher toolbar.
- Generate a structured CSV/XLSX file formatted with UTF-8 BOM:
  - Meta header: Class Name, Export Date.
  - Table headers: `No`, `NIS`, `Nama Siswa`, followed by dynamic columns.
  - For each assignment: export final computed scores and remedial indicators.
  - Output filename format: `[classId]_Nilai_[YYYY-MM-DD].csv`.
- Ensure export logic is omitted from the public student bundle.

### 3. Middleware & Security Adjustments (`src/middleware.ts`)

- Whitelist public access for:
  - `GET /view/*` (Student card viewer pages).
  - `GET /api/classes/[classId]/matrix` (Read-only data retrieval for the viewer).
- Keep strict session cookie enforcement on:
  - All `/classes/*` teacher pages.
  - All mutating API routes (`POST /api/classes/*`, `PUT /api/classes/*`, `DELETE /api/classes/*`).