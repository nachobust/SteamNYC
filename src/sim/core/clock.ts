/**
 * Simulated time.
 *
 * The simulation advances in fixed ticks of exactly one simulated minute. Real
 * (wall-clock) time never enters the simulation: playback speed only changes
 * how many ticks the UI requests per real second.
 */

export const MINUTES_PER_TICK = 1;
export const MINUTES_PER_HOUR = 60;
export const MINUTES_PER_DAY = 1440;
export const MINUTES_PER_WEEK = MINUTES_PER_DAY * 7;

/** Tick 0 is Monday 3 March 1890, 04:00 (UTC is used purely as a calendar). */
export const START_EPOCH_MS = Date.UTC(1890, 2, 3, 4, 0, 0);
const START_MINUTE_OF_WEEK = 4 * MINUTES_PER_HOUR; // Monday 04:00

export interface ClockState {
  /** Ticks (= minutes) elapsed since the start of the simulation. */
  tick: number;
}

export interface TimeInfo {
  tick: number;
  /** 0..1439 */
  minuteOfDay: number;
  /** 0..10079, Monday 00:00 = 0 */
  minuteOfWeek: number;
  /** 0 = Monday … 6 = Sunday */
  dayOfWeek: number;
  /** Whole days elapsed since the start date's midnight. */
  dayIndex: number;
  hour: number;
  minute: number;
}

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function timeAt(tick: number): TimeInfo {
  const absolute = START_MINUTE_OF_WEEK + tick * MINUTES_PER_TICK;
  const minuteOfWeek = mod(absolute, MINUTES_PER_WEEK);
  const minuteOfDay = mod(absolute, MINUTES_PER_DAY);
  return {
    tick,
    minuteOfDay,
    minuteOfWeek,
    dayOfWeek: Math.floor(minuteOfWeek / MINUTES_PER_DAY),
    dayIndex: Math.floor(absolute / MINUTES_PER_DAY),
    hour: Math.floor(minuteOfDay / MINUTES_PER_HOUR),
    minute: minuteOfDay % MINUTES_PER_HOUR,
  };
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface CalendarDate {
  weekday: string;
  day: number;
  month: string;
  year: number;
  /** "HH:MM" */
  time: string;
}

export function calendarAt(tick: number): CalendarDate {
  const d = new Date(START_EPOCH_MS + tick * MINUTES_PER_TICK * 60_000);
  const t = timeAt(tick);
  return {
    weekday: WEEKDAYS[t.dayOfWeek] ?? '',
    day: d.getUTCDate(),
    month: MONTHS[d.getUTCMonth()] ?? '',
    year: d.getUTCFullYear(),
    time: `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`,
  };
}

export function formatCalendar(tick: number): string {
  const c = calendarAt(tick);
  return `${c.weekday}, ${c.day} ${c.month} ${c.year}, ${c.time}`;
}
