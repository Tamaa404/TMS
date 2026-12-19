# TMS Load Testing Harness & D1 Concurrency Runbook (Ticket T8B)

Two-stage k6 benchmark for the public student endpoints:
- `POST /api/public/quiz/[code]/enter`
- `POST /api/public/quiz/[code]/submit`
- `POST /api/public/student-lookup`

## Read-Only Query & Write Audit (`src/`)
- `/enter` (`src/pages/api/public/quiz/[code]/enter.ts`): 4 indexed reads, `0` writes.
- `/submit` (`src/pages/api/public/quiz/[code]/submit.ts`): 3 indexed reads + `1` `INSERT INTO quiz_attempts` (plus `1` read + `1` upsert in `syncQuizScoreToLedger` only when `AUTO_GRADED` with a linked `assessment_id`).
- `/student-lookup` (`src/pages/api/public/student-lookup.ts`): parallelized read queries, `0` writes.
- **No unbatched N+1 write bug exists in `/submit`** — `src/` was left untouched.

## Safety Guardrails
- `loadtest/seed-loadtest.ts` and `loadtest/cleanup-loadtest.ts` **default strictly to `--local`**.
- Passing `--remote` **without** `--allow-remote` immediately aborts with exit code `1`.
- All synthetic rows are strictly scoped to disposable prefixes:
  - Classroom: `VIII.LOADTEST`
  - Students: `LT0001`–`LT0300` (`birth_date = '2012-08-15'`, portal input `15082012`)
  - Quiz template: `[LOADTEST] Kuis Konkurensi 10 Soal` (4 `mc`, 2 `ms`, 2 `matching`, 2 `short_answer`)
  - Assignment code: `LT*` (default `LTQUIZ01`, token `LT2026`, `assessment_id = NULL` so grade ledgers are never touched)
- `loadtest/loadtest-config.json` is listed in `.gitignore`.

---

## 0. Install k6 (Windows PowerShell)

```powershell
winget install k6 --source winget
```

Restart your terminal if `k6` is not on `PATH` yet, then verify:

```powershell
k6 version
```

---

## Stage 1 — Local Benchmark (`wrangler pages dev dist`, up to 300 VUs)

Run against your local D1 database to catch JS/SQL/batching bottlenecks before touching production.

### 1.1 Build and seed `--local` D1

```powershell
$env:ASTRO_TELEMETRY_DISABLED = "1"
npm run build
npx tsx loadtest/seed-loadtest.ts
```

> **Optional:** To make all 335 local burst submits (`35 + 100 + 200`) return unique `200`s with zero `409` wrap-around conflicts, seed with:
> `npx tsx loadtest/seed-loadtest.ts --count 335`

### 1.2 Start `wrangler pages dev` in Terminal A

```powershell
npx wrangler pages dev dist --port 8788
```

### 1.3 Run all 3 k6 scripts in Terminal B

```powershell
# 1) Quiz Enter: 35 -> 100 -> 300 VUs ramp
k6 run loadtest/quiz-enter.js

# 2) Quiz Submit: synchronized burst waves (35 -> 100 -> 200 VUs)
k6 run loadtest/quiz-submit.js

# 3) Student Lookup: sustained 100 VUs for 60s
k6 run loadtest/student-lookup.js
```

> Optionally export machine-readable JSON summaries:
> ```powershell
> $env:SUMMARY_OUT = "loadtest/summary-enter-local.json"
> k6 run loadtest/quiz-enter.js
> Remove-Item Env:SUMMARY_OUT
> ```

### 1.4 Clean up `--local` D1

```powershell
npx tsx loadtest/cleanup-loadtest.ts
```

---

## Stage 2 — Safe Edge Calibration (`40` VUs against Production)

Run a single-classroom (`40`-VU) calibration against a disposable `LT*` assignment on `https://tms.nanpersonal.my.id` during off-peak hours (no active classes).

### 2.1 Seed disposable `LT*` fixture on `--remote`

```powershell
npx tsx loadtest/seed-loadtest.ts --remote --allow-remote --count 40 --base-url https://tms.nanpersonal.my.id
```

### 2.2 Run `STAGE_PROFILE=edge` (`40` VUs)

```powershell
$env:STAGE_PROFILE = "edge"

k6 run loadtest/quiz-enter.js
k6 run loadtest/quiz-submit.js
k6 run loadtest/student-lookup.js

Remove-Item Env:STAGE_PROFILE
```

### 2.3 Immediately clean up disposable `LT*` data on `--remote`

```powershell
npx tsx loadtest/cleanup-loadtest.ts --remote --allow-remote
```

Verify the script prints `0` for every `LT*` count and deletes `loadtest/loadtest-config.json`.

---

## Thresholds Tracked

Each script outputs RPS, `p50` / `p95` / `p99` latency, status-code breakdown (`200`, `409`, `429`, `other 4xx`, `5xx`, network errors), and enforces:
- `http_status_5xx`: `count == 0`
- `http_req_duration`: `p(95) < 1500 ms`

---

## Cloudflare WAF Rate-Limit Calibration (Single School NAT IP)

All 30–40 students in a classroom (or 2–3 simultaneous classes) share **one public school NAT IP**. Set your Cloudflare Rate Limiting rule generously enough so legitimate class bursts never trigger `429`, while still blocking abusive bots.

### Calibration Formula

Measure the peak 10-second request burst observed for a single classroom (`N_class = 40` students) across `quiz-enter` and `quiz-submit`:

```text
Peak_10s = (MaxConcurrentClasses × (EnterBurst_10s + SubmitBurst_10s)) + RetryHeadroom
WAF_Limit_10s = ceil(Peak_10s × SafetyFactor)
```

Where:
- `MaxConcurrentClasses`: max classes starting/submitting at the exact same 10s window (typically `1`–`3`, e.g., `2`).
- `EnterBurst_10s`: peak requests per 10s from `quiz-enter.js` (`STAGE_PROFILE=edge`).
- `SubmitBurst_10s`: peak requests per 10s from `quiz-submit.js` (`STAGE_PROFILE=edge`, includes simultaneous submit clicks).
- `RetryHeadroom`: account for `StudentQuizRunner` exponential backoff retries (`~20%` of burst).
- `SafetyFactor`: `1.5×`–`2.0×` buffer for double-clicks, teacher reloads, and Wi-Fi reconnect storms.

### Worked Example

Suppose Stage 2 (`40` VUs, 1 class) measures:
- `EnterBurst_10s = 40` req/10s (entire class scans QR at once)
- `SubmitBurst_10s = 40` req/10s (bell rings, everyone submits)
- `MaxConcurrentClasses = 2` (two parallel Informatika rooms sharing school NAT)
- `RetryHeadroom = 20%` (`× 1.2`)
- `SafetyFactor = 1.5`

```text
Peak_10s      = (2 × (40 + 40)) × 1.2 = 192 req / 10s
WAF_Limit_10s = ceil(192 × 1.5)       = 288 req / 10s  → round to 300 req / 10s
```

Recommended starting Cloudflare WAF rule on path prefix `/api/public/`:
- **Threshold:** `300 requests` per `10 seconds` per `IP`
- **Action:** `Block` or `Managed Challenge` for `10 seconds` (short mitigation duration so a rare classroom spike recovers quickly)
- **Verify:** Watch `Status 429` in k6 Stage 2 output — it must remain `0`.
