// Thin client over the sample API, so scenarios read as user journeys rather
// than as a wall of http.get() calls. Every call records its own latency to the
// per-operation Trend and checks the response shape.

import http from 'k6/http';
import { check, group } from 'k6';
import { BASE_URL, SEARCH_TERMS } from './config.js';
import { searchLatency, browseLatency, orderLatency, businessErrors, ordersPlaced } from './metrics.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// Deterministic per-VU/iteration variation without Math.random (which k6 allows
// but which makes runs non-reproducible). Mixes the VU and iteration numbers.
function pick(list, salt) {
  const idx = (__VU * 31 + __ITER * 17 + salt) % list.length;
  return list[idx];
}

export function browseProducts() {
  group('browse', () => {
    const limit = 20;
    const offset = ((__ITER * limit) % 2000);
    const res = http.get(`${BASE_URL}/api/products?limit=${limit}&offset=${offset}`, {
      tags: { name: 'GET /api/products' },
    });
    browseLatency.add(res.timings.duration);
    check(res, {
      'browse 200': (r) => r.status === 200,
      'browse has items': (r) => {
        try { return Array.isArray(r.json('items')); } catch (e) { return false; }
      },
    }) || businessErrors.add(1);
  });
}

export function viewProduct() {
  group('browse', () => {
    const id = 1 + ((__VU * 7 + __ITER * 3) % 5000);
    const res = http.get(`${BASE_URL}/api/products/${id}`, {
      tags: { name: 'GET /api/products/:id' },
    });
    browseLatency.add(res.timings.duration);
    check(res, { 'product 200': (r) => r.status === 200 }) || businessErrors.add(1);
  });
}

export function searchCatalog() {
  group('search', () => {
    const term = pick(SEARCH_TERMS, 0);
    const res = http.get(`${BASE_URL}/api/search?q=${term}`, {
      tags: { name: 'GET /api/search' },
    });
    searchLatency.add(res.timings.duration);
    check(res, {
      'search 200': (r) => r.status === 200,
      'search returns items': (r) => {
        try { return r.json('count') >= 0; } catch (e) { return false; }
      },
    }) || businessErrors.add(1);
  });
}

export function placeOrder() {
  group('order', () => {
    const productId = 1 + ((__VU * 11 + __ITER * 5) % 5000);
    const payload = JSON.stringify({ items: [{ productId, quantity: 1 + (__ITER % 3) }] });
    const res = http.post(`${BASE_URL}/api/orders`, payload, {
      headers: JSON_HEADERS,
      tags: { name: 'POST /api/orders' },
    });
    orderLatency.add(res.timings.duration);
    const ok = check(res, {
      'order 201': (r) => r.status === 201,
      'order has total': (r) => {
        try { return r.json('total') > 0; } catch (e) { return false; }
      },
    });
    if (ok) ordersPlaced.add(1);
    else businessErrors.add(1);
  });
}

export function browseReports() {
  group('reports', () => {
    const res = http.get(`${BASE_URL}/api/reports/summary`, {
      tags: { name: 'GET /api/reports/summary' },
    });
    check(res, { 'reports 200': (r) => r.status === 200 }) || businessErrors.add(1);
  });
}

export function health() {
  const res = http.get(`${BASE_URL}/health`, { tags: { name: 'GET /health' } });
  return check(res, { 'health 200': (r) => r.status === 200 });
}
