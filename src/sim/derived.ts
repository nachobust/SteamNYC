/**
 * Derived indexes: data that is a pure function of {@link SimState} and is
 * therefore never stored in it. Rebuilt from scratch whenever a simulation is
 * created or restored from a snapshot. Future spatial indexes belong here.
 */
import type { World } from './core/types';
import { RoutingIndex } from './world/routing';

export interface DerivedIndex {
  readonly routing: RoutingIndex;
}

export function buildDerived(world: World): DerivedIndex {
  return { routing: new RoutingIndex(world) };
}
