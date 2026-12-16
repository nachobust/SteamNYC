# SteamNYC Architecture

This document describes the system boundaries of SteamNYC v0.1, the rules that
keep the simulation deterministic, and how the roadmap systems are intended to
plug in and interact. Sections marked **(planned)** describe intent, not code.

## 1. Layers and the dependency rule

```
 ┌──────────────────────────────────────────────────────────┐
 │ ui/      React components, useSimulation hook, styles    │
 └──────────────┬───────────────────────────┬───────────────┘
                │                           │
 ┌──────────────▼─────────────┐  ┌──────────▼───────────────┐
 │ render/  canvas renderer,  │  │ app/  FixedStepRunner     │
 │          camera, palette   │  │       (real time → ticks) │
 └──────────────┬─────────────┘  └──────────┬───────────────┘
                │      reads only           │ calls step(n)
 ┌──────────────▼───────────────────────────▼───────────────┐
 │ sim/     pure TypeScript simulation (public API: index.ts)│
 └──────────────────────────────────────────────────────────┘
```

- `src/sim` imports nothing from `render`, `app` or `ui`, and never touches
  the DOM, timers, `Math.random`, `Date.now` or any I/O. It can run headless
  in Node (that is how the tests run it), in a Web Worker, or in a batch
  experiment runner.
- `render` reads simulation state through the public API and **never mutates
  it**. Decorative animation (smoke drift, pulsing selection) uses wall-clock
  time and stays inside the renderer.
- `app/runner.ts` is the **only** place where real time meets the
  simulation. It decides *how many* ticks to run per animation frame, never
  *what* happens in them.
- `ui` composes the pieces. It holds the `Simulation` instance, drives the
  frame loop and re-renders React at a throttled rate (about 10 Hz). The
  canvas redraws on every frame.

## 2. The simulation core

### 2.1 State, derived data, and systems

| Concept | Where | Persisted in snapshots? |
|---|---|---|
| **`SimState`**: config, clock, world, citizens, RNG stream states, statistics | `core/types.ts` | yes, it *is* the snapshot |
| **`DerivedIndex`**: data that is a pure function of the state (road routes today, spatial indexes later) | `derived.ts` | no, rebuilt on create/restore |
| **Systems**: stateless update functions, run in a fixed order | `systems/*` | no (behaviour, not data) |

`SimState` is plain, JSON-serialisable data. Any information a system needs
to remember between ticks must live in `SimState`, so that snapshots are
complete and the fingerprint covers it. Caches that can be recomputed belong
in `DerivedIndex`. If a cache cannot be recomputed exactly from the state, it
is state.

### 2.2 The tick

One tick is one simulated minute (`MINUTES_PER_TICK = 1`). `Simulation.step()`
runs:

```
clock.tick += 1
time   = timeAt(clock.tick)
events = []                                 // per-tick event list
if time.minuteOfDay == 0: events.push(clock.dayStarted)
for system in systems (fixed order):
    system.update({ state, derived, rng: stream(system.id), time, events, emit })
lastTickEvents = events
```

Default order in v0.1:

| # | System | Reads | Writes | Emits |
|---|---|---|---|---|
| 1 | `commute` | citizens' schedules, time | `activity`, `progress`, daily `jitter` (RNG) | `citizen.departed` |
| 2 | `movement` | commuting citizens, route lengths | `progress`, `activity` | `citizen.arrived` (with `late`) |
| 3 | `stats` | all citizens and buildings, this tick's events | `stats.*` | — |

The order is **decisions → physics/movement → observation**. Later roadmap
systems slot in between according to the same principle (§5).

### 2.3 Events

Systems communicate through:

1. **Shared state.** For example, `commute` sets `activity = 'toWork'` and
   `movement` advances it.
2. **Events.** A system sees events emitted earlier *in the same tick*. For
   example, `stats` counts `citizen.arrived` events into the daily ledger.

Events are not persisted. Anything that must survive a tick boundary goes into
state. This keeps snapshot/restore exact: there is no in-flight event queue to
lose. `Simulation.lastTickEvents` exposes the most recent tick's events to
observers such as tests or future recorders.

