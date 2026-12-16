/**
 * Procedural generation of a Manhattan-like island city.
 *
 * Pipeline (all steps deterministic for a given seed):
 *   1. island shoreline from smoothed 1-D noise, tapering to a southern tip;
 *   2. a regular grid of north–south avenues and closely spaced east–west streets;
 *   3. a central park carved out of the grid;
 *   4. pruning of road fragments not connected to the main network;
 *   5. block-level zoning (residential, commercial, factory) and waterfront
 *      steam power stations;
 *   6. subdivision of blocks into building lots, each with road access.
 */
import { Rng, deriveSeed } from '../core/rng';
import { Tile, type Building, type BuildingKind, type World } from '../core/types';
import { avenueName, buildingName, streetName } from './naming';

export const AVENUE_SPACING = 7;
export const STREET_SPACING = 3;
const MARGIN = 2;

interface Rect {
  x0: number;
  y0: number;
  x1: number; // inclusive
  y1: number; // inclusive
}

/** Smooth 1-D value noise in [-1, 1] using cosine interpolation. */
function smoothNoise(rng: Rng, length: number, step: number): number[] {
  const points: number[] = [];
  for (let i = 0; i <= Math.ceil(length / step) + 1; i++) points.push(rng.range(-1, 1));
  const out: number[] = [];
  for (let i = 0; i < length; i++) {
    const k = Math.floor(i / step);
    const f = (i % step) / step;
    const w = (1 - Math.cos(f * Math.PI)) / 2;
    out.push((points[k] ?? 0) * (1 - w) + (points[k + 1] ?? 0) * w);
  }
  return out;
}

/** Positions p = origin + k*spacing covering [-spacing, size + spacing]. */
function gridLines(origin: number, spacing: number, size: number): number[] {
  const lines: number[] = [];
  let p = origin - Math.ceil((origin + spacing) / spacing) * spacing;
  while (p <= size + spacing) {
    lines.push(p);
    p += spacing;
  }
  return lines;
}

