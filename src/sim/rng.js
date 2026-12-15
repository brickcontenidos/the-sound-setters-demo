/**
 * Pure deterministic PRNG (Mulberry32).
 * State is a single 32-bit unsigned integer so snapshots are exact and portable.
 */
export function normalizeSeed(seed) {
  return (Number(seed) >>> 0) || 1;
}

export function nextUint32(state) {
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  const value = ((r ^ (r >>> 14)) >>> 0);
  return { state: t, value };
}

export function nextFloat01(state) {
  const step = nextUint32(state);
  return { state: step.state, value: step.value / 4294967296 };
}
