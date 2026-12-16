import { useEffect, useState } from 'react';
import { DEFAULT_CONFIG } from '../sim';
import { CityMap } from './components/CityMap';
import { ClockDial } from './components/ClockDial';
import { Controls } from './components/Controls';
import { Dashboard } from './components/Dashboard';
import { Inspector } from './components/Inspector';
import { useSimulation } from './useSimulation';

export function App() {
  const handle = useSimulation(DEFAULT_CONFIG);
  const [selectedId, setSelectedId] = useState(-1);

  useEffect(() => setSelectedId(-1), [handle.sim]);

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead__rule" aria-hidden />
        <h1 className="masthead__title">
          Steam<span className="masthead__amp">·</span>N<span className="masthead__dot">·</span>Y<span className="masthead__dot">·</span>C
        </h1>
        <p className="masthead__subtitle">
          Municipal Laboratory of Urban Mechanics <span aria-hidden>❖</span> An Alternative New-York, Anno 1890
        </p>
        <p className="masthead__edition">Prototype v0.1 · Seed No. {handle.config.seed}</p>
        <div className="masthead__rule" aria-hidden />
      </header>

      <main className="workbench">
        <section className="map-frame" aria-label="City map">
          <CityMap handle={handle} selectedId={selectedId} onSelect={setSelectedId} />
        </section>
        <aside className="instruments">
          <div className="panel clock-panel">
            <ClockDial tick={handle.sim.tick} />
          </div>
          <Controls handle={handle} />
          <Inspector handle={handle} selectedId={selectedId} onClose={() => setSelectedId(-1)} />
          <Dashboard handle={handle} />
        </aside>
      </main>
    </div>
  );
}
