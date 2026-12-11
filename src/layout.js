// layout.js — the place, as data. Single source of truth for the 2D plan, the
// walkable line sketch and the lit scene. Pure JS (runs in node and the browser).
//
// Lowland tropical rainforest understory, ~02:30, moonless, heavy thunderstorm.
// A muddy game trail runs south -> north, fords a small stream beside a fallen
// tree (whose fall opened a gap in the canopy), and passes a buttressed giant.
// Axes: +X east, +Z south, +Y up. Units: metres.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fade(fx), v = fade(fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm2(x, z, oct = 4, seed = 0) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f, z * f, seed + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

export const WORLD = { half: 44, playR: 27.5, eye: 1.62 };

// ---------------------------------------------------------------- polylines
function sampleCR(pts, step) {
  // uniform Catmull-Rom through pts, resampled to ~step metres; returns [{x,z,s,tx,tz}]
  const raw = [];
  const P = (i) => pts[clamp(i, 0, pts.length - 1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let k = 0; k < 24; k++) {
      const t = k / 24, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      raw.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  raw.push(pts[pts.length - 1].slice());
  const out = [];
  let acc = 0, next = 0, s = 0;
  for (let i = 0; i < raw.length - 1; i++) {
    const [x0, z0] = raw[i], [x1, z1] = raw[i + 1];
    const L = Math.hypot(x1 - x0, z1 - z0);
    while (next <= acc + L) {
      const t = (next - acc) / (L || 1);
      out.push({ x: lerp(x0, x1, t), z: lerp(z0, z1, t), s: next, tx: (x1 - x0) / (L || 1), tz: (z1 - z0) / (L || 1) });
      next += step;
    }
    acc += L; s = acc;
  }
  return out;
}
export function nearest(poly, x, z) {
  let best = 1e9, bi = 0, bt = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + dx * t - x, pz = a.z + dz * t - z;
    const d = px * px + pz * pz;
    if (d < best) { best = d; bi = i; bt = t; }
  }
  const a = poly[bi], b = poly[bi + 1];
  const side = Math.sign((x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x)) || 1;
  return { d: Math.sqrt(best), s: lerp(a.s, b.s, bt), i: bi, side, x: lerp(a.x, b.x, bt), z: lerp(a.z, b.z, bt), tx: a.tx, tz: a.tz };
}
export function pointAt(poly, s) {
  const step = poly[1].s - poly[0].s;
  const f = clamp(s / step, 0, poly.length - 1.001);
  const i = Math.floor(f), t = f - i;
  const a = poly[i], b = poly[i + 1];
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t) };
}

// the trail, south -> north
export const TRAIL_PTS = [
  [2.6, 30], [2.2, 24], [0.6, 18], [-2.2, 12.2], [-1.4, 6.2], [1.8, 1.2], [3.1, -4.6],
  [1.4, -9.4], [-2.8, -14.2], [-2.4, -20], [0.6, -25], [1.6, -31],
];
export const TRAIL = sampleCR(TRAIL_PTS, 0.25);
export const TRAIL_LEN = TRAIL[TRAIL.length - 1].s;

// the stream, west -> east (it flows east)
export const STREAM_PTS = [
  [-46, -1.5], [-36, -4.6], [-26, -2.2], [-17, -5.2], [-10.5, -3.4], [-6.8, -4.6], [-2, -4.0], [3.2, -4.9],
  [9, -3.2], [15.5, -6.2], [24, -4.2], [34, -7.4], [46, -5.5],
];
export const STREAM = sampleCR(STREAM_PTS, 0.25);
export const STREAM_LEN = STREAM[STREAM.length - 1].s;
export const CASCADE_X = -7.0;
export const streamHalfW = (s) => 1.25 + 0.4 * Math.sin(s * 0.19 + 1.0) + 0.22 * Math.sin(s * 0.53);
export const bedY = (x) => -0.006 * (x + 44) - 0.42 * smoothstep(CASCADE_X - 0.7, CASCADE_X + 0.5, x) - 0.75;
// pool under the cascade is deeper
export const waterDepth = (x) => 0.24 + 0.2 * Math.exp(-((x - (CASCADE_X + 1.8)) ** 2) / 3.0);
export const waterY = (x) => bedY(x) + waterDepth(x);

// ---------------------------------------------------------------- features
export const LOG = { a: [11.6, 2.6], b: [5.4, -9.6], r0: 0.5, r1: 0.3 };   // fallen tree: root plate at a, crown end at b
export const GAP = { x: 9.2, z: -3.0, r: 7.5 };                              // the hole it left in the canopy

function distSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return { d: Math.hypot(ax + dx * t - x, az + dz * t - z), t };
}
export const distLog = (x, z) => distSeg(x, z, LOG.a[0], LOG.a[1], LOG.b[0], LOG.b[1]);

// ---------------------------------------------------------------- trees
function makeTrees() {
  const rng = mulberry32(90210);
  const trees = [];
  const add = (t) => { t.id = trees.length; t.seed = Math.floor(rng() * 1e6); trees.push(t); return t; };
  // hero trees, placed by hand
  add({ x: -6.2, z: 8.4, r: 0.92, h: 44, kind: 'emergent', bark: 0, buttress: 6, lean: [0.02, -0.01] });
  add({ x: 6.6, z: -12.2, r: 0.62, h: 36, kind: 'canopy', bark: 1, buttress: 4, lean: [-0.03, 0.02] });
  add({ x: 5.4, z: 13.6, r: 0.46, h: 31, kind: 'canopy', bark: 2, buttress: 3, lean: [0.03, 0.03] });
  add({ x: -4.6, z: -9.2, r: 0.4, h: 29, kind: 'canopy', bark: 1, buttress: 0, lean: [0.05, 0.06] });   // leans toward the stream
  add({ x: -7.8, z: -16.8, r: 0.56, h: 34, kind: 'canopy', bark: 0, buttress: 5, lean: [0.0, 0.02] });
  add({ x: 4.9, z: 21.5, r: 0.36, h: 27, kind: 'canopy', bark: 1, buttress: 0, lean: [-0.04, 0.0] });
  add({ x: -3.6, z: 22.6, r: 0.5, h: 33, kind: 'canopy', bark: 2, buttress: 4, lean: [0.02, 0.02] });
  add({ x: 5.2, z: -22.0, r: 0.44, h: 30, kind: 'canopy', bark: 0, buttress: 3, lean: [0.0, -0.03] });

  const ok = (x, z, r, minGap) => {
    if (Math.hypot(x, z) > WORLD.half - 1) return false;
    if (nearest(TRAIL, x, z).d < r + 1.35) return false;
    const st = nearest(STREAM, x, z);
    if (st.d < streamHalfW(st.s) + 0.9 + r * 1.5) return false;
    if (distLog(x, z).d < 1.6 + r) return false;
    if (r > 0.17 && Math.hypot(x - GAP.x, z - GAP.z) < GAP.r) return false;
    for (const t of trees) if (Math.hypot(t.x - x, t.z - z) < t.r + r + (t.r > 0.17 && r > 0.17 ? minGap : minGap * 0.4)) return false;
    return true;
  };
  // canopy trees
  let tries = 0;
  while (trees.length < 58 && tries++ < 20000) {
    const x = (rng() * 2 - 1) * WORLD.half, z = (rng() * 2 - 1) * WORLD.half;
    const r = 0.2 + rng() * rng() * 0.42;
    if (!ok(x, z, r, 3.6)) continue;
    add({ x, z, r, h: 22 + r * 22 + rng() * 6, kind: 'canopy', bark: Math.floor(rng() * 3), buttress: r > 0.42 ? 3 + Math.floor(rng() * 3) : 0, lean: [(rng() - 0.5) * 0.1, (rng() - 0.5) * 0.1] });
  }
  // poles and treelets under them
  tries = 0;
  while (trees.length < 58 + 120 && tries++ < 40000) {
    const x = (rng() * 2 - 1) * WORLD.half, z = (rng() * 2 - 1) * WORLD.half;
    const r = 0.035 + rng() * 0.1;
    if (!ok(x, z, r, 1.5)) continue;
    add({ x, z, r, h: 4 + r * 90 + rng() * 5, kind: 'pole', bark: Math.floor(rng() * 3), buttress: 0, lean: [(rng() - 0.5) * 0.22, (rng() - 0.5) * 0.22] });
  }
  return trees;
}
export const TREES = makeTrees();

