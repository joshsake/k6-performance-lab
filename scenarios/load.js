// Load test — the primary SLO gate.
//
// Holds the service at its expected normal load and asserts the SLOs from
// lib/config.js. This is the scenario CI runs on every push: if a change makes
// the p95 regress past the objective, this goes red.
//
// Shape: ramp to 30 concurrent users over 30s, hold for 2m, ramp down. The hold
// is where the percentiles are measured — ramps are excluded from the SLO via
// the `browse`/`order` group tags.

import { loadThresholds } from '../lib/config.js';
import { userJourney } from '../lib/journey.js';
import { htmlSummary } from '../lib/report.js';

export const options = {
  scenarios: {
    load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 30 },
        { duration: '2m', target: 30 },
        { duration: '20s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: loadThresholds(),
};

export default function () {
  userJourney();
}

export function handleSummary(data) {
  return htmlSummary(data, 'load');
}
