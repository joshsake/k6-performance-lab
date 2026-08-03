// Breakpoint test — drive the bottleneck endpoint at an ever-increasing request
// rate until the service can no longer keep up, to find its actual capacity.
//
// This uses an ARRIVAL-RATE executor rather than a VU count: it fixes the rate
// of requests per second and lets k6 add VUs as needed to sustain it. That is
// the right model for capacity — "how many requests/second can search serve
// before latency runs away" — because with a fixed VU count a slow endpoint
// simply sends fewer requests and hides its own limit.
//
// It targets /api/search directly (the known hot path) and ramps the rate until
// the latency threshold trips, which aborts the run and marks the breaking
// point.

import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, SEARCH_TERMS } from '../lib/config.js';
import { searchLatency } from '../lib/metrics.js';
import { htmlSummary } from '../lib/report.js';

export const options = {
  scenarios: {
    breakpoint: {
      executor: 'ramping-arrival-rate',
      startRate: 20,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 500,
      stages: [
        { duration: '30s', target: 50 },
        { duration: '30s', target: 100 },
        { duration: '30s', target: 200 },
        { duration: '30s', target: 400 },
        { duration: '30s', target: 800 },
      ],
    },
  },
  thresholds: {
    // When search p95 crosses 1s the service is past useful capacity — abort and
    // record where. This is the breaking point.
    'http_req_duration{name:GET /api/search}': [
      { threshold: 'p(95)<1000', abortOnFail: true, delayAbortEval: '10s' },
    ],
  },
};

export default function () {
  const term = SEARCH_TERMS[(__VU + __ITER) % SEARCH_TERMS.length];
  const res = http.get(`${BASE_URL}/api/search?q=${term}`, {
    tags: { name: 'GET /api/search' },
  });
  searchLatency.add(res.timings.duration);
  check(res, { 'search 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  return htmlSummary(data, 'breakpoint');
}
