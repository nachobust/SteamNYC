/**
 * Command-line entry point for headless runs (Node only).
 *
 *   npm run headless -- run    [--seed N] [--population N] [--map-height N] [--days N | --ticks N]
 *                              [--check-every N] [--profile] [--snapshot-in FILE] [--snapshot-out FILE]
 *   npm run headless -- verify [--seed N] [--population N] [--map-height N] [--days N | --ticks N]
 *   npm run headless -- bench  [--cases 2500x220,5000x220] [--seed N] [--ticks N] [--warmup N] [--repeats N]
 *
 * Add `--json` for machine-readable output or `--out FILE` to also write it to a file.
 * Exit code 0 on success, 1 on an invariant violation or determinism mismatch,
 * 2 on a usage error.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import process from 'node:process';
import { MINUTES_PER_DAY, type SimConfig, type SimSnapshot } from '../sim';
import { runBenchmark, runHeadless, verifyDeterminism, type BenchCase } from './harness';

const now = () => performance.now();

type Flags = Record<string, string | true>;

function parseArgs(argv: string[]): { command: string; flags: Flags } {
  const [command = 'help', ...rest] = argv;
  const flags: Flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (!arg.startsWith('--')) throw new UsageError(`Unexpected argument "${arg}"`);
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

class UsageError extends Error {}

function int(flags: Flags, key: string, fallback: number): number {
  const v = flags[key];
  if (v === undefined) return fallback;
  const n = Number(v);
  if (v === true || !Number.isInteger(n) || n < 0) throw new UsageError(`--${key} expects a non-negative integer`);
  return n;
}

function str(flags: Flags, key: string): string | undefined {
  const v = flags[key];
  if (v === true) throw new UsageError(`--${key} expects a value`);
  return v;
}

function configFrom(flags: Flags): Partial<SimConfig> {
  const config: Partial<SimConfig> = {};
  if (flags.seed !== undefined) config.seed = int(flags, 'seed', 0);
  if (flags.population !== undefined) config.population = int(flags, 'population', 0);
  if (flags['map-height'] !== undefined) config.mapHeight = int(flags, 'map-height', 0);
  if (flags['map-width'] !== undefined) config.mapWidth = int(flags, 'map-width', 0);
  if (flags.stations !== undefined) config.powerStations = int(flags, 'stations', 0);
  return config;
}

function ticksFrom(flags: Flags, defaultDays: number): number {
  if (flags.ticks !== undefined) return int(flags, 'ticks', 0);
  return int(flags, 'days', defaultDays) * MINUTES_PER_DAY;
}

function environment() {
  const cpus = os.cpus();
  return {
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    cpuModel: cpus[0]?.model ?? 'unknown',
    logicalCpus: cpus.length,
    totalMemoryGiB: Number((os.totalmem() / 2 ** 30).toFixed(1)),
  };
}

function emit(flags: Flags, data: unknown, text: string): void {
  const out = str(flags, 'out');
  if (out) writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  process.stdout.write(flags.json ? JSON.stringify(data, null, 2) + '\n' : text);
}

const f1 = (n: number) => n.toFixed(1);
const f3 = (n: number) => n.toFixed(3);

function cmdRun(flags: Flags): number {
  const snapshotIn = str(flags, 'snapshot-in');
  const fromSnapshot = snapshotIn ? (JSON.parse(readFileSync(snapshotIn, 'utf8')) as SimSnapshot) : undefined;
  if (fromSnapshot && Object.keys(configFrom(flags)).length > 0) {
    throw new UsageError('--snapshot-in carries its own config; do not combine it with config flags');
  }
  const { sim, report } = runHeadless({
    config: configFrom(flags),
    ticks: ticksFrom(flags, 1),
    checkEvery: int(flags, 'check-every', 0),
    profile: flags.profile === true,
    ...(fromSnapshot ? { fromSnapshot } : {}),
    now,
  });
  const snapshotOut = str(flags, 'snapshot-out');
  if (snapshotOut) writeFileSync(snapshotOut, JSON.stringify(sim.snapshot()));

  const lines = [
    `SteamNYC headless run (engine ${report.engineVersion})`,
    `  config        seed ${report.config.seed}, population ${report.population} (requested ${report.config.population}), map ${report.config.mapWidth}x${report.config.mapHeight}, ${report.buildings} buildings`,
    `  employment    ${report.employed} employed of ${report.jobCapacity} positions`,
    `  ticks         ${report.startTick} → ${report.endTick} (${report.ticks} simulated minutes), now ${report.endCalendar}`,
    `  init          ${f1(report.initMs)} ms${fromSnapshot ? ' (snapshot restore)' : ' (generation)'}`,
    `  stepping      ${f1(report.stepMs)} ms, ${f3(report.msPerTick)} ms/tick, ${report.ticksPerSecond.toFixed(0)} ticks/s, ${report.daysPerSecond.toFixed(2)} simulated days/s`,
  ];
  if (report.systemMs) {
    lines.push(`  systems       ${Object.entries(report.systemMs).map(([id, ms]) => `${id} ${f1(ms)} ms`).join(', ')}`);
  }
  lines.push(
    `  events        ${Object.entries(report.eventCounts).map(([t, n]) => `${t} ${n}`).join(', ') || 'none'}`,
    `  invariants    ${report.invariantChecks} checks, ${report.violations.length ? `${report.violations.length}+ VIOLATED` : 'all hold'}`,
    ...report.violations.slice(0, 10).map((v) => `                ${v}`),
    `  state hash    ${report.startHash} → ${report.endHash}`,
  );
  if (snapshotOut) lines.push(`  snapshot      written to ${snapshotOut}`);
  emit(flags, { environment: environment(), ...report }, lines.join('\n') + '\n');
  return report.violations.length ? 1 : 0;
}

function cmdVerify(flags: Flags): number {
  const result = verifyDeterminism(configFrom(flags), ticksFrom(flags, 2));
  const lines = [
    `SteamNYC determinism check: ${result.ok ? 'PASS' : 'FAIL'}`,
    `  config        seed ${result.config.seed}, population ${result.config.population}, map ${result.config.mapWidth}x${result.config.mapHeight}, ${result.ticks} ticks`,
    ...Object.entries(result.hashes).map(([k, h]) => `  ${k.padEnd(22)}${h}${h === result.hashes.straight ? '' : '  ← MISMATCH'}`),
    `  (snapshot taken at tick ${result.snapshotTick})`,
    `  invariants    ${result.violations.length ? result.violations.join('; ') : 'all hold'}`,
  ];
  emit(flags, result, lines.join('\n') + '\n');
  return result.ok ? 0 : 1;
}

function parseCases(spec: string): BenchCase[] {
  return spec.split(',').map((part) => {
    const m = /^(\d+)x(\d+)(?:x(\d+))?$/.exec(part.trim());
    if (!m) throw new UsageError(`Bad case "${part}": expected POPULATIONxMAPHEIGHT[xMAPWIDTH]`);
    const c: BenchCase = { population: Number(m[1]), mapHeight: Number(m[2]) };
    if (m[3]) c.mapWidth = Number(m[3]);
    return c;
  });
}

function cmdBench(flags: Flags): number {
  const cases = parseCases(str(flags, 'cases') ?? '1000x220,2500x220,5000x220');
  const g = globalThis as { gc?: () => void };
  const options = {
    cases,
    seed: int(flags, 'seed', 1890),
    warmupTicks: int(flags, 'warmup', 120),
    ticks: int(flags, 'ticks', MINUTES_PER_DAY),
    repeats: Math.max(1, int(flags, 'repeats', 3)),
    now,
    memory: () => {
      const m = process.memoryUsage();
      return { heapUsedBytes: m.heapUsed, arrayBuffersBytes: m.arrayBuffers };
    },
    ...(g.gc ? { gc: g.gc } : {}),
  };
  if (!flags.json) {
    process.stdout.write(
      `SteamNYC benchmark: ${options.repeats} × ${options.ticks} timed ticks per case after ${options.warmupTicks} warm-up ticks\n` +
        'population  map      buildings  init ms  ms/tick (median)  ticks/s  1 sim. year  heap+buffers MiB  system share\n',
    );
  }
  const results = runBenchmark({
    ...options,
    onCase: (r) => {
      if (flags.json) return;
      const share = Object.entries(r.systemShare).map(([id, s]) => `${id} ${(s * 100).toFixed(0)}%`).join(', ');
      process.stdout.write(
        `${String(r.population).padStart(10)}  ${`${r.mapWidth}x${r.mapHeight}`.padEnd(7)}  ${String(r.buildings).padStart(9)}  ${f1(r.initMs).padStart(7)}  ${f3(r.msPerTickMedian).padStart(16)}  ${r.ticksPerSecond.toFixed(0).padStart(7)}  ${`${(r.projectedYearSeconds / 60).toFixed(1)} min`.padStart(11)}  ${(r.memory ? `${(r.memory.heapUsedBytes / 2 ** 20).toFixed(0)}+${(r.memory.arrayBuffersBytes / 2 ** 20).toFixed(0)}` : 'n/a').padStart(16)}  ${share}\n`,
      );
    },
  });
  const data = {
    environment: environment(),
    gcExposed: Boolean(g.gc),
    peakRssMiB: Number((process.resourceUsage().maxRSS / 1024).toFixed(1)),
    options: { seed: options.seed, warmupTicks: options.warmupTicks, ticks: options.ticks, repeats: options.repeats },
    results,
  };
  const env = data.environment;
  emit(
    flags,
    data,
    `  environment: ${env.cpuModel}, ${env.logicalCpus} logical CPUs, ${env.totalMemoryGiB} GiB, Node ${env.node}; peak RSS ${data.peakRssMiB} MiB\n` +
      '  "1 sim. year" is a linear projection of the median ms/tick, not a measured year-long run.\n',
  );
  return 0;
}

const HELP = `SteamNYC headless runner

  run     Simulate and report timing, invariants and the final state hash.
          --seed N --population N --map-height N --map-width N --stations N
          --days N (default 1) | --ticks N   --check-every N   --profile
          --snapshot-in FILE   --snapshot-out FILE
  verify  Compare final hashes across repeated, batched and save/load execution.
          (same config flags; default 2 days)
  bench   Time ms/tick for several population sizes.
          --cases 1000x220,2500x220,5000x220 (POPULATIONxMAPHEIGHT[xMAPWIDTH])
          --seed N --warmup N --ticks N (per repeat, default 1440) --repeats N

  Common: --json (print JSON)  --out FILE (also write JSON to FILE)
`;

const CONFIG_FLAGS = ['seed', 'population', 'map-height', 'map-width', 'stations'];
const COMMON_FLAGS = ['json', 'out'];
const ALLOWED_FLAGS: Record<string, readonly string[]> = {
  run: [...COMMON_FLAGS, ...CONFIG_FLAGS, 'days', 'ticks', 'check-every', 'profile', 'snapshot-in', 'snapshot-out'],
  verify: [...COMMON_FLAGS, ...CONFIG_FLAGS, 'days', 'ticks'],
  bench: [...COMMON_FLAGS, 'cases', 'seed', 'warmup', 'ticks', 'repeats'],
};

function main(argv: string[]): number {
  try {
    const { command, flags } = parseArgs(argv);
    const allowed = ALLOWED_FLAGS[command];
    if (allowed) {
      for (const key of Object.keys(flags)) {
        if (!allowed.includes(key)) throw new UsageError(`Unknown option --${key} for "${command}"`);
      }
      if (flags.days !== undefined && flags.ticks !== undefined) throw new UsageError('Use either --days or --ticks, not both');
    }
    switch (command) {
      case 'run':
        return cmdRun(flags);
      case 'verify':
        return cmdVerify(flags);
      case 'bench':
        return cmdBench(flags);
      case 'help':
      case '--help':
        process.stdout.write(HELP);
        return 0;
      default:
        throw new UsageError(`Unknown command "${command}"`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`${e.message}\n\n${HELP}`);
      return 2;
    }
    throw e;
  }
}

process.exitCode = main(process.argv.slice(2));
