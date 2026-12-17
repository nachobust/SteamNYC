# SteamNYC: An Alternative New York, 1890

**SteamNYC** is an open-source computational laboratory for a living
industrial civilisation: an alternative-history New York City in 1890, where
steam technology dominates industry.

It is **not a game**. There are no goals, scores or win conditions. It is an
instrument for observing a city and experimenting with its interconnected
economic, demographic, transport, infrastructure and environmental systems:
change one thing, and measure what happens everywhere else.

![SteamNYC: the engraved city plan at 05:50 on a Tuesday, with commuters heading to the morning factory shift, beside the brass clock, controls and statistics panels](docs/screenshot.jpg)

> **Status: v0.2, an early-stage foundation.** It deliberately simulates very
> little: about 2,500 walking commuters in a procedurally generated city. What
> it does simulate is deterministic, reproducible, checked by invariants, and
> can be run headless and benchmarked. **Almost everything in the vision below
> is planned, not implemented.** The table in [Status](#status-implemented-versus-planned)
> separates the two.

---

## Long-term vision (planned)

The goal is a custom, deterministic, multi-scale simulation engine that
integrates:

- **Human behaviour:** 100,000 autonomous citizens with individual needs,
  relationships, household finances, employment, consumption and migration.
- **Steam infrastructure:** a numerical solver for pressure, temperature,
  mass flow, energy distribution and infrastructure failures.
- **Economy:** decentralised markets, dynamic pricing, double-entry
  accounting, supply chains, labour markets and bankruptcies.
- **Transportation:** multimodal routing, congestion, railway capacity and
  adaptive route choice.
- **Environment:** atmospheric pollution, wind-driven dispersion and heat
  distribution.
- **Urban evolution:** procedural construction, demolition, land valuation
  and demographic change.
- **Systemic risk:** cascading failures across interconnected
  infrastructure, economic and social systems.
- **Counterfactual experimentation:** branching timelines, deterministic
  replay, historical interventions and causal event tracing.
- **Extensibility:** a scenario editor, scripting interface and modding API.

The central engineering challenge is to coordinate these systems across very
different time scales (seconds for steam pressure, minutes for people, days
for markets, months for the city) while keeping execution deterministic,
numerics stable, resources conserved, and performance within budget.

Final acceptance targets, all **future goals and not current capabilities**:
100,000 citizens, 20,000 buildings and 5,000 businesses; one simulated year
in ≤ 10 minutes headless on 4 CPUs / 16 GB; < 8 GB of memory; identical
checksums across repeated runs and save/load cycles; exact financial
reconciliation; steam mass and energy conservation error < 0.1 % in
validation scenarios; 20 reproducible counterfactual scenarios; 1,000
automated validation cases; and browser inspection of individual citizens,
businesses and infrastructure nodes on localhost. How to get there, in ten
sessions with measurable acceptance criteria, is in [ROADMAP.md](ROADMAP.md).

## Status: implemented versus planned

| Area | Implemented (v0.2) | Planned (roadmap session) |
|---|---|---|
| **Engine core** | Fixed tick of one simulated minute; ordered systems; per-tick events with extensible types; seeded RNG stream per system, stored in state; read-only tick observers; injectable per-system profiler | Struct-of-arrays storage, multi-rate scheduler (periodic, sub-stepped, event-driven), wake-up queue, declared state ownership (S1) |
| **Determinism** | Same config and seed give the same state however ticks are batched, after snapshot/restore and after a JSON round trip. Verified by tests, pinned reference hashes and `npm run verify`. Tested on Node 22 / V8. | Canonical binary checksums that hold across TypeScript and Rust/WASM (S1, migration) |
| **Snapshots** | Full-state JSON snapshots with engine version, system list and checksum, verified on restore; save/load from the headless CLI | Per-module slices, schema migration, binary encoding, command logs (S1, S8) |
| **Headless** | `run`, `verify` and `bench` commands with JSON output | Batch scenario grids across processes (S8) |
| **City** | Procedural Manhattan-like island: avenues and streets, a central park, waterfront industry, a commercial spine, tenement districts, steam power stations; fictional names and addresses | Construction, demolition, land value (S6) |
| **Citizens** | Working-age adults with a home and, if a vacancy is found at start-up, a job and a shift; they walk a shortest road route at their own pace, with day-to-day departure variation and late arrivals | Households, ages, needs, relationships, finances, job changes, migration (S2) |
| **Steam** | Power-station buildings that employ boiler crews. **They generate and distribute nothing**; the smoke on the map is decoration. | Thermodynamics and network solver (S3) |
| **Economy** | None | Firms, markets, wages, prices, double-entry ledger, bankruptcy (S4) |
| **Transport** | Walking only, unweighted shortest path, no congestion | Multimodal routing, congestion, railways (S5) |
| **Environment** | Day/night shading only (rendering) | Pollution, wind dispersion, heat (S6) |
| **Failures and experiments** | None | Cascading failures (S7), branching timelines and counterfactuals (S8), scenarios and modding (S9) |
| **Browser UI** | Canvas city plan (pan, zoom, inspect buildings), playback controls, statistics dashboard, live invariant checks and state fingerprint | Worker/WASM backend, inspection of citizens, businesses and infrastructure nodes at 100k scale (S10) |
| **Tests** | 64 Vitest tests: determinism, snapshot fidelity and integrity, invariants over multi-day runs, routing, scheduling, controller, headless harness, layer-boundary checks | 1,000 validation cases (S1–S10) |

Everything runs locally and offline. There are no external APIs, AI models,
cloud services or network requests (fonts are bundled from npm).

## Quick start

Requirements: **Node.js 20.19+ or 22.12+** and npm.

```sh
git clone https://github.com/nachobust/SteamNYC.git
cd SteamNYC
npm install
npm run dev        # open http://localhost:5173
```

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm test` | Run the test suite once |
| `npm run test:watch` | Tests in watch mode |
| `npm run typecheck` | TypeScript strict type check |
| `npm run build` | Type-check and produce a static build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run headless -- <command>` | Build and run the headless CLI (see below) |
| `npm run verify` | Determinism check across repeated, batched and save/load runs |
| `npm run bench` | Performance benchmark by population size |

The production build is a static site with relative paths, so `dist/` can be
served from any folder or static host.

### Headless runs

The simulation runs without a browser. The CLI is bundled by Vite into
`dist-headless/cli.js`, so it needs no extra dependency.

```sh
npm run headless -- run --days 7 --check-every 60 --profile
npm run headless -- run --days 1 --snapshot-out day1.json
npm run headless -- run --snapshot-in day1.json --days 1      # continues exactly
npm run verify -- --seed 42 --population 3000 --days 3
npm run bench -- --cases 1000x220,2500x220,5000x220 --repeats 5 --out bench.json
npm run headless -- help
```

`run` reports timing, per-system time, event counts, invariant checks and the
final state hash. `verify` exits with code 1 if any execution path diverges.
Every command accepts `--json` and `--out FILE`. Measured results and how they
were obtained are in [BENCHMARKS.md](BENCHMARKS.md).

### Using the browser laboratory

- **Run / Pause** (or the space bar) and **+1 min** single-step.
- **Speed**: simulated hours per real second. Speed changes only how many
  ticks run per frame, never the results.
- **Reset** restarts the current city from minute zero.
- **Experiment**: choose a **seed** and **population**, then **Build city**.
  The same seed and population always give the same city and history.
- **Map**: drag to pan, scroll or use the brass buttons to zoom, click a
  building for its *Surveyor's Card*.
- **Instrument integrity** re-checks every state invariant every 1.5 s and
  shows a fingerprint ("state seal") you can use to compare runs.

In development builds the live engine is available in the browser console as
`window.steamnyc` (`steamnyc.sim.state`, `steamnyc.step(1440)`,
`steamnyc.controller`).

## The current model, honestly stated

Scale and assumptions are kept explicit so that results are not overread:

- **1 tick = 1 simulated minute.** **1 tile ≈ 100 m.** The default island is
  64 × 220 tiles, with housing for about 5,200 and about 2,360 jobs.
- **Citizens** are all working-age adults seeking work. There are no
  households, children, ages, health, wealth or preferences.
- **Housing and jobs** are fixed at generation from building size and
  storeys. Job matching happens **once**, at start-up: in random order, each
  citizen takes a vacancy from a shortlist of the nearest. A job is declined
  if the walk plus the shift would not fit in a day. No one is hired or
  dismissed after that, so employment figures stay constant during a run.
- **Movement** is walking only, at 0.8–1.25 tiles/min, along a shortest road
  path (unweighted breadth-first search). There is no congestion and no
  transit. Because late job seekers can only find distant vacancies, a tail of
  workers walks for two hours or more. That is a real artefact of having no
  transport, and is left visible on purpose.
- **Schedules**: factories 06:00–16:00 Monday to Saturday; commerce 08:00 or
  09:00 for nine hours, Monday to Saturday; steam stations run three 8-hour
  shifts every day. The unemployed stay at home.
- **Steam stations** are buildings that employ people. They generate and
  distribute nothing yet.
- **Day/night, lit windows and smoke** are rendering effects that read the
  state. They have no effect on the simulation.
- Nothing is calibrated against historical data. The 1890 setting is
  atmosphere, not a claim of historical accuracy.

## Known limitations

Details and evidence are in [ARCHITECTURE.md §8](ARCHITECTURE.md#8-audit-of-the-current-architecture-limitations)
and [BENCHMARKS.md](BENCHMARKS.md). The most important:

- **Scale.** Routing caches grow with destinations × map size. 50,000
  citizens is the largest size measured that runs (3.8 GiB peak RSS). At
  100,000 citizens initialisation exceeded 10 GiB and was stopped.
- **Speed.** About 0.12 ms per tick for 2,500 citizens headless (one
  simulated year in 64 s, measured). Cost grows with population because every
  system visits every citizen every tick and statistics are fully recounted.
- **Single rate.** All systems run every minute; there is no sub-stepping or
  coarse-rate scheduling yet.
- **Static world and employment** after start-up.
- **Browser:** the simulation runs on the main thread, and the renderer reads
  live state. Browser throughput was not re-measured in this revision.
- **Determinism is per engine.** It is tested on Node 22 / V8. World
  generation uses `Math.cos`, which is not guaranteed bit-identical across
  JavaScript engines or languages.
- The state fingerprint is a 64-bit pair of FNV-1a hashes over canonical JSON:
  fine for detecting divergence, not cryptographic.
- No save or load in the browser UI (the engine API and headless CLI support
  it). Desktop-first layout.

## Documentation

| Document | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers and rules, the engine, determinism contract, snapshots, headless execution, proposed interfaces, audit of limitations, planned system interactions |
| [ROADMAP.md](ROADMAP.md) | Ten development sessions with dependencies, technical challenges and measurable acceptance criteria |
| [BENCHMARKS.md](BENCHMARKS.md) | Measured baseline performance, method, and the gap to the targets |
| [docs/RUST_WASM_MIGRATION.md](docs/RUST_WASM_MIGRATION.md) | Proposed path to a Rust core with WebAssembly in the browser (not started) |
| [`src/sim/contracts/proposed.ts`](src/sim/contracts/proposed.ts) | Type-only proposed interfaces for scheduling, events, state modules, snapshots and the backend boundary (not implemented) |

## Project layout

```
src/
  sim/            pure simulation: no DOM, no React, no wall-clock time
    core/         RNG, clock, types (incl. SimEventMap), system contract, fingerprint, version
    world/        city generation, naming, routing, initial population
    systems/      commute, movement, stats (+ pure schedule rules)
    contracts/    proposed.ts: proposed interfaces, type-only, NOT implemented
    simulation.ts engine: state, derived indexes, ordered systems, observers, snapshots
    validate.ts   state invariants
    queries.ts    read-only helpers for UI and rendering
  app/            SimulationController (session logic) and FixedStepRunner (real time → ticks)
  headless/       harness.ts (platform-neutral run/verify/bench) and cli.ts (Node entry point)
  render/         canvas renderer and camera (reads sim state)
  ui/             React components, useSimulation adapter, styles
tests/            Vitest suites (including architecture-boundary checks)
benchmarks/       recorded benchmark results (JSON)
docs/             migration proposal, screenshot
```

## Contributing

Issues and pull requests are welcome. Please keep the boundary rules in
[ARCHITECTURE.md](ARCHITECTURE.md). They are enforced by
`tests/architecture.test.ts`: simulation code must stay deterministic (no
`Math.random`, `Date.now`, timers or DOM access in `src/sim`). Every new
system needs invariants and tests. `npm test`, `npm run typecheck` and
`npm run verify` must pass. If a change alters results for an existing
configuration, bump `ENGINE_VERSION` and update the pinned hashes on purpose.

## License

[MIT](LICENSE)
