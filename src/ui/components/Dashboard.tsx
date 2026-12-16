import { useEffect, useState } from 'react';
import { BUILDING_KINDS, HOURLY_SAMPLES_KEPT, validateState, type HourlySample, type SimState } from '../../sim';
import { BUILDING_PLURAL } from '../../render/palette';
import type { SimulationHandle } from '../useSimulation';

const fmt = new Intl.NumberFormat('en-US');
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '—');

function Gauge({ value, label, caption }: { value: number; label: string; caption: string }) {
  const v = Math.max(0, Math.min(1, value));
  const angle = -90 + v * 180;
  return (
    <figure className="gauge">
      <svg viewBox="-55 -52 110 62" aria-hidden>
        <path d="M-44,0 A44,44 0 0 1 44,0" className="gauge__arc" />
        <path d="M-44,0 A44,44 0 0 1 44,0" className="gauge__arc gauge__arc--hot" pathLength={100} strokeDasharray="22 100" strokeDashoffset={-78} />
        {Array.from({ length: 11 }, (_, i) => {
          const a = ((-90 + i * 18) * Math.PI) / 180;
          return <line key={i} x1={Math.sin(a) * 36} y1={-Math.cos(a) * 36} x2={Math.sin(a) * 41} y2={-Math.cos(a) * 41} className="gauge__tick" />;
        })}
        <g transform={`rotate(${angle})`} className="gauge__needle-g">
          <path d="M-1.8,4 L0,-38 L1.8,4 Z" className="gauge__needle" />
        </g>
        <circle r="4" className="gauge__hub" />
      </svg>
      <figcaption>
        <span className="gauge__value">{label}</span>
        <span className="gauge__caption">{caption}</span>
      </figcaption>
    </figure>
  );
}

function Sparkline({ samples }: { samples: HourlySample[] }) {
  const w = 300;
  const h = 70;
  if (samples.length < 2) {
    return <div className="sparkline sparkline--empty">The ledger fills in as the hours pass…</div>;
  }
  const max = Math.max(1, ...samples.map((s) => Math.max(s.commuting, s.atWork)));
  const x = (i: number) => (i / (HOURLY_SAMPLES_KEPT - 1)) * w;
  const offset = HOURLY_SAMPLES_KEPT - samples.length;
  const line = (key: 'commuting' | 'atWork') =>
    samples.map((s, i) => `${i ? 'L' : 'M'}${x(i + offset).toFixed(1)},${(h - (s[key] / max) * (h - 6) - 2).toFixed(1)}`).join(' ');
  return (
    <svg className="sparkline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Hourly citizens at work and in transit, last 48 hours">
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1="0" x2={w} y1={h * f} y2={h * f} className="sparkline__grid" />
      ))}
      <path d={line('atWork')} className="sparkline__line sparkline__line--work" />
      <path d={line('commuting')} className="sparkline__line sparkline__line--transit" />
    </svg>
  );
}

function useIntegrity(handle: SimulationHandle) {
  const [result, setResult] = useState<{ errors: string[]; hash: string; tick: number } | null>(null);
  const { sim } = handle;
  useEffect(() => {
    const check = () =>
      setResult({ errors: validateState(sim.state as SimState, sim.derived), hash: sim.hash(), tick: sim.tick });
    check();
    const id = window.setInterval(check, 1500);
    return () => window.clearInterval(id);
  }, [sim]);
  return result;
}

