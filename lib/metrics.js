// Custom metrics, shared across scenarios.
//
// k6's built-in http_req_duration mixes every endpoint together. These
// per-operation Trends let a report say "search p95" and "order p95" separately,
// which is where the interesting story lives.

import { Trend, Rate, Counter } from 'k6/metrics';

export const searchLatency = new Trend('search_latency', true);
export const browseLatency = new Trend('browse_latency', true);
export const orderLatency = new Trend('order_latency', true);

export const businessErrors = new Rate('business_errors'); // non-2xx that isn't a load failure
export const ordersPlaced = new Counter('orders_placed');
