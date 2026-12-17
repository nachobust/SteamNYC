/**
 * Public API of the simulation package. The UI and renderer import from here
 * only; nothing in `src/sim` may import from `src/render`, `src/ui` or `src/app`,
 * or touch the DOM.
 */
export * from './core/clock';
export * from './core/types';
export { Rng, deriveSeed, hashString, type RngState } from './core/rng';
export { fingerprint } from './core/hash';
export type { System, SystemProfiler, TickContext, TickInfo, TickObserver } from './core/system';
export { ENGINE_NAME, ENGINE_VERSION } from './core/version';
export type { DerivedIndex } from './derived';
export {
  Simulation,
  createInitialState,
  defaultSystems,
  SNAPSHOT_FORMAT,
  type RestoreOptions,
  type SimSnapshot,
  type SnapshotMeta,
} from './simulation';
export { validateState } from './validate';
export { citizenPosition, buildingAtPoint, buildingReport, type BuildingReport, type Point } from './queries';
export { HOURLY_SAMPLES_KEPT } from './systems/stats';