### 2.4 Randomness

- `Rng` is Mulberry32. Its entire state is one `uint32` stored in
  `SimState.rng[...]`, so a snapshot captures every stream exactly.
- Each system gets its own stream, `system:<id>`, seeded by
  `deriveSeed(seed, "system:<id>")`. City generation and population use
  separate derived streams (`world`, `population`). **Adding a new system or a
  new consumer of randomness therefore never perturbs existing streams**, so
  previously recorded experiments stay valid for the systems they used.
- `Math.random` is forbidden in `src/sim`. A test replaces it with a throwing
  stub and runs a full day.

### 2.5 The determinism contract

For a given `SimConfig` (including `seed`) and system list:

1. The state after *N* ticks is identical however those ticks are batched
   (`step(900)` ≡ 900 × `step(1)` ≡ any mixture of the two).
2. `fromSnapshot(snapshot())` continues identically to the uninterrupted run,
   including after a JSON round trip.
3. Results do not depend on wall-clock time, frame rate, playback speed or
   rendering.

These are enforced by `tests/determinism.test.ts`. Practices that keep them
true:

- Iterate arrays in index order, never over `Set`/`Map` insertion order that
  could depend on timing.
- Build state objects in one code path, so JSON key order (which the
  fingerprint uses) is stable.
- Use a fixed neighbour order (N, E, S, W) in graph searches, and explicit
  tie-breakers in sorts.
- Use only IEEE-754 arithmetic. Transcendental functions are avoided in state
  updates; `Math.cos` is used only in world generation, consistently across
  JS engines in practice. Revisit this if cross-engine bit-exactness becomes
  a requirement.

### 2.6 Invariants

`validateState(state, derived?)` returns human-readable violations. It is used
by the test-suite (every 37 ticks across multi-day runs, for several seeds)
and by the dashboard's *Instrument integrity* panel. It checks, among other
things:

- Buildings: no overlaps, on lot tiles, `buildingAt` consistent, road access
  adjacent, capacities consistent with kind.
- Citizens: valid home/work, occupancy ≤ housing, staff ≤ jobs, unemployed
  stay home, commute progress within the route, stored route length equals
  the recomputed route, work window shorter than a day.
- Statistics: every aggregate equals an independent recount; activity counts
  sum to population; ledger monotonicity.

Every new system should add its own invariants here.

## 3. World and population (v0.1)

- **Generation** (`world/cityGen.ts`): shoreline from smoothed 1-D noise with a
  tapering southern tip → avenue/street grid (avenues every 7 tiles, streets
  every 3) → central park → pruning of road fragments not connected to the
  main network → block zoning from distance to water and position
  (waterfront industry, Fifth Avenue spine, midtown, downtown) → power
  stations chosen per north–south band among waterfront blocks → lot
  subdivision with guaranteed road access.
- **Routing** (`world/routing.ts`): one BFS tree per destination tile, cached,
  plus a route cache keyed by origin and destination. Routes are derived data.
- **Population** (`world/population.ts`): homes drawn from shuffled housing
  slots. Jobs are assigned once from a shortlist of the nearest vacancies.
  Shifts depend on workplace type. Initial activity is consistent with the
  schedule at tick 0.

## 4. Rendering and UI

- `CityRenderer` draws the static world into a cached bitmap for zoomed-out
  views, and draws vectors for the visible region when zoomed in (the same
  `drawWorldRegion` code path). Dynamic layers (night shading, lit windows,
  smoke, commuters, highlights) are redrawn every frame from state.
- `citizenPosition(state, derived, citizen, alpha)` interpolates movement
  between ticks for smooth motion. `alpha` is a render-only parameter.
- `useSimulation` owns the `Simulation`, a `FixedStepRunner` and the
  `requestAnimationFrame` loop. Frame listeners (the map) run every frame;
  React state (`revision`) updates at most every 100 ms.

## 5. Intended interactions of roadmap systems (planned)

The aim is a city where effects propagate across systems through **shared
state and events**, never through direct calls between systems. Planned tick
order:

