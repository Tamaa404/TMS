import http from 'k6/http';
import { check, sleep } from 'k6';
import { buildSummary, loadConfig, recordStatus } from './_helpers.js';

const cfg = loadConfig();

const STAGES =
  cfg.profile === 'edge'
    ? [
        { duration: '10s', target: 40 },
        { duration: '30s', target: 40 },
        { duration: '10s', target: 0 },
      ]
    : [
        { duration: '15s', target: 35 },
        { duration: '15s', target: 35 },
        { duration: '20s', target: 100 },
        { duration: '20s', target: 100 },
        { duration: '20s', target: 300 },
        { duration: '20s', target: 300 },
        { duration: '10s', target: 0 },
      ];

export const options = {
  stages: STAGES,
  thresholds: {
    http_reqs: ['count>0'],
    http_status_5xx: ['count==0'],
    http_req_duration: ['p(95)<1500'],
  },
};

export default function () {
  const idx = (__VU - 1) % cfg.students.length;
  const student = cfg.students[idx];

  const payload = JSON.stringify({
    nis: student.nis,
    birthDate: student.birthDate,
    accessToken: cfg.token,
  });

  const res = http.post(
    `${cfg.baseUrl}/api/public/quiz/${encodeURIComponent(cfg.code)}/enter`,
    payload,
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'quiz_enter', profile: cfg.profile },
    },
  );

  recordStatus(res);

  check(res, {
    'enter status is 200': (r) => r.status === 200,
    'enter returns questions or alreadySubmitted': (r) => {
      if (r.status !== 200) return false;
      try {
        const body = r.json();
        return Array.isArray(body.questions) || body.alreadySubmitted === true;
      } catch (_err) {
        return false;
      }
    },
  });

  sleep(0.5 + Math.random() * 0.5);
}

export function handleSummary(data) {
  return buildSummary('quiz-enter.js', cfg.profile, cfg.baseUrl, data);
}
