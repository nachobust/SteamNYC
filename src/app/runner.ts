/**
 * Translates wall-clock time into whole simulation ticks.
 *
 * This is the only place where real time meets the simulation, and it only
 * decides *how many* ticks to run — never what happens in them — so playback
 * speed and frame rate cannot affect simulation results.
 */

export interface SpeedSetting {
  id: string;
  /** Short label: simulated hours per real second. */
  label: string;
  /** Simulated minutes per real second. */
  ticksPerSecond: number;
}

export const SPEEDS: readonly SpeedSetting[] = [
  { id: 'stroll', label: '¼ h/s', ticksPerSecond: 15 },
  { id: 'steady', label: '1 h/s', ticksPerSecond: 60 },
  { id: 'brisk', label: '4 h/s', ticksPerSecond: 240 },
  { id: 'fullsteam', label: '12 h/s', ticksPerSecond: 720 },
];

export interface AdvanceResult {
  /** Whole ticks to run this frame. */
  ticks: number;
  /** Fraction of the next tick already elapsed, for render interpolation. */
  alpha: number;
  /** True if the frame budget was exceeded and backlog was dropped. */
  saturated: boolean;
}

export class FixedStepRunner {
  playing = false;
  ticksPerSecond: number;
  private accumulator = 0;

  constructor(
    ticksPerSecond = 60,
    /** Upper bound on ticks per frame so a slow frame cannot snowball. */
    readonly maxTicksPerFrame = 400,
    /** Frames longer than this (e.g. a background tab) are clamped. */
    readonly maxFrameMs = 250,
  ) {
    this.ticksPerSecond = ticksPerSecond;
  }

  advance(realDeltaMs: number): AdvanceResult {
    if (!this.playing || !(realDeltaMs > 0)) return { ticks: 0, alpha: this.playing ? this.accumulator : 0, saturated: false };
    const dt = Math.min(realDeltaMs, this.maxFrameMs);
    this.accumulator += (dt / 1000) * this.ticksPerSecond;
    let ticks = Math.floor(this.accumulator);
    let saturated = false;
    if (ticks > this.maxTicksPerFrame) {
      ticks = this.maxTicksPerFrame;
      saturated = true;
      this.accumulator = 0;
    } else {
      this.accumulator -= ticks;
    }
    return { ticks, alpha: this.accumulator, saturated };
  }

  reset(): void {
    this.accumulator = 0;
  }
}
