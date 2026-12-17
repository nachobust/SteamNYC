/**
 * The contract every simulation system implements.
 *
 * Systems are stateless objects: all of their persistent data lives in
 * {@link SimState} (so it is snapshotted and hashed), and their randomness comes
 * from a dedicated RNG stream keyed by the system id. Systems run once per tick
 * in a fixed order; a system sees events emitted earlier in the same tick.
 */
import type { TimeInfo } from './clock';
import type { Rng } from './rng';
import type { SimEvent, SimState } from './types';
import type { DerivedIndex } from '../derived';

export interface TickContext {
  readonly state: SimState;
  readonly derived: DerivedIndex;
  /** This system's private, snapshotted RNG stream. */
  readonly rng: Rng;
  /** Time *after* this tick's clock advance. */
  readonly time: TimeInfo;
  /** Events emitted so far during this tick (by the engine or earlier systems). */
  readonly events: readonly SimEvent[];
  emit(event: SimEvent): void;
}

export interface System {
  /** Stable identifier; also names the system's RNG stream. Never rename lightly. */
  readonly id: string;
  update(ctx: TickContext): void;
}

/** What an observer sees after each tick. */
export interface TickInfo {
  readonly tick: number;
  readonly time: TimeInfo;
  /** Every event emitted during the tick, in emission order. */
  readonly events: readonly SimEvent[];
}

/**
 * Called after every completed tick. Observers sit outside the simulation:
 * they may record or display, but must never mutate state or feed anything
 * back into it, or determinism is lost.
 */
export type TickObserver = (info: TickInfo) => void;

/**
 * Optional per-system timing hook. The engine stays free of wall-clock reads:
 * the host (headless harness, UI) supplies `now()`. Timings never influence
 * the simulation.
 */
export interface SystemProfiler {
  now(): number;
  record(systemId: string, elapsedMs: number): void;
}
