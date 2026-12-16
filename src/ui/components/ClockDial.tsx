import { calendarAt, timeAt } from '../../sim';

const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

/** Brass station clock showing simulated time. */
export function ClockDial({ tick }: { tick: number }) {
  const t = timeAt(tick);
  const cal = calendarAt(tick);
  const minuteAngle = t.minute * 6;
  const hourAngle = (t.hour % 12) * 30 + t.minute * 0.5;
  const isDay = t.hour >= 6 && t.hour < 18;

  return (
    <div className="clock">
      <svg viewBox="-60 -60 120 120" className="clock__face" role="img" aria-label={`Simulated time ${cal.time}`}>
        <defs>
          <radialGradient id="brass" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#f4d68b" />
            <stop offset="45%" stopColor="#c08a35" />
            <stop offset="100%" stopColor="#5e3c15" />
          </radialGradient>
          <radialGradient id="enamel" cx="45%" cy="40%" r="70%">
            <stop offset="0%" stopColor="#fbf3dc" />
            <stop offset="100%" stopColor="#dccba0" />
          </radialGradient>
        </defs>
        <circle r="58" fill="url(#brass)" stroke="#2a1b0b" strokeWidth="1.5" />
        {Array.from({ length: 16 }, (_, i) => {
          const a = (i / 16) * Math.PI * 2;
          return <circle key={i} cx={Math.cos(a) * 53} cy={Math.sin(a) * 53} r="1.6" className="clock__rivet" />;
        })}
        <circle r="47" fill="url(#enamel)" stroke="#3a2610" strokeWidth="1.2" />
        {Array.from({ length: 60 }, (_, i) => {
          const a = (i / 60) * Math.PI * 2;
          const r0 = i % 5 === 0 ? 39 : 42;
          return (
            <line
              key={i}
              x1={Math.sin(a) * r0}
              y1={-Math.cos(a) * r0}
              x2={Math.sin(a) * 45}
              y2={-Math.cos(a) * 45}
              stroke="#2b1d10"
              strokeWidth={i % 5 === 0 ? 1.4 : 0.5}
            />
          );
        })}
        {ROMAN.map((r, i) => {
          const a = (i / 12) * Math.PI * 2;
          return (
            <text key={r} x={Math.sin(a) * 32} y={-Math.cos(a) * 32 + 3} className="clock__numeral">
              {r}
            </text>
          );
        })}
        <text y="17" className="clock__meridiem">{isDay ? 'SOL' : 'LUNA'}</text>
        <g transform={`rotate(${hourAngle})`}>
          <path d="M-2.4,6 L-1.2,-22 L0,-26 L1.2,-22 L2.4,6 Z" className="clock__hand" />
          <circle cy="-17" r="3" className="clock__hand-ring" />
        </g>
        <g transform={`rotate(${minuteAngle})`}>
          <path d="M-1.6,8 L-0.8,-36 L0,-40 L0.8,-36 L1.6,8 Z" className="clock__hand" />
        </g>
        <circle r="3.6" fill="#c08a35" stroke="#2b1d10" strokeWidth="1" />
      </svg>
      <div className="clock__plate">
        <div className="clock__weekday">{cal.weekday}</div>
        <div className="clock__date">
          {cal.day} {cal.month} {cal.year}
        </div>
        <div className="clock__time">{cal.time}</div>
      </div>
    </div>
  );
}
