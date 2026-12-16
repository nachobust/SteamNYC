/**
 * Movement: advances commuting citizens along their road route at their own
 * walking speed (tiles per minute) and emits arrival events.
 */
import type { System } from '../core/system';
import { isLate } from './schedule';

export const movementSystem: System = {
  id: 'movement',
  update(ctx) {
    const { state, time } = ctx;
    for (const c of state.citizens) {
      if (c.activity !== 'toWork' && c.activity !== 'toHome') continue;
      c.progress += c.speed;
      if (c.progress < c.routeTiles - 1) continue;
      c.progress = 0;
      if (c.activity === 'toWork') {
        c.activity = 'work';
        ctx.emit({ type: 'citizen.arrived', citizenId: c.id, destination: 'work', late: isLate(c, time.minuteOfWeek) });
      } else {
        c.activity = 'home';
        ctx.emit({ type: 'citizen.arrived', citizenId: c.id, destination: 'home', late: false });
      }
    }
  },
};
