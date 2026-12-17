import { describe, expect, it } from 'vitest';
import { SimulationController } from '../src/app/controller';
import { Simulation } from '../src/sim';

const SMALL = { seed: 5, mapHeight: 120, population: 900 } as const;
const FRAME = 1000 / 60;

function make() {
  let t = 0;
  return new SimulationController(SMALL, { now: () => (t += 0.01) });
}

/** Drive `n` animation frames starting at `start` ms; returns the end time. */
function frames(c: SimulationController, n: number, start = 0): number {
  let now = start;
  for (let i = 0; i < n; i++) c.frame((now += FRAME));
  return now;
}

describe('SimulationController', () => {
  it('does not advance while paused', () => {
    const c = make();
    frames(c, 120);
    expect(c.simulation.tick).toBe(0);
  });

  it('runs the chosen speed in simulated minutes per real second', () => {
    const c = make();
    c.frame(0);
    c.setPlaying(true);
    frames(c, 60);
    expect(c.simulation.tick).toBeGreaterThanOrEqual(59);
    expect(c.simulation.tick).toBeLessThanOrEqual(61);
    c.setSpeed('fullsteam');
    const before = c.simulation.tick;
    frames(c, 60, 1000);
    expect(c.simulation.tick - before).toBeGreaterThanOrEqual(715);
    expect(c.simulation.tick - before).toBeLessThanOrEqual(725);
  });

  it('gives the same state as the engine stepped directly', () => {
    const c = make();
    c.frame(0);
    c.setPlaying(true);
    c.setSpeed('brisk');
    frames(c, 200);
    const direct = Simulation.create(SMALL);
    direct.step(c.simulation.tick);
    expect(c.simulation.hash()).toBe(direct.hash());
  });

  it('publishes a new immutable view on changes and throttles tick-driven updates', () => {
    const c = make();
    let notifications = 0;
    c.subscribeView(() => notifications++);
    const v0 = c.view;
    c.setPlaying(true);
    expect(c.view).not.toBe(v0);
    expect(c.view.playing).toBe(true);
    expect(v0.playing).toBe(false);
    notifications = 0;
    frames(c, 65); // just over one second of 60 Hz frames (the window opens at the first frame)
    // Revisions are published at most every 100 ms (plus one performance window update).
    expect(c.view.revision).toBeGreaterThanOrEqual(8);
    expect(c.view.revision).toBeLessThanOrEqual(12);
    expect(notifications).toBeLessThanOrEqual(13);
    expect(c.view.measuredTps).toBeGreaterThan(0);
  });

  it('notifies frame listeners every frame with an interpolation factor', () => {
    const c = make();
    const alphas: number[] = [];
    const off = c.subscribeFrame(({ alpha }) => alphas.push(alpha));
    c.setPlaying(true);
    frames(c, 10);
    off();
    frames(c, 10, 1000);
    expect(alphas).toHaveLength(10);
    for (const a of alphas) expect(a).toBeGreaterThanOrEqual(0);
    for (const a of alphas) expect(a).toBeLessThan(1);
  });

  it('steps, resets and regenerates', () => {
    const c = make();
    c.step(30);
    expect(c.simulation.tick).toBe(30);
    c.setPlaying(true);
    c.reset();
    expect(c.simulation.tick).toBe(0);
    expect(c.view.playing).toBe(false);
    expect(c.view.sim).toBe(c.simulation);
    c.regenerate({ seed: 99 });
    expect(c.simulation.state.config.seed).toBe(99);
    expect(c.simulation.state.config.population).toBe(900);
  });

  it('ignores unknown speeds', () => {
    const c = make();
    const before = c.view;
    c.setSpeed('warp');
    expect(c.view).toBe(before);
  });
});
