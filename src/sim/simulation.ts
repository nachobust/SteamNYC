/**
 * The simulation engine: owns the authoritative state, the derived indexes and
 * the ordered list of systems, and advances everything in fixed ticks.
 *
 * Determinism contract: for a given config (incl. seed) and system list, the
 * state after N ticks is identical regardless of how the N ticks are batched,
 * of wall-clock time, and of whether the run was snapshotted and restored.
 */
import { timeAt, type TimeInfo } from './core/clock';
import { fingerprint } from './core/hash';
import { Rng, deriveSeed } from './core/rng';
import type { System, SystemProfiler, TickContext, TickObserver } from './core/system';
import { ENGINE_NAME, ENGINE_VERSION } from './core/version';
import { DEFAULT_CONFIG, type SimConfig, type SimEvent, type SimState } from './core/types';
import { buildDerived, type DerivedIndex } from './derived';
import { commuteSystem } from './systems/commute';
import { movementSystem } from './systems/movement';
import { initialStats, statsSystem } from './systems/stats';
import { generateWorld } from './world/cityGen';
import { generatePopulation } from './world/population';

export const SNAPSHOT_FORMAT = 'steamnyc/snapshot';

/**
 * Provenance and integrity data stored alongside the state in a snapshot.
 * Optional so that snapshots written before v0.2 still load.
 */
export interface SnapshotMeta {
  engine: typeof ENGINE_NAME;
  /** Engine version that wrote the snapshot (informational). */
  engineVersion: string;
  /** Ordered system ids the state was produced with. Checked on restore. */
  systemIds: string[];
  tick: number;
  /** `fingerprint(state)` at the time of capture. Checked on restore. */
  stateHash: string;
}

export interface SimSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  schemaVersion: 1;
  meta?: SnapshotMeta;
  state: SimState;
}

export interface RestoreOptions {
  /**
   * Recompute the state fingerprint and compare it with `meta.stateHash`.
   * Default true. Costs one full serialisation of the state.
   */
  verifyHash?: boolean;
}

/** Default system order. Decisions → movement → observation. */
export function defaultSystems(): System[] {
  return [commuteSystem, movementSystem, statsSystem];
}

export function createInitialState(partial: Partial<SimConfig> = {}): { state: SimState; derived: DerivedIndex } {
  const config: SimConfig = { ...DEFAULT_CONFIG, ...partial };
  config.seed = config.seed >>> 0;
  const world = generateWorld(config.seed, config.mapWidth, config.mapHeight, config.powerStations);
  const derived = buildDerived(world);
  const popRng = Rng.fromSeed(deriveSeed(config.seed, 'population'));
  const citizens = generatePopulation(world, config, derived.routing, popRng);
  const state: SimState = {
    schemaVersion: 1,
    config,
    clock: { tick: 0 },
    world,
    citizens,
    rng: {},
    stats: initialStats(world, citizens),
  };
  return { state, derived };
}

export class Simulation {
  private readonly rngs = new Map<string, Rng>();
  private events: SimEvent[] = [];
  private readonly observers = new Set<TickObserver>();
  private profiler: SystemProfiler | null = null;

  private constructor(
    private readonly _state: SimState,
    private readonly _derived: DerivedIndex,
    private readonly systems: readonly System[],
  ) {
    const ids = new Set<string>();
    for (const s of systems) {
      if (ids.has(s.id)) throw new Error(`Duplicate system id "${s.id}"`);
      ids.add(s.id);
      const key = `system:${s.id}`;
      _state.rng[key] ??= { s: deriveSeed(_state.config.seed, key) };
      this.rngs.set(s.id, new Rng(_state.rng[key]));
    }
  }

  static create(config: Partial<SimConfig> = {}, systems: readonly System[] = defaultSystems()): Simulation {
    const { state, derived } = createInitialState(config);
    return new Simulation(state, derived, systems);
  }

