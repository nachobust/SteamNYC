# SteamNYC — An Alternative New York, 1890

**SteamNYC** is an open-source urban simulation laboratory set in an
alternative-history New York City, where steam technology dominates
industrial development.

It is **not a game**. There are no goals, scores or win conditions. It is an
instrument for observing a living city and, eventually, experimenting with
its interconnected economic, demographic, transport and industrial systems:
change one thing, and measure what happens everywhere else.

![SteamNYC v0.1: the engraved city plan at 05:50 on a Tuesday, with commuters heading to the morning factory shift, beside the brass clock, controls and statistics panels](docs/screenshot.jpg)

> **Status: v0.1, an architectural foundation.** It deliberately simulates
> very little. What it does simulate is deterministic, reproducible and
> covered by invariant checks. Everything on the roadmap below is
> **not implemented** yet.

---

## What v0.1 does

| Area | Implemented in v0.1 |
|---|---|
| **Engine** | Modular simulation engine with a fixed tick of one simulated minute, an ordered list of systems, a per-tick event list, and seeded RNG streams (one per system) stored in the state. |
| **Determinism** | The same config and seed give the same state, minute for minute, however ticks are batched (playback speed), and after snapshot/restore (including a JSON round trip). |
| **City** | A procedural Manhattan-like island: tapering southern tip, a grid of north–south avenues and close-set east–west streets, a central park, waterfront industry, a commercial spine and downtown, tenement districts, and steam power stations spread along the shore. Buildings have fictional names and grid addresses. |
| **Citizens** | About 2,500 working-age adults (configurable). Each has a home, and a job if a vacancy can be found. Factory, shop/office and round-the-clock boiler-crew shifts. Each citizen walks a road route between home and work at their own pace, and their departure time varies from day to day, so some arrive late. |
| **Clock** | The simulation starts on Monday 3 March 1890 at 04:00. Run, pause, single-minute step, four speeds (¼ h to 12 h of city time per second), reset, and rebuild with a new seed or population. |
| **Map** | Canvas rendering in an engraved-map style: pan, zoom, hover and click to inspect. It shows commuters in motion, a day/night cycle, lit windows where residents are at home, and smoke from staffed factories and from the steam stations. |
| **Dashboard** | Population, housing occupancy, employment and unemployment, citizens at home / in transit / at work, 48-hour history, daily ledger (journeys completed, late arrivals), building register, and live integrity checks (invariants and a state fingerprint). |
| **Tests** | 37 Vitest tests covering determinism, snapshot fidelity, state invariants over multi-day runs, road connectivity, routing, scheduling edge cases and the real-time runner. |

Everything runs locally and offline. There are no external APIs, AI models,
cloud services or network requests (fonts are bundled from npm).

## Quick start

Requirements: **Node.js 20.19+ or 22.12+** (developed on Node 24) and npm.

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

The production build is a static site with relative paths, so `dist/` can be
served from any folder or static host.

### Using the laboratory

- **Run / Pause** (or the space bar) and **+1 min** single-step.
- **Speed**: simulated hours per real second. Speed changes only how many
  ticks run per frame, never the results.
- **Reset** restarts the current city from minute zero.
- **Experiment**: choose a **seed** and **population**, then **Build city**.
  The same seed and population always give the same city and history.
- **Map**: drag to pan, scroll or use the brass buttons to zoom, click a
  building for its *Surveyor's Card*.
- **Instrument integrity** re-checks every state invariant every 1.5 s, and
  shows a fingerprint ("state seal") you can use to compare runs.

In development builds, the live engine is available in the browser console as
`window.steamnyc` (`steamnyc.sim.state`, `steamnyc.step(1440)`).

## The v0.1 model, honestly stated

Scale and assumptions are kept explicit so that results are not overread:

- **1 tick = 1 simulated minute.** **1 tile ≈ 100 m.** The default island is
  64 × 220 tiles.
- **Citizens** are all working-age adults seeking work. There are no
  households, children, ages, health, wealth or preferences.
- **Housing and jobs** are fixed at generation from building size and storeys.
  Job matching happens **once**, at start-up: in random order, each citizen
  takes a vacancy from a shortlist of the nearest. No one is ever hired or
  dismissed after that, so the employment figures stay constant during a run.
- **Movement** is walking only, at 0.8–1.25 tiles/min, along a shortest road
  path (unweighted breadth-first search). There is no congestion and no
  transit. Because late job seekers can only find distant vacancies, a tail of
  workers walks for two hours or more. That is a real artefact of having no
  transport, and is left visible on purpose.
