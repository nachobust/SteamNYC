/**
 * PROPOSED INTERFACES: NOT IMPLEMENTED.
 *
 * Nothing in the engine imports or implements these types today. They are the
 * design targets for roadmap Sessions 1, 8 and 9 (see ROADMAP.md and
 * ARCHITECTURE.md §7), written as TypeScript so that they are type-checked and
 * stay coherent with the real types they refer to. Expect them to change once
 * implementation starts: they are a starting point for review, not a frozen API.
 *
 * The types the engine *does* implement today are in `core/system.ts`
 * (`System`, `TickContext`, `TickObserver`, `SystemProfiler`), `core/types.ts`
 * (`SimState`, `SimEventMap`) and `simulation.ts` (`SimSnapshot`).
 */
import type { SimConfig, SimEvent, SimEventType } from '../core/types';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Multi-rate system scheduling
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Identifier of a slice of simulation state owned by exactly one module
 * (e.g. `'citizens'`, `'steam.network'`, `'economy.ledger'`).
 */
export type StateSliceId = string;

/**
 * How often a system runs, relative to the base tick.
 *
 * The base tick is one simulated minute today. Systems with very different
 * time constants (steam pressure: seconds; households: minutes to days; urban
 * development: days to months) need different rates, and the combination must
 * stay deterministic and independent of how ticks are batched.
 */
export type SchedulingMode =
  /** Runs on base ticks where `tick % everyTicks === phase`. */
  | { readonly kind: 'periodic'; readonly everyTicks: number; readonly phase: number }
  /**
   * Runs `substeps` times inside each base tick with `dt = 1 / substeps`
   * minutes. Intended for stiff numerical solvers (steam network).
   */
  | { readonly kind: 'substepped'; readonly substeps: number }
  /**
   * Runs only for entities whose wake-up is due (see {@link WakeupQueue}).
   * Intended for agents that are idle most of the time.
   */
  | { readonly kind: 'eventDriven' };

/** Static description of a system, declared up front so the engine can plan and check it. */
export interface SystemDescriptor {
  /** Stable id; names the system's RNG stream. */
  readonly id: string;
  readonly schedule: SchedulingMode;
  /**
   * Ordering constraints within a tick. The engine derives a total order by
   * topological sort, breaking ties by `id`, so the order never depends on
   * registration order or hashing.
   */
  readonly runsAfter?: readonly string[];
  /** Slices the system may read. Reading anything else is a bug. */
  readonly reads: readonly StateSliceId[];
  /** Slices the system may mutate. Each slice has exactly one writer per phase. */
  readonly writes: readonly StateSliceId[];
  readonly emits: readonly SimEventType[];
  readonly consumes: readonly SimEventType[];
}

/** One planned system invocation inside a base tick. */
export interface ScheduledInvocation {
  readonly systemId: string;
  /** Substep index (0 for non-substepped systems). */
  readonly substep: number;
  /** Simulated minutes covered by this invocation. */
  readonly dtMinutes: number;
}

/** Turns descriptors into the exact, reproducible invocation list for a tick. */
export interface Scheduler {
  /** Pure: the same descriptors and tick always give the same plan. */
  plan(tick: number): readonly ScheduledInvocation[];
}

/**
 * A deterministic priority queue of entity wake-ups, ordered by
 * `(tick, sequence)`. Its contents are simulation state: it must be included
 * in snapshots and in the state checksum.
 */
