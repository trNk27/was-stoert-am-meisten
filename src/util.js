export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
/** Framerate independent smoothing factor. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const chance = (p) => Math.random() < p;
/** pickW({a: 3, b: 1}) returns "a" three times out of four. */
export function pickW(weights) {
  let sum = 0;
  for (const k in weights) sum += weights[k];
  let x = Math.random() * sum;
  for (const k in weights) if ((x -= weights[k]) <= 0) return k;
  return Object.keys(weights)[0];
}
export const angleTo = (from, to) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
export const liters = (v) => v.toFixed(1).replace('.', ',');
