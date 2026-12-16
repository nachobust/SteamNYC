import { afterEach, describe, expect, it, vi } from 'vitest';
import { MINUTES_PER_DAY, Simulation, fingerprint, type SimSnapshot } from '../src/sim';
import { generateWorld } from '../src/sim/world/cityGen';

const SMALL = { mapHeight: 120, population: 900 } as const;

describe('determinism', () => {
  afterEach(() => vi.restoreAllMocks());

  it('generates an identical world for the same seed', () => {
    const a = generateWorld(1234, 64, 160, 5);
    const b = generateWorld(1234, 64, 160, 5);
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it('generates different worlds for different seeds', () => {
    expect(fingerprint(generateWorld(1, 64, 160, 5))).not.toBe(fingerprint(generateWorld(2, 64, 160, 5)));
  });

  it('produces identical state after a full simulated day for the same seed', () => {
    const a = Simulation.create({ seed: 77, ...SMALL });
    const b = Simulation.create({ seed: 77, ...SMALL });
    expect(a.hash()).toBe(b.hash());
    a.step(MINUTES_PER_DAY + 123);
    b.step(MINUTES_PER_DAY + 123);
    expect(a.hash()).toBe(b.hash());
    expect(a.state).toEqual(b.state);
  });

  it('diverges for different seeds', () => {
    const a = Simulation.create({ seed: 77, ...SMALL });
    const b = Simulation.create({ seed: 78, ...SMALL });
    a.step(60);
    b.step(60);
    expect(a.hash()).not.toBe(b.hash());
  });

  it('does not depend on how ticks are batched (speed independence)', () => {
    const oneByOne = Simulation.create({ seed: 5, ...SMALL });
    const batched = Simulation.create({ seed: 5, ...SMALL });
    const irregular = Simulation.create({ seed: 5, ...SMALL });
    const total = 900;
    for (let i = 0; i < total; i++) oneByOne.step(1);
    batched.step(total);
    for (const n of [1, 7, 120, 3, 400, 369]) irregular.step(n);
    expect(irregular.tick).toBe(total);
    expect(batched.hash()).toBe(oneByOne.hash());
    expect(irregular.hash()).toBe(oneByOne.hash());
  });

  it('continues identically after snapshot and restore', () => {
    const continuous = Simulation.create({ seed: 9, ...SMALL });
    continuous.step(700);
    const snap = continuous.snapshot();
    const restored = Simulation.fromSnapshot(snap);
    expect(restored.hash()).toBe(continuous.hash());
    // Cross a midnight so RNG streams (daily jitter) are exercised after restore.
    continuous.step(1300);
    restored.step(1300);
    expect(restored.hash()).toBe(continuous.hash());
  });

  it('survives a JSON round-trip of the snapshot', () => {
    const sim = Simulation.create({ seed: 11, ...SMALL });
    sim.step(1500);
    const revived = Simulation.fromSnapshot(JSON.parse(JSON.stringify(sim.snapshot())) as SimSnapshot);
    sim.step(500);
    revived.step(500);
    expect(revived.hash()).toBe(sim.hash());
  });

  it('snapshots are independent copies', () => {
    const sim = Simulation.create({ seed: 3, ...SMALL });
    const snap = sim.snapshot();
    const before = fingerprint(snap.state);
    sim.step(1000);
    expect(fingerprint(snap.state)).toBe(before);
  });

  it('never consults Math.random', () => {
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random used inside the simulation');
    });
    const sim = Simulation.create({ seed: 21, ...SMALL });
    sim.step(MINUTES_PER_DAY + 10);
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects unknown snapshot formats', () => {
    const sim = Simulation.create({ seed: 1, ...SMALL });
    const bad = { ...sim.snapshot(), format: 'other' } as unknown as SimSnapshot;
    expect(() => Simulation.fromSnapshot(bad)).toThrow();
  });
});
