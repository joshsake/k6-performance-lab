// A realistic traffic mix, shared by the load/stress/spike/soak scenarios.
//
// Real users browse far more than they buy, and search is a minority of
// requests — but it is the expensive minority, which is exactly why a realistic
// mix matters: too much search flatters nothing, too little hides the
// bottleneck. Weights: 60% browse/view, 25% search, 15% order.

import { sleep } from 'k6';
import { browseProducts, viewProduct, searchCatalog, placeOrder } from './api.js';

export function userJourney() {
  // Deterministic weighting from VU+iter so runs are reproducible.
  const roll = (__VU * 13 + __ITER * 7) % 100;

  if (roll < 45) {
    browseProducts();
  } else if (roll < 60) {
    viewProduct();
  } else if (roll < 85) {
    searchCatalog();
  } else {
    placeOrder();
  }

  // Think time — users pause between actions. Keeps the load shaped like traffic
  // rather than a tight benchmark loop.
  sleep(0.5 + (__ITER % 3) * 0.25);
}
