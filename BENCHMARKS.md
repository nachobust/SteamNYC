# SteamNYC Benchmarks

Measured baseline performance of the v0.2 engine, how it was measured, and
how far it is from the project's final targets.

**Every number in the "measured" tables below was produced by the commands
shown, on the machine described, during this revision.** Raw JSON output is
in [`benchmarks/results/`](benchmarks/results). Projections are labelled as
projections. Targets are future goals, not capabilities.

## Environment

| | |
|---|---|
| CPU | Intel Xeon @ 2.30 GHz, 4 logical CPUs (cloud VM, shared host) |
| Memory | 15.7 GiB, no swap |
| OS | Linux x64 |
| Runtime | Node.js v22.23.5 (V8), run with `--expose-gc` |
| Engine | SteamNYC 0.2.0, headless CLI built by Vite (unminified) |
| Date | 2026-12-17 |

This matches the target environment's size (4 CPUs, 16 GB). The engine is
single-threaded, so only one core was in use. No other heavy process ran
during measurement, but on a shared VM there is noise this setup cannot
control.

## Method

- **Per-tick cost** (`npm run bench`): generate the city (timed as *init*),
  run 120 warm-up ticks (Monday 04:00 → 06:00, so the first factory shift has
  departed), force GC and read memory, then time *repeats* × 1,440 ticks
  (whole simulated days, so busy and idle hours are both included) and report
  the median ms/tick. A further profiled day gives each system's share of step
  time. Peak RSS is the process maximum, read once at exit, so each large case
  ran in its own process.
- **Full-year runs** (`npm run headless -- run --days 365`): one
  uninterrupted run of 525,600 ticks. Invariants were checked every simulated
  week, and checking time is excluded from the stepping time.
- **Determinism:** `npm run verify` and the test suite. Not timed.
- Wall time is read only around `step()` calls or through the profiler hook.
  It never enters the simulation.
- Sizes above 5,000 citizens need a taller map (the default 64 × 220 island
  houses about 5,200). The map height was scaled with the population.

## Measured results

### Per-tick cost by population

Seed 1890. Median of the repeats shown. ms/tick is the average over whole
simulated days.

| Citizens | Map | Buildings | Employed | Init (s) | ms/tick: runs | ms/tick: median | Ticks/s | Heap (MiB) | ArrayBuffers (MiB) | Peak RSS (MiB) | Step-time share: commute / movement / stats |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1,000 | 64×220 | 3,125 | 1,000 | 0.14 | 0.077, 0.077, 0.078, 0.076, 0.076 | 0.077 | 13,071 | 6 | 28 | 162¹ | 32 % / 3 % / 66 % |
| 2,500 | 64×220 | 3,125 | 2,363 | 0.17 | 0.115, 0.121, 0.120, 0.121, 0.120 | 0.120 | 8,338 | 7 | 49 | 162¹ | 49 % / 4 % / 47 % |
| 5,000 | 64×220 | 3,125 | 2,363 | 0.15 | 0.161 ×4, 0.160 | 0.161 | 6,200 | 7 | 67 | 162¹ | 47 % / 6 % / 47 % |
| 10,000 | 64×440 | 6,393 | 4,108 | 0.54 | 0.343, 0.348, 0.355 | 0.348 | 2,877 | 9 | 140 | 235 | 41 % / 8 % / 50 % |
| 20,000 | 64×880 | 12,896 | 8,355 | 2.13 | 0.893, 0.841, 0.755 | 0.841 | 1,189 | 14 | 589 | 697 | 39 % / 15 % / 46 % |
| 50,000 | 64×2200 | 32,233 | 20,761 | 16.72 | 2.095, 2.203, 2.210 | 2.203 | 454 | 31 | 3,693 | 3,856 | 37 % / 16 % / 46 % |
| 100,000 | 64×4400 | — | — | **did not finish** | — | — | — | — | — | **> 10,240** | — |

¹ The three small cases ran in one process, so they share one peak-RSS figure.

**100,000 citizens:** the run was stopped by an external watchdog when
resident memory passed 10 GiB, 47 s after start, while still initialising
(the same result in two attempts). Initialisation had not finished, so no
per-tick figure exists. The cause is the routing cache (one `Int32Array` the
size of the map per workplace entrance, kept forever). Its growth is visible
in the ArrayBuffers column: about 4× more memory for each doubling of
citizens, because both destinations and map size double.

"Employed" equals the job capacity in every case. Unemployed citizens stay at
home and cost little per tick, so ms/tick depends on the employed count as
well as on population.

Variance: at 1,000–5,000 citizens the repeats agree within ±3 %. At 20,000
they spread ±8 % (0.755–0.893), so treat single figures at large sizes as
approximate.

Commands:

