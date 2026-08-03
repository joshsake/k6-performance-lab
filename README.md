# k6 Performance Lab

[![Performance](https://github.com/joshsake/k6-performance-lab/actions/workflows/perf.yml/badge.svg)](https://github.com/joshsake/k6-performance-lab/actions/workflows/perf.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A self-contained performance-testing project built around [k6](https://k6.io):
the full set of load profiles — smoke, load, stress, spike, soak, breakpoint —
run against a sample API that has a **deliberate, realistic bottleneck**, so the
tests actually find something instead of confirming a toy is fast.

Everything runs locally with no external services, and CI measures the numbers
on a clean runner on every push.

## Why a self-contained target

Load-testing someone else's hosted service is a good way to get rate-limited or
hit with a surprise bill, and it makes results irreproducible. So this ships its
own target: `target/server.js`, pure Node, zero dependencies, in-memory data.

It is shaped on purpose:

| Endpoint | Cost | Why |
|---|---|---|
| `GET /health` | trivial | baseline |
| `GET /api/products` | O(1) page slice | fast read |
| `GET /api/products/:id` | O(1) map lookup | fast read |
| `POST /api/orders` | small validation | write path |
| **`GET /api/search?q=`** | **O(n) scan of 50k items + per-item scoring, on the event-loop thread** | **the bottleneck** |
| `GET /api/reports/summary` | grows with orders placed | soak-test creep |

Search is single-threaded and CPU-bound, which is the whole point: under
concurrency it saturates Node's one thread and starves every other endpoint.
The stress and breakpoint profiles exist to find exactly where that happens.

## The profiles

| Profile | Question it answers | Shape |
|---|---|---|
| `smoke` | Does it work at all? | 1 VU, 10 iterations, zero-tolerance thresholds |
| `load` | Does it meet its SLOs at normal load? | 30 VUs, 2-minute hold — **the CI gate** |
| `stress` | Where does it start to degrade? | ramp 50 → 300 VUs, observe the knee |
| `spike` | What happens on a sudden burst, and does it recover? | 10 → 250 VUs in 10s, then back |
| `soak` | Does anything drift over time? | 40 VUs for 10 min, watch the aggregation endpoint |
| `breakpoint` | What is search's actual capacity? | arrival-rate ramp until p95 > 1s aborts |

Design choices worth noting:

- **Arrival-rate, not VUs, for the breakpoint.** Capacity is requests/second, not
  users. With a fixed VU count a slow endpoint just sends fewer requests and
  hides its own ceiling; a fixed arrival rate forces the question.
- **SLOs per endpoint, not one global number.** The load gate holds the fast read
  and write paths to tight percentiles (`browse` p95 < 150 ms, `order` p95 <
  250 ms) but does not put the same bar on full-text search — a key lookup and a
  search have no business sharing an SLO. Search is characterized separately by
  the breakpoint profile.
- **Realistic traffic mix.** `lib/journey.js` weights requests 60% browse / 25%
  search / 15% order with think time, so load is shaped like traffic rather than
  a tight benchmark loop.

## Layout

```
target/server.js      the system under test (pure Node, deliberate bottleneck)
lib/config.js         base URL + SLOs (one place to change a threshold)
lib/metrics.js        per-operation custom Trends
lib/api.js            typed client — each call records latency and checks shape
lib/journey.js        the weighted user journey shared by load/stress/spike/soak
lib/report.js         self-contained HTML + JSON report (no remote imports)
scenarios/*.js        one file per profile
.github/workflows     smoke + load on every push; heavy profiles on demand
```

## Running it

Install [k6](https://k6.io/docs/get-started/installation/), then:

```bash
# terminal 1 — start the target
npm run start:target

# terminal 2 — run a profile
npm run smoke
npm run load
npm run stress        # spike / soak / breakpoint likewise
```

Each scenario writes `reports/<profile>.html` (visual) and `reports/<profile>.json`
(raw, for diffing or trend tooling) alongside a compact stdout summary.

Point the tests at any environment with `BASE_URL`:

```bash
k6 run -e BASE_URL=http://localhost:8080 scenarios/load.js
```

## Results

The load-test SLO gate runs on every push; the latest HTML reports are published
to **[GitHub Pages](https://joshsake.github.io/k6-performance-lab/reports/)**.
See [docs/FINDINGS.md](docs/FINDINGS.md) for the measured breakpoint and the
event-loop-starvation story the stress profile tells.
