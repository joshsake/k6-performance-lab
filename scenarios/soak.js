// Soak test — moderate load held for a long time, to surface problems that only
// appear with duration: memory growth, latency creep, resource leaks.
//
// The sample API's /api/reports/summary aggregates over every order ever placed,
// so as the soak accumulates orders its cost rises. This scenario is what makes
// that creep visible: compare the summary endpoint's early-window latency to its
// late-window latency and the trend line tells the story.
//
// Default 40 VUs for 10 minutes. Shorten with -e SOAK_DURATION=2m for a quick
// local check; CI can run the full duration on a schedule.

import { userJourney } from '../lib/journey.js';
import { browseReports } from '../lib/api.js';
import { htmlSummary } from '../lib/report.js';

const DURATION = __ENV.SOAK_DURATION || '10m';

export const options = {
  scenarios: {
    soak: {
      executor: 'constant-vus',
      vus: 40,
      duration: DURATION,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    // A soak that stays healthy should hold a steady p95. Generous ceiling —
    // the interesting output is the trend, not the pass/fail.
    'http_req_duration{group:::reports}': ['p(95)<1500'],
  },
};

export default function () {
  userJourney();
  // Every few iterations, hit the aggregation endpoint whose cost grows with
  // accumulated orders — this is the creep the soak is designed to expose.
  if (__ITER % 5 === 0) {
    browseReports();
  }
}

export function handleSummary(data) {
  return htmlSummary(data, 'soak');
}
