/**
 * Deterministic pseudo-random number generation.
 *
 * Every random draw in the simulation goes through an {@link Rng} whose entire
 * state is a single unsigned 32-bit integer held inside the simulation state.
 * That makes snapshots exact: restoring a snapshot restores every RNG stream to
 * the precise point where it was captured.
 *
 * `Math.random()` must never be used inside `src/sim`.
 */

/** Serialisable state of one RNG stream. */
export interface RngState {
  s: number;
}

/** Mulberry32 generator operating on an externally owned {@link RngState}. */
export class Rng {
  constructor(readonly state: RngState) {}

  static fromSeed(seed: number): Rng {
    return new Rng({ s: seed >>> 0 });
  }

  /** Next unsigned 32-bit integer. */
  nextU32(): number {
    this.state.s = (this.state.s + 0x6d2b79f5) >>> 0;
    let t = this.state.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.nextU32() / 4294967296;
  }

  /** Uniform integer in [min, maxExclusive). */
  int(min: number, maxExclusive: number): number {
    if (maxExclusive <= min) return min;
    return min + Math.floor(this.next() * (maxExclusive - min));
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick on empty array');
    return items[this.int(0, items.length)] as T;
  }

  /** In-place Fisher–Yates shuffle. Returns the same array. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i + 1);
      const tmp = items[i] as T;
      items[i] = items[j] as T;
      items[j] = tmp;
    }
    return items;
  }
}

/** 32-bit FNV-1a hash of a string. */
export function hashString(text: string, offset = 0x811c9dc5): number {
  let h = offset >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Derives an independent stream seed from a root seed and a label, so that
 * adding a new consumer of randomness never perturbs existing streams.
 */
export function deriveSeed(rootSeed: number, label: string): number {
  let h = hashString(label) ^ Math.imul(rootSeed >>> 0, 0x9e3779b1);
  // final avalanche (murmur3 fmix32)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
