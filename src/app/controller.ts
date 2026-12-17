/**
 * Framework-agnostic session controller: owns the live `Simulation`, the
 * fixed-step runner and playback state, and turns host animation frames into
 * whole ticks.
 *
 * It has no React and no DOM dependency: the host calls `frame(nowMs)` once
 * per animation frame (`requestAnimationFrame` in the browser, a fake clock in
 * tests). UI frameworks subscribe to `view` changes; renderers subscribe to
 * every frame. A future Web Worker or WebAssembly backend can sit behind the
 * same surface (see docs/RUST_WASM_MIGRATION.md).
 */
import { Simulation, type SimConfig } from '../sim';
import { FixedStepRunner, SPEEDS } from './runner';

/** Passed to frame listeners (renderers) on every animation frame. */
export interface FrameInfo {
  sim: Simulation;
  /** Fraction of the next tick already elapsed, for render interpolation only. */
  alpha: number;
  nowMs: number;
}
export type FrameListener = (frame: FrameInfo) => void;

/**
 * Immutable view of the session for UI frameworks. A new object is published
 * whenever something visible changes, so identity comparison is enough
 * (it is suitable for React's `useSyncExternalStore`).
 */
export interface ControllerView {
  sim: Simulation;
  playing: boolean;
  speedId: string;
  /** Bumped (at most every `uiRefreshMs`) while the simulation advances. */
  revision: number;
  /** Measured simulation throughput, ticks per real second. */
  measuredTps: number;
  /** Measured cost of simulation steps, milliseconds per tick. */
  msPerTick: number;
}

export interface ControllerOptions {
  /** Wall clock used only to measure step cost; never affects results. */
  now?: () => number;
  /** Minimum interval between tick-driven view updates. Default 100 ms. */
  uiRefreshMs?: number;
  /** Interval over which throughput is measured. Default 1000 ms. */
  perfWindowMs?: number;
}

const DEFAULT_SPEED = SPEEDS[1] ?? { id: 'steady', label: '1 h/s', ticksPerSecond: 60 };

export class SimulationController {
  private sim: Simulation;
  private readonly runner = new FixedStepRunner(DEFAULT_SPEED.ticksPerSecond);
  private readonly frameListeners = new Set<FrameListener>();
  private readonly viewListeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly uiRefreshMs: number;
  private readonly perfWindowMs: number;

  private current: ControllerView;
  private lastFrameMs: number | null = null;
  private lastUiMs = -Infinity;
  private dirty = false;
  private windowStart: number | null = null;
  private windowTicks = 0;
  private windowCost = 0;

  constructor(config: Partial<SimConfig> = {}, options: ControllerOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.uiRefreshMs = options.uiRefreshMs ?? 100;
    this.perfWindowMs = options.perfWindowMs ?? 1000;
    this.sim = Simulation.create(config);
    this.current = {
      sim: this.sim,
      playing: false,
      speedId: DEFAULT_SPEED.id,
      revision: 0,
      measuredTps: 0,
      msPerTick: 0,
    };
  }

  /** The current immutable view. Stable identity until something changes. */
  get view(): ControllerView {
    return this.current;
  }

  get simulation(): Simulation {
    return this.sim;
  }

  /** Subscribe to view changes. Arrow function so it can be passed unbound. */
  subscribeView = (listener: () => void): (() => void) => {
    this.viewListeners.add(listener);
    return () => {
      this.viewListeners.delete(listener);
    };
  };

  /** Subscribe to every animation frame (renderers). */
  subscribeFrame = (listener: FrameListener): (() => void) => {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  };

  /**
   * Advance by one host animation frame. Runs as many whole ticks as the
   * playback speed calls for, notifies frame listeners, and publishes a new
   * view at most every `uiRefreshMs` while the simulation changes.
   */
  frame(nowMs: number): void {
    const delta = this.lastFrameMs === null ? 0 : nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;
    this.windowStart ??= nowMs;

    const { ticks, alpha } = this.runner.advance(delta);
    if (ticks > 0) {
      const t0 = this.now();
      this.sim.step(ticks);
      this.windowCost += this.now() - t0;
      this.windowTicks += ticks;
      this.dirty = true;
    }
    const info: FrameInfo = { sim: this.sim, alpha, nowMs };
    for (const l of this.frameListeners) l(info);

    let next: Partial<ControllerView> | null = null;
    if (nowMs - this.windowStart >= this.perfWindowMs) {
      const elapsed = nowMs - this.windowStart;
      next = {
        measuredTps: (this.windowTicks * 1000) / elapsed,
        msPerTick: this.windowTicks ? this.windowCost / this.windowTicks : 0,
      };
      this.windowTicks = 0;
      this.windowCost = 0;
      this.windowStart = nowMs;
    }
    if (this.dirty && nowMs - this.lastUiMs >= this.uiRefreshMs) {
      this.dirty = false;
      this.lastUiMs = nowMs;
      next = { ...next, revision: this.current.revision + 1 };
    }
    if (next) this.publish(next);
  }

  setPlaying(playing: boolean): void {
    this.runner.playing = playing;
    if (!playing) this.runner.reset();
    if (playing !== this.current.playing) this.publish({ playing });
  }

  setSpeed(id: string): void {
    const s = SPEEDS.find((x) => x.id === id);
    if (!s) return;
    this.runner.ticksPerSecond = s.ticksPerSecond;
    if (id !== this.current.speedId) this.publish({ speedId: id });
  }

  /** Advance exactly `ticks` minutes (single-step button, console). */
  step(ticks = 1): void {
    this.sim.step(ticks);
    this.dirty = true;
  }

  /** Restart the current city from minute zero. */
  reset(): void {
    this.replace(Simulation.create(this.sim.state.config));
  }

  /** Build a new city with a modified configuration. */
  regenerate(config: Partial<SimConfig>): void {
    this.replace(Simulation.create({ ...this.sim.state.config, ...config }));
  }

  private replace(next: Simulation): void {
    this.runner.playing = false;
    this.runner.reset();
    this.sim = next;
    this.dirty = false;
    this.publish({ sim: next, playing: false, revision: this.current.revision + 1 });
  }

  private publish(patch: Partial<ControllerView>): void {
    this.current = { ...this.current, ...patch };
    for (const l of this.viewListeners) l();
  }
}