// ---------------------------------------------------------------- rocks
function makeRocks() {
  const rng = mulberry32(4711);
  const rocks = [];
  const inStream = (x, jitter, r, sink) => {
    // find the stream point near this x
    let best = STREAM[0];
    for (const p of STREAM) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    const w = streamHalfW(best.s);
    const off = jitter * w;
    rocks.push({ x: best.x - best.tz * off, z: best.z + best.tx * off, r, sink, seed: Math.floor(rng() * 1e6), flat: 0.7, kind: 'stream' });
  };
  // the cascade: a line of boulders the water drops over
  for (const [dx, j, r] of [[-0.3, -0.85, 0.75], [0.0, -0.3, 0.55], [0.15, 0.25, 0.68], [-0.1, 0.8, 0.8], [0.5, -1.25, 0.9], [0.4, 1.3, 0.7], [0.9, 0.0, 0.4]])
    inStream(CASCADE_X + dx, j, r, 0.45);
  // stepping stones where the trail fords it
  const ford = nearest(STREAM, 3.1, -4.6);
  for (let k = -2; k <= 2; k++) {
    const w = streamHalfW(ford.s);
    const off = (k / 2) * w * 0.92;
    rocks.push({ x: 3.05 + (rng() - 0.5) * 0.3 - STREAM[ford.i].tz * off * 0 + (rng() - 0.5) * 0.25, z: ford.z + off, r: 0.34 + rng() * 0.12, sink: 0.5, seed: Math.floor(rng() * 1e6), flat: 0.42, kind: 'step' });
  }
  // scattered along the stream
  for (let i = 0; i < 46; i++) {
    const x = -42 + rng() * 84;
    if (Math.abs(x - 3.05) < 1.3) continue;
    inStream(x, (rng() * 2 - 1) * 1.25, 0.14 + rng() * rng() * 0.6, 0.35 + rng() * 0.3);
  }
  // a few mossy boulders in the forest
  for (const [x, z, r] of [[-9.5, 2.5, 0.9], [-10.6, 3.4, 0.5], [7.5, 6.5, 0.7], [-6.5, -22, 0.8], [9.5, -17.5, 1.1], [10.6, -16.6, 0.55], [-12, 14, 0.75], [3.6, 9.2, 0.38]])
    rocks.push({ x, z, r, sink: 0.4, seed: Math.floor(rng() * 1e6), flat: 0.75, kind: 'forest' });
  return rocks;
}
export const ROCKS = makeRocks();

// ---------------------------------------------------------------- ground
function relief(x, z) {
  return 1.5 * fbm2(x * 0.028, z * 0.028, 3, 11) + 0.26 * fbm2(x * 0.13, z * 0.13, 3, 23) + 0.05 * fbm2(x * 0.7, z * 0.7, 2, 31);
}
// analytic ground height; the mesh and the walker both read the grid built from it
export function groundAnalytic(x, z) {
  const st = nearest(STREAM, x, z);
  const tr = nearest(TRAIL, x, z);
  const w = streamHalfW(st.s);
  const bx = st.x;                       // the stream's own x at the nearest point
  // beside the water the land follows the stream's own fall; away from it the cascade's step is spread
  // over many metres and read from x alone (the nearest stream point jumps there, and the land must not)
  const awayK = smoothstep(1.5, 8.0, st.d), wide = 7.0 * awayK, dx = lerp(bx, x, awayK);
  const datum = -0.006 * (dx + 44) - 0.42 * smoothstep(CASCADE_X - 0.7 - wide, CASCADE_X + 0.5 + wide, dx) - 0.75 + 0.95;
  let rel = relief(x, z) + 0.35;
  // keep the banks above the water near the stream, let the land rise away from it
  const nearK = smoothstep(1.0, 11.0, st.d);
  rel = lerp(Math.max(rel * 0.25, -0.05), rel, nearK) + 0.5 * smoothstep(6, 40, st.d);
  let h = datum + rel;
  // the trail: worn a little lower, with ruts that hold water
  const tk = Math.exp(-((tr.d / 0.8) ** 2));
  h -= 0.09 * tk;
  h -= 0.05 * tk * Math.max(0, noise2(x * 0.85, z * 0.85, 77));
  // earth heaped at the feet of the big trees
  for (const t of TREES) {
    if (t.r < 0.3) continue;
    const d = Math.hypot(x - t.x, z - t.z);
    if (d < t.r * 7) h += 0.42 * t.r * Math.exp(-((d / (t.r * 2.6)) ** 2));
  }
  // root plate of the fallen tree: a pit where it tore out
  const pit = Math.hypot(x - (LOG.a[0] + 0.9), z - (LOG.a[1] + 1.2));
  h -= 0.35 * Math.exp(-((pit / 1.2) ** 2));
  // the channel
  const bed = bedY(bx) + 0.1 * (st.d / w) ** 2 + 0.035 * noise2(x * 1.7, z * 1.7, 5);
  const k = smoothstep(w * 0.75, w + 1.7, st.d);
  h = lerp(bed, h, k);
  return h;
}

