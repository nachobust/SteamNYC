import { useEffect, useState } from 'react';
import { SPEEDS } from '../../app/runner';
import type { SimulationHandle } from '../useSimulation';

export function Controls({ handle }: { handle: SimulationHandle }) {
  const { playing, setPlaying, speedId, setSpeed, reset, stepOnce, regenerate, config } = handle;
  const [seed, setSeed] = useState(String(config.seed));
  const [population, setPopulation] = useState(String(config.population));

  useEffect(() => {
    setSeed(String(config.seed));
    setPopulation(String(config.population));
  }, [config.seed, config.population]);

  // Space toggles play/pause unless typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).closest('input, button, select, textarea')) return;
      e.preventDefault();
      setPlaying(!playing);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing, setPlaying]);

  const seedNum = Number.parseInt(seed, 10);
  const popNum = Number.parseInt(population, 10);
  const valid = Number.isFinite(seedNum) && seedNum >= 0 && seedNum <= 0xffffffff && Number.isFinite(popNum) && popNum >= 0 && popNum <= 20000;

  return (
    <section className="panel controls" aria-label="Simulation controls">
      <h2 className="panel__title">Regulator</h2>
      <div className="controls__row">
        <button
          type="button"
          className={`lever ${playing ? 'lever--on' : ''}`}
          onClick={() => setPlaying(!playing)}
          aria-pressed={playing}
        >
          {playing ? '❚❚ Pause' : '▶ Run'}
        </button>
        <button type="button" className="lever lever--small" onClick={stepOnce} disabled={playing} title="Advance one minute">
          +1 min
        </button>
        <button type="button" className="lever lever--small" onClick={reset} title="Restart this city from its first minute">
          ↺ Reset
        </button>
      </div>
      <div className="speeds" role="radiogroup" aria-label="Simulation speed">
        {SPEEDS.map((s) => (
          <button
            type="button"
            key={s.id}
            role="radio"
            aria-checked={speedId === s.id}
            className={`speed ${speedId === s.id ? 'speed--on' : ''}`}
            onClick={() => setSpeed(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <form
        className="experiment"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) regenerate({ seed: seedNum, population: popNum });
        }}
      >
        <h3 className="panel__subtitle">Experiment</h3>
        <label>
          <span>Seed</span>
          <input inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          <span>Population</span>
          <input inputMode="numeric" value={population} onChange={(e) => setPopulation(e.target.value.replace(/\D/g, ''))} />
        </label>
        <div className="experiment__actions">
          <button
            type="button"
            className="lever lever--small"
            onClick={() => setSeed(String(Math.floor(Math.random() * 1_000_000)))}
            title="Pick a random seed (outside the simulation)"
          >
            ⚄ Random seed
          </button>
          <button type="submit" className="lever lever--small lever--brass" disabled={!valid}>
            Build city
          </button>
        </div>
        <p className="hint">Same seed + population ⇒ the very same city, minute for minute.</p>
      </form>
    </section>
  );
}
