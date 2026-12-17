import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, Simulation, type SimSnapshot } from '../src/sim';
import { runBenchmark, runHeadless, verifyDeterminism } from '../src/headless/harness';

const SMALL = { seed: 12, mapHeight: 120, population: 900 } as const;

/** A fake clock: every reading advances by 1 ms, so timings are deterministic. */
function fakeClock() {
  let t = 0;
  return () => ++t;
}

describe('headless runner', () => {
  it('runs a day, checks invariants and reports consistent figures', () => {
    const { sim, report } = runHeadless({ config: SMALL, ticks: MINUTES_PER_DAY, checkEvery: 120, profile: true, now: fakeClock() });
    expect(report.endTick).toBe(MINUTES_PER_DAY);
    expect(report.violations).toEqual([]);
    expect(report.invariantChecks).toBe(1 + MINUTES_PER_DAY / 120);
    expect(report.endHash).toBe(sim.hash());
    expect(report.population).toBe(900);
    expect(Object.keys(report.systemMs ?? {})).toEqual(['commute', 'movement', 'stats']);
    expect(report.eventCounts['clock.dayStarted']).toBe(1);
    // The yesterday ledger is fed by the same arrival events the runner counted.
    const ledger = sim.state.stats.yesterday;
    expect(ledger).not.toBeNull();
    expect(report.eventCounts['citizen.arrived']).toBeGreaterThanOrEqual(ledger?.commutesCompleted ?? Infinity);
    expect(report.msPerTick).toBeGreaterThan(0);
  });

  it('gives the same result as the engine used directly', () => {
    const { report } = runHeadless({ config: SMALL, ticks: 777, checkEvery: 50, now: fakeClock() });
    const direct = Simulation.create(SMALL);
    direct.step(777);
    expect(report.endHash).toBe(direct.hash());
  });

  it('continues from a snapshot exactly', () => {
    const first = runHeadless({ config: SMALL, ticks: 600, now: fakeClock() });
    const snap = JSON.parse(JSON.stringify(first.sim.snapshot())) as SimSnapshot;
    const resumed = runHeadless({ fromSnapshot: snap, ticks: 900, now: fakeClock() });
    const straight = runHeadless({ config: SMALL, ticks: 1500, now: fakeClock() });
    expect(resumed.report.startTick).toBe(600);
    expect(resumed.report.endHash).toBe(straight.report.endHash);
  });

  it('rejects invalid tick counts', () => {
    expect(() => runHeadless({ config: SMALL, ticks: -1, now: fakeClock() })).toThrow();
    expect(() => runHeadless({ config: SMALL, ticks: 1.5, now: fakeClock() })).toThrow();
  });
});

describe('determinism verifier', () => {
  it('passes for the current engine', () => {
    const result = verifyDeterminism(SMALL, MINUTES_PER_DAY + 77);
    expect(result.ok).toBe(true);
    expect(new Set(Object.values(result.hashes)).size).toBe(1);
  });
});

describe('benchmark harness', () => {
  it('reports one result per case with the requested repeats', () => {
    const results = runBenchmark({
      cases: [{ population: 300, mapHeight: 80 }, { population: 600, mapHeight: 80 }],
      seed: 3,
      warmupTicks: 10,
      ticks: 30,
      repeats: 2,
      now: fakeClock(),
      memory: () => ({ heapUsedBytes: 1, arrayBuffersBytes: 2 }),
    });
    expect(results).toHaveLength(2);
    for (const r of results) {
      expect(r.msPerTickRuns).toHaveLength(2);
      expect(r.msPerTickMedian).toBeGreaterThan(0);
      expect(r.memory).toEqual({ heapUsedBytes: 1, arrayBuffersBytes: 2 });
      const shares = Object.values(r.systemShare).reduce((a, b) => a + b, 0);
      expect(shares).toBeCloseTo(1, 9);
    }
    expect(results[0]?.population).toBe(300);
  });
});
