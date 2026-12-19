import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { buildSummary, loadConfig, recordStatus } from './_helpers.js';

const cfg = loadConfig();

// Treat 409 (duplicate submit) as an expected handled status rather than a k6 HTTP failure
http.setResponseCallback(http.expectedStatuses(200, 409));

const SCENARIOS =
  cfg.profile === 'edge'
    ? {
        burst_40: {
          executor: 'per-vu-iterations',
          vus: 40,
          iterations: 1,
          startTime: '0s',
          maxDuration: '30s',
          env: { STUDENT_OFFSET: '0' },
        },
      }
    : {
        // Wave 1: 35 students (LT0001..LT0035)
        wave_35: {
          executor: 'per-vu-iterations',
          vus: 35,
          iterations: 1,
          startTime: '0s',
          maxDuration: '30s',
          env: { STUDENT_OFFSET: '0' },
        },
        // Wave 2: 100 students (LT0036..LT0135)
        wave_100: {
          executor: 'per-vu-iterations',
          vus: 100,
          iterations: 1,
          startTime: '15s',
          maxDuration: '45s',
          env: { STUDENT_OFFSET: '35' },
        },
        // Wave 3: 200 students (LT0136..LT0300 unique + 35 wrap exercising 409 conflict path)
        // Seed with `--count 335` if you want all 335 submits to be unique 200s.
        wave_200: {
          executor: 'per-vu-iterations',
          vus: 200,
          iterations: 1,
          startTime: '35s',
          maxDuration: '60s',
          env: { STUDENT_OFFSET: '135' },
        },
      };

export const options = {
  scenarios: SCENARIOS,
  thresholds: {
    http_reqs: ['count>0'],
    http_status_5xx: ['count==0'],
    http_req_duration: ['p(95)<1500'],
  },
};

export default function () {
  const len = cfg.students.length;
  if (len === 0) {
    throw new Error('loadtest-config.json contains no students.');
  }

  const parsedOffset = Number(__ENV.STUDENT_OFFSET || 0);
  const safeOffset = Number.isFinite(parsedOffset) ? Math.floor(parsedOffset) : 0;
  const rawIdx =
    exec && exec.scenario && typeof exec.scenario.iterationInTest === 'number'
      ? exec.scenario.iterationInTest
      : __VU - 1;
  const studentIdx = (((safeOffset + rawIdx) % len) + len) % len;
  const student = cfg.students[studentIdx];

  const answers = Object.assign({}, cfg.sampleAnswers, {
    lt_q9: `Jawaban abstraksi dari ${student.nis} (wave offset ${safeOffset}).`,
    lt_q10: `Contoh algoritma oleh ${student.nis} pada iterasi ${exec.scenario.name}.`,
  });

  const payload = JSON.stringify({
    nis: student.nis,
    birthDate: student.birthDate,
    accessToken: cfg.token,
    answers,
  });

  const res = http.post(
    `${cfg.baseUrl}/api/public/quiz/${encodeURIComponent(cfg.code)}/submit`,
    payload,
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'quiz_submit', profile: cfg.profile, wave: exec.scenario.name },
    },
  );

  recordStatus(res);

  check(res, {
    'submit status is 200 or 409': (r) => r.status === 200 || r.status === 409,
    'submit not rate limited (429)': (r) => r.status !== 429,
    'submit not server error (5xx)': (r) => r.status < 500,
  });
}

export function handleSummary(data) {
  return buildSummary('quiz-submit.js', cfg.profile, cfg.baseUrl, data);
}
