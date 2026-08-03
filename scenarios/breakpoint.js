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
// the system can no longer keep up.
//
// The breaking signal here is DROPPED ITERATIONS, not latency. With an
// arrival-rate executor, once every preallocated VU is busy waiting on the
// saturated server, k6 cannot start new iterations and drops them rather than
// queueing them — so latency plateaus (the requests that DO run finish in
// bounded time) while dropped_iterations climbs. Dropped iterations is
// therefore the honest "past capacity" signal; p95 is kept as a reported,
// non-aborting threshold. The capacity is the throughput ceiling k6 reports as
// http_reqs/s just before the drops begin.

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
    // Past capacity: k6 is dropping iterations it cannot start because every VU
    // is stuck on the saturated server. Abort once that has been sustained.
    dropped_iterations: [
      { threshold: 'count<1000', abortOnFail: true, delayAbortEval: '15s' },
    ],
    // Reported for the record, not a gate — it plateaus rather than exploding.
    'http_req_duration{name:GET /api/search}': ['p(95)<5000'],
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
