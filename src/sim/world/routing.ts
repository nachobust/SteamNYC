/**
 * Static shortest-path routing over the road grid.
 *
 * v0.1 scope: unweighted breadth-first search on road tiles, one BFS tree per
 * destination tile, cached. Routes are a pure function of the world, so they
 * are *derived* data: they are not stored in the simulation state and are
 * rebuilt after a snapshot is restored. Congestion, travel modes and dynamic
 * re-routing are roadmap items.
 */
import { Tile, type World } from '../core/types';
import { neighbours4 } from './cityGen';

const UNVISITED = -2;
const ROOT = -1;

export class RoutingIndex {
  private readonly trees = new Map<number, Int32Array>();
  private readonly routes = new Map<number, Int32Array>();

  constructor(private readonly world: World) {}

  /** BFS tree rooted at `dest`: `next[i]` is the next tile from `i` towards `dest`. */
  private treeTo(dest: number): Int32Array {
    const cached = this.trees.get(dest);
    if (cached) return cached;
    const { tiles, width, height } = this.world;
    const next = new Int32Array(tiles.length).fill(UNVISITED);
    if (tiles[dest] !== Tile.Road) throw new Error(`Route destination ${dest} is not a road tile`);
    next[dest] = ROOT;
    const queue: number[] = [dest];
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] as number;
      for (const n of neighbours4(i, width, height)) {
        if (next[n] === UNVISITED && tiles[n] === Tile.Road) {
          next[n] = i;
          queue.push(n);
        }
      }
    }
    this.trees.set(dest, next);
    return next;
  }

  /** Road tiles from `from` to `to`, both inclusive. Throws if unreachable. */
  route(from: number, to: number): Int32Array {
    const key = from * this.world.tiles.length + to;
    const cached = this.routes.get(key);
    if (cached) return cached;
    const tree = this.treeTo(to);
    if (tree[from] === UNVISITED) throw new Error(`No road route from ${from} to ${to}`);
    const path: number[] = [from];
    let cur = from;
    while (cur !== to) {
      cur = tree[cur] as number;
      path.push(cur);
    }
    const result = Int32Array.from(path);
    this.routes.set(key, result);
    return result;
  }

  /** Route between the access tiles of two buildings. */
  routeBetween(fromBuilding: number, toBuilding: number): Int32Array {
    const a = this.world.buildings[fromBuilding];
    const b = this.world.buildings[toBuilding];
    if (!a || !b) throw new Error(`Unknown building ${fromBuilding} or ${toBuilding}`);
    return this.route(a.access, b.access);
  }

  get cachedRouteCount(): number {
    return this.routes.size;
  }
}