  static fromSnapshot(
    snapshot: SimSnapshot,
    systems: readonly System[] = defaultSystems(),
    options: RestoreOptions = {},
  ): Simulation {
    if (snapshot.format !== SNAPSHOT_FORMAT || snapshot.schemaVersion !== 1) {
      throw new Error('Unsupported snapshot format');
    }
    const { meta } = snapshot;
    if (meta) {
      const ids = systems.map((s) => s.id);
      if (meta.systemIds.join(',') !== ids.join(',')) {
        throw new Error(
          `Snapshot was produced with systems [${meta.systemIds.join(', ')}] but is being restored with [${ids.join(', ')}]`,
        );
      }
      if (meta.tick !== snapshot.state.clock.tick) throw new Error('Snapshot meta.tick does not match its state');
    }
    const state = structuredClone(snapshot.state);
    if (meta && options.verifyHash !== false) {
      const actual = fingerprint(state);
      if (actual !== meta.stateHash) {
        throw new Error(`Snapshot integrity check failed: state hash ${actual} ≠ recorded ${meta.stateHash}`);
      }
    }
    return new Simulation(state, buildDerived(state.world), systems);
  }

  /** Live state. Treat as read-only outside of systems. */
  get state(): Readonly<SimState> {
    return this._state;
  }

  get derived(): DerivedIndex {
    return this._derived;
  }

  get tick(): number {
    return this._state.clock.tick;
  }

  get time(): TimeInfo {
    return timeAt(this._state.clock.tick);
  }

  get systemIds(): string[] {
    return this.systems.map((s) => s.id);
  }

  /** Events emitted during the most recent tick. */
  get lastTickEvents(): readonly SimEvent[] {
    return this.events;
  }

  /**
   * Register a read-only observer called after every tick (recorders, event
   * logs, the headless harness). Returns an unsubscribe function. Observers
   * must not mutate state; see {@link TickObserver}.
   */
  observe(observer: TickObserver): () => void {
    this.observers.add(observer);
    return () => {
      this.observers.delete(observer);
    };
  }

  /**
   * Attach (or with `null`, detach) a profiler that times each system update.
   * The engine never reads a clock itself: the profiler supplies `now()`.
   */
  setProfiler(profiler: SystemProfiler | null): void {
    this.profiler = profiler;
  }

  /** Advance by `ticks` whole minutes. */
  step(ticks = 1): void {
    for (let n = 0; n < ticks; n++) this.stepOnce();
  }

  private stepOnce(): void {
    const state = this._state;
    state.clock.tick += 1;
    const time = timeAt(state.clock.tick);
    const events: SimEvent[] = [];
    if (time.minuteOfDay === 0) events.push({ type: 'clock.dayStarted', dayIndex: time.dayIndex });
    const profiler = this.profiler;
    for (const system of this.systems) {
      const ctx: TickContext = {
        state,
        derived: this._derived,
        rng: this.rngs.get(system.id) as Rng,
        time,
        events,
        emit: (e) => events.push(e),
      };
      if (profiler) {
        const t0 = profiler.now();
        system.update(ctx);
        profiler.record(system.id, profiler.now() - t0);
      } else {
        system.update(ctx);
      }
    }
    this.events = events;
    if (this.observers.size > 0) {
      const info = { tick: state.clock.tick, time, events: events as readonly SimEvent[] };
      for (const o of this.observers) o(info);
    }
  }

  /** A deep, independent copy of the state, with provenance and a checksum. */
  snapshot(): SimSnapshot {
    const state = structuredClone(this._state);
    return {
      format: SNAPSHOT_FORMAT,
      schemaVersion: 1,
      meta: {
        engine: ENGINE_NAME,
        engineVersion: ENGINE_VERSION,
        systemIds: this.systemIds,
        tick: state.clock.tick,
        stateHash: fingerprint(state),
      },
      state,
    };
  }

  /** Fingerprint of the full authoritative state. */
  hash(): string {
    return fingerprint(this._state);
  }
}
