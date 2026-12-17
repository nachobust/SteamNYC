# SteamNYC Roadmap

This roadmap turns the long-term vision (see [README.md](README.md)) into ten
development sessions. Each session has a goal, its dependencies, the technical
problems it must solve, deliverables, and **measurable acceptance criteria**.

Everything below Session 0 is **planned, not implemented**. Numbers in
acceptance criteria are targets for future work. Where they are budgets
derived from the final targets, the derivation is shown. Where they are
judgement calls, they are marked *(proposed)* and are expected to be revised
once the measurements of the preceding session exist.

Measured figures for the current code are in [BENCHMARKS.md](BENCHMARKS.md).
The proposed interfaces that Sessions 1, 8 and 9 start from are in
[`src/sim/contracts/proposed.ts`](src/sim/contracts/proposed.ts) and
[ARCHITECTURE.md §7](ARCHITECTURE.md#7-proposed-interfaces-not-implemented).

---

## Final acceptance targets and what they imply

| # | Final target | Current state (v0.2, measured) | Implication |
|---|---|---|---|
| F1 | 100,000 citizens, 20,000 buildings, 5,000 businesses | 50,000 citizens is the largest size that initialises; 100,000 exceeded 10 GiB RSS during initialisation and was stopped. No businesses exist. | Routing memory and population initialisation must be redesigned (Session 1). |
| F2 | One simulated year in ≤ 10 min, headless, 4 CPUs / 16 GB | 2,500 citizens: 64 s per year (measured). 50,000 citizens: 2.20 ms/tick, about 19 min per year (projected); 20,000 citizens: 7.0 min per year (measured). | Average budget: 600 s ÷ 525,600 one-minute ticks = **1.14 ms per tick for every system together**. At 100k agents that is about 11 ns per agent per tick, so per-tick scans of every agent cannot fit: agents must be event-driven. |
| F3 | Memory < 8 GB | 3.8 GiB peak RSS at 50,000 citizens, almost all routing caches | Routing must become bounded memory (Session 1, Session 5). |
| F4 | Identical checksums across repeated runs and save/load | Holds today for one engine (Node/V8): `npm run verify`, tests | Must survive the Rust/WASM migration: canonical binary hashing (Session 1). |
| F5 | Financial transactions reconcile exactly | No economy | Integer money, double-entry ledger (Session 4). |
| F6 | Steam mass and energy conservation error < 0.1 % in defined validation scenarios | No steam model | Conservative discretisation, validation suite (Session 3). |
| F7 | 20 reproducible counterfactual scenarios with automated invariant checks | Snapshots and determinism exist; no scenarios, commands or branching | Sessions 8 and 9. |
| F8 | 1,000 automated simulation and API validation cases | 64 Vitest tests | Grows in every session (see the ramp below). |
| F9 | Inspect individual citizens, businesses and infrastructure nodes in a localhost browser UI | Buildings only, from live state on the main thread | Worker/WASM backend with an inspection API (Sessions 1, 10). |

### Proposed per-tick time budget at full scale (F2)

The 1.14 ms/tick average is shared by all systems. A starting allocation
*(proposed)*, to be measured against and revised:

| Share | Budget (ms/tick, average) | System |
|---|---|---|
| Agents (decisions, households, migration) | 0.30 | Sessions 1–2 |
| Steam network solver (including sub-steps) | 0.20 | Session 3 |
| Economy (markets, ledger) | 0.15 | Session 4 |
| Transport (movement, congestion, routing) | 0.20 | Session 5 |
| Environment and urban evolution (coarse rate) | 0.07 | Session 6 |
| Failure propagation | 0.02 | Session 7 |
| Event log, recorders, checksums | 0.10 | Sessions 1, 8 |
| Slack for variance and GC | 0.10 | — |
| **Total** | **1.14** | |

### Validation-case ramp (F8)

| After session | 0 (v0.2) | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Automated cases (at least) | 64 | 150 | 250 | 350 | 470 | 560 | 650 | 740 | 840 | 920 | 1,000 |

A "case" is one independently reported test or validation scenario.
Parametrised cases count once per parameter set.

---

## Session 0: foundation revision (this revision, **done**)

Implemented and tested (details in [ARCHITECTURE.md](ARCHITECTURE.md)):

- Extensible event typing (`SimEventMap`, declaration merging).
- Engine tick observers and an injectable per-system profiler that never
  affect results (tested).
- Snapshot provenance metadata (engine version, system ids, tick) and a state
  checksum verified on restore. v0.1 snapshots still load.
- Headless harness and CLI: `run`, `verify` and `bench` (`npm run headless`),
  with JSON output.
- Framework-agnostic `SimulationController`. The React hook is now a thin
  adapter.
- Static architecture tests that enforce the layer rules.
- Pinned regression hashes, unchanged since v0.1: the refactor did not alter
  simulation behaviour.
- Proposed (type-only) interfaces for scheduling, events, state modules,
  snapshots and the backend boundary.
- Baseline benchmarks, the Rust/WASM migration plan, and this roadmap.

---

## Session 1: High-performance deterministic core and multi-scale event scheduler

**Goal.** Replace the per-tick, every-agent loop with a data-oriented,
event-driven core that can hold 100,000 agents within budget, runs systems at
different rates deterministically, and has a canonical checksum independent
of JSON.

**Depends on.** Session 0. Before work starts, decide whether the core is
written in Rust from this session on (see
[docs/RUST_WASM_MIGRATION.md](docs/RUST_WASM_MIGRATION.md), decision D1).

**Scope.**
- Struct-of-arrays citizen storage (typed arrays). Snapshots serialise the
  buffers.
- Deterministic scheduler implementing `SchedulingMode` (`periodic`,
  `substepped`, `eventDriven`). Total order from declared `runsAfter`
  constraints, with ties broken by id.
- `WakeupQueue`: a priority queue keyed by `(tick, sequence)`, stored in state
  and snapshots.
- Bounded-memory routing that replaces the per-destination BFS-tree cache,
  for example a hierarchical or landmark-based scheme, or on-demand search
  with an LRU cache of bounded size. This is the measured cause of the
  100k failure.
- Population initialisation below O(citizens × workplaces) (spatial index for
  vacancy search).
- Canonical binary state encoding and checksum (`StateCodec`), independent of
  key order. Per-slice hashes. The world is hashed once and cached, since it
  is static.
- Incremental aggregates maintained from events. The full recount is kept as
  a periodic invariant check.
- Declared system `reads`/`writes`, checked in debug builds.

**Technical challenges.** Keeping batching-invariance with event-driven
wake-ups (a wake-up scheduled during tick *t* for tick *t* must have defined
semantics). Fixed sub-step semantics inside a base tick. A deterministic
priority queue (stable tie-breaking). Bounded memory without making routes
depend on cache state: results must not change with cache size. Avoiding
transcendental functions and FMA-sensitive expressions in state updates.

**Deliverables.** New core; migrated `commute`, `movement` and `stats`
systems with identical behaviour *or* a documented behaviour change with a new
pinned hash and `ENGINE_VERSION` bump; scheduler and queue test suites;
updated benchmarks.

**Acceptance criteria.**
1. 100,000 citizens and 20,000 buildings initialise in ≤ 60 s *(proposed)*
   with peak RSS ≤ 2 GB *(proposed; leaves 6 GB of the 8 GB cap for later
   systems)*.
2. Existing behaviour (commute, movement, stats) at 100,000 citizens:
   ≤ 0.30 ms/tick average over a simulated week (the agent share of the
   budget above).
3. `verify` passes (straight, repeat, irregular batches, JSON or binary
   save/load) for 100,000 citizens over 7 simulated days.
4. A system with `everyTicks: 60` and one with `substeps: 10` run exactly
   as often as declared over 10,000 ticks, regardless of batching (property
   test).
5. Checksums are independent of object key insertion order (test that
   reorders keys and compares).
6. Routing memory stays below a configured cap (assert ≤ 512 MB
   *(proposed)* at 100k), and routes are identical with cache sizes 0, small
   and large.
7. All Session 0 tests still pass. ≥ 150 automated cases.

---

## Session 2: Autonomous agents, households and population dynamics

**Goal.** Citizens become individuals in households with needs, relationships,
finances, employment changes and migration.

**Depends on.** Session 1 (SoA storage, event-driven wake-ups, scheduler).

**Scope.** Ages and life stages; households (shared home and budget);
relationships (household, kin, workplace) as an indexed graph; needs
(food, rest, warmth, social) as bounded state variables; a daily decision
cycle (work, shop, rest) using utility with deterministic tie-breaks; job
search and quitting; births, deaths, household formation and dissolution;
in-migration (harbour) and out-migration, driven by placeholders for wages
and rents until Session 4 exists. Each placeholder must be labelled as such.

**Technical challenges.** Deterministic decision-making at scale (no
iteration-order dependence). Relationship-graph storage in SoA form. Keeping
behaviour plausible without calibration data: document every assumption.
Demographic stability over decades.

**Acceptance criteria.**
1. 100,000 citizens in about 35,000–45,000 households *(proposed range)*,
   with ≤ 0.30 ms/tick average for all agent systems over a simulated month.
2. Population accounting identity holds every simulated day:
   `P(t+1) = P(t) + births − deaths + in-migrants − out-migrants` (exact).
3. Every citizen belongs to exactly one household; every household has a
   valid home. Invariants are checked on every tick of the test suite.
4. Over 10 simulated years with no external shock, population stays within
   ±20 % of its start *(proposed stability bound)* for 5 seeds.
5. Save/load at random ticks reproduces the uninterrupted run's checksum.
6. Inspector shows a citizen's household, needs, job and recent decisions.
7. ≥ 250 automated cases.

---

## Session 3: Steam thermodynamics and distribution network solver

**Goal.** Power stations generate steam. A pipe network distributes it with
pressure, temperature, mass flow and energy losses. Consumers stop when
supply fails.

**Depends on.** Session 1 (sub-stepped scheduling, state slices).
Independent of Session 2.

**Scope.** Network graph (nodes: boilers, junctions, consumers; edges: mains
with length, diameter, roughness, insulation). Boiler model (fuel → heat →
steam mass at a set pressure, with a capacity limit). A steady or
quasi-steady flow solver (for example nodal pressure formulation solved by
Newton's method with a sparse linear solver), heat loss along mains,
condensation, consumer draw and minimum operating pressure. Failure states
(rupture, boiler trip) as events. Simplified property tables for saturated
steam, with stated validity ranges.

**Technical challenges.** Convergence and robustness of a nonlinear network
solve at every (sub-)step. Deterministic iteration counts and floating-point
order. Conservation by construction (finite-volume balances), not by
correction. Stiffness versus the one-minute base tick. Sparse linear algebra
written from scratch (no external solver libraries offline).

**Acceptance criteria.**
1. Validation suite of ≥ 15 defined scenarios (single pipe, series and
   parallel mains, loop network, boiler trip, rupture, cold start), each with
   an analytical or hand-computed reference.
2. Mass and energy conservation error < 0.1 % per scenario over its run
   (F6), measured as |inflow − outflow − Δstorage| ÷ throughput.
3. Solver converges within a documented iteration cap in 100 % of
   validation steps. Non-convergence is an event, never a silent result.
4. A city network of about 2,000 nodes *(proposed)* solves within 0.20 ms/tick
   average, including sub-steps.
5. Identical results across repeated runs and save/load mid-transient.
6. ≥ 350 automated cases.

---

## Session 4: Agent-based economy and financial transaction engine

**Goal.** Firms, wages, prices, supply chains and household budgets, all
through an exactly reconciling double-entry ledger.

**Depends on.** Sessions 2 (households) and 3 (steam as an input). Session 1
for the event log.

**Scope.** Integer money (cents, or farthings in-world), never floating
point. A double-entry ledger with chart of accounts per agent. Transactions
as atomic, balanced journal entries. Firms with production functions using
labour, steam and inputs. Decentralised markets (posted prices with
adjustment, or double auctions per good per district). Labour market
(vacancies, applications, wages). Rents. Credit and bankruptcy procedures.
Supply chain coal → steam → goods.

**Technical challenges.** Exact reconciliation at 100k agents and thousands
of firms. Deterministic market clearing (order-independent matching).
Avoiding runaway dynamics: price stability without hard-coding outcomes.
Bankruptcy cascades must conserve money.

**Acceptance criteria.**
1. Total money supply changes only through explicitly modelled
   issuance and destruction events. Checked every tick in tests, exactly
   (integer equality).
2. Every journal entry balances (Σ debits = Σ credits). Every account
   balance equals the sum of its postings. Checked in full every simulated
   day.
3. 5,000 businesses and 100,000 citizens: economy systems ≤ 0.15 ms/tick
   average over a simulated month.
4. A bankruptcy test: a firm's liquidation distributes assets with zero
   residual and the ledger still balances.
5. Over 5 simulated years with no shocks, price indices stay within a
   documented band for 5 seeds *(band proposed after first measurements)*.
6. Inspector shows any business's balance sheet and last 50 transactions.
7. ≥ 470 automated cases.

---

## Session 5: Dynamic transportation and congestion

**Goal.** Multimodal travel (walking, horse-cars, elevated steam railway,
ferries) with capacity, congestion and adaptive route choice.

**Depends on.** Session 1 (bounded routing), Session 2 (trip demand),
Session 3 (railway steam supply, optional).

**Scope.** Multimodal graph with transfer links. Weighted shortest paths
(A* or contraction hierarchies) with time-dependent costs. Link capacities
and a congestion function. Vehicle-level or flow-level railway with
timetables and capacity. Route choice with day-to-day learning. Fares as
ledger transactions (Session 4).

**Technical challenges.** Routing cost at 100k trips per peak. Re-routing
under congestion without oscillation. Determinism of tie-breaking in path
search. Memory bounds.

**Acceptance criteria.**
1. Peak-hour assignment for 100,000 citizens within the transport budget
   (0.20 ms/tick average over a simulated week).
2. Conservation: vehicles and passengers are neither created nor lost on
   the network (exact count invariant each tick).
3. Railway capacity is never exceeded (invariant).
4. Day-to-day route choice converges: the share of travellers changing
   route falls below 5 % *(proposed)* within 10 simulated days on a
   reference scenario.
5. Opening a new elevated line in a scenario reduces mean commute time on
   its corridor, compared with a control run, for 5 seeds.
6. ≥ 560 automated cases.

---

## Session 6: Environmental modelling and procedural urban evolution

**Goal.** Pollution and heat on a grid driven by wind. Land values,
construction, demolition and demographic change in districts.

**Depends on.** Sessions 3 (emissions, waste heat), 4 (land and rent
markets), 2 (migration), 5 (accessibility).

**Scope.** Advection–diffusion of smoke and soot on a 2-D grid with
prevailing and variable wind, and deposition. Heat distribution. Health
effects on agents. Land valuation from accessibility, pollution and amenity.
Construction and demolition projects with build times, costs and ledger
entries. Building types evolve. World changes emit `world.changed`, which
invalidates derived indexes.

**Technical challenges.** Stable and conservative transport schemes
(CFL condition versus the tick). World mutation while keeping derived
indexes, routes and snapshots consistent. Procedural development that stays
plausible.

**Acceptance criteria.**
1. Pollutant mass balance (emitted − deposited − outflow = Δmass) holds to
   < 0.1 % on validation scenarios.
2. Numerical scheme passes a pure-advection and a pure-diffusion test
   against analytical solutions within a documented error.
3. After any construction or demolition, every derived index equals a
   from-scratch rebuild (invariant).
4. Over 20 simulated years, building and population counts stay within the
   memory and time budgets (8 GB, 1.14 ms/tick average).
5. ≥ 650 automated cases.

---

## Session 7: Cross-system dependencies and cascading failures

**Goal.** Failures propagate across infrastructure, economy and society
through explicit, traceable causal links.

**Depends on.** Sessions 3–6.

**Scope.** Failure models (boiler explosion, main rupture, rail breakdown,
bank failure, epidemic onset). A dependency graph between systems and
entities. Repair crews and recovery. A causal event chain (`causedBy`) for
every failure-derived event. Systemic-risk metrics (size distribution of
cascades, time to recovery).

**Technical challenges.** Avoiding hidden coupling: all propagation must go
through state and events. Feedback loops that blow up. Attributing causality
across rates (a sub-stepped steam event causing a daily economic effect).

**Acceptance criteria.**
1. Every failure-derived event has a causal chain that resolves to a root
   cause (100 % in tests).
2. Five reference cascade scenarios (for example "station 3 trips at 07:00
   Monday") produce identical cascades across 10 repeated runs and save/load
   mid-cascade.
3. A cascade's financial losses reconcile in the ledger exactly.
4. Failure propagation ≤ 0.02 ms/tick average outside active cascades.
5. ≥ 740 automated cases.

---

## Session 8: Branching timelines, event sourcing and counterfactual experiments

**Goal.** Run "what if" experiments: branch from any point, apply
interventions, compare outcomes, replay exactly.

**Depends on.** Session 1 (checksums, codec), Session 7 (causal events).
Uses `Command`, `EventLog`, `SnapshotV2` and `TimelineStore` from the proposed
interfaces.

**Scope.** Commands as the only external input, recorded. Periodic
snapshots plus a command log give exact replay. Branch creation, a
first-divergence locator (checksum bisection), metrics comparison, and
export (CSV/JSON). Batch execution of scenario × seed grids across 4 CPU
processes. Each run stays single-threaded and deterministic; parallelism
is across runs.

**Technical challenges.** Storage size of event logs and snapshots over a
simulated year. Replay speed. Comparing runs whose entity sets diverge.

**Acceptance criteria.**
1. Replay from tick 0 with the command log reproduces the checksum of the
   original run at every stored snapshot (F4).
2. 20 counterfactual scenarios (F7) run headlessly with automated invariant
   checks and produce a report each. Each scenario is reproducible from its
   file alone.
3. The first divergent tick between two branches is located in
   O(log n) snapshot comparisons.
4. Storage for one simulated year at full scale ≤ 4 GB on disk
   *(proposed)*.
5. ≥ 840 automated cases.

---

## Session 9: Scenario editor, scripting and modding API

**Goal.** Users define scenarios, interventions and new behaviour without
editing the engine.

**Depends on.** Session 8 (commands, scenarios), the module system
(`SimModule`, Session 1).

**Scope.** A versioned, validated scenario file format (config, initial
modifications, timed commands, success metrics). A browser scenario editor.
A sandboxed scripting interface that can read state and issue commands but
never mutate state directly, so determinism holds. A modding API for new
modules (slices, systems, events) with compatibility checks. Documentation
and examples.

**Technical challenges.** Sandboxing and determinism of user scripts (no
ambient time or randomness; only seeded RNG streams). API stability and
versioning. Validation messages useful to non-programmers.

**Acceptance criteria.**
1. Every scenario file is validated against a schema with actionable
   errors (≥ 30 negative test cases).
2. A script cannot change state except through commands (test attempts to
   bypass this all fail).
3. An example mod adds a module (state slice, system, events) with no edits
   to engine code, and passes determinism checks.
4. Scenarios saved in the editor round-trip unchanged (byte-identical
   canonical form).
5. ≥ 920 automated cases.

---

## Session 10: Performance optimisation, scientific validation and interactive visualisation

**Goal.** Meet every final target and provide the localhost inspection UI.

**Depends on.** All previous sessions.

**Scope.** Profiling-led optimisation against the per-system budgets. A
scientific validation report per model, covering assumptions, validation
scenarios, error metrics and known limitations. Browser UI on a Worker/WASM
backend with frame buffers. Level-of-detail rendering for 100k agents
without a GPU (Canvas 2D or WebGL with software fallback). Inspector for
citizens, businesses and infrastructure nodes. Timeline and branch
comparison views.

**Acceptance criteria.** The final targets F1–F9, each verified by an
automated or scripted check in CI or in a documented benchmark command:
1. F1 + F2 + F3: `npm run bench` (or its successor) at full scale reports
   ≤ 10 min per simulated year (measured, not projected) and peak RSS
   < 8 GB on a 4-CPU, 16 GB machine.
2. F4: `verify` passes at full scale across repeated runs and save/load.
3. F5, F6: the reconciliation and conservation suites pass.
4. F7: the 20 counterfactual scenarios pass their invariant checks.
5. F8: ≥ 1,000 automated cases pass.
6. F9: browser inspection of any citizen, business or infrastructure node
   within 200 ms of a click *(proposed)* while running at full scale, with
   the UI thread kept responsive (no frame longer than 50 ms caused by the
   simulation).

---

## Dependency graph

```
S0 ──► S1 ──┬──► S2 ──┬──────────────► S4 ──┬──► S6 ──► S7 ──► S8 ──► S9 ──► S10
            │         │                ▲    │    ▲              ▲
            ├──► S3 ──┼────────────────┘    │    │              │
            │         └──► S5 ◄─────────────┘    │              │
            │               └────────────────────┘              │
            └───────────────────────────────────────────────────┘ (codec, checksums)
```

S2 and S3 can run in parallel after S1. S5 needs S2's trip demand. S4 needs
S2 and S3. S6 needs S3, S4 and S5. S7 onward is sequential.

## Risks that cut across sessions

| Risk | Mitigation |
|---|---|
| Cross-engine floating-point differences break checksum equality after the Rust migration | Canonical encoding; no transcendental functions in state updates; fixed-point where exactness matters; differential testing TS ↔ Rust (see the migration document). |
| Behaviour without calibration data becomes arbitrary | Every model documents its assumptions and parameter sources. "Not calibrated" is stated wherever true. |
| Performance budgets are missed late | Every session reports ms/tick and memory against its budget with `npm run bench`; regressions are visible session to session. |
| The offline environment lacks tools (Rust toolchain, crates, wasm target) | Provision and vendor before Session 1, or keep the core dependency-free (see decision D2 in the migration document). |