export function generateWorld(seed: number, width: number, height: number, powerStations: number): World {
  if (width < 24 || height < 48) throw new Error(`Map too small: ${width}x${height}`);
  const rng = Rng.fromSeed(deriveSeed(seed, 'world'));
  const size = width * height;
  const tiles: number[] = new Array<number>(size).fill(Tile.Water);
  const idx = (x: number, y: number) => y * width + x;
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;

  // 1. Shoreline ------------------------------------------------------------
  const cx = Math.floor(width / 2);
  const baseHalf = Math.floor(width * 0.36);
  const westNoise = smoothNoise(rng, height, 14);
  const eastNoise = smoothNoise(rng, height, 14);
  for (let y = MARGIN; y < height - MARGIN; y++) {
    const t = y / (height - 1);
    const profile =
      t < 0.1 ? 0.62 + 3.8 * t : t > 0.74 ? Math.max(0.12, 1 - ((t - 0.74) / 0.26) * 0.92) : 1;
    const half = baseHalf * profile;
    const left = Math.max(MARGIN, Math.round(cx - half + (westNoise[y] ?? 0) * 2.2));
    const right = Math.min(width - 1 - MARGIN, Math.round(cx + half + (eastNoise[y] ?? 0) * 2.2));
    for (let x = left; x <= right; x++) tiles[idx(x, y)] = Tile.Land;
  }

  // 2. Grid ---------------------------------------------------------------
  const avenueLines = gridLines(cx, AVENUE_SPACING, width);
  const streetLines = gridLines(1, STREET_SPACING, height);
  const isAvenue = new Set(avenueLines);
  const isStreet = new Set(streetLines);

  // 3. Central park: between Fifth Avenue and two avenues west, ~20%–33% down.
  const parkTop = streetLines.find((y) => y >= Math.floor(height * 0.2)) ?? 0;
  const parkBottom = [...streetLines].reverse().find((y) => y <= Math.floor(height * 0.33)) ?? 0;
  const park: Rect = { x0: cx - 2 * AVENUE_SPACING + 1, y0: parkTop + 1, x1: cx - 1, y1: parkBottom - 1 };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = idx(x, y);
      if (tiles[i] !== Tile.Land) continue;
      if (x >= park.x0 && x <= park.x1 && y >= park.y0 && y <= park.y1) tiles[i] = Tile.Park;
      else if (isAvenue.has(x) || isStreet.has(y)) tiles[i] = Tile.Road;
    }
  }

  // 4. Keep only the largest connected road component ----------------------
  pruneRoads(tiles, width, height);

  // Distance (in tiles) from every tile to the nearest water tile.
  const distToWater = waterDistance(tiles, width, height);

  // 5. Blocks and zoning --------------------------------------------------
  const blocks: Rect[] = [];
  for (let a = 0; a + 1 < avenueLines.length; a++) {
    for (let s = 0; s + 1 < streetLines.length; s++) {
      const r: Rect = {
        x0: Math.max(0, (avenueLines[a] as number) + 1),
        x1: Math.min(width - 1, (avenueLines[a + 1] as number) - 1),
        y0: Math.max(0, (streetLines[s] as number) + 1),
        y1: Math.min(height - 1, (streetLines[s + 1] as number) - 1),
      };
      if (r.x0 <= r.x1 && r.y0 <= r.y1) blocks.push(r);
    }
  }

  const landTilesOf = (r: Rect): number[] => {
    const out: number[] = [];
    for (let y = r.y0; y <= r.y1; y++)
      for (let x = r.x0; x <= r.x1; x++) if (tiles[idx(x, y)] === Tile.Land) out.push(idx(x, y));
    return out;
  };

  // Waterfront blocks that are entirely land are candidates for power stations,
  // chosen one per north–south band so stations are spread across the city.
  const candidates = blocks.filter((r) => {
    const land = landTilesOf(r);
    const area = (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
    return land.length === area && area >= 8 && Math.min(...land.map((i) => distToWater[i] ?? 99)) <= 2;
  });
  const powerBlocks = new Set<Rect>();
  if (candidates.length > 0 && powerStations > 0) {
    const ys = candidates.map((r) => r.y0);
    const minY = Math.min(...ys);
    const span = Math.max(...ys) - minY + 1;
    for (let band = 0; band < powerStations; band++) {
      const lo = minY + (span * band) / powerStations;
      const hi = minY + (span * (band + 1)) / powerStations;
      const inBand = candidates.filter((r) => r.y0 >= lo && r.y0 < hi);
      if (inBand.length > 0) powerBlocks.add(rng.pick(inBand));
    }
  }

  // 6. Lots ------------------------------------------------------------------
  const buildingAt: number[] = new Array<number>(size).fill(-1);
  const buildings: Building[] = [];
  const streetRank = new Map<number, number>();
  [...streetLines].sort((a, b) => b - a).forEach((y, rank) => streetRank.set(y, rank));

  const accessFor = (x: number, y: number, w: number, h: number): number => {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const neighbours: [number, number][] = [
          [xx, yy - 1], [xx, yy + 1], [xx - 1, yy], [xx + 1, yy],
        ];
        for (const [nx, ny] of neighbours) {
          if (!inBounds(nx, ny)) continue;
          if (nx >= x && nx < x + w && ny >= y && ny < y + h) continue;
          if (tiles[idx(nx, ny)] === Tile.Road) return idx(nx, ny);
        }
      }
    }
    return -1;
  };

  const addressFor = (access: number, id: number): string => {
    const ax = access % width;
    const ay = Math.floor(access / width);
    if (isStreet.has(ay)) {
      const number = Math.abs(ax - cx) * 12 + 2 + (id % 2);
      return `${number} ${streetName(streetRank.get(ay) ?? 0, ax >= cx)}`;
    }
    const number = (height - ay) * 6 + 1 + (id % 2);
    return `${number} ${avenueName(ax, cx, AVENUE_SPACING)}`;
  };

  let powerCount = 0;
  const place = (kind: BuildingKind, x: number, y: number, w: number, h: number): boolean => {
    const access = accessFor(x, y, w, h);
    if (access < 0) return false;
    const id = buildings.length;
    const floors =
      kind === 'residential' ? rng.int(3, 7)
        : kind === 'commercial' ? rng.int(2, 6)
          : kind === 'factory' ? rng.int(1, 4)
            : 2;
    const area = w * h;
    const housing = kind === 'residential' ? Math.ceil((area * floors) / 3) : 0;
    const jobs =
      kind === 'commercial' ? Math.ceil(area * floors * 0.24)
        : kind === 'factory' ? Math.ceil(area * floors * 0.7)
          : kind === 'power' ? 24 + area * 2
            : 0;
    if (kind === 'power') powerCount++;
    buildings.push({
      id,
      kind,
      name: buildingName(kind, rng, powerCount),
      address: addressFor(access, id),
      x, y, w, h, floors, access, housing, jobs,
    });
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        tiles[idx(xx, yy)] = Tile.Lot;
        buildingAt[idx(xx, yy)] = id;
      }
    return true;
  };

  const free = (x: number, y: number) => inBounds(x, y) && tiles[idx(x, y)] === Tile.Land;

  for (const block of blocks) {
    const land = landTilesOf(block);
    if (land.length === 0) continue;

    if (powerBlocks.has(block)) {
      place('power', block.x0, block.y0, block.x1 - block.x0 + 1, block.y1 - block.y0 + 1);
      continue;
    }

    const kind = zoneBlock(block, land, distToWater, cx, height, rng);
    const widths = kind === 'residential' ? [1, 1, 2] : kind === 'commercial' ? [1, 2, 2, 3] : [3, 4, 6];

    for (let y = block.y0; y <= block.y1; y++) {
      let x = block.x0;
      while (x <= block.x1) {
        if (!free(x, y)) {
          x++;
          continue;
        }
        let run = 0;
        while (x + run <= block.x1 && free(x + run, y)) run++;
        const w = Math.min(run, rng.pick(widths));
        // Factories prefer to span both rows of a block.
        let h = 1;
        if (kind === 'factory' && y + 1 <= block.y1) {
          let below = true;
          for (let k = 0; k < w; k++) if (!free(x + k, y + 1)) below = false;
          if (below) h = 2;
        }
        // A small share of lots deviates from the block's zoning (mixed use).
        const lotKind: BuildingKind =
          kind === 'residential' && rng.chance(0.06) ? 'commercial'
            : kind === 'commercial' && rng.chance(0.12) ? 'residential'
              : kind;
        place(lotKind, x, y, w, lotKind === 'factory' ? h : 1);
        x += w;
      }
    }
  }

  const avenues = avenueLines.filter((x) => x >= 0 && x < width && hasRoad(tiles, width, height, x, 'col'));
  const streets = streetLines.filter((y) => y >= 0 && y < height && hasRoad(tiles, width, height, y, 'row'));

  return { width, height, tiles, buildingAt, buildings, avenues, streets };
}

