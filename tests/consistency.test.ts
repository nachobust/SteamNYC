import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, Simulation, Tile, timeAt, validateState, type SimState } from '../src/sim';
import { neighbours4 } from '../src/sim/world/cityGen';

const SMALL = { mapHeight: 120, population: 900 } as const;

describe('state consistency', () => {
  it.each([1890, 7, 424242])('keeps every invariant over two simulated days (seed %i)', (seed) => {
    const sim = Simulation.create({ seed, ...SMALL });
    expect(validateState(sim.state as SimState, sim.derived)).toEqual([]);
    for (let elapsed = 0; elapsed < 2 * MINUTES_PER_DAY; elapsed += 37) {
      sim.step(37);
      const errors = validateState(sim.state as SimState, sim.derived);
      expect(errors, `tick ${sim.tick}`).toEqual([]);
    }
  });

  it('detects a corrupted state', () => {
    const sim = Simulation.create({ seed: 4, ...SMALL });
    const state = sim.snapshot().state;
    const employed = state.citizens.find((c) => c.workId >= 0);
    if (!employed) throw new Error('expected an employed citizen');
    employed.activity = 'toWork';
    employed.progress = employed.routeTiles + 5;
    state.stats.population += 1;
    const errors = validateState(state);
    expect(errors.some((e) => e.includes('progress'))).toBe(true);
    expect(errors.some((e) => e.includes('stats.population'))).toBe(true);
  });

  it('clamps population to housing capacity', () => {
    const sim = Simulation.create({ seed: 2, mapHeight: 80, population: 1_000_000 });
    expect(sim.state.stats.population).toBe(sim.state.stats.housingCapacity);
    expect(validateState(sim.state as SimState, sim.derived)).toEqual([]);
  });

  it('supports an empty city', () => {
    const sim = Simulation.create({ seed: 2, ...SMALL, population: 0 });
    sim.step(MINUTES_PER_DAY);
    expect(sim.state.stats.population).toBe(0);
    expect(validateState(sim.state as SimState, sim.derived)).toEqual([]);
  });

  it('leaves some citizens unemployed when jobs are scarce', () => {
    const sim = Simulation.create({ seed: 8, ...SMALL, population: 5000 });
    const { stats } = sim.state;
    expect(stats.employed).toBe(Math.min(stats.population, stats.jobCapacity));
    expect(stats.unemployed).toBe(stats.population - stats.employed);
    sim.step(MINUTES_PER_DAY);
    for (const c of sim.state.citizens) if (c.workId < 0) expect(c.activity).toBe('home');
  });

  it('routes are contiguous chains of road tiles from home to work', () => {
    const sim = Simulation.create({ seed: 13, ...SMALL });
    const { world, citizens } = sim.state;
    for (const c of citizens.slice(0, 300)) {
      if (c.workId < 0) continue;
      const route = sim.derived.routing.routeBetween(c.homeId, c.workId);
      expect(route[0]).toBe(world.buildings[c.homeId]?.access);
      expect(route[route.length - 1]).toBe(world.buildings[c.workId]?.access);
      for (let i = 0; i < route.length; i++) {
        expect(world.tiles[route[i] as number]).toBe(Tile.Road);
        if (i > 0) expect(neighbours4(route[i - 1] as number, world.width, world.height)).toContain(route[i]);
      }
    }
  });

  it('runs a coherent daily cycle: everyone employed commutes on a weekday', () => {
    const sim = Simulation.create({ seed: 31, ...SMALL });
    // Run through Tuesday (tick 0 is Monday 04:00) and read Tuesday's ledger on Wednesday.
    while (timeAt(sim.tick).dayOfWeek !== 2 || timeAt(sim.tick).minuteOfDay !== 1) sim.step(1);
    const { stats } = sim.state;
    const ledger = stats.yesterday;
    expect(ledger).not.toBeNull();
    if (!ledger) return;
    // Night-shift workers may arrive across midnight; allow that slack.
    expect(ledger.arrivalsAtWork).toBeGreaterThan(stats.employed * 0.9);
    expect(ledger.arrivalsAtWork).toBeLessThanOrEqual(stats.employed);
    expect(ledger.lateArrivals).toBeGreaterThan(0);
    expect(ledger.lateArrivals).toBeLessThan(ledger.arrivalsAtWork);
    expect(stats.hourly.length).toBeGreaterThan(24);
    // Mid-morning on a weekday most of the employed are at work.
    while (timeAt(sim.tick).minuteOfDay !== 11 * 60) sim.step(1);
    expect(sim.state.stats.atWork).toBeGreaterThan(sim.state.stats.employed * 0.6);
  });
});

describe('large maps', () => {
  // Regression test for a v0.1 bug: on tall maps some citizens were given jobs
  // whose walk + shift exceeded a day, which the schedule cannot represent.
  it('never assigns a job whose work window exceeds a day', () => {
    const sim = Simulation.create({ seed: 1890, mapHeight: 880, population: 20_000 });
    const tooLong = sim.state.citizens.filter((c) => c.workId >= 0 && c.lead + 15 + c.shiftLength >= MINUTES_PER_DAY);
    expect(tooLong).toEqual([]);
    expect(validateState(sim.state as SimState, sim.derived)).toEqual([]);
    sim.step(180);
    expect(validateState(sim.state as SimState, sim.derived)).toEqual([]);
  });
});
