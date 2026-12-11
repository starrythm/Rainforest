// light.js — where the light comes from.
// The sky is cut into patches: small ones where the roof lets the sky show, large ones where it does not.
// Each sub-frame of a frame is lit by one patch. A stroke of lightning inside the cloud is a glowing region
// of sky some tens of degrees across, and is cut up the same way.
import * as THREE from 'three';
import { mulberry32 } from './gl.js';

/** cut a distribution of sky brightness into n patches. f(dir) → [radiance, importance] */
export function patches(n, f, { minEl = 0.3, seed = 7, cand = 5000, iter = 14 } = {}) {
  const pts = [], rng = mulberry32(seed), ga = Math.PI * (3 - Math.sqrt(5)), y0 = minEl, dOm = (2 * Math.PI * (1 - y0)) / cand;
  for (let i = 0; i < cand; i++) { const y = 1 - (1 - y0) * ((i + 0.5) / cand), r = Math.sqrt(1 - y * y), a = i * ga, d = [Math.cos(a) * r, y, Math.sin(a) * r], [L, w] = f(d); if (L > 0) pts.push({ d, L, w: Math.max(1e-7, w), k: 0 }); }
  // seeds drawn in proportion to importance, then each patch settles on its own share
  const tot = pts.reduce((s, p) => s + p.w, 0), c = []; let acc = 0, j = 0; const order = pts.slice().sort((a, b) => Math.atan2(a.d[2], a.d[0]) - Math.atan2(b.d[2], b.d[0]) || a.d[1] - b.d[1]), off = rng();
  for (const p of order) { acc += p.w / tot * n; while (j < n && acc > j + off) { c.push({ d: p.d.slice() }); j++; } }
  while (c.length < n) c.push({ d: pts[Math.floor(rng() * pts.length)].d.slice() });
  for (let it = 0; it < iter; it++) {
    for (const p of pts) { let b = -2, bk = 0; for (let k = 0; k < n; k++) { const q = c[k].d, v = q[0] * p.d[0] + q[1] * p.d[1] + q[2] * p.d[2]; if (v > b) { b = v; bk = k; } } p.k = bk; p.dot = b; }
    for (const q of c) q.s = [0, 0, 0];
    for (const p of pts) { const s = c[p.k].s; s[0] += p.d[0] * p.w; s[1] += p.d[1] * p.w; s[2] += p.d[2] * p.w; }
    for (const q of c) { const l = Math.hypot(...q.s); if (l > 1e-9) q.d = q.s.map((v) => v / l); }
  }
  for (const q of c) { q.E = 0; q.om = 0; q.v = 0; q.w = 0; }
  for (const p of pts) { const q = c[p.k]; q.E += p.L * dOm; q.om += dOm; q.v += p.w * Math.acos(Math.min(1, p.dot)) ** 2; q.w += p.w; }
  // shuffled, so that what is adjacent in time is not adjacent in the sky
  for (let i = c.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [c[i], c[k]] = [c[k], c[i]]; }
  return c.filter((q) => q.E > 0).map((q) => ({ dir: new THREE.Vector3(...q.d), E: q.E, a: 0.5 * Math.sqrt(q.v / q.w) + 0.02 }));
}

/** the shape of one stroke: several return strokes down the same channel, then the channel's own afterglow */
export function strokeLevel(t, pulses) {
  let v = 0; for (const [t0, a, tau] of pulses) { const x = t - t0; if (x >= 0) v += a * Math.exp(-x / tau) * Math.min(1, x / 0.004 + 0.4); } return v;
}
