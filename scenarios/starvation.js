// Starvation test — the signature finding, made visible.
//
// The claim: because the sample API runs on Node's single event-loop thread, a
// flood of the expensive /api/search endpoint does not just slow search — it
// slows EVERYTHING, including /api/products/:id, which is an O(1) map lookup that
// should never be slow.
//
// This runs two scenarios at once:
//   flood  — hammers /api/search hard enough to saturate the event loop
//   probe  — sends a light, steady trickle of the O(1) id lookup and records its
//            latency in `browse_latency`
//
// If the probe's latency climbs while the flood runs, the fast endpoint is being
// starved by the slow one — one CPU-bound handler blocking the whole thread.
// That is the thing worth showing a team: "make search async / move it off the
// event loop, or every endpoint pays for it."

import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, SEARCH_TERMS } from '../lib/config.js';
import { searchLatency, browseLatency } from '../lib/metrics.js';
import { htmlSummary } from '../lib/report.js';

export const options = {
  scenarios: {
    // The flood: 40 VUs hammering search back-to-back with no think time.
    //
    // constant-VUs on purpose, not arrival-rate: an arrival-rate flood self-
    // limits (it drops iterations it cannot start), so the event loop keeps
    // small gaps a light probe slips into and no starvation shows. Holding 40
    // requests permanently in flight instead keeps a backlog on the single
    // thread, which is exactly the condition that starves other endpoints.
    flood: {
      executor: 'constant-vus',
      vus: 40,
      duration: '45s',
      exec: 'flood',
    },
    // The victim: a gentle, constant probe of an O(1) endpoint. 10 rps is
    // trivial load — any latency it shows is starvation, not its own cost.
    probe: {
      executor: 'constant-arrival-rate',
      rate: 10,
      timeUnit: '1s',
      duration: '45s',
      preAllocatedVUs: 30,
      maxVUs: 80,
      exec: 'probe',
    },
  },
  thresholds: {
    // Documented expectation, not a gate: under a search flood the O(1) probe is
    // expected to be dragged well past its normal sub-millisecond latency.
    browse_latency: ['p(95)>50'], // passes = starvation demonstrated
  },
};

export function flood() {
  const term = SEARCH_TERMS[(__VU + __ITER) % SEARCH_TERMS.length];
  const res = http.get(`${BASE_URL}/api/search?q=${term}`, { tags: { name: 'GET /api/search' } });
  searchLatency.add(res.timings.duration);
}

export function probe() {
  const id = 1 + ((__VU * 7 + __ITER * 3) % 5000);
  const res = http.get(`${BASE_URL}/api/products/${id}`, { tags: { name: 'GET /api/products/:id' } });
  browseLatency.add(res.timings.duration);
  check(res, { 'probe 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  return htmlSummary(data, 'starvation');
}
