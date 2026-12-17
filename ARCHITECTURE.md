# SteamNYC Architecture

This document describes the system boundaries of SteamNYC v0.2, the rules
that keep the simulation deterministic, the known limitations of the current
design (§8), the proposed interfaces for what comes next (§7), and how the
planned systems are meant to interact (§9).

Every section states whether it describes **implemented** code or a
**proposal**. Proposals are not code that runs.

- Measured performance: [BENCHMARKS.md](BENCHMARKS.md)
- Development plan: [ROADMAP.md](ROADMAP.md)
- Rust/WebAssembly migration proposal: [docs/RUST_WASM_MIGRATION.md](docs/RUST_WASM_MIGRATION.md)

## 1. Layers and the dependency rule (implemented)

```
 ┌───────────────────────────────────────────────────────────────┐
 │ ui/        React components + useSimulation (thin adapter)    │
 └───────┬───────────────────────────┬───────────────────────────┘
         │ draws via                 │ drives, subscribes
 ┌───────▼──────────────┐  ┌─────────▼───────────────────────────┐  ┌──────────────────────────┐
 │ render/  canvas      │  │ app/  SimulationController,          │  │ headless/  harness + CLI │
 │ renderer, camera,    │  │       FixedStepRunner (real → ticks) │  │ run · verify · bench     │
 │ palette              │  │       no React, no DOM               │  │ (Node, no DOM)           │
 └───────┬──────────────┘  └─────────┬───────────────────────────┘  └────────────┬─────────────┘
         │ reads only                │ step(n)                                   │ step(n)
 ┌───────▼───────────────────────────▼──────────────────────────────────────────▼─────────────┐
 │ sim/   pure TypeScript simulation (public API: index.ts)                                   │
 │        contracts/proposed.ts: type-only proposals, not implemented                         │
 └─────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Layer | May import from | Must never |
|---|---|---|
| `sim` | itself only, no packages | touch the DOM, timers, `Math.random`, `Date.now`, `performance`, `process` or any I/O |
| `app` | `sim` | import React or touch the DOM (the default `performance.now` is only for measuring step cost) |
| `headless` | `sim` (`cli.ts` also uses Node built-ins) | import React, `render` or `ui` |
| `render` | `sim` | mutate simulation state |
| `ui` | `sim`, `app`, `render` | contain simulation or session logic |

These rules are **enforced by `tests/architecture.test.ts`**, which scans the
source text, so a violation fails CI even in code no test executes.

- `src/sim` runs unchanged in the browser, in Node (tests, headless CLI) and,
  in future, in a Web Worker.
- `app/runner.ts` is the only place where real time is converted into ticks.
  It decides *how many* ticks run per frame, never *what* happens in them.
- `app/controller.ts` (new in v0.2) owns the live `Simulation`, playback
  state, reset and rebuild, and throughput measurement. It publishes an
  immutable `ControllerView` for UI frameworks and calls frame listeners for
  renderers. The host calls `frame(nowMs)`: `requestAnimationFrame` in the
  browser, a fake clock in tests.
- `ui/useSimulation.ts` is now an adapter of about 100 lines:
  `useSyncExternalStore` over the controller, plus the animation-frame loop.
  The handle it returns has the same shape as in v0.1, so no component
  changed.
- `render` reads simulation state through the public API and never mutates
  it. Decorative animation (smoke drift, pulsing selection) uses wall-clock
  time and stays inside the renderer.

## 2. The simulation core (implemented)

### 2.1 State, derived data, and systems

| Concept | Where | Persisted in snapshots? |
|---|---|---|
| **`SimState`**: config, clock, world, citizens, RNG stream states, statistics | `core/types.ts` | yes; it *is* the snapshot |
| **`DerivedIndex`**: data that is a pure function of the state (road routes today) | `derived.ts` | no; rebuilt on create and restore |
| **Systems**: stateless update functions, run in a fixed order | `systems/*` | no (behaviour, not data) |

`SimState` is plain, JSON-serialisable data. Anything a system must remember
between ticks lives in `SimState`, so snapshots are complete and the
fingerprint covers it. Caches that can be recomputed belong in
`DerivedIndex`. If a cache cannot be recomputed exactly from the state, it is
state.

### 2.2 The tick

One tick is one simulated minute (`MINUTES_PER_TICK = 1`). `Simulation.step()`
runs:

```
clock.tick += 1
time   = timeAt(clock.tick)
events = []                                 // per-tick event list
if time.minuteOfDay == 0: events.push(clock.dayStarted)
for system in systems (fixed order):
    [profiler.now()]                        // only if a profiler is attached
    system.update({ state, derived, rng: stream(system.id), time, events, emit })
    [profiler.record(system.id, elapsed)]
lastTickEvents = events
for observer in observers: observer({ tick, time, events })   // read-only
```

Default order:

| # | System | Reads | Writes | Emits |
|---|---|---|---|---|
| 1 | `commute` | citizens' schedules, time | `activity`, `progress`, daily `jitter` (RNG) | `citizen.departed` |
| 2 | `movement` | commuting citizens, route lengths | `progress`, `activity` | `citizen.arrived` (with `late`) |
| 3 | `stats` | all citizens and buildings, this tick's events | `stats.*` | — |

The order is **decisions → physics/movement → observation**. Planned systems
slot in according to the same principle (§9).

### 2.3 Events

Systems communicate through:

1. **Shared state.** For example, `commute` sets `activity = 'toWork'` and
   `movement` advances it.
2. **Events.** A system sees events emitted earlier *in the same tick*. For
   example, `stats` counts `citizen.arrived` events into the daily ledger.

Event payloads are declared in the `SimEventMap` interface (v0.2). `SimEvent`
is derived from it as a discriminated union. Because `SimEventMap` is an
interface, a future module can add events by **declaration merging**, without
editing `core/types.ts`:

```ts
declare module '../core/types' {
  interface SimEventMap {
    'steam.pressureLow': { nodeId: number; pressure: number };
  }
}
```

Events are not persisted and live for one tick. Anything that must survive a
tick boundary goes into state. This keeps snapshot and restore exact, because
there is no in-flight event queue to lose. The proposed event envelope,
deferred events and event log are in §7.2.

### 2.4 Observers and profiling (implemented, v0.2)

- `sim.observe(fn)` registers a read-only callback run after every tick with
  `{ tick, time, events }`. The headless harness uses it to count events. It
  is the hook a future event log or metrics recorder attaches to.
- `sim.setProfiler({ now, record })` times each system update. The engine
  never reads a clock itself: the host supplies `now()`.
- Neither may mutate state. `tests/engine.test.ts` checks that a run with an
  observer and a profiler attached has the same hash as a plain run.

### 2.5 Randomness

- `Rng` is Mulberry32. Its entire state is one `uint32` stored in
  `SimState.rng[...]`, so a snapshot captures every stream exactly.
- Each system gets its own stream, `system:<id>`, seeded by
  `deriveSeed(seed, "system:<id>")`. City generation and population use
  separate derived streams (`world`, `population`). **Adding a new system or a
  new consumer of randomness therefore never perturbs existing streams.**
- `Math.random` is forbidden in `src/sim`. This is enforced statically
  (architecture test) and at runtime (a test replaces it with a throwing stub
  and runs a full day).

### 2.6 The determinism contract

For a given `SimConfig` (including `seed`) and system list:

1. The state after *N* ticks is identical however those ticks are batched
   (`step(900)` ≡ 900 × `step(1)` ≡ any mixture of the two).
2. `fromSnapshot(snapshot())` continues identically to the uninterrupted run,
   including after a JSON round trip.
3. Results do not depend on wall-clock time, frame rate, playback speed,
   rendering, observers or profiling.

Enforced by `tests/determinism.test.ts`, `tests/engine.test.ts` (pinned
reference hashes recorded with v0.1), `tests/headless.test.ts`, and by
`npm run verify` for any configuration. Practices that keep the contract:

- Iterate arrays in index order, never over `Set`/`Map` insertion order that
  could depend on timing.
- Build state objects in one code path, so JSON key order (which the
  fingerprint uses) is stable.
- Use a fixed neighbour order (N, E, S, W) in graph searches, and explicit
  tie-breakers in sorts.
- Use only IEEE-754 arithmetic. `Math.cos` (world generation only) and
  `x ** 2` (population only) are deterministic within one JavaScript engine,
  but are not guaranteed identical across engines or languages. See §8 and
  the migration document.

The contract is **per engine**: it has been tested on Node 22/V8. It does not
yet claim bit-identical results across JavaScript engines.

### 2.7 Snapshots (implemented, extended in v0.2)

```ts
interface SimSnapshot {
  format: 'steamnyc/snapshot';
  schemaVersion: 1;
  meta?: { engine; engineVersion; systemIds; tick; stateHash };  // v0.2
  state: SimState;
}
```

- `snapshot()` deep-copies the state and records provenance and a checksum.
- `fromSnapshot()` rejects an unknown format, a system list different from the
  one the snapshot was produced with, and (unless `verifyHash: false`) a state
  whose fingerprint does not match `meta.stateHash`.
- Snapshots without `meta`, as written by v0.1, still load.
- `ENGINE_VERSION` (`core/version.ts`) must be bumped whenever a change alters
  results for an unchanged config and seed. The pinned hashes in
  `tests/engine.test.ts` fail when that happens.

### 2.8 Invariants

`validateState(state, derived?)` returns human-readable violations. It is
used by the test suite, the headless runner (`--check-every N`) and the
dashboard's *Instrument integrity* panel. It checks, among other things:

- Buildings: no overlaps, on lot tiles, `buildingAt` consistent, road access
  adjacent, capacities consistent with kind.
- Citizens: valid home and work, occupancy ≤ housing, staff ≤ jobs,
  unemployed stay home, commute progress within the route, stored route
  length equals the recomputed route, work window shorter than a day.
- Statistics: every aggregate equals an independent recount, activity counts
  sum to population, ledger monotonicity.

Every new system should add its own invariants here.

## 3. World and population (implemented)

- **Generation** (`world/cityGen.ts`): shoreline from smoothed 1-D noise with a
  tapering southern tip → avenue and street grid (avenues every 7 tiles,
  streets every 3) → central park → pruning of road fragments not connected
  to the main network → block zoning from distance to water and position →
  power stations per north–south band among waterfront blocks → lot
  subdivision with guaranteed road access.
- **Routing** (`world/routing.ts`): one BFS tree per destination tile, cached,
  plus a route cache keyed by origin and destination. Routes are derived data.
  This cache is the main memory limit today (§8).
- **Population** (`world/population.ts`): homes drawn from shuffled housing
  slots. Jobs are assigned once, from a shortlist of the nearest vacancies.
  Shifts depend on workplace type. Since v0.2, a job is declined when the
  walk plus the shift would not fit in a day (a v0.1 bug that only occurred
  on maps much taller than the default). Default-map results are
  bit-identical to v0.1.

## 4. Headless execution (implemented, v0.2)

`src/headless/harness.ts` is platform-neutral: the host injects `now()` and an
optional memory probe. `src/headless/cli.ts` is the Node entry point, bundled
by `vite.headless.config.ts` into `dist-headless/cli.js` (no extra runtime
dependency).

| Command | What it does |
|---|---|
| `npm run headless -- run [options]` | Simulate N days or ticks. Report timing, per-system time (`--profile`), event counts, invariant checks (`--check-every`) and the state hash. Save or continue from a snapshot (`--snapshot-out`, `--snapshot-in`). |
| `npm run verify -- [options]` | Run the same config four ways (straight, repeat, irregular batches, JSON save/load at the midpoint) and compare the final hashes. Exit code 1 on mismatch. |
| `npm run bench -- [--cases P×H,...]` | Time ms/tick per population size after warm-up, with median of repeats, per-system share, heap and ArrayBuffer memory, and peak RSS. |

All commands take `--json` and `--out FILE`. CI runs a headless smoke run and `verify` on pushes to `main` and on pull requests.

## 5. Rendering and UI (implemented)

- `CityRenderer` draws the static world into a cached bitmap for zoomed-out
  views, and draws vectors for the visible region when zoomed in (the same
  `drawWorldRegion` code path). Dynamic layers (night shading, lit windows,
  smoke, commuters, highlights) are redrawn every frame from state.
- `citizenPosition(state, derived, citizen, alpha)` interpolates movement
  between ticks. `alpha` is a render-only parameter.
- The UI re-renders React at most every 100 ms (`ControllerView.revision`).
  The canvas redraws every frame through `subscribeFrame`.

**Remaining coupling** (intentionally not changed in this revision): the
renderer and the inspector read live `SimState` objects on the main thread.
That is incompatible with running the core in a Worker or in WebAssembly. The
proposed replacement is a compact `FrameBuffer` plus an `inspect()` query
(§7.5).

## 6. Adding a system today (checklist)

1. Put its persistent data in `SimState` (extend `types.ts`) and initialise it
   in `createInitialState`.
2. Implement `System { id, update(ctx) }` in `src/sim/systems/`. Use `ctx.rng`
   only, and never keep state on the system object.
3. Insert it in `defaultSystems()` at the right point (§9). Pick a stable
   `id`: it names the RNG stream and is recorded in snapshots.
4. Declare its events in `SimEventMap` and communicate through state and
   `ctx.emit`, not by importing other systems.
5. Add invariants to `validate.ts` and tests: determinism (batching and
   snapshot) plus behaviour.
6. Expose read-only helpers via `queries.ts` / `index.ts` for the UI.
7. If results for existing configs change, bump `ENGINE_VERSION` and update
   the pinned hashes deliberately.

## 7. Proposed interfaces (not implemented)

The types below are in
[`src/sim/contracts/proposed.ts`](src/sim/contracts/proposed.ts). They are
type-checked but **nothing imports or implements them**. They are the starting
point for Session 1 (scheduling, state), Session 8 (events, snapshots,
timelines) and the backend boundary. They are expected to change during
implementation.

### 7.1 Multi-rate scheduling

The core problem: steam pressure changes in seconds, citizens decide in
minutes, markets clear daily, and cities change over months. All of these
must run deterministically within one engine, independent of batching.

- **`SchedulingMode`**:
  - `periodic { everyTicks, phase }` runs when `tick % everyTicks === phase`;
  - `substepped { substeps }` runs N times inside each base tick with
    `dt = 1/N` minute, for stiff numerical solvers;
  - `eventDriven` runs only for entities whose wake-up is due.
- **`SystemDescriptor`** declares `schedule`, `runsAfter`, `reads`, `writes`,
  `emits` and `consumes`. The engine derives a total order by topological
  sort with id tie-breaks, so order never depends on registration order. It
  can check (in debug builds) that a system only writes its declared slices.
  This is also what makes a later deterministic parallel schedule possible.
- **`Scheduler.plan(tick)`** is a pure function from descriptors and tick to
  the exact invocation list, so a plan can be tested on its own.
- **`WakeupQueue`** is a `(tick, sequence)`-ordered priority queue stored in
  state and snapshots. It replaces "check every citizen every tick". At full
  scale that check alone exceeds the time budget (see ROADMAP, F2).

### 7.2 Inter-system events

- **`EventEnvelope`** adds `id` (`"tick:sequence"`), `source`, and `causedBy`
  for causal tracing.
- **`EventBus.emitAt(tick, …)`** schedules deferred events. Pending deferred
  events are state and must be snapshotted.
- **`EventLog`** is append-only, with range queries and `causalChain(id)`, the
  basis for "why did this factory close?" queries and for replay.

### 7.3 State management and modules

- **`StateSlice<T>`** is a versioned piece of state owned by one module, with
  `init`, `validate` and an optional `migrate` from older schema versions.
- **`SimModule`** is the unit of extension: slices, systems, dependencies.
  Steam, economy and transport arrive as modules.
- **`Command`** is the only way anything outside the engine changes state
  (interventions, scripts, the UI). Commands are applied at the start of their
  tick in `(atTick, sequence)` order, and recorded for replay. Today the only
  external mutation path is direct state access from the dev console, which
  cannot be replayed.

### 7.4 Snapshots, checksums, timelines

- **`SnapshotV2`** holds per-slice payloads and per-slice hashes plus a root
  hash, module versions, the command log and pending deferred events and
  wake-ups.
- **`StateCodec`** is a canonical binary encoding, independent of key order
  and identical in TypeScript and Rust. It replaces JSON-based fingerprinting.
- **`TimelineStore`** provides branches with alternative command lists and
  `firstDivergence(a, b)`.

### 7.5 Backend boundary

- **`SimulationBackend`** is an asynchronous interface (`init`, `step`,
  `apply`, `hash`, `snapshot`, `restore`, `frame`, `inspect`). It would be
  implemented by the in-process TypeScript engine, a Web Worker proxy, and a
  Rust core compiled to WebAssembly. `SimulationController` is the natural
  client.
- **`FrameBuffer`** holds typed arrays of agent positions and occupancy, so
  the renderer no longer reads engine objects.

## 8. Audit of the current architecture: limitations

Found by reading the code and, where stated, by measurement
([BENCHMARKS.md](BENCHMARKS.md), Node 22, 4 vCPU Xeon @ 2.3 GHz, 16 GB).

| # | Limitation | Evidence | Consequence | Addressed in |
|---|---|---|---|---|
| L1 | **Routing memory grows with destinations × map tiles.** One `Int32Array(tiles)` BFS tree per workplace entrance, cached forever, plus a per-pair route cache. | Measured ArrayBuffer memory: 49 MiB (2,500 citizens), 589 MiB (20,000), 3,693 MiB (50,000). 100,000 citizens exceeded 10 GiB RSS during initialisation and was stopped. | The 100k target is unreachable with this design. | Session 1 (bounded routing), Session 5 |
| L2 | **Every system scans every citizen every tick.** | `commute` takes 32–49 % and `movement` 3–16 % of step time, though most citizens are idle in most minutes. | Scaling is linear in population per tick. At 100k the scan alone would use a large part of the 1.14 ms/tick budget. | Session 1 (`WakeupQueue`) |
| L3 | **Statistics are fully recounted every tick** (deliberately, for correctness). | `stats` is 46–66 % of step time. | Dominant fixed cost. | Session 1 (incremental aggregates; recount kept as an invariant) |
| L4 | **Single-rate scheduler.** Every system runs every one-minute tick, in a hand-written order. | `simulation.ts` | No sub-stepping for steam, no coarse cadence for daily or monthly systems, no declared dependencies. | Session 1 (§7.1) |
| L5 | **Population initialisation is O(citizens × workplaces)** with an insertion sort in the inner loop, plus a BFS per new destination. | Init 0.15 s (2,500), 2.1 s (20,000), 16.7 s (50,000). | Super-linear start-up. | Session 1 |
| L6 | **Array-of-objects state with strings** (building names and addresses in the world state). | `types.ts` | Memory overhead, poor cache locality, cannot be shared with a Worker or WASM without copying. | Session 1 (SoA), migration M3 |
| L7 | **Fingerprint = FNV-1a over `JSON.stringify(state)`.** | `hash.ts` | O(state) per hash, including the static world. Depends on key insertion order. 64-bit, non-cryptographic. Not reproducible outside JavaScript. | Session 1 (`StateCodec`) |
| L8 | **Events are per tick, without ids, sources or causes**, and are never persisted. | `simulation.ts` | No event sourcing, replay or causal tracing. (v0.2 made the event *types* extensible.) | Sessions 1, 7, 8 |
| L9 | **No command channel.** Interventions require direct state mutation. | — | Experiments cannot be replayed or branched. | Session 8 |
| L10 | **Systems may write any part of the state.** No ownership declaration. | `TickContext.state` is mutable | Hidden coupling between modules; no conflict detection; no basis for parallelism. | Session 1 (`SystemDescriptor.writes`) |
| L11 | **Snapshot schema has no migration path** (version 1 only). Full JSON clone. | `simulation.ts` | Old saves break when state changes. (v0.2 added provenance and a checksum.) | Session 1 (`StateSlice.migrate`, `SnapshotV2`) |
| L12 | **Browser: simulation on the main thread; renderer and inspector read live state.** | `controller.ts`, `cityRenderer.ts` | A long step blocks the UI. No Worker or WASM without a frame-buffer boundary. | Sessions 1, 10, migration M4 |
| L13 | **Platform-dependent math in generation:** `Math.cos` in world noise, `x ** 2` in job choice. | `cityGen.ts`, `population.ts` | Same-engine determinism holds; cross-engine or cross-language equality is not guaranteed. | Migration M1 |
| L14 | **Static world.** Buildings never change; derived indexes are never invalidated. | — | No construction or demolition yet; `world.changed` invalidation is not designed in detail. | Session 6 |
| L15 | **Large-map behaviour is unvalidated beyond invariants.** On tall maps with walking only, commute distances become implausible, and about half of large populations are unemployed because housing exceeds jobs about 2.4×. | Benchmark runs | Benchmark sizes above the default map measure engine cost, not a plausible city. | Sessions 2, 4, 5 |

Fixed in this revision: the "work window exceeds a day" bug on tall maps
(§3), session logic inside the React hook (§1), and the closed event union
(§2.3).

## 9. Intended interactions of planned systems (proposal)

The aim is a city where effects propagate across systems through **shared
state and events**, never through direct calls between systems. Proposed
order within a base tick, with rates:

```
 commands (interventions)                                          every tick
 → environment: weather, wind                                       hourly
 → steam production → steam network solver                          sub-stepped
 → firms: production, hiring, wages, prices                         hourly / daily
 → households: budgets, needs, decisions (event-driven wake-ups)    per agent
 → transport: route choice, movement, congestion                    every tick
 → pollution dispersion → health, land value                        hourly / daily
 → urban development, migration                                     daily
 → failure detection and propagation                                every tick
 → statistics, recorders, event log                                 every tick
```

Main causal chains the engine must support:

| Change | First-order effect | Propagates to |
|---|---|---|
| Station boiler failure | Pressure drop on its mains | Factories below minimum pressure halt → lost wages → lower demand at shops → shop layoffs → unemployment ↑ |
| Coal price shock | Steam cost ↑ | Factory margins ↓ → wages and jobs ↓; heating cost ↑ → household budgets ↓ |
| New elevated railway | Travel time ↓ along a corridor | Wider job search radius → lower unemployment; land value ↑ near stations → development and migration |
| Factory cluster growth | Smoke ↑ downwind | Health ↓, land value ↓ in affected districts → out-migration → labour supply ↓ |
| Population inflow (harbour) | Housing pressure ↑ | Rents ↑, overcrowding ↑, labour supply ↑ → wages ↓ |

### 9.1 Planned system boundaries

| System (session) | Owns (state slice) | Reads | Emits |
|---|---|---|---|
| Households and agents (S2) | households, needs, relationships | wages, prices, rents | `household.formed`, `citizen.migrated` |
| Steam production (S3) | boiler state, fuel stock, output | coal supply, network demand | `steam.boilerTripped` |
| Steam network (S3) | pipe graph, pressures, flows, temperatures | production, consumer draw | `steam.pressureLow` |
| Firms and markets (S4) | firms, prices, inventories | steam availability, labour, demand | `firm.hired`, `firm.laidOff`, `firm.bankrupt` |
| Ledger (S4) | accounts, journal | transactions from every system | — |
| Transport (S5) | multimodal graph, link loads, vehicles | trips from agents | `transport.delay` |
| Environment (S6) | emission and concentration grids, heat | factory and boiler activity, wind | — |
| Urban development (S6) | land value, construction projects | demand, pollution, accessibility | `world.changed` (invalidates derived indexes) |
| Failures (S7) | failure states, repair crews | infrastructure stress | failure events with `causedBy` |
| Recorders and event log (S1, S8) | metric series, event log | everything (read-only) | — |