- **Schedules**: factories 06:00–16:00 Monday to Saturday; commerce 08:00 or
  09:00 for nine hours, Monday to Saturday; steam stations run three 8-hour
  shifts every day. The unemployed stay at home.
- **Steam stations** are buildings that employ people. **They generate and
  distribute nothing yet.** The smoke on the map is decoration.
- **Day/night, lit windows and smoke** are rendering effects that read the
  state. They have no effect on the simulation.

## Known limitations

- The world is static after generation. There is no construction, demolition
  or migration.
- Employment is static after start-up (see above). Unemployment is a direct
  result of the population setting compared with job capacity.
- Aggregates are recomputed from scratch every tick (O(citizens + buildings)).
  That is deliberate for correctness at this scale, but it will not scale to
  50,000 agents.
- Performance: about 0.5 ms per tick for 2,500 citizens in a desktop browser.
  The top speed (720 ticks/s) uses roughly a third of one CPU core.
  Simulation runs on the main thread.
- The renderer redraws commuters every frame on the main thread. Very large
  populations will need batching or WebGL.
- No save or load UI yet. Snapshots exist in the engine API (`snapshot()` /
  `Simulation.fromSnapshot()`) but are not exposed in the interface.
- Desktop-first layout. Narrow screens stack the panels, but touch
  interaction is only lightly considered.
- The state fingerprint is a 64-bit pair of FNV-1a hashes over canonical JSON.
  It is fine for detecting divergence, but it is not a cryptographic hash.

## Roadmap

These systems are **documented, not implemented**. The long-term technical
challenge is an interconnected engine built from scratch, in which a change
in one system has measurable consequences in the others.
[ARCHITECTURE.md](ARCHITECTURE.md) describes how each one plugs into the
current boundaries.

1. **Multi-agent engine for 50,000 autonomous citizens.** Struct-of-arrays
   citizen storage (typed arrays), an event-driven scheduler instead of
   checking every citizen every tick, and the simulation in a Web Worker,
   with the renderer receiving compact frame buffers.
2. **Steam generation and pressure distribution.** Boilers consume coal and
   water and produce steam. Mains form a network graph with pressure drop
   along their length, and factories need a minimum pressure to operate.
3. **Economic simulation.** Firms, wages, prices, supply chains (coal → steam
   → goods), household budgets, consumer demand, and a labour market with
   hiring and firing.
4. **Dynamic transport and pathfinding.** Weighted A* over a multi-modal
   graph (walking, horse-cars, elevated steam railways, ferries), plus
   congestion feedback and route choice.
5. **Procedural urban development and migration.** Land value, zoning
   pressure, construction and demolition, immigration through the harbour,
   and moves between districts.
6. **Pollution and environment.** Smoke and soot dispersion on a grid
   (prevailing wind), river contamination, effects on health and land value.
7. **Cascading infrastructure failures.** Boiler explosions, main ruptures and
   pressure collapse propagating through dependent factories, employment,
   income and demand.
8. **Spatial indexing and performance.** Uniform grid or quadtree indexes as
   derived data, incremental aggregates, profiling harness and benchmarks.
9. **Scenario comparison and reproducible experiments.** Named scenarios
   (config + interventions at given ticks), batch runs across seeds, metrics
   export (CSV/JSON), and side-by-side divergence analysis built on the
   existing determinism and snapshot guarantees.

## Project layout

```
src/
  sim/          pure simulation: no DOM, no React, no wall-clock time
    core/       RNG, clock, types, system contract, fingerprinting
    world/      city generation, naming, routing, initial population
    systems/    commute, movement, stats (+ pure schedule rules)
    simulation.ts   engine: state + derived indexes + ordered systems
    validate.ts     state invariants
    queries.ts      read-only helpers for UI/rendering
  render/       canvas renderer and camera (reads sim state)
  app/          real-time → tick conversion (FixedStepRunner)
  ui/           React components, hook, styles
tests/          Vitest suites
```

## Contributing

Issues and pull requests are welcome. Please keep the boundary rules in
[ARCHITECTURE.md](ARCHITECTURE.md): simulation code must stay deterministic
(no `Math.random`, `Date.now` or DOM access in `src/sim`), every new system
needs tests, and `npm test` and `npm run typecheck` must pass.

## License

[MIT](LICENSE)
