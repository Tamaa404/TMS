import http from 'k6/http';
import { check, sleep } from 'k6';
import { buildSummary, loadConfig, recordStatus } from './_helpers.js';

const cfg = loadConfig();

const SCENARIOS =
  cfg.profile === 'edge'
    ? {
        edge_lookup_40: {
          executor: 'constant-vus',
          vus: 40,
          duration: '30s',
        },
      }
    : {
        sustained_lookup_100: {
          executor: 'constant-vus',
          vus: 100,
          duration: '60s',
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
  const idx = (__VU + __ITER) % cfg.students.length;
  const student = cfg.students[idx];

  const payload = JSON.stringify({
    nis: student.nis,
    birthDate: student.birthDate,
  });

  const res = http.post(
    `${cfg.baseUrl}/api/public/student-lookup`,
    payload,
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'student_lookup', profile: cfg.profile },
    },
  );

  recordStatus(res);

  check(res, {
    'lookup status is 200': (r) => r.status === 200,
    'lookup matches requested NIS (no peer leak)': (r) => {
      if (r.status !== 200) return false;
      try {
        const body = r.json();
        return Boolean(body && body.student && body.student.nis === student.nis);
      } catch (_err) {
        return false;
      }
    },
  });

  sleep(0.5 + Math.random() * 0.5);
}

export function handleSummary(data) {
  return buildSummary('student-lookup.js', cfg.profile, cfg.baseUrl, data);
}