export function Dashboard({ handle }: { handle: SimulationHandle }) {
  const { sim } = handle;
  const s = sim.state.stats;
  const integrity = useIntegrity(handle);
  const unemploymentRate = s.population ? s.unemployed / s.population : 0;
  const ledger = s.yesterday ?? s.today;

  return (
    <section className="panel dashboard" aria-label="City statistics">
      <h2 className="panel__title">Bureau of Statistics</h2>

      <div className="figures">
        <div className="figure figure--wide">
          <span className="figure__label">Population</span>
          <span className="figure__value">{fmt.format(s.population)}</span>
          <span className="figure__note">
            housing for {fmt.format(s.housingCapacity)} · {pct(s.population, s.housingCapacity)} occupied
          </span>
        </div>
        <div className="figure">
          <span className="figure__label">Employed</span>
          <span className="figure__value">{fmt.format(s.employed)}</span>
          <span className="figure__note">of {fmt.format(s.jobCapacity)} positions</span>
        </div>
        <div className="figure">
          <span className="figure__label">Without work</span>
          <span className="figure__value">{fmt.format(s.unemployed)}</span>
          <span className="figure__note">{pct(s.unemployed, s.population)} of all</span>
        </div>
      </div>

      <div className="gauges">
        <Gauge value={unemploymentRate / 0.25} label={pct(s.unemployed, s.population)} caption="Idleness (0–25%)" />
        <Gauge value={s.jobCapacity ? s.employed / s.jobCapacity : 0} label={pct(s.employed, s.jobCapacity)} caption="Positions filled" />
      </div>

      <h3 className="panel__subtitle">Whereabouts of the citizenry</h3>
      <div className="whereabouts" role="img" aria-label={`At home ${s.atHome}, in transit ${s.commuting}, at work ${s.atWork}`}>
        <span className="wb wb--home" style={{ flexGrow: s.atHome }} />
        <span className="wb wb--transit" style={{ flexGrow: s.commuting }} />
        <span className="wb wb--work" style={{ flexGrow: s.atWork }} />
      </div>
      <dl className="tally">
        <div><dt><i className="key key--home" />At home</dt><dd>{fmt.format(s.atHome)}</dd></div>
        <div><dt><i className="key key--transit" />In transit</dt><dd>{fmt.format(s.commuting)}</dd></div>
        <div><dt><i className="key key--work" />At work</dt><dd>{fmt.format(s.atWork)}</dd></div>
      </dl>

      <h3 className="panel__subtitle">Last 48 hours <small>— at work / in transit</small></h3>
      <Sparkline samples={s.hourly} />

      <h3 className="panel__subtitle">
        Daily ledger <small>— {s.yesterday ? 'yesterday' : 'today so far'}</small>
      </h3>
      <dl className="tally">
        <div><dt>Journeys completed</dt><dd>{fmt.format(ledger.commutesCompleted)}</dd></div>
        <div><dt>Arrivals at work</dt><dd>{fmt.format(ledger.arrivalsAtWork)}</dd></div>
        <div><dt>…of which late</dt><dd>{fmt.format(ledger.lateArrivals)} <small>({pct(ledger.lateArrivals, ledger.arrivalsAtWork)})</small></dd></div>
      </dl>

      <h3 className="panel__subtitle">Register of buildings</h3>
      <dl className="tally">
        {BUILDING_KINDS.map((k) => (
          <div key={k}>
            <dt><i className={`sw sw--${k}`} />{BUILDING_PLURAL[k]}</dt>
            <dd>{fmt.format(s.buildingsByKind[k])}</dd>
          </div>
        ))}
      </dl>

      <h3 className="panel__subtitle">Instrument integrity</h3>
      <dl className="tally tally--mono">
        <div><dt>Minute</dt><dd>{fmt.format(sim.tick)}</dd></div>
        <div>
          <dt>Invariants</dt>
          <dd className={integrity && integrity.errors.length ? 'bad' : 'good'}>
            {integrity ? (integrity.errors.length ? `${integrity.errors.length} violated` : 'all hold') : '…'}
          </dd>
        </div>
        <div><dt>State seal</dt><dd title={`State fingerprint at minute ${integrity?.tick ?? 0}`}>{integrity?.hash ?? '…'}</dd></div>
        <div><dt>Engine</dt><dd>{handle.playing ? `${handle.measuredTps.toFixed(0)} min/s · ${handle.msPerTick.toFixed(2)} ms/min` : 'idle'}</dd></div>
      </dl>
      {integrity && integrity.errors.length > 0 && (
        <ul className="violations">
          {integrity.errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
    </section>
  );
}
