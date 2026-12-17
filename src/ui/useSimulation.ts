/**
 * React binding for a `SimulationController`.
 *
 * All session logic (playback, fixed-step conversion, performance measurement,
 * reset and rebuild) lives in the framework-agnostic controller in
 * `src/app/controller.ts`. This hook only:
 *   - creates the controller once,
 *   - drives it from `requestAnimationFrame`,
 *   - mirrors its immutable view into React via `useSyncExternalStore`,
 *   - exposes the live engine on `window.steamnyc` in development builds.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { SimulationController, type FrameListener } from '../app/controller';
import type { SimConfig, Simulation } from '../sim';

export type { FrameInfo, FrameListener } from '../app/controller';

export interface SimulationHandle {
  sim: Simulation;
  config: SimConfig;
  playing: boolean;
  speedId: string;
  /** Bumped at most every 100 ms while the simulation changes. */
  revision: number;
  /** Measured simulation throughput, ticks per real second. */
  measuredTps: number;
  /** Measured cost of the last measurement window, milliseconds per tick. */
  msPerTick: number;
  setPlaying(playing: boolean): void;
  setSpeed(id: string): void;
  stepOnce(): void;
  reset(): void;
  regenerate(config: Partial<SimConfig>): void;
  subscribe(listener: FrameListener): () => void;
}

export function useSimulation(initial: Partial<SimConfig>): SimulationHandle {
  const [controller] = useState(() => new SimulationController(initial));
  const view = useSyncExternalStore(controller.subscribeView, () => controller.view);

  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      controller.frame(now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [controller]);

  // Development only: expose the live engine for console experiments,
  // e.g. `steamnyc.sim.state`, `steamnyc.step(1440)`.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { steamnyc?: unknown };
    w.steamnyc = {
      controller,
      get sim() {
        return controller.simulation;
      },
      step: (n = 1) => controller.step(n),
    };
  }, [controller]);

  // Stable callbacks: their identity never changes for a given controller.
  const actions = useMemo(
    () => ({
      setPlaying: (p: boolean) => controller.setPlaying(p),
      setSpeed: (id: string) => controller.setSpeed(id),
      stepOnce: () => controller.step(1),
      reset: () => controller.reset(),
      regenerate: (config: Partial<SimConfig>) => controller.regenerate(config),
      subscribe: controller.subscribeFrame,
    }),
    [controller],
  );

  return useMemo(
    () => ({
      sim: view.sim,
      config: view.sim.state.config,
      playing: view.playing,
      speedId: view.speedId,
      revision: view.revision,
      measuredTps: view.measuredTps,
      msPerTick: view.msPerTick,
      ...actions,
    }),
    [view, actions],
  );
}
