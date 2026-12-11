// world.js — the lie of the land. A game trail some twenty metres long, walked north (-Z), worn into a trough
// that holds the rain. Only what the lens will pass exists.
import { noise2, fbm2, smoothstep, clamp, lerp } from './gl.js';

// ---- the trail's middle line
const PTS = [[0.35, 5], [0.1, 2], [0, 0], [-0.2, -3], [-0.45, -6], [-0.1, -9], [0.85, -12], [2.3, -15], [3.9, -18], [5.2, -22], [6.0, -28]];
const STEP = 0.1, LINE = [];
{
  const P = (i) => PTS[clamp(i, 0, PTS.length - 1)], raw = [];
  for (let i = 0; i < PTS.length - 1; i++) for (let k = 0; k < 40; k++) { const t = k / 40, t2 = t * t, t3 = t2 * t, f = (c) => 0.5 * (2 * P(i)[c] + (-P(i - 1)[c] + P(i + 1)[c]) * t + (2 * P(i - 1)[c] - 5 * P(i)[c] + 4 * P(i + 1)[c] - P(i + 2)[c]) * t2 + (-P(i - 1)[c] + 3 * P(i)[c] - 3 * P(i + 1)[c] + P(i + 2)[c]) * t3); raw.push([f(0), f(1)]); }
  let acc = 0, next = 0; for (let i = 0; i < raw.length - 1; i++) { const a = raw[i], b = raw[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); while (next <= acc + l) { const t = (next - acc) / l; LINE.push({ x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }); next += STEP; } acc += l; }
}
const S0 = 5.0;       // the walk starts (s = 0) five metres along the line
export const PATH_END = (LINE.length - 1) * STEP - S0;
export function pathAt(s) { const f = clamp((s + S0) / STEP, 0, LINE.length - 1.001), i = Math.floor(f), t = f - i, a = LINE[i], b = LINE[i + 1]; return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t) }; }
/** how far from the trail, how far along it, and on which side (+1 right of the walker) */
export function pathNear(x, z) {
  let b = 1e9, bi = 0; for (let i = 0; i < LINE.length; i += 4) { const d = (LINE[i].x - x) ** 2 + (LINE[i].z - z) ** 2; if (d < b) { b = d; bi = i; } }
  for (let i = Math.max(0, bi - 4); i <= Math.min(LINE.length - 1, bi + 4); i++) { const d = (LINE[i].x - x) ** 2 + (LINE[i].z - z) ** 2; if (d < b) { b = d; bi = i; } }
  const q = LINE[bi], lat = (x - q.x) * -q.tz + (z - q.z) * q.tx; return { d: Math.sqrt(b), s: bi * STEP - S0, side: lat >= 0 ? 1 : -1, lat };
}
/** a spot given as the walker would: so far along, so far to the right */
export function spot(s, right) { const p = pathAt(s); return { x: p.x - p.tz * right, z: p.z + p.tx * right, yaw: Math.atan2(-p.tx, -p.tz) }; }

// ---- where water stands: [along, right, half-length, half-width, depth]
export const PUDDLES = [[1.6, 0.16, 0.75, 0.34, 0.06], [3.9, -0.14, 0.6, 0.3, 0.055], [6.6, 0.1, 1.15, 0.48, 0.075], [9.4, -0.08, 0.95, 0.42, 0.07], [11.9, 0.22, 0.8, 0.4, 0.065], [15.2, -0.1, 1.6, 0.6, 0.08], [19.0, 0.1, 1.4, 0.6, 0.08]].map(([s, r, a, b, d]) => { const c = spot(s, r), t = pathAt(s); return { s, ...c, tx: t.tx, tz: t.tz, a, b, d }; });

function bare(x, z) {
  const n = pathNear(x, z), d = n.d; let h = 0.34 * fbm2(x * 0.085, z * 0.085, 3, 3) + 0.1 * fbm2(x * 0.33 + 7, z * 0.33, 3, 9) - 0.012 * n.s;
  h += (n.side < 0 ? 0.34 : 0.2) * smoothstep(0.55, 3.2, d) + 0.05 * Math.max(0, d - 4);
  h -= 0.13 * Math.exp(-((d / 0.66) ** 2));
  return { h, n };
}
export function puddleAt(x, z) {       // { k: how deep in a hollow (0..1), lvl: the water's height there }
  let k = 0, lvl = -99; for (const p of PUDDLES) { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > 6) continue; const u = (dx * p.tx + dz * p.tz) / p.a, v = (-dx * p.tz + dz * p.tx) / p.b, w = 1 + 0.35 * noise2(x * 2.3, z * 2.3, 41), r2 = (u * u + v * v) * w, q = Math.exp(-r2 * 1.1); if (q * p.d > k) { k = q * p.d; lvl = p.lvl; } }
  return { k, lvl };
}
for (const p of PUDDLES) p.lvl = bare(p.x, p.z).h - p.d * 0.46;
/** the ground, down to the size of a footprint */
export function groundH(x, z) {
  const { h, n } = bare(x, z), p = puddleAt(x, z), d = n.d, tr = Math.exp(-((d / 0.75) ** 2));
  let y = h - p.k + 0.026 * fbm2(x * 1.6, z * 1.6, 3, 21) * (1 - 0.3 * tr) + 0.011 * fbm2(x * 5.5, z * 5.5, 3, 33);
  // feet have been here: prints along the middle, half filled in
  if (d < 0.7) { const sN = n.s / 0.52, i = Math.floor(sN), side = i % 2 ? 1 : -1, u = (sN - i - 0.5) * 0.52, v = n.lat - side * 0.13 - 0.03 * noise2(i * 3.7, 1.3, 8), r = (u / 0.15) ** 2 + (v / 0.055) ** 2; y += -0.013 * Math.exp(-r * 1.1) + 0.004 * Math.exp(-((Math.sqrt(r) - 1.5) ** 2) * 4); }
  return y;
}
export const EYE = 1.5;
