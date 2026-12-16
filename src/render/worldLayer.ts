/**
 * Static world drawing: water, coastline engraving, roads, park and buildings.
 *
 * Coordinates are tiles. The caller sets the canvas transform; `px` is the size
 * of one screen pixel in tile units, so strokes stay crisp at any zoom. The
 * same code draws the cached overview layer and the live close-up view.
 */
import { Tile, type World } from '../sim';
import { BUILDING_FILL, PALETTE } from './palette';

/** Small integer hash for deterministic decoration (rendering only). */
export function decorHash(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

export interface Region {
  x0: number;
  y0: number;
  x1: number; // exclusive
  y1: number; // exclusive
}

export function clampRegion(world: World, x0: number, y0: number, x1: number, y1: number): Region {
  return {
    x0: Math.max(0, Math.floor(x0)),
    y0: Math.max(0, Math.floor(y0)),
    x1: Math.min(world.width, Math.ceil(x1)),
    y1: Math.min(world.height, Math.ceil(y1)),
  };
}

export function drawWorldRegion(ctx: CanvasRenderingContext2D, world: World, r: Region, px: number): void {
  const { width, tiles } = world;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= world.height ? Tile.Water : tiles[y * width + x]);

  // Ground, batched by colour (one path per colour avoids seams).
  const paths = { water: new Path2D(), land: new Path2D(), road: new Path2D(), park: new Path2D() };
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const t = tiles[y * width + x];
      const p =
        t === Tile.Water ? paths.water : t === Tile.Road ? paths.road : t === Tile.Park ? paths.park : paths.land;
      p.rect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = PALETTE.water;
  ctx.fill(paths.water);
  ctx.fillStyle = PALETTE.land;
  ctx.fill(paths.land);
  ctx.fillStyle = PALETTE.road;
  ctx.fill(paths.road);
  ctx.fillStyle = PALETTE.park;
  ctx.fill(paths.park);

  // Engraved coastline: three fading lines offset into the water.
  ctx.strokeStyle = PALETTE.waterInk;
  ctx.lineWidth = Math.max(px, 0.06);
  for (let k = 1; k <= 3; k++) {
    const off = k * 0.22;
    ctx.globalAlpha = 0.5 / k;
    ctx.beginPath();
    for (let y = r.y0; y < r.y1; y++) {
      for (let x = r.x0; x < r.x1; x++) {
        if (at(x, y) !== Tile.Water) continue;
        if (at(x, y - 1) !== Tile.Water) { ctx.moveTo(x, y + off); ctx.lineTo(x + 1, y + off); }
        if (at(x, y + 1) !== Tile.Water) { ctx.moveTo(x, y + 1 - off); ctx.lineTo(x + 1, y + 1 - off); }
        if (at(x - 1, y) !== Tile.Water) { ctx.moveTo(x + off, y); ctx.lineTo(x + off, y + 1); }
        if (at(x + 1, y) !== Tile.Water) { ctx.moveTo(x + 1 - off, y); ctx.lineTo(x + 1 - off, y + 1); }
      }
    }
    ctx.stroke();
  }

  // Wave strokes in open water.
  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const i = y * width + x;
      if (tiles[i] !== Tile.Water || decorHash(i) % 7 !== 0) continue;
      const ox = x + ((decorHash(i + 1) % 100) / 100) * 0.5;
      const oy = y + 0.5;
      ctx.moveTo(ox, oy);
      ctx.quadraticCurveTo(ox + 0.25, oy - 0.18, ox + 0.5, oy);
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Stipple on vacant land, trees in the park.
  const speckles = new Path2D();
  const trees = new Path2D();
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const i = y * width + x;
      const t = tiles[i];
      const h = decorHash(i * 3 + 7);
      if (t === Tile.Land) {
        speckles.rect(x + (h % 10) / 10, y + ((h >>> 8) % 10) / 10, 0.08, 0.08);
      } else if (t === Tile.Park) {
        for (let k = 0; k < 2; k++) {
          const hx = decorHash(h + k);
          const tx = x + 0.2 + (hx % 60) / 100;
          const ty = y + 0.2 + ((hx >>> 8) % 60) / 100;
          trees.moveTo(tx + 0.2, ty);
          trees.arc(tx, ty, 0.2, 0, Math.PI * 2);
        }
      }
    }
  }
  ctx.fillStyle = PALETTE.landSpeckle;
  ctx.fill(speckles);
  ctx.fillStyle = PALETTE.parkTree;
  ctx.fill(trees);

  // Buildings.
  const inset = 0.09;
  for (const b of world.buildings) {
    if (b.x + b.w < r.x0 || b.y + b.h < r.y0 || b.x > r.x1 || b.y > r.y1) continue;
    const x = b.x + inset;
    const y = b.y + inset;
    const w = b.w - inset * 2;
    const h = b.h - inset * 2;
    ctx.fillStyle = BUILDING_FILL[b.kind];
    ctx.fillRect(x, y, w, h);
    // Relief: light top-left, dark bottom-right; taller buildings cast more shade.
    const relief = Math.min(0.22, 0.05 + b.floors * 0.025);
    ctx.fillStyle = 'rgba(255, 240, 200, 0.28)';
    ctx.fillRect(x, y, w, relief);
    ctx.fillRect(x, y, relief, h);
    ctx.fillStyle = 'rgba(20, 10, 0, 0.35)';
    ctx.fillRect(x, y + h - relief, w, relief);
    ctx.fillRect(x + w - relief, y, relief, h);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = Math.max(px, 0.05);
    ctx.strokeRect(x, y, w, h);

    if (b.kind === 'power') drawGear(ctx, b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.36, px);
    else if (b.kind === 'factory') {
      // Chimney stacks.
      ctx.fillStyle = '#2a2724';
      const stacks = Math.max(1, Math.floor(b.w / 2));
      for (let s = 0; s < stacks; s++) ctx.fillRect(b.x + 0.35 + s * 2, b.y + 0.2, 0.28, 0.28);
    }
  }
}

function drawGear(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, px: number): void {
  const teeth = 10;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.78;
    const a2 = a + Math.PI / (teeth * 2);
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    ctx.lineTo(cx + Math.cos(a2) * rr, cy + Math.sin(a2) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = '#d4a548';
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = Math.max(px, 0.05);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.ink;
  ctx.fill();
}

/** Large engraved labels for rivers and the park, in world units. */
export function drawWorldLabels(ctx: CanvasRenderingContext2D, world: World): void {
  const { width, height } = world;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PALETTE.waterLabel;
  ctx.font = 'italic 2.6px "IM Fell English", Georgia, serif';
  const label = (text: string, x: number, y: number, angle: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillText(text.split('').join(' '), 0, 0);
    ctx.restore();
  };
  label('HUDSON  RIVER', 3.4, height * 0.42, -Math.PI / 2);
  label('EAST  RIVER', width - 3.4, height * 0.55, Math.PI / 2);
  ctx.font = 'italic 2.2px "IM Fell English", Georgia, serif';
  label('UPPER  BAY', width * 0.25, height - 6, 0);

  // Central Park: find the park's bounding box.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < world.tiles.length; i++) {
    if (world.tiles[i] !== Tile.Park) continue;
    const x = i % width;
    const y = (i - x) / width;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  if (x1 > x0) {
    ctx.fillStyle = 'rgba(36, 30, 14, 0.62)';
    ctx.font = 'italic 1.5px "IM Fell English", Georgia, serif';
    label('CENTRAL  PARK', (x0 + x1) / 2, (y0 + y1) / 2, -Math.PI / 2);
  }
  ctx.restore();
}