export interface WakeupQueue {
  schedule(tick: number, entityId: number): void;
  /** Removes and returns every entity due at `tick`, in `(tick, sequence)` order. */
  drainDue(tick: number): readonly number[];
  readonly size: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Inter-system events
// ─────────────────────────────────────────────────────────────────────────────

/** `"<tick>:<sequence>"`: unique, totally ordered within a run. */
export type EventId = `${number}:${number}`;

/**
 * An event with the metadata needed for event sourcing and causal tracing.
 * Today's engine passes bare {@link SimEvent}s that live for one tick only.
 */
export interface EventEnvelope<E extends SimEvent = SimEvent> {
  readonly id: EventId;
  readonly tick: number;
  /** Emission order within the tick. */
  readonly sequence: number;
  /** System id that emitted it, or `'engine'` / `'command'`. */
  readonly source: string;
  /** The event that caused this one, if any: forms the causal graph. */
  readonly causedBy?: EventId;
  readonly event: E;
}

export interface EventBus {
  /** Deliver to systems later in the same tick (today's behaviour). */
  emit(event: SimEvent, causedBy?: EventId): EventId;
  /**
   * Deliver at a future tick. Pending deferred events are simulation state and
   * must be snapshotted.
   */
  emitAt(tick: number, event: SimEvent, causedBy?: EventId): EventId;
  /** Events of one type emitted so far this tick, in order. */
  read<K extends SimEventType>(type: K): readonly EventEnvelope<Extract<SimEvent, { type: K }>>[];
}

/** Append-only record of events, for replay, inspection and causal queries. */
export interface EventLog {
  append(envelopes: readonly EventEnvelope[]): void;
  range(fromTick: number, toTick: number): Iterable<EventEnvelope>;
  /** Walks `causedBy` links back to the root cause. */
  causalChain(id: EventId): readonly EventEnvelope[];
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. State management and modules
// ─────────────────────────────────────────────────────────────────────────────

/** Read-only context available when a module initialises its slices. */
export interface InitContext {
  readonly config: SimConfig;
  /** Derive an independent, labelled seed (wraps `deriveSeed`). */
  seed(label: string): number;
}

/** A versioned, validated piece of state owned by one module. */
export interface StateSlice<T> {
  readonly id: StateSliceId;
  readonly schemaVersion: number;
  init(ctx: InitContext): T;
  /** Human-readable invariant violations; empty when consistent. */
  validate(slice: T): string[];
  /** Upgrade a slice written by an older schema version. */
  migrate?(fromVersion: number, data: unknown): T;
}

/**
 * The unit of extension: a module contributes state slices, systems, events
 * and invariants. Steam, economy, transport and the rest arrive as modules.
 */
export interface SimModule {
  readonly id: string;
  readonly slices: readonly StateSlice<unknown>[];
  readonly systems: readonly SystemDescriptor[];
  /** Modules whose slices this module reads. Cycles are rejected. */
  readonly dependsOn?: readonly string[];
}

/**
 * An external input (intervention), the only way anything outside the engine
 * may change state. Commands are applied at the start of their tick, in
 * `(atTick, sequence)` order, and recorded so that a run can be replayed.
 */
export interface Command<T extends string = string, P = unknown> {
  readonly atTick: number;
  readonly sequence: number;
  readonly type: T;
  readonly payload: P;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Snapshots, checksums and timelines
// ─────────────────────────────────────────────────────────────────────────────

/** Next snapshot format: per-slice payloads and checksums, binary-friendly. */
export interface SnapshotV2 {
  readonly format: 'steamnyc/snapshot';
  readonly schemaVersion: 2;
  readonly engineVersion: string;
  readonly tick: number;
  readonly config: SimConfig;
  readonly modules: readonly { readonly id: string; readonly schemaVersion: number }[];
  /** Checksum of each slice's canonical encoding. */
  readonly sliceHashes: Readonly<Record<StateSliceId, string>>;
  /** Checksum over the ordered slice hashes. */
  readonly rootHash: string;
  /** Slice payloads: JSON in the TypeScript core, bytes in a Rust core. */
  readonly slices: Readonly<Record<StateSliceId, unknown>>;
  /** Commands applied up to `tick`, so the run can be replayed from tick 0. */
  readonly commands?: readonly Command[];
  /** Deferred events and wake-ups pending at `tick`. */
  readonly pending?: { readonly events: readonly EventEnvelope[]; readonly wakeups: readonly [tick: number, entity: number][] };
}

/**
 * Canonical encoding for hashing. Must not depend on object key insertion
 * order (today's fingerprint does) and must be identical in TypeScript and Rust.
 */
export interface StateCodec<T> {
  encode(value: T): Uint8Array;
  decode(bytes: Uint8Array): T;
}

/** Branching timelines for counterfactual experiments (Session 8). */
export interface TimelineStore {
  /** Create a branch from a snapshot with an alternative command list. */
  branch(parent: string, fromTick: number, commands: readonly Command[]): string;
  /** First tick at which two branches' root hashes differ, or -1. */
  firstDivergence(a: string, b: string): number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Simulation backend (TypeScript today, Rust/WebAssembly later)
// ─────────────────────────────────────────────────────────────────────────────

/** Compact per-frame data for the renderer, so it no longer reads full state. */
export interface FrameBuffer {
  readonly tick: number;
  /** Interleaved x, y positions of moving agents, in tile units. */
  readonly agentPositions: Float32Array;
  /** Per-building occupancy, indexed by building id. */
  readonly occupancy: Uint32Array;
}

/**
 * The boundary the UI talks to. Implemented in-process by the TypeScript engine
 * now; later by a Web Worker proxy and by a Rust core compiled to WebAssembly
 * (see docs/RUST_WASM_MIGRATION.md). Every method is async so that all three
 * fit behind it.
 */
export interface SimulationBackend {
  init(config: SimConfig): Promise<void>;
  step(ticks: number): Promise<void>;
  apply(commands: readonly Command[]): Promise<void>;
  hash(): Promise<string>;
  snapshot(): Promise<SnapshotV2>;
  restore(snapshot: SnapshotV2): Promise<void>;
  frame(): Promise<FrameBuffer>;
  /** Inspection of single entities (citizen, business, infrastructure node). */
  inspect(kind: string, id: number): Promise<unknown>;
}
