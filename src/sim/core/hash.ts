/**
 * State fingerprinting. Two simulations are considered identical when the
 * canonical JSON serialisation of their state hashes to the same value.
 * Key order is stable because every state object is constructed by the same
 * code paths.
 */
import { hashString } from './rng';

export function fingerprint(value: unknown): string {
  const json = JSON.stringify(value);
  const a = hashString(json);
  const b = hashString(json, 0x9747b28c);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
