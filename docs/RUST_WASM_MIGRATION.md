# Proposed migration path: Rust simulation core with WebAssembly in the browser

**Status: proposal. Nothing in this document is implemented.** The migration
has not started. The TypeScript engine in `src/sim` is the only engine.

This document describes how the simulation core could move from TypeScript to
Rust, running natively for headless batch work and compiled to WebAssembly in
the browser, without losing the determinism guarantees the project depends
on. It lists the decisions to make, the phases, their exit criteria, and the
risks.

## 1. Why consider it

Measured on the current engine ([BENCHMARKS.md](../BENCHMARKS.md)), at 50,000
citizens the engine takes 2.20 ms per tick and 3.6 GiB of routing caches,
against a full-scale budget of 1.14 ms per tick for every system together
and < 8 GB of memory. Most of that gap is algorithmic: per-tick scans of
every agent, full recounts, and an unbounded routing cache. **A port alone
will not close it.** Session 1 of the [roadmap](../ROADMAP.md) addresses the
algorithms in any language.

What Rust adds on top:

- control over memory layout (struct-of-arrays without boxing, no GC pauses);
- predictable performance without JIT warm-up or de-optimisation;
- one core that runs natively (fast headless batch runs, multi-process
  experiment grids) and in the browser (WebAssembly in a Web Worker);
- integer types and explicit floating-point operations, which make
  cross-platform reproducibility easier to reason about.

What it costs:

- a second toolchain and build pipeline, which must work offline;
- a period with two engines, which must be kept equivalent;
- a serialisation boundary between the core and the UI.

## 2. What already prepares for it (v0.2, implemented)

| Prerequisite | Where |
|---|---|
| Simulation is pure: no DOM, wall clock, ambient randomness or I/O. Enforced by static tests. | `src/sim`, `tests/architecture.test.ts` |
| All randomness is seeded Mulberry32 streams with 32-bit integer state, and seeds are derived with FNV-1a + murmur3 fmix32. All are integer-only and straightforward to port exactly. | `src/sim/core/rng.ts` |
| All persistent data is in one serialisable state object. Derived data is rebuilt, never persisted. | `SimState`, `DerivedIndex` |
| The UI talks to a controller, not to React-owned engine internals. | `src/app/controller.ts` |
| Headless runner, determinism verifier and benchmark harness. They become the differential-testing tools. | `src/headless/` |
| Snapshot metadata (engine version, system ids, checksum). | `SnapshotMeta` |
| Pinned regression hashes. | `tests/engine.test.ts` |
| Proposed backend boundary (`SimulationBackend`, `FrameBuffer`) and binary-friendly snapshot (`SnapshotV2`, `StateCodec`). | `src/sim/contracts/proposed.ts` |

## 3. Known obstacles in the current code

These are found by reading the current code. They are not measured
divergences.

1. **Fingerprint depends on JSON.** `fingerprint()` hashes
   `JSON.stringify(state)`, which depends on object key insertion order and on
   JavaScript's number-to-string formatting. A Rust core cannot reproduce it
   cheaply. A canonical binary encoding must replace it *before* porting
   (`StateCodec`, Session 1).
2. **Transcendental functions.** World generation uses `Math.cos` (cosine
   interpolation in `smoothNoise`). Neither ECMAScript nor Rust's `f64::cos`
   guarantees correctly rounded results, so the same seed could generate a
   different shoreline. Fix: replace with an integer or polynomial
   interpolation in TypeScript first (this changes hashes: bump
   `ENGINE_VERSION`), then port.
3. **`x ** 2` on a random float** in `world/population.ts`. ECMAScript does
   not require `Math.pow` to be exact. Replace with `x * x`, which is
   correctly rounded in both languages.
4. **Floating-point accumulation** (`progress += speed` in `movement`).
   Addition is correctly rounded under IEEE 754 in both languages, so
   identical operation order gives identical results. Rust must not reorder
   or fuse it (no `mul_add`, no fast-math). Consider fixed-point positions
   (for example 1/1024 tile) for agent state, where exactness matters more
   than range.
5. **Strings in state** (building names and addresses). Fine for JSON, awkward
   for SoA. Move to a string table (`nameId`) or generate on demand from
   seeds.
6. **The renderer reads live state objects.** A WASM core needs the renderer
   to read a `FrameBuffer` (typed arrays) instead. This can be done in
   TypeScript before the port.

## 4. Decisions to make before Session 1

