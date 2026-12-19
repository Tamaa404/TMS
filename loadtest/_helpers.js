import { Counter } from 'k6/metrics';

export const httpStatus200 = new Counter('http_status_200');
export const httpStatus409 = new Counter('http_status_409');
export const httpStatus429 = new Counter('http_status_429');
export const httpStatus4xxOther = new Counter('http_status_4xx_other');
export const httpStatus5xx = new Counter('http_status_5xx');
export const httpStatusNetworkErr = new Counter('http_status_network_err');

export function loadConfig() {
  const raw = JSON.parse(open('./loadtest-config.json'));
  const baseUrl = (__ENV.BASE_URL || raw.baseUrl || 'http://127.0.0.1:8788').replace(/\/+$/, '');
  const code = (__ENV.QUIZ_CODE || raw.code || 'LTQUIZ01').toUpperCase();
  const token = (__ENV.ACCESS_TOKEN || raw.token || 'LT2026').toUpperCase();
  const profile = (__ENV.STAGE_PROFILE || 'local').toLowerCase();

  if (profile !== 'local' && profile !== 'edge') {
    throw new Error(`Invalid STAGE_PROFILE="${profile}". Expected "local" or "edge".`);
  }

  return {
    baseUrl,
    code,
    token,
    profile,
    students: raw.students || [],
    sampleAnswers: raw.sampleAnswers || {},
  };
}

export function recordStatus(res) {
  const s = res ? res.status : 0;
  if (s === 0) {
    httpStatusNetworkErr.add(1);
  } else if (s === 200) {
    httpStatus200.add(1);
  } else if (s === 409) {
    httpStatus409.add(1);
  } else if (s === 429) {
    httpStatus429.add(1);
  } else if (s >= 400 && s < 500) {
    httpStatus4xxOther.add(1);
  } else if (s >= 500) {
    httpStatus5xx.add(1);
  } else {
    httpStatus4xxOther.add(1);
  }
}

function metricCount(data, name) {
  const m = data && data.metrics && data.metrics[name];
  const count = m && m.values && m.values.count;
  return typeof count === 'number' ? count : 0;
}

function metricValue(data, name, key) {
  const m = data && data.metrics && data.metrics[name];
  const val = m && m.values && m.values[key];
  return typeof val === 'number' ? val : null;
}

function fmtMs(val) {
  return val === null ? 'n/a' : `${val.toFixed(1)} ms`;
}

export function buildSummary(scriptName, profile, baseUrl, data) {
  const totalReqs = metricCount(data, 'http_reqs');
  const rateVal = metricValue(data, 'http_reqs', 'rate');
  const rps = rateVal !== null ? rateVal : 0;
  const p50 = metricValue(data, 'http_req_duration', 'med');
  const p95 = metricValue(data, 'http_req_duration', 'p(95)');
  const p99 = metricValue(data, 'http_req_duration', 'p(99)');
  const avg = metricValue(data, 'http_req_duration', 'avg');
  const max = metricValue(data, 'http_req_duration', 'max');

  const c200 = metricCount(data, 'http_status_200');
  const c409 = metricCount(data, 'http_status_409');
  const c429 = metricCount(data, 'http_status_429');
  const c4xxOther = metricCount(data, 'http_status_4xx_other');
  const c5xx = metricCount(data, 'http_status_5xx');
  const cNetErr = metricCount(data, 'http_status_network_err');

  const passReqs = totalReqs > 0;
  const pass5xx = c5xx === 0;
  const passP95 = p95 !== null && p95 < 1500;
  const overallPass = passReqs && pass5xx && passP95;
  const avgReqPer10s = rps * 10;

  const lines = [
    '',
    `============================================================`,
    `  TMS k6 Summary: ${scriptName}  [profile=${profile}]`,
    `  Target: ${baseUrl}`,
    `============================================================`,
    `  Total Requests : ${totalReqs}   [threshold > 0 -> ${passReqs ? 'PASS' : 'FAIL'}]`,
    `  Throughput     : ${rps.toFixed(2)} req/s  (~${avgReqPer10s.toFixed(1)} req / 10s avg)`,
    `  Latency (avg)  : ${fmtMs(avg)}`,
    `  Latency (p50)  : ${fmtMs(p50)}`,
    `  Latency (p95)  : ${fmtMs(p95)}   [threshold < 1500.0 ms -> ${passP95 ? 'PASS' : 'FAIL'}]`,
    `  Latency (p99)  : ${fmtMs(p99)}`,
    `  Latency (max)  : ${fmtMs(max)}`,
    `------------------------------------------------------------`,
    `  Status 200     : ${c200}`,
    `  Status 409     : ${c409}  (duplicate submit conflicts)`,
    `  Status 429     : ${c429}  (WAF / rate limited)`,
    `  Other 4xx      : ${c4xxOther}`,
    `  Status 5xx     : ${c5xx}  [threshold == 0 -> ${pass5xx ? 'PASS' : 'FAIL'}]`,
    `  Network Err    : ${cNetErr}`,
    `------------------------------------------------------------`,
    `  OVERALL        : ${overallPass ? 'PASS' : 'FAIL'}`,
    `============================================================`,
    '',
  ];

  const outputs = {
    stdout: lines.join('\n'),
  };

  if (__ENV.SUMMARY_OUT) {
    outputs[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        script: scriptName,
        profile,
        baseUrl,
        totalReqs,
        rps: Number(rps.toFixed(2)),
        latencyMs: { avg, p50, p95, p99, max },
        statusCounts: {
          '200': c200,
          '409': c409,
          '429': c429,
          other4xx: c4xxOther,
          '5xx': c5xx,
          networkErr: cNetErr,
        },
        thresholds: {
          nonZeroRequests: passReqs,
          zero5xx: pass5xx,
          p95Under1500ms: passP95,
          overall: overallPass,
        },
      },
      null,
      2,
    );
  }

  return outputs;
}
