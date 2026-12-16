/**
 * Read-only queries over simulation state, for renderers and UI. Nothing here
 * mutates state.
 */
import { hashString } from './core/rng';
import type { Building, Citizen, SimState } from './core/types';
import type { DerivedIndex } from './derived';

export interface Point {
  x: number;
  y: number;
}

function tileCenter(tile: number, width: number): Point {
  const x = tile % width;
  return { x: x + 0.5, y: (tile - x) / width + 0.5 };
}

/**
 * Continuous map position of a citizen, in tile units.
 * `alpha` (0..1) extrapolates movement within the current tick for smooth
 * rendering between ticks; it never affects the simulation.
 */
export function citizenPosition(state: SimState, derived: DerivedIndex, c: Citizen, alpha = 0): Point {
  const { world } = state;
  if (c.activity === 'home' || c.activity === 'work') {
    const b = world.buildings[c.activity === 'home' ? c.homeId : c.workId] as Building;
    const h = hashString(String(c.id));
    return { x: b.x + 0.15 + ((h & 0xff) / 255) * (b.w - 0.3), y: b.y + 0.15 + (((h >>> 8) & 0xff) / 255) * (b.h - 0.3) };
  }
  const route = derived.routing.routeBetween(c.homeId, c.workId);
  const last = route.length - 1;
  const travelled = Math.min(last, c.progress + c.speed * alpha);
  const p = c.activity === 'toWork' ? travelled : last - travelled;
  const i0 = Math.max(0, Math.min(last, Math.floor(p)));
  const i1 = Math.min(last, i0 + 1);
  const f = p - i0;
  const a = tileCenter(route[i0] as number, world.width);
  const b = tileCenter(route[i1] as number, world.width);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

export function buildingAtPoint(state: SimState, x: number, y: number): Building | null {
  const { world } = state;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return null;
  const id = world.buildingAt[ty * world.width + tx] ?? -1;
  return id >= 0 ? (world.buildings[id] ?? null) : null;
}

export interface BuildingReport {
  building: Building;
  residents: number;
  workers: number;
  present: number;
}

export function buildingReport(state: SimState, id: number): BuildingReport | null {
  const building = state.world.buildings[id];
  if (!building) return null;
  let residents = 0;
  let workers = 0;
  for (const c of state.citizens) {
    if (c.homeId === id) residents++;
    if (c.workId === id) workers++;
  }
  return { building, residents, workers, present: state.stats.presentByBuilding[id] ?? 0 };
}
