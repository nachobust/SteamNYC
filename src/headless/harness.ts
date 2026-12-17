/**
 * Headless execution and benchmarking.
 *
 * Runs the simulation with no DOM, renderer or React, for batch runs,
 * benchmarks and determinism checks. This module is platform-neutral: it never
 * reads a clock or the process itself. The host (the Node CLI in `cli.ts`, a
 * test, a future Worker) injects `now()` and, optionally, a memory probe.
 *
 * Wall-clock measurements are kept strictly outside the simulation: they are
 * read around `Simulation.step` and via the injected profiler, and never feed
 * back into simulation state.
 */
import {
  ENGINE_VERSION,
  MINUTES_PER_DAY,
  Simulation,
  formatCalendar,
  validateState,
  type SimConfig,
  type SimSnapshot,
  type SimState,
  type SystemProfiler,
} from '../sim';

export type Clock = () => number;

export interface RunOptions {
  config?: Partial<SimConfig>;
  /** Simulated minutes to run. */
  ticks: number;
  /** Validate every invariant every N ticks (0 = only at start and end). */
  checkEvery?: number;
  /** Time each system separately (adds a little overhead). */
  profile?: boolean;
  /** Continue from this snapshot instead of generating a new city. */
  fromSnapshot?: SimSnapshot;
  now: Clock;
}

export interface RunReport {
  engineVersion: string;
  config: SimConfig;
  startTick: number;
  endTick: number;
  ticks: number;
  endCalendar: string;
  /** City generation + population, or snapshot restore, in ms. */
  initMs: number;
  /** Wall time spent inside `step()`, excluding invariant checks, in ms. */
  stepMs: number;
  msPerTick: number;
  ticksPerSecond: number;
  /** Simulated days per wall-clock second. */
  daysPerSecond: number;
  /** Total ms per system, when profiled. */
  systemMs: Record<string, number> | null;
  startHash: string;
  endHash: string;
  invariantChecks: number;
  /** First violations found (empty when every check passed). */
  violations: string[];
  eventCounts: Record<string, number>;
  population: number;
  buildings: number;
  employed: number;
  jobCapacity: number;
}

/** Deterministic batch sizes that sum to `total`, mixing small and large steps. */
function stepPattern(total: number): number[] {
  const sizes = [1, 7, 60, 13, 240, 3, 97, 720];
  const out: number[] = [];
  let left = total;
  for (let i = 0; left > 0; i++) {
    const n = Math.min(left, sizes[i % sizes.length] as number);
    out.push(n);
    left -= n;
  }
  return out;
}

