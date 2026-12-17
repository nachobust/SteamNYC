/**
 * Core data model of the simulation.
 *
 * Everything reachable from {@link SimState} is plain, JSON-serialisable data.
 * It is the single authoritative description of the city at a given tick:
 * snapshots, hashes and determinism checks all operate on it. Data that can be
 * recomputed from the state (e.g. road routes) lives in the derived index
 * instead (see `derived.ts`).
 */
import type { ClockState } from './clock';
import type { RngState } from './rng';

/** Tile kinds of the city grid. Stored as small integers in `World.tiles`. */
export const Tile = {
  Water: 0,
  Land: 1,
  Road: 2,
  Park: 3,
  Lot: 4,
} as const;
export type TileKind = (typeof Tile)[keyof typeof Tile];

export type BuildingKind = 'residential' | 'commercial' | 'factory' | 'power';
export const BUILDING_KINDS: readonly BuildingKind[] = ['residential', 'commercial', 'factory', 'power'];
export type WorkplaceKind = Exclude<BuildingKind, 'residential'>;

export interface Building {
  id: number;
  kind: BuildingKind;
  name: string;
  address: string;
  /** Footprint, in tiles. */
  x: number;
  y: number;
  w: number;
  h: number;
  floors: number;
  /** Tile index of the road tile this building is entered from. */
  access: number;
  /** Number of citizens it can house (residential only, else 0). */
  housing: number;
  /** Number of jobs it offers (workplaces only, else 0). */
  jobs: number;
}

export interface World {
  width: number;
  height: number;
  /** Row-major `TileKind` per tile. */
  tiles: number[];
  /** Row-major building id per tile, or -1. */
  buildingAt: number[];
  buildings: Building[];
  /** x coordinates of north–south avenues. */
  avenues: number[];
  /** y coordinates of east–west streets. */
  streets: number[];
}

export type Activity = 'home' | 'toWork' | 'work' | 'toHome';

export interface Citizen {
  id: number;
  homeId: number;
  /** Workplace building id, or -1 when unemployed. */
  workId: number;
  /** Walking speed in tiles per minute. */
  speed: number;
  /** Shift start, minute of day. */
  shiftStart: number;
  /** Shift length in minutes. */
  shiftLength: number;
  /** Bitmask of working days, bit 0 = Monday … bit 6 = Sunday. */
  workdays: number;
  /** Planned departure lead time before the shift starts, in minutes. */
  lead: number;
  /** Today's personal deviation from the planned departure, in minutes. */
  jitter: number;
  /** Number of road tiles on the home↔work route (≥ 1). 0 if unemployed. */
  routeTiles: number;
  activity: Activity;
  /** Tiles travelled along the current route; meaningful while commuting. */
  progress: number;
}

export interface HourlySample {
  tick: number;
  commuting: number;
  atWork: number;
  atHome: number;
}

export interface DailyLedger {
  commutesCompleted: number;
  arrivalsAtWork: number;
  lateArrivals: number;
}

export interface StatsState {
  population: number;
  employed: number;
  unemployed: number;
  atHome: number;
  atWork: number;
  commuting: number;
  housingCapacity: number;
  jobCapacity: number;
  buildingsByKind: Record<BuildingKind, number>;
  /** Citizens currently inside each building, indexed by building id. */
  presentByBuilding: number[];
  today: DailyLedger;
  yesterday: DailyLedger | null;
  /** Most recent hourly samples, oldest first (bounded length). */
  hourly: HourlySample[];
}

export interface SimConfig {
  seed: number;
  /** Requested population; clamped to housing capacity. */
  population: number;
  mapWidth: number;
  mapHeight: number;
  powerStations: number;
}

export const DEFAULT_CONFIG: SimConfig = {
  seed: 1890,
  population: 2500,
  mapWidth: 64,
  mapHeight: 220,
  powerStations: 6,
};

export interface SimState {
  schemaVersion: 1;
  config: SimConfig;
  clock: ClockState;
  world: World;
  citizens: Citizen[];
  /** One RNG stream per system id (plus any init streams kept for reference). */
  rng: Record<string, RngState>;
  stats: StatsState;
}

/**
 * Payloads of the events systems emit during a tick, keyed by event type.
 *
 * This is an interface (not a closed union) so that a future module can add
 * its own events without editing this file, through declaration merging:
 *
 * ```ts
 * declare module '../core/types' {
 *   interface SimEventMap {
 *     'steam.pressureLow': { nodeId: number; pressure: number };
 *   }
 * }
 * ```
 *
 * Event types are namespaced `<module>.<event>`. Payloads must be plain,
 * JSON-serialisable data (a future event log will persist them).
 */
export interface SimEventMap {
  'citizen.arrived': { citizenId: number; destination: 'work' | 'home'; late: boolean };
  'citizen.departed': { citizenId: number; destination: 'work' | 'home' };
  'clock.dayStarted': { dayIndex: number };
}

export type SimEventType = keyof SimEventMap;

/** Discriminated union of every event, derived from {@link SimEventMap}. */
export type SimEvent = { [K in SimEventType]: { type: K } & SimEventMap[K] }[SimEventType];

/** The event of one specific type, e.g. `EventOf<'citizen.arrived'>`. */
export type EventOf<K extends SimEventType> = Extract<SimEvent, { type: K }>;
