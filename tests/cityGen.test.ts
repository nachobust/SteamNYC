import { describe, expect, it } from 'vitest';
import { Tile, type World } from '../src/sim';
import { generateWorld, neighbours4 } from '../src/sim/world/cityGen';

function roadComponents(world: World): number {
  const seen = new Set<number>();
  let components = 0;
  world.tiles.forEach((t, start) => {
    if (t !== Tile.Road || seen.has(start)) return;
    components++;
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const i = queue.pop() as number;
      for (const n of neighbours4(i, world.width, world.height)) {
        if (world.tiles[n] === Tile.Road && !seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
  });
  return components;
}

describe('city generation', () => {
  const world = generateWorld(1890, 64, 220, 6);

  it('is surrounded by water', () => {
    for (let x = 0; x < world.width; x++) {
      expect(world.tiles[x]).toBe(Tile.Water);
      expect(world.tiles[(world.height - 1) * world.width + x]).toBe(Tile.Water);
    }
    for (let y = 0; y < world.height; y++) {
      expect(world.tiles[y * world.width]).toBe(Tile.Water);
      expect(world.tiles[y * world.width + world.width - 1]).toBe(Tile.Water);
    }
  });

  it('has a single connected road network', () => {
    expect(roadComponents(world)).toBe(1);
  });

  it('contains every building kind and a park', () => {
    const kinds = new Set(world.buildings.map((b) => b.kind));
    expect([...kinds].sort()).toEqual(['commercial', 'factory', 'power', 'residential']);
    expect(world.tiles.some((t) => t === Tile.Park)).toBe(true);
  });

  it('places between one and the requested number of power stations', () => {
    const stations = world.buildings.filter((b) => b.kind === 'power');
    expect(stations.length).toBeGreaterThan(0);
    expect(stations.length).toBeLessThanOrEqual(6);
  });

  it('gives every building a road entrance next to it', () => {
    for (const b of world.buildings) {
      expect(world.tiles[b.access]).toBe(Tile.Road);
      const adjacent = neighbours4(b.access, world.width, world.height).some((n) => world.buildingAt[n] === b.id);
      expect(adjacent).toBe(true);
    }
  });

  it('is longer north–south than east–west, like Manhattan', () => {
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    world.tiles.forEach((t, i) => {
      if (t === Tile.Water) return;
      const x = i % world.width;
      const y = Math.floor(i / world.width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    });
    expect(maxY - minY).toBeGreaterThan(3 * (maxX - minX));
  });

  it('rejects maps too small to hold a city', () => {
    expect(() => generateWorld(1, 10, 10, 1)).toThrow();
  });
});
