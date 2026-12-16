/**
 * Statistics: aggregates recomputed from raw state every tick, plus a daily
 * ledger fed by events and a bounded hourly time series.
 *
 * Aggregates are deliberately recomputed rather than incrementally maintained
 * so they can never drift from the underlying state. `computeAggregates` is
 * also used by the state validator as the independent reference.
 */
import { MINUTES_PER_HOUR } from '../core/clock';
import type { System } from '../core/system';
import { type BuildingKind, type Citizen, type DailyLedger, type StatsState, type World } from '../core/types';

export const HOURLY_SAMPLES_KEPT = 48;

export type Aggregates = Omit<StatsState, 'today' | 'yesterday' | 'hourly'>;

export function emptyLedger(): DailyLedger {
  return { commutesCompleted: 0, arrivalsAtWork: 0, lateArrivals: 0 };
}

/**
 * Recount every aggregate from raw state. `reuse` lets the per-tick caller
 * recycle the previous `presentByBuilding` array instead of allocating.
 */
export function computeAggregates(world: World, citizens: readonly Citizen[], reuse?: number[]): Aggregates {
  const buildingsByKind = { residential: 0, commercial: 0, factory: 0, power: 0 } satisfies Record<BuildingKind, number>;
  let housingCapacity = 0;
  let jobCapacity = 0;
  for (const b of world.buildings) {
    buildingsByKind[b.kind]++;
    housingCapacity += b.housing;
    jobCapacity += b.jobs;
  }

  const presentByBuilding =
    reuse && reuse.length === world.buildings.length ? reuse.fill(0) : new Array<number>(world.buildings.length).fill(0);
  let employed = 0;
  let atHome = 0;
  let atWork = 0;
  let commuting = 0;
  for (const c of citizens) {
    if (c.workId >= 0) employed++;
    switch (c.activity) {
      case 'home':
        atHome++;
        presentByBuilding[c.homeId] = (presentByBuilding[c.homeId] ?? 0) + 1;
        break;
      case 'work':
        atWork++;
        presentByBuilding[c.workId] = (presentByBuilding[c.workId] ?? 0) + 1;
        break;
      default:
        commuting++;
    }
  }

  return {
    population: citizens.length,
    employed,
    unemployed: citizens.length - employed,
    atHome,
    atWork,
    commuting,
    housingCapacity,
    jobCapacity,
    buildingsByKind,
    presentByBuilding,
  };
}

export function initialStats(world: World, citizens: readonly Citizen[]): StatsState {
  return { ...computeAggregates(world, citizens), today: emptyLedger(), yesterday: null, hourly: [] };
}

export const statsSystem: System = {
  id: 'stats',
  update(ctx) {
    const { state, time } = ctx;
    const stats = state.stats;

    for (const e of ctx.events) {
      if (e.type === 'clock.dayStarted') {
        stats.yesterday = stats.today;
        stats.today = emptyLedger();
      }
    }
    for (const e of ctx.events) {
      if (e.type !== 'citizen.arrived') continue;
      stats.today.commutesCompleted++;
      if (e.destination === 'work') {
        stats.today.arrivalsAtWork++;
        if (e.late) stats.today.lateArrivals++;
      }
    }

    Object.assign(stats, computeAggregates(state.world, state.citizens, stats.presentByBuilding));

    if (time.minuteOfDay % MINUTES_PER_HOUR === 0) {
      stats.hourly.push({ tick: time.tick, commuting: stats.commuting, atWork: stats.atWork, atHome: stats.atHome });
      if (stats.hourly.length > HOURLY_SAMPLES_KEPT) stats.hourly.splice(0, stats.hourly.length - HOURLY_SAMPLES_KEPT);
    }
  },
};
