// Stress test — push past normal load to find where the service degrades.
//
// Unlike the load test, this does NOT enforce the SLOs: the point is to observe
// the knee, not to pass. It steps the load up well beyond expected traffic and
// records how latency and error rate respond. The single-threaded search
// endpoint is expected to be the first thing to buckle.
//
// The only threshold here is a sanity floor — if the error rate hits 50% the
// run aborts, because past that the numbers stop being informative.

import { userJourney } from '../lib/journey.js';
import { htmlSummary } from '../lib/report.js';

export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 50 },
        { duration: '1m', target: 100 },
        { duration: '1m', target: 200 },
        { duration: '1m', target: 300 },
        { duration: '30s', target: 0 },
      ],
      gracefulRampDown: '15s',
    },
  },
  thresholds: {
    // Abort if it becomes a total meltdown — below that, let it run so the
    // degradation curve is visible in the report.
    http_req_failed: [{ threshold: 'rate<0.5', abortOnFail: true }],
  },
};

export default function () {
  userJourney();
}

export function handleSummary(data) {
  return htmlSummary(data, 'stress');
}
