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
// Tiered per-endpoint objectives. Set with headroom above the clean CI baseline
// (browse p95 ~1 ms, order ~3 ms, search ~6 ms at 30 VUs — see docs/FINDINGS.md)
// so runner noise does not cause false failures, but tight enough that a real
// regression trips them. A full-text search and an O(1) lookup do not share an
// SLO — that is the point of tiering them.
export const SLO = {
  browse_p95_ms: 40,   // fast reads (product list + id lookup)
  browse_p99_ms: 100,
  order_p95_ms: 60,    // write path with validation
  search_p95_ms: 150,  // expensive read — looser bar on purpose
  error_rate: 0.01,    // overall error budget
  checks_rate: 0.99,   // functional correctness under load
};

// Endpoint-tagged threshold block reused by the load scenario.
export function loadThresholds() {
  return {
    http_req_failed: [`rate<${SLO.error_rate}`],
    checks: [`rate>${SLO.checks_rate}`],
    'http_req_duration{group:::browse}': [`p(95)<${SLO.browse_p95_ms}`, `p(99)<${SLO.browse_p99_ms}`],
    'http_req_duration{group:::order}': [`p(95)<${SLO.order_p95_ms}`],
    'http_req_duration{group:::search}': [`p(95)<${SLO.search_p95_ms}`],
  };
}
