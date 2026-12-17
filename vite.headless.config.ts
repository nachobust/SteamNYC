/**
 * Build configuration for the headless Node CLI (`src/headless/cli.ts`).
 * Bundles the TypeScript sources into a single ES module in `dist-headless/`
 * so it runs on plain Node with no extra runtime dependency.
 */
import { defineConfig } from 'vite';

export default defineConfig({
  logLevel: 'warn',
  build: {
    ssr: 'src/headless/cli.ts',
    outDir: 'dist-headless',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    sourcemap: true,
  },
});
