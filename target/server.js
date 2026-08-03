'use strict';

/**
 * Sample API — the system under test for the k6 performance lab.
 *
 * Pure Node, zero dependencies, in-memory data. It exists to be load-tested, so
 * it is deliberately shaped to have an interesting performance profile rather
 * than to be a well-optimised service:
 *
 *   GET  /health            — trivial liveness probe (fast baseline)
 *   GET  /api/products      — paged read from a pre-built index (O(1) slice)
 *   GET  /api/products/:id  — id lookup from a Map (O(1))
 *   GET  /api/search?q=     — THE BOTTLENECK: an unindexed linear scan over the
 *                             whole catalogue with a small per-item scoring cost.
 *                             CPU-bound and synchronous, so under concurrency it
 *                             saturates Node's single thread and latency climbs
 *                             non-linearly. The stress/breakpoint scenarios exist
 *                             to find exactly where that knee is.
 *   POST /api/orders        — validates and appends an order (write path)
 *   GET  /api/reports/summary — aggregates over every order placed so far; its
 *                             cost grows with order volume, which the soak test
 *                             uses to show latency creep over time.
 *
 * Tunables via env:
 *   PORT            (default 3000)
 *   CATALOG_SIZE    (default 50000) — bigger catalogue = slower search
 *   SEARCH_WORK     (default 60)    — synthetic scoring iterations per item.
 *                                     Sized so search stays fast at normal load
 *                                     but saturates one core within the
 *                                     breakpoint profile's reachable rate range.
 */

const http = require('http');

const PORT = Number(process.env.PORT || 3000);
const CATALOG_SIZE = Number(process.env.CATALOG_SIZE || 50000);
const SEARCH_WORK = Number(process.env.SEARCH_WORK || 60);

// ─── Seed data (deterministic, so runs are comparable) ──────────────────────

const CATEGORIES = ['running', 'cycling', 'swimming', 'yoga', 'strength', 'hiking'];
const ADJECTIVES = ['pro', 'lite', 'max', 'trail', 'aero', 'ultra', 'core', 'flex'];
const NOUNS = ['shoe', 'jersey', 'bottle', 'band', 'mat', 'pack', 'watch', 'glove'];

function buildCatalog(size) {
  const products = new Array(size);
  const byId = new Map();
  for (let i = 0; i < size; i++) {
    const adj = ADJECTIVES[i % ADJECTIVES.length];
    const noun = NOUNS[(i >> 3) % NOUNS.length];
    const category = CATEGORIES[i % CATEGORIES.length];
    const p = {
      id: i + 1,
      name: `${adj} ${noun} ${i + 1}`,
      category,
      price: 10 + ((i * 7) % 490),
      rating: 1 + ((i * 13) % 40) / 10,
      inStock: i % 5 !== 0,
    };
    products[i] = p;
    byId.set(p.id, p);
  }
  return { products, byId };
}

const { products, byId } = buildCatalog(CATALOG_SIZE);
const orders = [];

// ─── Helpers ────────────────────────────────────────────────────────────────

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) {
        tooBig = true;
        req.destroy();
      }
    });
    req.on('end', () => {
      if (tooBig) return reject(new Error('payload too large'));
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * The intentional hot path. A real search index would answer this in
 * microseconds; here every request rescans the full catalogue and does a little
 * synthetic scoring per candidate, all on the event-loop thread.
 */
function search(query) {
  const q = query.toLowerCase();
  const results = [];
  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    if (p.name.indexOf(q) !== -1 || p.category.indexOf(q) !== -1) {
      // Synthetic relevance scoring — stands in for tokenisation/ranking work.
      let score = 0;
      for (let k = 0; k < SEARCH_WORK; k++) {
        score += (p.price * (k + 1)) % 97;
      }
      results.push({ id: p.id, name: p.name, category: p.category, price: p.price, score });
    }
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 20);
}

// ─── Router ─────────────────────────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;

  try {
    if (req.method === 'GET' && path === '/health') {
      return send(res, 200, { status: 'ok', catalog: products.length, orders: orders.length });
    }

    if (req.method === 'GET' && path === '/api/products') {
      const limit = Math.min(Number(url.searchParams.get('limit') || 20), 100);
      const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
      const page = products.slice(offset, offset + limit);
      return send(res, 200, { total: products.length, limit, offset, items: page });
    }

    const productMatch = path.match(/^\/api\/products\/(\d+)$/);
    if (req.method === 'GET' && productMatch) {
      const p = byId.get(Number(productMatch[1]));
      if (!p) return send(res, 404, { error: 'product not found' });
      return send(res, 200, p);
    }

    if (req.method === 'GET' && path === '/api/search') {
      const q = url.searchParams.get('q') || '';
      if (q.length < 2) return send(res, 400, { error: 'q must be at least 2 characters' });
      const items = search(q);
      return send(res, 200, { query: q, count: items.length, items });
    }

    if (req.method === 'POST' && path === '/api/orders') {
      const body = await readJson(req);
      if (!Array.isArray(body.items) || body.items.length === 0) {
        return send(res, 400, { error: 'items[] required' });
      }
      let total = 0;
      for (const line of body.items) {
        const p = byId.get(Number(line.productId));
        if (!p) return send(res, 422, { error: `unknown product ${line.productId}` });
        const qty = Math.max(1, Number(line.quantity || 1));
        total += p.price * qty;
      }
      const order = { id: orders.length + 1, items: body.items, total, createdAt: Date.now() };
      orders.push(order);
      return send(res, 201, order);
    }

    if (req.method === 'GET' && path === '/api/reports/summary') {
      // Cost grows with order volume — soak tests watch this creep.
      let revenue = 0;
      let lines = 0;
      const byCount = {};
      for (const o of orders) {
        revenue += o.total;
        for (const line of o.items) {
          lines += 1;
          byCount[line.productId] = (byCount[line.productId] || 0) + Number(line.quantity || 1);
        }
      }
      return send(res, 200, { orders: orders.length, revenue, lines, distinctProducts: Object.keys(byCount).length });
    }

    return send(res, 404, { error: 'not found', path });
  } catch (err) {
    return send(res, 400, { error: err.message });
  }
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`sample-api listening on http://localhost:${PORT} (catalog=${CATALOG_SIZE}, searchWork=${SEARCH_WORK})`);
});
