// Spike test — a sudden burst on top of a calm baseline, then recovery.
//
// Answers a different question from the stress test: not "what is the ceiling"
// but "what happens the instant traffic jumps, and does the service recover
// once it passes." Models a flash-sale / link-goes-viral moment.
//
// Baseline 10 VUs → jump to 250 in 10s → hold 45s → drop back to 10 → hold to
// observe recovery. The report's timeline shows whether latency returns to
// baseline or stays elevated after the spike clears.

import { userJourney } from '../lib/journey.js';
import { htmlSummary } from '../lib/report.js';

export const options = {
  scenarios: {
    spike: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '20s', target: 10 },   // calm baseline
        { duration: '10s', target: 250 },  // the spike
        { duration: '45s', target: 250 },  // hold at peak
        { duration: '10s', target: 10 },   // drop
        { duration: '45s', target: 10 },   // recovery window
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.5', abortOnFail: true }],
  },
};

export default function () {
  userJourney();
}

export function handleSummary(data) {
  return htmlSummary(data, 'spike');
}
