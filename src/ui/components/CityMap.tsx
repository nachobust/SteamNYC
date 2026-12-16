import { useEffect, useRef, useState } from 'react';
import { Camera } from '../../render/camera';
import { CityRenderer } from '../../render/cityRenderer';
import { BUILDING_LABEL } from '../../render/palette';
import { buildingAtPoint, type Simulation } from '../../sim';
import type { SimulationHandle } from '../useSimulation';

interface Props {
  handle: SimulationHandle;
  selectedId: number;
  onSelect(id: number): void;
}

const METRES_PER_TILE = 100;

export function CityMap({ handle, selectedId, onSelect }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camera = useRef(new Camera()).current;
  const rendererRef = useRef<CityRenderer | null>(null);
  const hoverRef = useRef(-1);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [hover, setHover] = useState<{ id: number; x: number; y: number } | null>(null);
  const [scale, setScale] = useState(camera.scale);
  const { sim, subscribe } = handle;
  const simRef = useRef<Simulation>(sim);
  simRef.current = sim;

  // Frame the island when a new city is generated.
  const fitIsland = (s: Simulation) => {
    const { width, height } = s.state.world;
    camera.fit(0, height * 0.3, width, height * 0.62);
    setScale(camera.scale);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const renderer = new CityRenderer(canvas);
    rendererRef.current = renderer;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      camera.setViewport(r.width, r.height);
      renderer.resize(r.width, r.height, window.devicePixelRatio || 1);
    };
    resize();
    fitIsland(simRef.current);
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    // Redraw the cached base layer once the engraved fonts are available.
    document.fonts?.ready.then(() => renderer.invalidate());
    const unsubscribe = subscribe(({ sim: s, alpha, nowMs }) => {
      renderer.draw(s.state, s.derived, camera, {
        alpha,
        hoverId: hoverRef.current,
        selectedId: selectedRef.current,
        animationMs: nowMs,
      });
    });
    return () => {
      unsubscribe();
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, camera]);

  useEffect(() => {
    if (camera.viewWidth > 1) fitIsland(sim);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim]);

  // Pointer interaction: drag to pan, wheel to zoom, click to inspect.
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvasRef.current?.getBoundingClientRect();
    return r ? [e.clientX - r.left, e.clientY - r.top] : [0, 0];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (d.moved || Math.abs(dx) + Math.abs(dy) > 3) {
        d.moved = true;
        camera.panBy(dx, dy);
        d.x = e.clientX;
        d.y = e.clientY;
      }
      return;
    }
    const [sx, sy] = local(e);
    const [wx, wy] = camera.screenToWorld(sx, sy);
    const b = buildingAtPoint(sim.state, wx, wy);
    hoverRef.current = b ? b.id : -1;
    setHover(b ? { id: b.id, x: sx, y: sy } : null);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) {
      const [sx, sy] = local(e);
      const [wx, wy] = camera.screenToWorld(sx, sy);
      const b = buildingAtPoint(sim.state, wx, wy);
      onSelect(b ? b.id : -1);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      camera.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      setScale(camera.scale);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [camera]);

  const zoom = (f: number) => {
    camera.zoomAt(f, camera.viewWidth / 2, camera.viewHeight / 2);
    setScale(camera.scale);
  };
  const wholeIsland = () => {
    const { width, height } = sim.state.world;
    camera.fit(0, 0, width, height, 8);
    setScale(camera.scale);
  };

  // Scale bar: a round number of metres close to 120 px.
  const metresPerPx = METRES_PER_TILE / scale;
  const candidates = [100, 200, 250, 500, 1000, 2000, 5000];
  const barMetres = candidates.find((m) => m / metresPerPx >= 90) ?? 5000;
  const barPx = barMetres / metresPerPx;

  const hovered = hover ? sim.state.world.buildings[hover.id] : undefined;

  return (
    <div className="map" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="map__canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          hoverRef.current = -1;
          setHover(null);
        }}
        role="img"
        aria-label="Map of the simulated city. Drag to pan, scroll to zoom, click a building to inspect it."
      />
      <div className="map__vignette" aria-hidden />

      <div className="cartouche" aria-hidden>
        <div className="cartouche__small">A Plan of the</div>
        <div className="cartouche__title">City of New-York</div>
        <div className="cartouche__small">as powered by Steam · MDCCCXC</div>
        <ul className="legend">
          <li><i className="sw sw--residential" />Tenements</li>
          <li><i className="sw sw--commercial" />Commerce</li>
          <li><i className="sw sw--factory" />Manufactories</li>
          <li><i className="sw sw--power" />Steam stations</li>
          <li><i className="dot dot--work" />Bound for work</li>
          <li><i className="dot dot--home" />Bound for home</li>
        </ul>
      </div>

      <svg className="compass" viewBox="-50 -50 100 100" aria-hidden>
        <circle r="44" className="compass__ring" />
        <circle r="36" className="compass__ring compass__ring--inner" />
        <path d="M0,-40 L7,0 L0,40 L-7,0 Z" className="compass__needle" />
        <path d="M0,-40 L7,0 L-7,0 Z" className="compass__north" />
        <path d="M-40,0 L0,6 L40,0 L0,-6 Z" className="compass__needle compass__needle--minor" />
        <text y="-46" className="compass__n">N</text>
      </svg>

      <div className="scalebar" aria-hidden>
        <div className="scalebar__bar" style={{ width: `${barPx}px` }}>
          <span /><span />
        </div>
        <div className="scalebar__label">{barMetres >= 1000 ? `${barMetres / 1000} km` : `${barMetres} m`}</div>
      </div>

      <div className="zoom">
        <button type="button" onClick={() => zoom(1.4)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => zoom(1 / 1.4)} aria-label="Zoom out">−</button>
        <button type="button" onClick={wholeIsland} aria-label="Show whole island" title="Whole island">◱</button>
      </div>

      {hovered && hover && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <strong>{hovered.name}</strong>
          <span>{BUILDING_LABEL[hovered.kind]} · {hovered.address}</span>
        </div>
      )}
    </div>
  );
}
