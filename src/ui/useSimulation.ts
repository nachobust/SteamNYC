/**
 * React binding for a Simulation: owns the instance, the fixed-step runner and
 * the animation-frame loop. Canvas consumers subscribe to every frame; React
 * components re-render at a throttled rate via `revision`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FixedStepRunner, SPEEDS } from '../app/runner';
import { Simulation, type SimConfig } from '../sim';

export interface FrameInfo {
  sim: Simulation;
  alpha: number;
  nowMs: number;
}
export type FrameListener = (frame: FrameInfo) => void;

const UI_REFRESH_MS = 100;

export interface SimulationHandle {
  sim: Simulation;
  config: SimConfig;
  playing: boolean;
  speedId: string;
  /** Bumped at most every UI_REFRESH_MS while the simulation changes. */
  revision: number;
  /** Measured simulation throughput, ticks per real second. */
  measuredTps: number;
  /** Measured cost of the last batch, milliseconds per tick. */
  msPerTick: number;
  setPlaying(playing: boolean): void;
  setSpeed(id: string): void;
  stepOnce(): void;
  reset(): void;
  regenerate(config: Partial<SimConfig>): void;
  subscribe(listener: FrameListener): () => void;
}

export function useSimulation(initial: Partial<SimConfig>): SimulationHandle {
  const [sim, setSim] = useState(() => Simulation.create(initial));
  const simRef = useRef(sim);
  simRef.current = sim;
  const runner = useRef(new FixedStepRunner(SPEEDS[1]?.ticksPerSecond ?? 60)).current;
  const [playing, setPlayingState] = useState(false);
  const [speedId, setSpeedId] = useState(SPEEDS[1]?.id ?? 'steady');
  const [revision, setRevision] = useState(0);
  const [perf, setPerf] = useState({ tps: 0, msPerTick: 0 });
  const listeners = useRef(new Set<FrameListener>());
  const dirty = useRef(true);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    let tickWindow = 0;
    let costWindow = 0;
    let windowStart = last;
    const loop = (now: number) => {
      const { ticks, alpha } = runner.advance(now - last);
      last = now;
      const current = simRef.current;
      if (ticks > 0) {
        const t0 = performance.now();
        current.step(ticks);
        costWindow += performance.now() - t0;
        tickWindow += ticks;
        dirty.current = true;
      }
      for (const l of listeners.current) l({ sim: current, alpha, nowMs: now });
      if (now - windowStart >= 1000) {
        setPerf({ tps: (tickWindow * 1000) / (now - windowStart), msPerTick: tickWindow ? costWindow / tickWindow : 0 });
        tickWindow = 0;
        costWindow = 0;
        windowStart = now;
      }
      if (dirty.current && now - lastUi >= UI_REFRESH_MS) {
        dirty.current = false;
        lastUi = now;
        setRevision((r) => r + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [runner]);

  const setPlaying = useCallback(
    (p: boolean) => {
      runner.playing = p;
      if (!p) runner.reset();
      setPlayingState(p);
    },
    [runner],
  );

  const setSpeed = useCallback(
    (id: string) => {
      const s = SPEEDS.find((x) => x.id === id);
      if (!s) return;
      runner.ticksPerSecond = s.ticksPerSecond;
      setSpeedId(id);
    },
    [runner],
  );

  const replace = useCallback(
    (next: Simulation) => {
      setPlaying(false);
      simRef.current = next;
      setSim(next);
      dirty.current = true;
    },
    [setPlaying],
  );

  const reset = useCallback(() => replace(Simulation.create(simRef.current.state.config)), [replace]);
  const regenerate = useCallback(
    (config: Partial<SimConfig>) => replace(Simulation.create({ ...simRef.current.state.config, ...config })),
    [replace],
  );
  const stepOnce = useCallback(() => {
    simRef.current.step(1);
    dirty.current = true;
  }, []);

  // Development only: expose the live instance for console experiments.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { steamnyc?: unknown };
    w.steamnyc = {
      sim,
      step: (n: number) => {
        simRef.current.step(n);
        dirty.current = true;
      },
    };
  }, [sim]);

  const subscribe = useCallback((l: FrameListener) => {
    listeners.current.add(l);
    return () => {
      listeners.current.delete(l);
    };
  }, []);

  return {
    sim,
    config: sim.state.config,
    playing,
    speedId,
    revision,
    measuredTps: perf.tps,
    msPerTick: perf.msPerTick,
    setPlaying,
    setSpeed,
    stepOnce,
    reset,
    regenerate,
    subscribe,
  };
}
