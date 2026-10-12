# Personal Teacher Management System (TMS) — Version 1.0

A single-teacher web application for managing academic data across multiple years, semesters, classrooms, and subjects. Built with an Astro SSR application on Cloudflare Pages Edge Runtime, Cloudflare D1 via Drizzle ORM, and secured with self-contained Username and Password session authentication.

---

## Architecture & Tech Stack

- **Framework**: [Astro](https://astro.build/) SSR with Cloudflare Pages adapter (`@astrojs/cloudflare`)
- **Database**: Cloudflare D1 (Edge SQLite) with [Drizzle ORM](https://orm.drizzle.team/)
- **UI Islands**: React 19 for spreadsheet-grade interactivity (`GradeLedger`, `ScoreCell`, `TSVImportDialog`, `AssessmentColumnManager`)
- **Styling**: Tailwind CSS with custom prominent scrollbars and frozen column panes
- **Authentication**: Edge-native Username & Password authentication using Web Crypto PBKDF2 (SHA-256) password hashing and signed HTTP-only session cookies
- **Testing**: Vitest, fast-check (property-based testing), Playwright

---

## Key Features (Version 1.0)

- **Academic Calendar Management**: Multi-year and semester tracking (Ganjil / Genap) with active context switching and archive safeguards.
- **Classroom & Roster Management**: Class management, batch student enrollment via TSV / spreadsheet copy-paste, and continuous attendance ordering.
- **Assessment Column Manager**: Dynamic creation and ordering of assessment columns with configurable categories (Tugas, Ulangan Harian, UTS, UAS), passing score (KKM), and max score.
- **Interactive Spreadsheet Grade Ledger**:
  - Full keyboard navigation (Arrow keys, Enter, Tab).
  - Frozen student info columns (`No`, `NIS`, `Student Name`) with drop shadows.
  - Dedicated sideway scrollbar, synchronized top horizontal scrollbar, and quick `◀ Left` / `Right ▶` / `⏮ Reset` navigation buttons.
  - Automated remedial engine: Flags scores below KKM, tracks remedial attempts, and enforces score capping.
- **Data Migration Ready**: Direct import pipeline from school Excel spreadsheets (`.xlsx`) into Cloudflare D1.

---

## Deployment to Cloudflare Pages & D1

### 1. Database Migrations

Apply migrations to Cloudflare D1:

```bash
# Generate migrations
npm run db:generate

# Apply locally (for development)
npm run db:migrate:local

# Apply to production Cloudflare D1
npm run db:migrate:remote
```

### 2. User Administration

Create or manage the teacher admin user:

```bash
# Create local admin user
npm run create-user -- <username> <password>
```

### 3. Deploy to Production

```bash
npm run deploy
```

---

## Local Development & Testing

```bash
# Install dependencies
npm install

# Run local development server
npm run dev

# Run test suite
npx vitest run

# Build for production
npm run build
```
