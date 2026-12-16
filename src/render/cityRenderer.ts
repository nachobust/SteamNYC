/**
 * Canvas renderer for the city. Reads simulation state; never mutates it.
 *
 * Layers, bottom to top:
 *   1. static world (cached bitmap when zoomed out, vector when zoomed in);
 *   2. day/night shading and lit windows (from citizens present at home);
 *   3. chimney smoke (power stations always, factories only while staffed);
 *   4. commuters;
 *   5. hover / selection outlines.
 */
import { citizenPosition, timeAt, type DerivedIndex, type SimState, type World } from '../sim';
import type { Camera } from './camera';
import { PALETTE } from './palette';
import { clampRegion, drawWorldLabels, drawWorldRegion } from './worldLayer';

export interface DrawOptions {
  /** Fraction of the next tick already elapsed (0..1), for smooth motion. */
  alpha: number;
  hoverId: number;
  selectedId: number;
  /** Wall-clock milliseconds, for purely decorative animation. */
  animationMs: number;
}

/** 0 = full daylight, 1 = deepest night. Late-winter New York. */
export function nightFactor(minuteOfDay: number): number {
  const h = minuteOfDay / 60;
  if (h < 5 || h >= 20.5) return 1;
  if (h < 7) return 1 - (h - 5) / 2;
  if (h < 18.5) return 0;
  return (h - 18.5) / 2;
}

export class CityRenderer {
  static readonly BASE_PX = 12;
  private readonly ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement | null = null;
  private baseWorld: World | null = null;
  private dpr = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
  }

  /** Forget the cached overview bitmap (e.g. after web fonts finish loading). */
  invalidate(): void {
    this.base = null;
    this.baseWorld = null;
  }

  private baseLayer(world: World): HTMLCanvasElement {
    if (this.base && this.baseWorld === world) return this.base;
    const P = CityRenderer.BASE_PX;
    const c = document.createElement('canvas');
    c.width = world.width * P;
    c.height = world.height * P;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.setTransform(P, 0, 0, P, 0, 0);
    drawWorldRegion(ctx, world, { x0: 0, y0: 0, x1: world.width, y1: world.height }, 1 / P);
    drawWorldLabels(ctx, world);
    this.base = c;
    this.baseWorld = world;
    return c;
  }

  draw(state: SimState, derived: DerivedIndex, camera: Camera, opts: DrawOptions): void {
    const { ctx, dpr } = this;
    const { world } = state;
    const s = camera.scale;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE.water;
    ctx.fillRect(0, 0, camera.viewWidth, camera.viewHeight);

    const [vx0, vy0, vx1, vy1] = camera.visibleRect();
    const region = clampRegion(world, vx0 - 1, vy0 - 1, vx1 + 1, vy1 + 1);
    const ox = camera.viewWidth / 2 - camera.x * s;
    const oy = camera.viewHeight / 2 - camera.y * s;
    const worldTransform = () => ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);

    // 1. Static world.
    if (s <= CityRenderer.BASE_PX * 1.25) {
      const base = this.baseLayer(world);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(base, ox, oy, world.width * s, world.height * s);
      worldTransform();
    } else {
      worldTransform();
      drawWorldRegion(ctx, world, region, 1 / s);
      drawWorldLabels(ctx, world);
    }

    const time = timeAt(state.clock.tick);
    const night = nightFactor(time.minuteOfDay);
    const visible = (x: number, y: number, w: number, h: number) =>
      x + w >= region.x0 && y + h >= region.y0 && x <= region.x1 && y <= region.y1;

    // 2. Night shading and lit windows.
    if (night > 0) {
      ctx.globalAlpha = night * 0.5;
      ctx.fillStyle = PALETTE.night;
      ctx.fillRect(region.x0, region.y0, region.x1 - region.x0, region.y1 - region.y0);
      ctx.fillStyle = PALETTE.lamplight;
      for (const b of world.buildings) {
        if (b.kind !== 'residential' || !visible(b.x, b.y, b.w, b.h)) continue;
        const present = state.stats.presentByBuilding[b.id] ?? 0;
        if (present === 0) continue;
        ctx.globalAlpha = night * Math.min(0.85, 0.25 + (present / b.housing) * 0.9);
        ctx.fillRect(b.x + 0.3, b.y + 0.3, b.w - 0.6, b.h - 0.6);
      }
      ctx.globalAlpha = 1;
    }

    // 3. Smoke.
    const t = opts.animationMs / 1000;
    ctx.fillStyle = PALETTE.smoke;
    for (const b of world.buildings) {
      const powered = b.kind === 'power';
      if (!powered && b.kind !== 'factory') continue;
      if (!visible(b.x - 2, b.y - 4, b.w + 4, b.h + 4)) continue;
      const staffed = (state.stats.presentByBuilding[b.id] ?? 0) > 0;
      if (!powered && !staffed) continue;
      const puffs = powered ? 6 : 3;
      const size = powered ? 0.9 : 0.5;
      for (let i = 0; i < puffs; i++) {
        const phase = (t * (powered ? 0.22 : 0.3) + i / puffs + b.id * 0.137) % 1;
        const px = b.x + (powered ? b.w / 2 : 0.5) + phase * 2.2;
        const py = b.y + 0.3 - phase * 3.2;
        ctx.globalAlpha = (1 - phase) * (powered ? 0.45 : 0.32);
        ctx.beginPath();
        ctx.arc(px, py, size * (0.4 + phase), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // 4. Commuters.
    const radius = Math.max(2.2 / s, 0.2);
    const toWork = new Path2D();
    const toHome = new Path2D();
    for (const c of state.citizens) {
      if (c.activity !== 'toWork' && c.activity !== 'toHome') continue;
      const p = citizenPosition(state, derived, c, opts.alpha);
      if (p.x < region.x0 || p.y < region.y0 || p.x > region.x1 || p.y > region.y1) continue;
      const path = c.activity === 'toWork' ? toWork : toHome;
      path.moveTo(p.x + radius, p.y);
      path.arc(p.x, p.y, radius, 0, Math.PI * 2);
    }
    ctx.strokeStyle = PALETTE.ink;
    // Outlines first, then fills, so overlapping commuters merge into one blob.
    ctx.lineWidth = Math.max(2 / s, 0.08);
    ctx.stroke(toWork);
    ctx.stroke(toHome);
    ctx.fillStyle = PALETTE.toWork;
    ctx.fill(toWork);
    ctx.fillStyle = PALETTE.toHome;
    ctx.fill(toHome);

    // 5. Highlights.
    const outline = (id: number, color: string, widthPx: number) => {
      const b = world.buildings[id];
      if (!b) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx / s;
      ctx.strokeRect(b.x - 0.05, b.y - 0.05, b.w + 0.1, b.h + 0.1);
    };
    if (opts.hoverId >= 0 && opts.hoverId !== opts.selectedId) outline(opts.hoverId, PALETTE.hover, 2);
    if (opts.selectedId >= 0) {
      const pulse = 2.5 + Math.sin(t * 4) * 0.8;
      outline(opts.selectedId, PALETTE.ink, pulse + 2);
      outline(opts.selectedId, PALETTE.selected, pulse);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
