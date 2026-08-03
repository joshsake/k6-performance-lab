// Smoke test — the cheapest possible "does it work at all" gate.
//
// 1 VU, a handful of iterations, tight thresholds. Not a load test: it proves
// the whole path (target up, endpoints correct, checks wired) before spending
// minutes on a real load run. Run it first; if it fails, nothing else is worth
// running.

import { sleep } from 'k6';
import { browseProducts, viewProduct, searchCatalog, placeOrder, health } from '../lib/api.js';

export const options = {
  vus: 1,
  iterations: 10,
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

export default function () {
  health();
  browseProducts();
  viewProduct();
  searchCatalog();
  placeOrder();
  sleep(0.2);
}
