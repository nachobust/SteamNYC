/**
 * Engine identification, recorded in snapshots and headless reports so that a
 * result can always be traced back to the code that produced it.
 *
 * Bump `ENGINE_VERSION` whenever a change alters simulation results for an
 * unchanged config and seed (the determinism tests will fail on such a change
 * if a reference hash is pinned).
 */
export const ENGINE_NAME = 'steamnyc';
export const ENGINE_VERSION = '0.2.0';
