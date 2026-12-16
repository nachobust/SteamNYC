/**
 * State invariants. `validateState` returns a list of human-readable
 * violations (empty when the state is consistent). Used by the test-suite and
 * by the dashboard's integrity indicator.
 */
import { MINUTES_PER_DAY } from './core/clock';
import { Tile, type SimState } from './core/types';
import { MAX_JITTER } from './systems/schedule';
import type { DerivedIndex } from './derived';
import { computeAggregates } from './systems/stats';
import { neighbours4 } from './world/cityGen';

const MAX_REPORTED = 25;

export function validateState(state: SimState, derived?: DerivedIndex): string[] {
  const errors: string[] = [];
  const fail = (msg: string) => {
    if (errors.length < MAX_REPORTED) errors.push(msg);
  };
  const { world, citizens, stats } = state;
  const { width, height, tiles, buildingAt, buildings } = world;

  // Clock ------------------------------------------------------------------
  if (!Number.isInteger(state.clock.tick) || state.clock.tick < 0) fail(`invalid tick ${state.clock.tick}`);

  // World ------------------------------------------------------------------
  if (tiles.length !== width * height) fail('tiles length does not match map size');
  if (buildingAt.length !== width * height) fail('buildingAt length does not match map size');

  const covered = new Array<number>(tiles.length).fill(-1);
  buildings.forEach((b, i) => {
    if (b.id !== i) fail(`building ${i} has id ${b.id}`);
    if (b.w < 1 || b.h < 1) fail(`building ${b.id} has empty footprint`);
    if (b.kind === 'residential' ? b.housing <= 0 || b.jobs !== 0 : b.jobs <= 0 || b.housing !== 0) {
      fail(`building ${b.id} (${b.kind}) has inconsistent capacity`);
    }
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) {
          fail(`building ${b.id} lies outside the map`);
          continue;
        }
        const t = y * width + x;
        if (covered[t] !== -1) fail(`buildings ${covered[t]} and ${b.id} overlap at (${x},${y})`);
        covered[t] = b.id;
        if (tiles[t] !== Tile.Lot) fail(`building ${b.id} stands on non-lot tile at (${x},${y})`);
        if (buildingAt[t] !== b.id) fail(`buildingAt mismatch at (${x},${y})`);
      }
    }
    if (tiles[b.access] !== Tile.Road) fail(`building ${b.id} access tile is not a road`);
    const touches = neighbours4(b.access, width, height).some((n) => buildingAt[n] === b.id);
    if (!touches) fail(`building ${b.id} access tile is not adjacent to it`);
  });
  for (let t = 0; t < tiles.length; t++) {
    if (tiles[t] === Tile.Lot && covered[t] === -1) fail(`lot tile ${t} has no building`);
    if (buildingAt[t] !== covered[t]) fail(`buildingAt[${t}] is stale`);
  }

  // Citizens ---------------------------------------------------------------
  const residents = new Array<number>(buildings.length).fill(0);
  const workers = new Array<number>(buildings.length).fill(0);
  citizens.forEach((c, i) => {
    if (c.id !== i) fail(`citizen ${i} has id ${c.id}`);
    const home = buildings[c.homeId];
    if (!home || home.kind !== 'residential') fail(`citizen ${c.id} has invalid home ${c.homeId}`);
    else residents[c.homeId] = (residents[c.homeId] ?? 0) + 1;

    if (c.workId < 0) {
      if (c.activity !== 'home') fail(`unemployed citizen ${c.id} is ${c.activity}`);
      if (c.routeTiles !== 0) fail(`unemployed citizen ${c.id} has a route`);
      return;
    }
    const work = buildings[c.workId];
    if (!work || work.jobs <= 0) fail(`citizen ${c.id} has invalid workplace ${c.workId}`);
    else workers[c.workId] = (workers[c.workId] ?? 0) + 1;
    if (c.routeTiles < 1) fail(`citizen ${c.id} has empty route`);
    if (c.speed <= 0) fail(`citizen ${c.id} has non-positive speed`);
    // The schedule only looks at yesterday/today/tomorrow: windows must fit in a day.
    if (c.lead + MAX_JITTER + c.shiftLength >= MINUTES_PER_DAY) fail(`citizen ${c.id} work window exceeds a day`);
    const commuting = c.activity === 'toWork' || c.activity === 'toHome';
    if (commuting && (c.progress < 0 || c.progress >= c.routeTiles - 1)) {
      fail(`citizen ${c.id} progress ${c.progress} outside route of ${c.routeTiles} tiles`);
    }
    if (!commuting && c.progress !== 0) fail(`stationary citizen ${c.id} has progress ${c.progress}`);
    if (derived && work && home) {
      const route = derived.routing.routeBetween(c.homeId, c.workId);
      if (route.length !== c.routeTiles) fail(`citizen ${c.id} routeTiles ${c.routeTiles} ≠ route ${route.length}`);
    }
  });
  buildings.forEach((b) => {
    if ((residents[b.id] ?? 0) > b.housing) fail(`building ${b.id} over-occupied: ${residents[b.id]}/${b.housing}`);
    if ((workers[b.id] ?? 0) > b.jobs) fail(`building ${b.id} over-staffed: ${workers[b.id]}/${b.jobs}`);
  });

  // Stats ------------------------------------------------------------------
  const ref = computeAggregates(world, citizens);
  for (const key of ['population', 'employed', 'unemployed', 'atHome', 'atWork', 'commuting', 'housingCapacity', 'jobCapacity'] as const) {
    if (stats[key] !== ref[key]) fail(`stats.${key} = ${stats[key]}, recount = ${ref[key]}`);
  }
  if (stats.employed + stats.unemployed !== stats.population) fail('employed + unemployed ≠ population');
  if (stats.atHome + stats.atWork + stats.commuting !== stats.population) fail('activity counts do not sum to population');
  if (JSON.stringify(stats.buildingsByKind) !== JSON.stringify(ref.buildingsByKind)) fail('stats.buildingsByKind is stale');
  if (stats.presentByBuilding.length !== buildings.length) fail('stats.presentByBuilding has wrong length');
  else if (stats.presentByBuilding.some((v, i) => v !== ref.presentByBuilding[i])) fail('stats.presentByBuilding is stale');
  if (stats.today.lateArrivals > stats.today.arrivalsAtWork) fail('more late arrivals than arrivals');
  if (stats.today.arrivalsAtWork > stats.today.commutesCompleted) fail('more work arrivals than commutes');

  return errors;
}
