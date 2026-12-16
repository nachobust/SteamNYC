/** 2-D camera: world coordinates are tiles, screen coordinates are CSS pixels. */
export class Camera {
  /** World point at the centre of the viewport. */
  x = 0;
  y = 0;
  /** Pixels per tile. */
  scale = 10;
  viewWidth = 1;
  viewHeight = 1;

  static readonly MIN_SCALE = 2.5;
  static readonly MAX_SCALE = 48;

  setViewport(width: number, height: number): void {
    this.viewWidth = Math.max(1, width);
    this.viewHeight = Math.max(1, height);
  }

  worldToScreen(x: number, y: number): [number, number] {
    return [(x - this.x) * this.scale + this.viewWidth / 2, (y - this.y) * this.scale + this.viewHeight / 2];
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.viewWidth / 2) / this.scale + this.x, (sy - this.viewHeight / 2) / this.scale + this.y];
  }

  panBy(dxScreen: number, dyScreen: number): void {
    this.x -= dxScreen / this.scale;
    this.y -= dyScreen / this.scale;
  }

  /** Zoom by `factor`, keeping the world point under (sx, sy) fixed. */
  zoomAt(factor: number, sx: number, sy: number): void {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.scale = Math.min(Camera.MAX_SCALE, Math.max(Camera.MIN_SCALE, this.scale * factor));
    const [nx, ny] = this.screenToWorld(sx, sy);
    this.x += wx - nx;
    this.y += wy - ny;
  }

  /** Fit a world rectangle inside the viewport. */
  fit(x0: number, y0: number, x1: number, y1: number, padding = 16): void {
    const w = Math.max(1, x1 - x0);
    const h = Math.max(1, y1 - y0);
    this.scale = Math.min(
      Camera.MAX_SCALE,
      Math.max(Camera.MIN_SCALE, Math.min((this.viewWidth - padding * 2) / w, (this.viewHeight - padding * 2) / h)),
    );
    this.x = (x0 + x1) / 2;
    this.y = (y0 + y1) / 2;
  }

  /** Visible world rectangle [x0, y0, x1, y1]. */
  visibleRect(): [number, number, number, number] {
    const [x0, y0] = this.screenToWorld(0, 0);
    const [x1, y1] = this.screenToWorld(this.viewWidth, this.viewHeight);
    return [x0, y0, x1, y1];
  }
}