```sh
npm run build:headless
node --expose-gc dist-headless/cli.js bench --cases 1000x220,2500x220,5000x220 --repeats 5 --out benchmarks/results/v0.2-bench-small.json
node --expose-gc dist-headless/cli.js bench --cases 10000x440  --repeats 3 --out benchmarks/results/v0.2-bench-10000x440.json
node --expose-gc dist-headless/cli.js bench --cases 20000x880  --repeats 3 --out benchmarks/results/v0.2-bench-20000x880.json
node --expose-gc dist-headless/cli.js bench --cases 50000x2200 --repeats 3 --out benchmarks/results/v0.2-bench-50000x2200.json
node --expose-gc dist-headless/cli.js bench --cases 100000x4400 --repeats 1   # stopped at 10 GiB RSS
```

### Full simulated year (measured, not projected)

| Citizens | Map | Init (s) | Stepping time for 525,600 ticks | ms/tick | Simulated days per second | Invariant checks | Final state hash |
|---|---|---|---|---|---|---|---|
| 2,500 | 64×220 | 0.20 | **64.0 s** | 0.122 | 5.70 | 54, all hold | `3a608aadd4eeee6c` |
| 20,000 | 64×880 | 2.25 | **420.1 s (7.0 min)** | 0.799 | 0.87 | 54, all hold | `afc6f5c955f34032` |

The 2,500-citizen year was run twice (once with per-system profiling) and
gave the same final hash, `3a608aadd4eeee6c`, both times. Stepping time was
64.0 s in both runs.

```sh
node --expose-gc dist-headless/cli.js run --days 365 --check-every 10080 --out benchmarks/results/v0.2-year-2500.json
node --expose-gc dist-headless/cli.js run --population 20000 --map-height 880 --days 365 --check-every 10080 --out benchmarks/results/v0.2-year-20000x880.json
```

### Determinism

`npm run verify` (straight run, repeated run, irregular batch sizes, JSON
save/load at the midpoint) passes for the default configuration over 2 and 3
simulated days. The pinned regression hashes recorded with v0.1 are
reproduced exactly by v0.2. This is checked by `tests/engine.test.ts` and,
during this revision, for three further configurations (seed 1890 with 2,500
citizens, seed 7 with 900, seed 424242 with 5,000).

### Browser

Not measured in this revision. The v0.1 README stated "about 0.5 ms per tick
for 2,500 citizens in a desktop browser". That figure was not re-measured
and is not carried forward. The dashboard's *Engine* readout shows live ms/tick
and throughput while running.

## Gap to the final targets

| Target (future) | Current, measured | Gap |
|---|---|---|
| 100,000 citizens | Largest measured: 50,000. 100,000 did not initialise within 10 GiB. | Routing memory and initialisation must be redesigned (ROADMAP Session 1). |
| 20,000 buildings, 5,000 businesses | 32,233 buildings at 50,000 citizens (tall synthetic map). No businesses exist. | Business model is unimplemented (Session 4). |
| One simulated year ≤ 10 min (headless, 4 CPU / 16 GB) | 20,000 citizens: 7.0 min with three trivial systems. 50,000: 2.20 ms/tick ⇒ about 19.3 min per year (projection). | Budget at full scale is 1.14 ms/tick for **all** systems. The current engine spends 2.2 ms/tick on three simple systems at half the population. |
| Memory < 8 GB | 3.8 GiB peak at 50,000; > 10 GiB at 100,000 | Bounded routing memory required. |
| Identical checksums across runs and save/load | Holds on Node 22 / V8 (verify, tests) | Must be re-established across TypeScript and Rust/WASM (migration M1–M4). |
| Exact financial reconciliation | No economy | Session 4 |
| Steam conservation error < 0.1 % | No steam model | Session 3 |
| 20 counterfactual scenarios | None | Session 8 |
| 1,000 validation cases | 64 tests | Sessions 1–10 |

### Where the time goes today

- **`stats`** (46–66 %): recounts every aggregate from scratch every tick,
  deliberately, to rule out drift. Planned: incremental aggregates, with the
  recount kept as a periodic invariant check.
- **`commute`** (32–49 %): visits every employed citizen every tick to
  evaluate the schedule, although each changes activity only about four times
  a day. Planned: event-driven wake-ups.
- **`movement`** (3–16 %): advances commuters. Its share grows with map size
  because walks get longer.
- **Init**: job matching is O(citizens × workplaces), plus one BFS per new
  destination.

## Reproducing

```sh
npm ci
npm run bench                                 # default cases
npm run bench -- --cases 2500x220 --repeats 5 --json
npm run headless -- run --days 365 --check-every 10080
```

Results depend on the CPU, Node version and machine load. Compare runs on the
same machine. Commit new results under `benchmarks/results/` with the engine
version in the file name.
