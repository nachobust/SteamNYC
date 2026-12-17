/**
 * Initial population: homes, jobs, shifts and starting positions.
 *
 * v0.1 models every citizen as a working-age adult seeking work. Households,
 * ages, migration and job turnover are roadmap items.
 */
import { MINUTES_PER_DAY, timeAt } from '../core/clock';
import type { Rng } from '../core/rng';
import type { Citizen, SimConfig, World, WorkplaceKind } from '../core/types';
import { MAX_JITTER, MIN_JITTER, isWorkTime, shiftFor } from '../systems/schedule';
import type { RoutingIndex } from './routing';

/** How many nearby vacancies a job seeker considers. */
const JOB_SHORTLIST = 6;

export function generatePopulation(world: World, config: SimConfig, routing: RoutingIndex, rng: Rng): Citizen[] {
  const { buildings, width } = world;

  // Homes: one slot per unit of housing, shuffled, first N taken.
  const slots: number[] = [];
  for (const b of buildings) for (let k = 0; k < b.housing; k++) slots.push(b.id);
  rng.shuffle(slots);
  const count = Math.max(0, Math.min(Math.floor(config.population), slots.length));

  const citizens: Citizen[] = [];
  for (let id = 0; id < count; id++) {
    citizens.push({
      id,
      homeId: slots[id] as number,
      workId: -1,
      speed: rng.range(0.8, 1.25),
      shiftStart: 0,
      shiftLength: 0,
      workdays: 0,
      lead: 0,
      jitter: 0,
      routeTiles: 0,
      activity: 'home',
      progress: 0,
    });
  }

  // Jobs: in random order, each citizen picks from a shortlist of the nearest
  // workplaces that still have vacancies; when none are left they stay unemployed.
  const workplaces = buildings.filter((b) => b.jobs > 0);
  const vacancies = workplaces.map((b) => b.jobs);
  const coords = (tile: number) => [tile % width, Math.floor(tile / width)] as const;
  const order = rng.shuffle(citizens.map((c) => c.id));
  const t0 = timeAt(0);

  for (const id of order) {
    const c = citizens[id] as Citizen;
    const home = buildings[c.homeId];
    if (!home) continue;
    const [hx, hy] = coords(home.access);
    // Shortlist the nearest workplaces with vacancies (Manhattan distance
    // between entrances); pick among them, favouring the closest.
    const shortlist: { w: number; d: number }[] = [];
    for (let w = 0; w < workplaces.length; w++) {
      if ((vacancies[w] as number) <= 0) continue;
      const [wx, wy] = coords((workplaces[w] as (typeof workplaces)[number]).access);
      const d = Math.abs(wx - hx) + Math.abs(wy - hy);
      if (shortlist.length < JOB_SHORTLIST || d < (shortlist[shortlist.length - 1] as { d: number }).d) {
        shortlist.push({ w, d });
        shortlist.sort((a, b) => a.d - b.d || a.w - b.w);
        if (shortlist.length > JOB_SHORTLIST) shortlist.pop();
      }
    }
    if (shortlist.length === 0) continue; // no vacancies left: unemployed
    const pickIndex = Math.min(shortlist.length - 1, Math.floor(rng.next() ** 2 * shortlist.length));
    const best = (shortlist[pickIndex] as { w: number }).w;
    const work = workplaces[best] as (typeof workplaces)[number];
    const shift = shiftFor(work.kind as WorkplaceKind, rng);
    const routeTiles = routing.routeBetween(c.homeId, work.id).length;
    const lead = Math.ceil((routeTiles - 1) / c.speed) + rng.int(5, 21);
    const jitter = rng.int(MIN_JITTER, MAX_JITTER + 1);
    // The schedule requires departure → end of shift to fit within a day
    // (see `activeShiftStart`). On large maps a walk can be too long for
    // that; such a job is declined and the citizen stays unemployed. The
    // check comes after the random draws so that every other citizen's draws
    // are unchanged.
    if (lead + MAX_JITTER + shift.shiftLength >= MINUTES_PER_DAY) continue;
    vacancies[best] = (vacancies[best] as number) - 1;
    c.workId = work.id;
    c.shiftStart = shift.shiftStart;
    c.shiftLength = shift.shiftLength;
    c.workdays = shift.workdays;
    c.routeTiles = routeTiles;
    c.lead = lead;
    c.jitter = jitter;
    c.activity = isWorkTime(c, t0.minuteOfWeek) ? 'work' : 'home';
  }

  return citizens;
}
