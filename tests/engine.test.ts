import { describe, expect, it } from 'vitest';
import {
  ENGINE_VERSION,
  MINUTES_PER_DAY,
  Simulation,
  defaultSystems,
  fingerprint,
  type SimEvent,
  type SimSnapshot,
} from '../src/sim';

const SMALL = { seed: 7, mapHeight: 120, population: 900 } as const;

describe('regression: pinned state hashes', () => {
  // These hashes were recorded with v0.1 and must not change unless simulation
  // behaviour is changed on purpose. If you change behaviour deliberately,
  // update them AND bump ENGINE_VERSION (src/sim/core/version.ts).
  it('reproduces the reference run (seed 7, 900 citizens, 64x120, 2000 ticks)', () => {
    const sim = Simulation.create(SMALL);
    expect(sim.hash()).toBe('5d81d65c50769a2b');
    sim.step(2000);
    expect(sim.hash()).toBe('4d886e1bb577e3e2');
  });
});

describe('tick observers', () => {
  it('see every event of every tick, in order, after the tick completes', () => {
    const sim = Simulation.create(SMALL);
    const seen: { tick: number; events: readonly SimEvent[] }[] = [];
    sim.observe(({ tick, events }) => seen.push({ tick, events }));
    sim.step(MINUTES_PER_DAY);
    expect(seen.map((s) => s.tick)).toEqual(Array.from({ length: MINUTES_PER_DAY }, (_, i) => i + 1));
    const last = seen[seen.length - 1];
    expect(last?.events).toBe(sim.lastTickEvents);
    const arrivals = seen.flatMap((s) => s.events).filter((e) => e.type === 'citizen.arrived');
    expect(arrivals.length).toBeGreaterThan(0);
    expect(seen.filter((s) => s.events.some((e) => e.type === 'clock.dayStarted'))).toHaveLength(1);
  });

  it('can unsubscribe', () => {
    const sim = Simulation.create(SMALL);
    let calls = 0;
    const off = sim.observe(() => calls++);
    sim.step(10);
    off();
    sim.step(10);
    expect(calls).toBe(10);
  });
});

describe('system profiler', () => {
  it('times every system once per tick using the injected clock', () => {
    const sim = Simulation.create(SMALL);
    let clock = 0;
    const calls: Record<string, number> = {};
    sim.setProfiler({
      now: () => (clock += 0.5),
      record: (id, ms) => {
        calls[id] = (calls[id] ?? 0) + 1;
        expect(ms).toBe(0.5);
      },
    });
    sim.step(25);
    expect(calls).toEqual({ commute: 25, movement: 25, stats: 25 });
    sim.setProfiler(null);
    sim.step(5);
    expect(calls.commute).toBe(25);
  });

  it('observers and profiling do not change results', () => {
    const plain = Simulation.create(SMALL);
    const instrumented = Simulation.create(SMALL);
    instrumented.observe(() => undefined);
    instrumented.setProfiler({ now: () => 0, record: () => undefined });
    plain.step(1500);
    instrumented.step(1500);
    expect(instrumented.hash()).toBe(plain.hash());
  });
});

describe('snapshot metadata', () => {
  it('records provenance and a checksum of the state', () => {
    const sim = Simulation.create(SMALL);
    sim.step(321);
    const snap = sim.snapshot();
    expect(snap.meta).toEqual({
      engine: 'steamnyc',
      engineVersion: ENGINE_VERSION,
      systemIds: ['commute', 'movement', 'stats'],
      tick: 321,
      stateHash: sim.hash(),
    });
    expect(fingerprint(snap.state)).toBe(snap.meta?.stateHash);
  });

  it('rejects a snapshot whose state was altered', () => {
    const sim = Simulation.create(SMALL);
    sim.step(100);
    const snap = JSON.parse(JSON.stringify(sim.snapshot())) as SimSnapshot;
    const c = snap.state.citizens[0];
    if (!c) throw new Error('expected a citizen');
    c.speed += 0.01;
    expect(() => Simulation.fromSnapshot(snap)).toThrow(/integrity/);
    expect(() => Simulation.fromSnapshot(snap, defaultSystems(), { verifyHash: false })).not.toThrow();
  });

  it('rejects restoring with a different system list', () => {
    const sim = Simulation.create(SMALL);
    const systems = defaultSystems().filter((s) => s.id !== 'stats');
    expect(() => Simulation.fromSnapshot(sim.snapshot(), systems)).toThrow(/systems/);
  });

  it('still loads v0.1 snapshots, which have no metadata', () => {
    const sim = Simulation.create(SMALL);
    sim.step(500);
    const { meta: _meta, ...legacy } = sim.snapshot();
    const restored = Simulation.fromSnapshot(legacy);
    restored.step(500);
    sim.step(500);
    expect(restored.hash()).toBe(sim.hash());
  });
});
