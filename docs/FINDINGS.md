# Findings

The numbers below are measured on the GitHub Actions `ubuntu-latest` runner by
the `perf.yml` workflow, not on a developer laptop — a laptop with background
processes (and, in my case, security software that intercepts loopback traffic)
produces stalls that have nothing to do with the service under test. CI is the
clean, reproducible measurement surface.

> This file is updated from real CI runs. Each figure links back to the workflow
> run it came from.

## Baseline (load profile, 30 VUs)

_Populated from the load-test SLO gate. See the published
[report](https://joshsake.github.io/k6-performance-lab/reports/load.html)._

| Operation | p95 | p99 | SLO | Verdict |
|---|---|---|---|---|
| browse (`GET /api/products`, `:id`) | _tbd_ | _tbd_ | p95 < 150 ms | _tbd_ |
| order (`POST /api/orders`) | _tbd_ | _tbd_ | p95 < 250 ms | _tbd_ |
| search (`GET /api/search`) | _tbd_ | _tbd_ | observed, not gated | — |

## The bottleneck (stress + breakpoint)

The sample API's `/api/search` does an unindexed linear scan of 50,000 items
with a per-item scoring cost, synchronously, on Node's single event-loop thread.
Two consequences the profiles are designed to surface:

1. **Search capacity is bounded by one CPU core.** The breakpoint profile drives
   search at an increasing arrival rate until p95 crosses 1 s. That rate is the
   endpoint's real capacity — _tbd req/s_.
2. **Search starves everything else.** Because the scan blocks the event loop,
   the stress profile shows the *fast* endpoints' latency climbing too, even
   though `GET /api/products/:id` is an O(1) map lookup. A slow endpoint is not
   an isolated problem when the runtime is single-threaded — that is the finding
   worth showing a team.

_Breakpoint and stress numbers populated from a `workflow_dispatch` run._

## What I would do about it

Not implemented here (the bottleneck is the point), but the fix path is the
part an interviewer actually asks about:

- Put search behind a proper index (inverted index / a real search engine, or a
  database with a text index) so it stops being O(n).
- Move CPU-bound work off the event loop — worker threads or a separate service —
  so one slow endpoint cannot starve the rest.
- Add a per-endpoint SLO and alert on the search p95 specifically, since it has
  a fundamentally different cost profile from the read paths.