export const GRID = { n: 353, half: WORLD.half };   // 0.25 m cells
let _grid = null;
export function buildGrid() {
  if (_grid) return _grid;
  const n = GRID.n, H = new Float32Array(n * n), dT = new Float32Array(n * n), dS = new Float32Array(n * n);
  const step = (2 * GRID.half) / (n - 1);
  for (let j = 0; j < n; j++) {
    const z = -GRID.half + j * step;
    for (let i = 0; i < n; i++) {
      const x = -GRID.half + i * step;
      H[j * n + i] = groundAnalytic(x, z);
      dT[j * n + i] = nearest(TRAIL, x, z).d;
      const st = nearest(STREAM, x, z);
      dS[j * n + i] = st.d - streamHalfW(st.s);       // signed: < 0 inside the channel
    }
  }
  _grid = { n, step, H, dT, dS };
  return _grid;
}
function sampleGrid(arr, x, z) {
  const g = buildGrid();
  const fx = clamp((x + GRID.half) / g.step, 0, g.n - 1.001), fz = clamp((z + GRID.half) / g.step, 0, g.n - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = arr[j * g.n + i], b = arr[j * g.n + i + 1], c = arr[(j + 1) * g.n + i], d = arr[(j + 1) * g.n + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const groundY = (x, z) => sampleGrid(buildGrid().H, x, z);
export const trailDist = (x, z) => sampleGrid(buildGrid().dT, x, z);
export const streamEdge = (x, z) => sampleGrid(buildGrid().dS, x, z);
export function groundNormal(x, z, e = 0.3) {
  const hx = groundY(x + e, z) - groundY(x - e, z), hz = groundY(x, z + e) - groundY(x, z - e);
  const l = Math.hypot(hx, 2 * e, hz);
  return [-hx / l, (2 * e) / l, -hz / l];
}
// 0..1: how much standing water this spot of ground holds (trail ruts and hollows)
export function puddleAt(x, z) {
  const tk = Math.exp(-((trailDist(x, z) / 1.0) ** 2));
  const n1 = noise2(x * 0.85, z * 0.85, 77);
  const n2 = fbm2(x * 0.33, z * 0.33, 2, 301);
  return clamp(smoothstep(0.12, 0.5, n1) * tk + smoothstep(0.42, 0.62, n2) * 0.8 * (1 - tk), 0, 1);
}

// ---------------------------------------------------------------- what stops a walker
export function makeColliders() {
  const c = [];
  for (const t of TREES) c.push({ x: t.x, z: t.z, r: t.r * (t.buttress ? 1.9 : 1.15) + 0.28 });
  for (const r of ROCKS) if (r.r > 0.5 && r.kind !== 'step') c.push({ x: r.x, z: r.z, r: r.r * 0.85 + 0.2 });
  // the log, as a row of circles
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    c.push({ x: lerp(LOG.a[0], LOG.b[0], t), z: lerp(LOG.a[1], LOG.b[1], t), r: lerp(LOG.r0, LOG.r1, t) + 0.3 });
  }
  c.push({ x: LOG.a[0] + 0.5, z: LOG.a[1] + 0.9, r: 1.5 });   // root plate
  return c;
}

// ---------------------------------------------------------------- the six frames
// Each is where a walker would stand (eye height added at runtime) and what they look at.
export const SHOTS = [
  { name: 'trailhead',  pos: [2.3, 25.0], look: [-1.5, 9.0],  lookY: 1.9, note: 'From the south end, up the trail into the forest.' },
  { name: 'buttress',   pos: [-1.2, 12.6], look: [-6.2, 8.4], lookY: 1.5, note: 'The buttressed giant from four metres, roots, moss and lianas.' },
  { name: 'gap',        pos: [1.6, 1.8],  look: [8.6, -4.2],  lookY: 1.2, note: 'Down to the stream: the fallen tree, the gap above it, rain falling through.' },
  { name: 'ford',       pos: [3.0, -3.4], look: [-7.0, -4.6], lookY: 0.2, note: 'From the ford, upstream to the cascade.' },
  { name: 'understory', pos: [-1.6, -12.6], look: [-4.4, -14.6], lookY: 0.75, eye: 1.1, note: 'Close on wet ferns and broad leaves beside the trail.' },
  { name: 'canopy',     pos: [2.2, -7.2], look: [7.6, -4.0],  lookY: 16, note: 'Looking up through the gap at the sky and the crowns.' },
];
// lightning direction used for the lit version of each frame (unit-ish vector the light comes FROM)
export const SHOT_FLASH = [[0.62, 0.74, 0.22], [0.26, 0.76, -0.6], [-0.46, 0.74, -0.5], [-0.38, 0.74, -0.56], [-0.34, 0.72, 0.6], [0.5, 0.75, -0.3]];
