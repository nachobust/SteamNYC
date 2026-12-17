/**
 * Static checks of the layer rules in ARCHITECTURE.md §1. They scan source
 * text, so they catch violations even in code paths no test executes.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../src', import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Source text with comments removed, so documentation may mention forbidden names. */
function code(path: string): string {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function importsOf(path: string): string[] {
  return [...code(path).matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
}

const layer = (path: string) => relative(ROOT, path).split(/[\\/]/)[0] as string;

/** Which top-level folders each layer may import from (besides itself). */
const ALLOWED: Record<string, readonly string[]> = {
  sim: [],
  app: ['sim'],
  headless: ['sim'],
  render: ['sim'],
  ui: ['sim', 'app', 'render'],
};

describe('architecture boundaries', () => {
  const all = files(ROOT);

  it('every source file lives in a known layer', () => {
    for (const f of all) {
      const l = layer(f);
      if (l === 'main.tsx') continue;
      expect(Object.keys(ALLOWED), relative(ROOT, f)).toContain(l);
    }
  });

  it('layers import only from the layers below them', () => {
    const violations: string[] = [];
    for (const f of all) {
      const from = layer(f);
      const allowed = ALLOWED[from];
      if (!allowed) continue;
      for (const spec of importsOf(f)) {
        if (!spec.startsWith('.')) continue;
        const target = layer(join(f, '..', spec));
        if (target !== from && !allowed.includes(target)) violations.push(`${relative(ROOT, f)} → ${spec}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('the simulation uses no wall clock, ambient randomness, timers, DOM or platform APIs', () => {
    const forbidden = [
      /\bMath\.random\b/,
      /\bDate\.now\b/,
      /\bnew Date\(\s*\)/,
      /\bperformance\./,
      /\b(setTimeout|setInterval|requestAnimationFrame)\b/,
      /\b(window|document|navigator|localStorage)\./,
      /\bprocess\./,
    ];
    const violations: string[] = [];
    for (const f of all.filter((p) => layer(p) === 'sim')) {
      const text = code(f);
      for (const re of forbidden) if (re.test(text)) violations.push(`${relative(ROOT, f)}: ${re}`);
      for (const spec of importsOf(f)) if (!spec.startsWith('.')) violations.push(`${relative(ROOT, f)} imports "${spec}"`);
    }
    expect(violations).toEqual([]);
  });

  it('the headless harness and session controller stay platform-neutral (no React, DOM or Node built-ins)', () => {
    const neutral = all.filter((p) => (layer(p) === 'app' || layer(p) === 'headless') && !p.endsWith('cli.ts'));
    const violations: string[] = [];
    for (const f of neutral) {
      for (const spec of importsOf(f)) if (!spec.startsWith('.')) violations.push(`${relative(ROOT, f)} imports "${spec}"`);
      if (/\b(window|document)\./.test(code(f))) violations.push(`${relative(ROOT, f)} touches the DOM`);
    }
    expect(violations).toEqual([]);
  });
});