| Id | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | When does Rust become the core? | (a) Start Session 1 in Rust. (b) Do Session 1 in TypeScript, port afterwards. | (a), if the offline workspace can be provisioned with the toolchain (D2). Session 1 rewrites the core's data layout anyway, so porting later would mean redoing it. |
| D2 | Dependencies in an offline environment | (a) Pre-vendor crates (`cargo vendor`) and install the `wasm32-unknown-unknown` target and any tooling in advance. (b) Keep the core dependency-free: `#![no_std]`-friendly code with manual `extern "C"` exports, no `wasm-bindgen`. | (b) for the core crate, with (a) only for dev tooling. A dependency-free core removes the offline risk and keeps the WASM boundary small and explicit. |
| D3 | Browser boundary | (a) Copy frame buffers out of WASM memory each frame. (b) Share memory through `SharedArrayBuffer`. | Start with (a). (b) needs cross-origin isolation headers (COOP/COEP), which a localhost dev server can send, but it adds complexity. |
| D4 | Numeric representation | f64 everywhere, or fixed-point for agent positions and integers for money | Integers for money (required by Session 4 regardless). Fixed-point for positions. f64 for physical solvers, with a reproducibility contract (§6). |
| D5 | Fate of the TypeScript engine | (a) Keep as reference oracle. (b) Delete after parity. | Keep it as an oracle until Session 2 ends, then freeze it as a test fixture only. |

## 5. Phases

Each phase ends with its exit criteria met and all existing tests passing.

### M1: Canonical encoding and portable hashing (TypeScript)
- Specify a binary state encoding: little-endian, fixed field order per slice,
  explicit lengths, and floats as raw IEEE-754 bits.
- Implement it in TypeScript as `StateCodec`. Replace the JSON fingerprint
  with a hash over the encoding. Keep the JSON fingerprint temporarily for
  comparison.
- Fix obstacles 2 and 3 (bump `ENGINE_VERSION`, re-pin hashes).
- **Exit:** golden files of encoded states for 3 seeds at several ticks are
  committed. Hashes don't depend on key order (test).

### M2: Rust crate skeleton and primitive parity
- `core/` Cargo workspace with crate `steamnyc-core`, no dependencies (D2).
- Port `Rng`, `hashString`, `deriveSeed`, clock arithmetic and the codec.
- **Exit:** for 10,000 seeds or labels, Rust and TypeScript produce identical
  RNG sequences, derived seeds and hashes (golden vectors generated by
  TypeScript and checked in Rust tests).

### M3: Core port with differential testing
- Port world generation, population, routing (or its Session 1 replacement)
  and the systems, in SoA layout.
- Build a native CLI with the same commands as `src/headless/cli.ts`
  (`run`, `verify`, `bench`) and the same JSON report shape.
- Differential harness: run both engines on the same config and compare
  per-tick checksums. On divergence, report the first tick and the first
  differing slice and field.
- **Exit:** identical checksums at every tick for 7 simulated days, 5 seeds,
  3 population sizes. Native `verify` passes.

### M4: WebAssembly in a Web Worker
- Build `wasm32-unknown-unknown`. A thin TypeScript `SimulationBackend`
  implementation loads the module in a Worker and exchanges commands,
  snapshots and `FrameBuffer`s by message passing.
- `SimulationController` drives the backend asynchronously. The renderer
  consumes `FrameBuffer` only.
- **Exit:** browser and native runs produce identical checksums for the same
  config and tick count. The UI thread is no longer blocked by simulation
  steps (no long task > 50 ms attributable to stepping at top speed).

### M5: Switch over
- Rust becomes the authoritative engine. The TypeScript engine is retained as
  an oracle (D5). Documentation, CI and benchmarks are updated.
- **Exit:** all acceptance tests run against the Rust core, natively in CI
  and as WASM in a headless Chrome smoke test.

## 6. Reproducibility contract (to be adopted in M1)

"Identical checksums under equivalent execution conditions" will mean:

- the same engine version, config, seed, system list and command log;
- the same build of the core (native and WASM builds of the same source are
  expected to match, and are tested to match, because the core avoids
  platform-dependent operations);
- no reliance on: transcendental functions in state updates, FMA, fast-math
  flags, hash-map iteration order, thread scheduling, or wall-clock time.

Parallelism, if introduced, must be deterministic by construction: data
partitioned by entity with results merged in a fixed order, or parallelism
across independent runs only.

## 7. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Toolchain not available offline | Cannot build | D2: dependency-free core; provision `rustc`, `cargo` and the wasm target before Session 1. |
| Divergence between engines is hard to locate | Long debugging | Per-tick, per-slice checksums; first-divergence report (M3). |
| WASM–JS boundary overhead dominates at high frame rates | UI sluggish | Batch many ticks per call; transfer only frame buffers; optional shared memory (D3). |
| Two engines drift during the transition | False confidence | Differential tests in CI on every change until M5. |
| Port absorbs time that should go to algorithms | Targets missed | The port is not an optimisation by itself. Session 1's algorithmic changes come first, in whichever language D1 selects. |