export function runHeadless(options: RunOptions): { sim: Simulation; report: RunReport } {
  const { now, ticks } = options;
  if (!Number.isInteger(ticks) || ticks < 0) throw new Error(`ticks must be a non-negative integer, got ${ticks}`);
  const checkEvery = options.checkEvery ?? 0;

  const t0 = now();
  const sim = options.fromSnapshot ? Simulation.fromSnapshot(options.fromSnapshot) : Simulation.create(options.config ?? {});
  const initMs = now() - t0;

  const systemMs: Record<string, number> = {};
  if (options.profile) {
    for (const id of sim.systemIds) systemMs[id] = 0;
    const profiler: SystemProfiler = {
      now,
      record: (id, ms) => {
        systemMs[id] = (systemMs[id] ?? 0) + ms;
      },
    };
    sim.setProfiler(profiler);
  }

  const eventCounts: Record<string, number> = {};
  const unobserve = sim.observe(({ events }) => {
    for (const e of events) eventCounts[e.type] = (eventCounts[e.type] ?? 0) + 1;
  });

  const violations: string[] = [];
  let invariantChecks = 0;
  const check = () => {
    invariantChecks++;
    if (violations.length > 0) return;
    const errors = validateState(sim.state as SimState, sim.derived);
    for (const e of errors) violations.push(`tick ${sim.tick}: ${e}`);
  };

  const startTick = sim.tick;
  const startHash = sim.hash();
  check();
  let stepMs = 0;
  let done = 0;
  while (done < ticks) {
    const n = checkEvery > 0 ? Math.min(checkEvery, ticks - done) : ticks - done;
    const s0 = now();
    sim.step(n);
    stepMs += now() - s0;
    done += n;
    if (checkEvery > 0 && done < ticks) check();
  }
  if (ticks > 0) check();
  unobserve();
  sim.setProfiler(null);

  const stats = sim.state.stats;
  const seconds = stepMs / 1000;
  return {
    sim,
    report: {
      engineVersion: ENGINE_VERSION,
      config: { ...sim.state.config },
      startTick,
      endTick: sim.tick,
      ticks,
      endCalendar: formatCalendar(sim.tick),
      initMs,
      stepMs,
      msPerTick: ticks > 0 ? stepMs / ticks : 0,
      ticksPerSecond: seconds > 0 ? ticks / seconds : 0,
      daysPerSecond: seconds > 0 ? ticks / MINUTES_PER_DAY / seconds : 0,
      systemMs: options.profile ? systemMs : null,
      startHash,
      endHash: sim.hash(),
      invariantChecks,
      violations,
      eventCounts,
      population: stats.population,
      buildings: sim.state.world.buildings.length,
      employed: stats.employed,
      jobCapacity: stats.jobCapacity,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────

export interface DeterminismReport {
  ok: boolean;
  config: SimConfig;
  ticks: number;
  /** Final state hash of each execution path. */
  hashes: {
    straight: string;
    repeat: string;
    irregularBatches: string;
    snapshotJsonRoundTrip: string;
  };
  /** Tick at which the snapshot was taken in the round-trip path. */
  snapshotTick: number;
  violations: string[];
}

/**
 * Runs the same configuration along four execution paths and compares final
 * state hashes: one call to `step(ticks)`, an identical repeat, irregular
 * batch sizes, and a save/load cycle through JSON at the midpoint.
 */
export function verifyDeterminism(config: Partial<SimConfig>, ticks: number): DeterminismReport {
  const straight = Simulation.create(config);
  straight.step(ticks);

  const repeat = Simulation.create(config);
  repeat.step(ticks);

  const irregular = Simulation.create(config);
  for (const n of stepPattern(ticks)) irregular.step(n);

  const snapshotTick = Math.floor(ticks / 2);
  const first = Simulation.create(config);
  first.step(snapshotTick);
  const revived = Simulation.fromSnapshot(JSON.parse(JSON.stringify(first.snapshot())) as SimSnapshot);
  revived.step(ticks - snapshotTick);

  const hashes = {
    straight: straight.hash(),
    repeat: repeat.hash(),
    irregularBatches: irregular.hash(),
    snapshotJsonRoundTrip: revived.hash(),
  };
  const violations = validateState(straight.state as SimState, straight.derived);
  const ok = Object.values(hashes).every((h) => h === hashes.straight) && violations.length === 0;
  return { ok, config: { ...straight.state.config }, ticks, hashes, snapshotTick, violations };
}

// ─────────────────────────────────────────────────────────────────────────────

export interface BenchCase {
  population: number;
  mapHeight: number;
  mapWidth?: number;
}

export interface BenchOptions {
  cases: readonly BenchCase[];
  seed: number;
  /** Ticks run before timing starts (JIT warm-up, initial commute wave). */
  warmupTicks: number;
  /** Timed ticks per repeat. */
  ticks: number;
  repeats: number;
  now: Clock;
  /**
   * Optional memory probe, in bytes. The CLI passes the JS heap in use and the
   * memory held by ArrayBuffers (typed arrays live outside the JS heap).
   */
  memory?: () => MemorySample;
  /** Optional hook to force garbage collection before memory readings. */
  gc?: () => void;
  onCase?: (result: BenchResult) => void;
}

export interface MemorySample {
  heapUsedBytes: number;
  arrayBuffersBytes: number;
}

export interface BenchResult {
  requestedPopulation: number;
  population: number;
  mapWidth: number;
  mapHeight: number;
  buildings: number;
  initMs: number;
  /** Per-repeat ms/tick, in run order. */
  msPerTickRuns: number[];
  msPerTickMedian: number;
  ticksPerSecond: number;
  /** Projected wall time for 525,600 ticks (one simulated year) at the median rate, in seconds. */
  projectedYearSeconds: number;
  /** Share of step time per system, from one extra profiled run. */
  systemShare: Record<string, number>;
  /** Memory in use after warm-up, if a probe was supplied. */
  memory: MemorySample | null;
  endHash: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

export const TICKS_PER_YEAR = 365 * MINUTES_PER_DAY;

export function runBenchmark(options: BenchOptions): BenchResult[] {
  const { now } = options;
  const results: BenchResult[] = [];
  for (const c of options.cases) {
    const config: Partial<SimConfig> = { seed: options.seed, population: c.population, mapHeight: c.mapHeight };
    if (c.mapWidth !== undefined) config.mapWidth = c.mapWidth;

    options.gc?.();
    const t0 = now();
    const sim = Simulation.create(config);
    const initMs = now() - t0;
    sim.step(options.warmupTicks);
    options.gc?.();
    const memory = options.memory ? options.memory() : null;

    const msPerTickRuns: number[] = [];
    for (let r = 0; r < options.repeats; r++) {
      const s0 = now();
      sim.step(options.ticks);
      msPerTickRuns.push((now() - s0) / options.ticks);
    }

    const systemMs: Record<string, number> = {};
    sim.setProfiler({ now, record: (id, ms) => (systemMs[id] = (systemMs[id] ?? 0) + ms) });
    sim.step(options.ticks);
    sim.setProfiler(null);
    const totalMs = Object.values(systemMs).reduce((a, b) => a + b, 0);
    const systemShare: Record<string, number> = {};
    for (const [id, ms] of Object.entries(systemMs)) systemShare[id] = totalMs > 0 ? ms / totalMs : 0;

    const msPerTickMedian = median(msPerTickRuns);
    const result: BenchResult = {
      requestedPopulation: c.population,
      population: sim.state.stats.population,
      mapWidth: sim.state.config.mapWidth,
      mapHeight: sim.state.config.mapHeight,
      buildings: sim.state.world.buildings.length,
      initMs,
      msPerTickRuns,
      msPerTickMedian,
      ticksPerSecond: msPerTickMedian > 0 ? 1000 / msPerTickMedian : 0,
      projectedYearSeconds: (msPerTickMedian * TICKS_PER_YEAR) / 1000,
      systemShare,
      memory,
      endHash: sim.hash(),
    };
    results.push(result);
    options.onCase?.(result);
  }
  return results;
}
