import { buildingReport } from '../../sim';
import { BUILDING_LABEL } from '../../render/palette';
import type { SimulationHandle } from '../useSimulation';

export function Inspector({ handle, selectedId, onClose }: { handle: SimulationHandle; selectedId: number; onClose(): void }) {
  const report = selectedId >= 0 ? buildingReport(handle.sim.state, selectedId) : null;
  if (!report) {
    return (
      <section className="panel inspector inspector--empty">
        <h2 className="panel__title">Surveyor&rsquo;s Card</h2>
        <p className="hint">Click any building on the plan to inspect its occupants.</p>
      </section>
    );
  }
  const { building: b, residents, workers, present } = report;
  const isHome = b.kind === 'residential';
  return (
    <section className="panel inspector" aria-label="Selected building">
      <h2 className="panel__title">
        Surveyor&rsquo;s Card
        <button type="button" className="inspector__close" onClick={onClose} aria-label="Close">×</button>
      </h2>
      <div className={`inspector__kind sw-text sw-text--${b.kind}`}>{BUILDING_LABEL[b.kind]}</div>
      <div className="inspector__name">{b.name}</div>
      <div className="inspector__address">{b.address}</div>
      <dl className="tally">
        <div><dt>Storeys</dt><dd>{b.floors}</dd></div>
        <div><dt>Footprint</dt><dd>{b.w} × {b.h} plots</dd></div>
        {isHome ? (
          <div><dt>Residents</dt><dd>{residents} / {b.housing}</dd></div>
        ) : (
          <div><dt>Workforce</dt><dd>{workers} / {b.jobs}</dd></div>
        )}
        <div><dt>Inside now</dt><dd>{present}</dd></div>
      </dl>
    </section>
  );
}
