/**
 * Commute decisions: when employed citizens leave home for work and back.
 *
 * Each midnight every employed citizen draws a personal deviation ("jitter")
 * from their planned departure time, which is what makes some arrive late.
 */
import type { System } from '../core/system';
import { MAX_JITTER, MIN_JITTER, isWorkTime } from './schedule';

export const commuteSystem: System = {
  id: 'commute',
  update(ctx) {
    const { state, time, rng } = ctx;
    const newDay = time.minuteOfDay === 0;
    for (const c of state.citizens) {
      if (c.workId < 0) continue;
      if (newDay) c.jitter = rng.int(MIN_JITTER, MAX_JITTER + 1);
      if (c.activity !== 'home' && c.activity !== 'work') continue; // already travelling
      const wantWork = isWorkTime(c, time.minuteOfWeek);
      if (c.activity === 'home' && wantWork) {
        c.activity = 'toWork';
        c.progress = 0;
        ctx.emit({ type: 'citizen.departed', citizenId: c.id, destination: 'work' });
      } else if (c.activity === 'work' && !wantWork) {
        c.activity = 'toHome';
        c.progress = 0;
        ctx.emit({ type: 'citizen.departed', citizenId: c.id, destination: 'home' });
      }
    }
  },
};
