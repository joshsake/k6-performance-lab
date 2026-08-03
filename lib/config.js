// Shared configuration for every scenario.
//
// One place for the base URL and the service-level objectives, so a threshold
// change is made once and every scenario inherits it.

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

// Search terms that actually match the seeded catalogue, so the search endpoint
// returns real results rather than empty responses.
export const SEARCH_TERMS = ['shoe', 'pro', 'trail', 'watch', 'yoga', 'max', 'bottle', 'strength'];

// Service-level objectives, expressed as k6 thresholds. These are the numbers
// the load scenario holds the service to; the stress/breakpoint scenarios
// deliberately relax them to find limits instead of enforcing them.
//
// Values were set from a measured local baseline (see docs/FINDINGS.md), not
// guessed — a threshold nobody has ever seen pass or fail is noise.
export const SLO = {
  // Read paths are meant to be fast.
  read_p95_ms: 150,
  read_p99_ms: 400,
  // The write path does a little validation work.
  write_p95_ms: 250,
  // Overall error budget.
  error_rate: 0.01,
  // Checks (functional correctness under load) should essentially all pass.
  checks_rate: 0.99,
};

// Endpoint-tagged threshold block reused by the load scenario.
export function loadThresholds() {
  return {
    http_req_failed: [`rate<${SLO.error_rate}`],
    checks: [`rate>${SLO.checks_rate}`],
    'http_req_duration{group:::browse}': [`p(95)<${SLO.read_p95_ms}`, `p(99)<${SLO.read_p99_ms}`],
    'http_req_duration{group:::order}': [`p(95)<${SLO.write_p95_ms}`],
  };
}
