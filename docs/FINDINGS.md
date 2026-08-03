# Findings

Every number here is measured on the GitHub Actions `ubuntu-latest` runner by the
`perf.yml` workflow — not on a developer laptop, where background processes (and,
in my case, security software that intercepts loopback traffic) introduce stalls
that have nothing to do with the service. CI is the clean, reproducible
measurement surface.

Figures below come from real runs of the load, breakpoint, and starvation
profiles. Re-run any of them from the Actions tab to reproduce.

## 1. Baseline — load profile, 30 VUs

The load profile holds the service at normal, realistic traffic (a 60/25/15
browse / search / order mix with think time). Every SLO passes with headroom:

| Operation | measured p95 | SLO | verdict |
|---|---|---|---|
| browse (`GET /api/products`, `/:id`) | ~2.3 ms | < 40 ms | PASS |
| order (`POST /api/orders`) | ~3.5 ms | < 60 ms | PASS |
| search (`GET /api/search`) | ~6.7 ms | < 150 ms | PASS |

Error rate 0%, checks 100%, ~4,000 iterations. At normal load nothing is
stressed — which is the point of a load test. The interesting behaviour only
appears when you push past it.

## 2. Capacity — breakpoint profile

The breakpoint drives `GET /api/search` at an increasing arrival rate. The result
is the important, slightly counter-intuitive part:

- **Search throughput plateaus at ~160 requests/second** on the CI core. Beyond
  that, offered load keeps rising but delivered throughput does not.
- **Latency plateaus too** — search p95 settles around 500–570 ms rather than
  climbing to infinity.

Why the plateau instead of a runaway curve: the profile uses a **ramping-arrival-
rate** executor. Once every preallocated VU is busy waiting on the saturated
server, k6 cannot start new iterations and *drops* them (`dropped_iterations`)
rather than queueing them. So the requests that run finish in bounded time, and
the flat throughput ceiling is the real capacity signal. That is why the
breakpoint aborts on `dropped_iterations`, not on latency — for an open-model
load, dropped iterations is the honest "past capacity" marker.

**Search capacity ≈ 160 req/s** on one core, with this catalogue size.

## 3. The bottleneck's real cost — starvation profile

This is the finding worth showing a team. `GET /api/search` does an unindexed
linear scan on Node's single event-loop thread. The claim is that it doesn't just
slow *itself* down — it slows *everything*. The starvation profile proves it by
running two things at once:

- a **flood** — 40 VUs hammering `GET /api/search` back-to-back, keeping a backlog
  permanently on the one thread;
- a **probe** — a light, steady 10 req/s of `GET /api/products/:id`, an O(1) map
  lookup that is sub-millisecond when the server is idle.

Result during the flood:

| Endpoint | idle p95 | p95 under search flood | change |
|---|---|---|---|
| `GET /api/products/:id` (O(1) lookup) | ~0.3 ms | **~2,940 ms** | ~10,000× slower |
| `GET /api/search` (the flood) | — | ~142 ms | — |

The O(1) lookup — an operation with essentially zero inherent cost — takes nearly
**three seconds** at p95, not because it got harder, but because each request has
to wait behind the search work already occupying the single thread.

### A measurement lesson worth telling

My first attempt to show this used an arrival-rate flood and saw *no* starvation.
An arrival-rate flood self-limits (it sheds load it can't sustain), which leaves
small gaps in the event loop that the light probe slipped into. Switching the
flood to constant-VUs — holding requests permanently in flight — builds the real
backlog that starves the probe. The instrument you choose decides whether you
even see the problem.

## What I would do about it

The bottleneck is deliberate — the lab's job is to make it measurable — but the
fix is the part an interview actually asks about:

1. **Stop the O(n) scan.** Put search behind a real index (an inverted index, a
   search engine, or a database text index) so it is not linear in catalogue size.
2. **Get CPU-bound work off the event loop.** Worker threads or a separate service,
   so one slow handler cannot hold the single thread and starve every other
   endpoint. This is the change that fixes the starvation specifically.
3. **Give search its own SLO and alert.** Its cost profile is fundamentally
   different from the read paths; monitoring it against the same threshold hides
   the problem until it is a fire.
