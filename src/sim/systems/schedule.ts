/**
 * Pure work-schedule rules shared by population initialisation and the
 * commute system.
 */
import { MINUTES_PER_DAY, MINUTES_PER_WEEK, mod } from '../core/clock';
import type { Rng } from '../core/rng';
import type { Citizen, WorkplaceKind } from '../core/types';

/** Daily departure deviation range, minutes (inclusive). */
export const MIN_JITTER = -8;
export const MAX_JITTER = 15;

export const MON_TO_SAT = 0b0111111;
export const EVERY_DAY = 0b1111111;

export interface Shift {
  shiftStart: number;
  shiftLength: number;
  workdays: number;
}

/** Period working hours: ten-hour factory days, round-the-clock boiler crews. */
export function shiftFor(kind: WorkplaceKind, rng: Rng): Shift {
  switch (kind) {
    case 'factory':
      return { shiftStart: 6 * 60, shiftLength: 10 * 60, workdays: MON_TO_SAT };
    case 'commercial':
      return { shiftStart: rng.pick([8 * 60, 9 * 60]), shiftLength: 9 * 60, workdays: MON_TO_SAT };
    case 'power':
      return { shiftStart: rng.pick([6 * 60, 14 * 60, 22 * 60]), shiftLength: 8 * 60, workdays: EVERY_DAY };
  }
}

type ScheduleFields = Pick<Citizen, 'workId' | 'shiftStart' | 'shiftLength' | 'workdays' | 'lead' | 'jitter'>;

/**
 * Assumes lead + shift length < 24 h (guaranteed by population generation).
 *
 * Minute-of-week at which the shift containing `minuteOfWeek` starts, or -1
 * when the citizen is not inside a work window (departure → end of shift).
 */
export function activeShiftStart(c: ScheduleFields, minuteOfWeek: number): number {
  if (c.workId < 0) return -1;
  // A work window (departure → end of shift) is shorter than a day, so only
  // the shifts of yesterday, today and tomorrow can contain this minute.
  const today = Math.floor(minuteOfWeek / MINUTES_PER_DAY);
  for (let k = -1; k <= 1; k++) {
    const d = (today + k + 7) % 7;
    if ((c.workdays & (1 << d)) === 0) continue;
    const shiftStart = d * MINUTES_PER_DAY + c.shiftStart;
    const windowStart = shiftStart - c.lead + c.jitter;
    const windowLength = shiftStart + c.shiftLength - windowStart;
    if (mod(minuteOfWeek - windowStart, MINUTES_PER_WEEK) < windowLength) {
      return mod(shiftStart, MINUTES_PER_WEEK);
    }
  }
  return -1;
}

/** Should the citizen be travelling to, or be at, work right now? */
export function isWorkTime(c: ScheduleFields, minuteOfWeek: number): boolean {
  return activeShiftStart(c, minuteOfWeek) >= 0;
}

/** True if arriving at `minuteOfWeek` is after the start of the active shift. */
export function isLate(c: ScheduleFields, minuteOfWeek: number): boolean {
  const start = activeShiftStart(c, minuteOfWeek);
  if (start < 0) return false;
  const delta = mod(minuteOfWeek - start, MINUTES_PER_WEEK);
  return delta > 0 && delta < c.shiftLength;
}