```
 environment(weather, wind) → steam production → steam network (pressure)
   → firms (production, hiring/firing, wages, prices) → households (budgets, demand)
   → commute/route choice → transport (movement, congestion)
   → pollution dispersion → health & land value → development & migration (daily)
   → failure detection & propagation → stats/recorders
```

Main causal chains the engine must support:

| Change | First-order effect | Propagates to |
|---|---|---|
| Station boiler failure | Pressure drop on its mains | Factories below minimum pressure halt → lost wages → lower demand at shops → shop layoffs → unemployment ↑ |
| Coal price shock | Steam cost ↑ | Factory margins ↓ → wages/jobs ↓; heating cost ↑ → household budgets ↓ |
| New elevated railway | Travel time ↓ along a corridor | Wider job search radius → lower unemployment, land value ↑ near stations → development and migration |
| Factory cluster growth | Smoke ↑ downwind | Health ↓, land value ↓ in affected districts → out-migration → labour supply ↓ |
| Population inflow (harbour) | Housing pressure ↑ | Rents ↑, overcrowding ↑, labour supply ↑ → wages ↓ |

### 5.1 Planned system boundaries

| System | Owns (in `SimState`) | Reads | Emits |
|---|---|---|---|
| **Steam production** | boiler state, fuel stock, output | coal supply, demand from network | `steam.boilerFailed` |
| **Steam network** | pipe graph, pressures, flows | production, consumers' draw | `steam.pressureLow` (per consumer) |
| **Firms** | firm balance sheets, vacancies, wages, prices | steam availability, labour, demand | `firm.hired`, `firm.laidOff`, `firm.closed` |
| **Households** | income, savings, budgets | wages, prices, rents | demand signals |
| **Labour market** | job matching queue | vacancies, unemployed, travel times | `citizen.hired` / `citizen.dismissed` |
| **Transport** | network graph (multi-modal), congestion | trips from commute | travel-time updates |
| **Pollution** | emission/concentration grids | factory and boiler activity, wind | — |
| **Development & migration** | land value, construction projects, migration flows | demand, pollution, transport access | `world.changed` (invalidates derived indexes) |
| **Failures** | failure states, repair crews | infrastructure stress | failure events that other systems react to |
| **Recorders** | metric time series | everything (read-only) | — |

`world.changed` will be the trigger for rebuilding derived indexes (routes,
spatial grids). v0.1's world is static, so routes are cached forever.

### 5.2 Scaling to 50,000 citizens (planned)

- **Struct-of-arrays storage** behind a `CitizenStore` interface, using typed
  arrays for activity, positions and schedules. Snapshots serialise the
  buffers.
- **Event-driven scheduling.** A deterministic priority queue keyed by
  `(tick, sequence)` wakes citizens at their departure and arrival minutes,
  instead of checking every citizen every tick. This keeps the
  batching-invariance guarantee.
- **Incremental aggregates** maintained from events, with a full recount
  (today's approach) kept as a periodic invariant check.
- **Spatial indexing** (uniform grid) as derived data for neighbour queries
  and viewport culling.
- **Web Worker** execution. The main thread receives a compact frame buffer
  (positions and counts) for rendering.
- **Benchmarks** tracking ms/tick against population size in CI.

### 5.3 Reproducible experiments (planned)

A *scenario* = `SimConfig` + a list of timed interventions (for example
"tick 2880: station 3 fails"). Because runs are deterministic and
snapshot-able, a batch runner can execute scenario × seed grids headlessly in
Node, record metric series, and compare runs from a shared snapshot. The first
diverging tick can be located by comparing fingerprints.

## 6. Adding a system (checklist)

1. Put its persistent data in `SimState` (extend `types.ts`) and initialise it
   in `createInitialState`.
2. Implement `System { id, update(ctx) }` in `src/sim/systems/`. Use `ctx.rng`
   only, and never keep state on the system object.
3. Insert it in `defaultSystems()` at the right point (§5). Pick a stable `id`:
   it names the RNG stream.
4. Communicate through state and `ctx.emit` events, not by importing other
   systems.
5. Add invariants to `validate.ts` and tests: determinism (batching and
   snapshot) plus behaviour.
6. Expose read-only helpers via `queries.ts` / `index.ts` for the UI.
