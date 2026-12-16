import { describe, expect, it } from 'vitest';
import { FixedStepRunner } from '../src/app/runner';
import { MINUTES_PER_DAY, Rng, calendarAt, deriveSeed, formatCalendar, timeAt } from '../src/sim';
import { EVERY_DAY, MON_TO_SAT, isLate, isWorkTime } from '../src/sim/systems/schedule';

describe('Rng', () => {
  it('is reproducible and state-serialisable', () => {
    const a = Rng.fromSeed(42);
    const seq = Array.from({ length: 5 }, () => a.nextU32());
    const b = Rng.fromSeed(42);
    expect(Array.from({ length: 5 }, () => b.nextU32())).toEqual(seq);
    const resumed = new Rng({ ...a.state });
    expect(resumed.nextU32()).toBe(a.nextU32());
  });

  it('keeps values in range and shuffles into a permutation', () => {
    const r = Rng.fromSeed(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(-3, 4);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(4);
      const f = r.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
    const items = Array.from({ length: 50 }, (_, i) => i);
    expect([...r.shuffle([...items])].sort((x, y) => x - y)).toEqual(items);
  });

  it('derives distinct streams per label', () => {
    expect(deriveSeed(1, 'a')).not.toBe(deriveSeed(1, 'b'));
    expect(deriveSeed(1, 'a')).not.toBe(deriveSeed(2, 'a'));
    expect(deriveSeed(1, 'a')).toBe(deriveSeed(1, 'a'));
  });
});

describe('clock', () => {
  it('starts on Monday 3 March 1890 at 04:00', () => {
    expect(formatCalendar(0)).toBe('Monday, 3 March 1890, 04:00');
    expect(timeAt(0)).toMatchObject({ dayOfWeek: 0, hour: 4, minute: 0, minuteOfDay: 240 });
  });

  it('rolls over days and weeks', () => {
    expect(timeAt(20 * 60).minuteOfDay).toBe(0); // Tuesday midnight
    expect(timeAt(20 * 60).dayOfWeek).toBe(1);
    expect(calendarAt(20 * 60).weekday).toBe('Tuesday');
    expect(timeAt(7 * MINUTES_PER_DAY).dayOfWeek).toBe(0);
    expect(calendarAt(7 * MINUTES_PER_DAY).day).toBe(10);
  });
});

describe('work schedule', () => {
  const factoryHand = { workId: 1, shiftStart: 360, shiftLength: 600, workdays: MON_TO_SAT, lead: 30, jitter: 0 };
  const nightStoker = { workId: 1, shiftStart: 1320, shiftLength: 480, workdays: EVERY_DAY, lead: 20, jitter: 0 };
  const at = (day: number, h: number, m = 0) => day * MINUTES_PER_DAY + h * 60 + m;

  it('opens the work window at departure and closes at the end of shift', () => {
    expect(isWorkTime(factoryHand, at(0, 5, 29))).toBe(false);
    expect(isWorkTime(factoryHand, at(0, 5, 30))).toBe(true);
    expect(isWorkTime(factoryHand, at(0, 15, 59))).toBe(true);
    expect(isWorkTime(factoryHand, at(0, 16, 0))).toBe(false);
  });

  it('rests on Sunday', () => {
    expect(isWorkTime(factoryHand, at(6, 10))).toBe(false);
  });

  it('handles night shifts across midnight and the week boundary', () => {
    expect(isWorkTime(nightStoker, at(6, 23))).toBe(true); // Sunday night
    expect(isWorkTime(nightStoker, at(0, 3))).toBe(true); // ...into Monday morning
    expect(isWorkTime(nightStoker, at(0, 6))).toBe(false);
  });

  it('marks arrivals after shift start as late', () => {
    expect(isLate(factoryHand, at(1, 5, 59))).toBe(false);
    expect(isLate(factoryHand, at(1, 6, 0))).toBe(false);
    expect(isLate(factoryHand, at(1, 6, 1))).toBe(true);
  });
});

describe('FixedStepRunner', () => {
  it('converts real time into whole ticks and carries the remainder', () => {
    const r = new FixedStepRunner(60);
    expect(r.advance(1000).ticks).toBe(0); // paused
    r.playing = true;
    expect(r.advance(16).ticks).toBe(0);
    const next = r.advance(16);
    expect(next.ticks).toBe(1);
    expect(next.alpha).toBeCloseTo(0.92, 5);
    let total = 1;
    for (let i = 0; i < 60; i++) total += r.advance(1000 / 60).ticks;
    expect(total).toBeGreaterThanOrEqual(60);
    expect(total).toBeLessThanOrEqual(62);
  });

  it('caps work per frame and clamps long pauses', () => {
    const r = new FixedStepRunner(720, 100, 250);
    r.playing = true;
    const res = r.advance(10_000);
    expect(res.ticks).toBe(100);
    expect(res.saturated).toBe(true);
  });
});