function zoneBlock(
  block: Rect,
  land: number[],
  distToWater: number[],
  cx: number,
  height: number,
  rng: Rng,
): BuildingKind {
  const avgDist = land.reduce((s, i) => s + (distToWater[i] ?? 0), 0) / land.length;
  const bx = (block.x0 + block.x1) / 2;
  const t = (block.y0 + block.y1) / 2 / height;

  let pFactory = avgDist <= 4 ? 0.55 : avgDist <= 7 ? 0.18 : 0.03;
  if (t < 0.15) pFactory *= 0.6;
  let pCommercial = 0.07;
  if (Math.abs(bx - cx) <= AVENUE_SPACING) pCommercial += 0.22; // along Fifth Avenue
  if (t > 0.8) pCommercial += 0.35; // downtown
  if (t > 0.38 && t < 0.52) pCommercial += 0.15; // midtown

  const r = rng.next();
  if (r < pFactory) return 'factory';
  if (r < pFactory + pCommercial) return 'commercial';
  return 'residential';
}

function hasRoad(tiles: number[], width: number, height: number, line: number, dir: 'row' | 'col'): boolean {
  const n = dir === 'row' ? width : height;
  for (let k = 0; k < n; k++) {
    const i = dir === 'row' ? line * width + k : k * width + line;
    if (tiles[i] === Tile.Road) return true;
  }
  return false;
}

function pruneRoads(tiles: number[], width: number, height: number): void {
  const comp: number[] = new Array<number>(tiles.length).fill(-1);
  const sizes: number[] = [];
  const queue: number[] = [];
  for (let start = 0; start < tiles.length; start++) {
    if (tiles[start] !== Tile.Road || comp[start] !== -1) continue;
    const c = sizes.length;
    let count = 0;
    comp[start] = c;
    queue.length = 0;
    queue.push(start);
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] as number;
      count++;
      for (const n of neighbours4(i, width, height)) {
        if (tiles[n] === Tile.Road && comp[n] === -1) {
          comp[n] = c;
          queue.push(n);
        }
      }
    }
    sizes.push(count);
  }
  if (sizes.length <= 1) return;
  let main = 0;
  for (let c = 1; c < sizes.length; c++) if ((sizes[c] ?? 0) > (sizes[main] ?? 0)) main = c;
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === Tile.Road && comp[i] !== main) tiles[i] = Tile.Land;
}

function waterDistance(tiles: number[], width: number, height: number): number[] {
  const dist: number[] = new Array<number>(tiles.length).fill(Infinity);
  const queue: number[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === Tile.Water) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q] as number;
    const d = (dist[i] as number) + 1;
    for (const n of neighbours4(i, width, height)) {
      if (d < (dist[n] as number)) {
        dist[n] = d;
        queue.push(n);
      }
    }
  }
  return dist;
}

/** 4-neighbourhood in fixed N, E, S, W order (order matters for determinism). */
export function neighbours4(i: number, width: number, height: number): number[] {
  const x = i % width;
  const y = (i - x) / width;
  const out: number[] = [];
  if (y > 0) out.push(i - width);
  if (x < width - 1) out.push(i + 1);
  if (y < height - 1) out.push(i + width);
  if (x > 0) out.push(i - 1);
  return out;
}
