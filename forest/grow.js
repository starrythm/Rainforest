// grow.js — plants no scan was to be had for, built leaf by leaf: palms, fan palms, wild banana, tree ferns,
// shrubs and saplings with real scanned leaves on them, climbers, lianas, boughs for the roof.
// A blade is a curved sheet with a folded midrib. Every blade knows where it hangs from.
import * as THREE from 'three';
import { mulberry32, texSet, clamp, lerp, smoothstep, noise2 } from './gl.js';
import { leafMat, solidMat } from './shade.js';
import { simplify, hitPoints } from './mesh.js';

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const turn = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), x = cross(k, v), d = dot(k, v) * (1 - c); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; };
export const V = { add, dot, cross, len, unit, turn };

export class Grow {
  constructor() { this.p = []; this.uv = []; this.ao = []; this.pv = []; this.ax = []; this.lf = []; this.tw = []; this.i = []; this.leaves = []; }
  get n() { return this.p.length / 3; }
  v(p, uv, ao = 1, tw = null) { this.p.push(p[0], p[1], p[2]); this.uv.push(uv[0], uv[1]); this.ao.push(ao); this.pv.push(0, 0, 0, 1); this.ax.push(0, 1, 0, 0); this.lf.push(0, 0, 0.01, 0); this.tw.push(...(tw || [0, 0, 0])); return this.n - 1; }
  /** a sheet along a curve. shape(s): half-width share; uv(s, x): x from -1 to 1; returns its tip and the vertices it made */
  sheet({ o, dir, nrm, L, W, nu = 4, nv = 8, fold = 0.2, arch = 0.8, archPow = 1.3, twist = 0, wave = 0, waveN = 5, shape = () => 1, uv, ao = () => 1, seed = 0, skew = 0, tw = null, cup = 0 }) {
    let d = unit(dir), n = unit(add(nrm, d, -dot(nrm, d))), p = o.slice(); const from = this.n, side0 = cross(d, n), mid = [];
    for (let j = 0; j <= nv; j++) {
      const s = j / nv; if (j) { const s1 = (j - 0.5) / nv, da = arch * (Math.pow(s, archPow) - Math.pow((j - 1) / nv, archPow)); d = turn(d, side0, -da); n = turn(n, side0, -da); p = add(p, d, L / nv); void s1; }
      const nt = twist ? turn(n, d, twist * s) : n, sd = cross(d, nt); mid.push(p);
      for (let i = 0; i <= nu; i++) {
        const x = -1 + 2 * i / nu, w = shape(s) * W / 2, f = fold * (1 - 0.35 * s), rf = wave * Math.sin(s * waveN * 6.283 + seed * 7 + (x > 0 ? 1.7 : 0)) * x * x;
        const across = x * w * Math.cos(f), up = Math.abs(x) * w * Math.sin(f) - cup * x * x * w + rf * W;
        this.v(add(add(add(p, sd, across), nt, up), d, skew * Math.abs(x) * w), uv(s, x), ao(s, x), tw ? tw(s, x) : null);
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = from + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, e = c + 1; this.i.push(a, b, c, b, e, c); }
    return { from, to: this.n, tip: p, dir: d, nrm: n, mid };
  }
  /** a tapering tube through points */
  tube(pts, rad, { seg = 6, uvs = 1, ao = 1, aoF = null, rough = 0, cap = false, rng = null } = {}) {
    const from = this.n; let up = Math.abs(unit(add(pts[1], pts[0], -1))[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], run = 0;
    for (let j = 0; j < pts.length; j++) {
      const d = unit(add(pts[Math.min(j + 1, pts.length - 1)], pts[Math.max(j - 1, 0)], -1)); const s = unit(cross(d, up)); up = cross(s, d); if (j) run += len(add(pts[j], pts[j - 1], -1)); const r = typeof rad === 'function' ? rad(j / (pts.length - 1)) : rad[j];
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.2832, rr = r * (1 + (rough ? rough * noise2(Math.cos(a) * 1.7 + pts[j][0] * 3, Math.sin(a) * 1.7 + run * 4, 5) : 0)); this.v(add(add(pts[j], s, Math.cos(a) * rr), up, Math.sin(a) * rr), [i / seg * uvs, run / (6.2832 * Math.max(r, 0.004)) * uvs], aoF ? aoF(j / (pts.length - 1)) : ao); }
    }
    for (let j = 0; j < pts.length - 1; j++) for (let i = 0; i < seg; i++) { const a = from + j * (seg + 1) + i, b = a + 1, c = a + seg + 1, e = c + 1; this.i.push(a, b, c, b, e, c); }
    void cap; void rng; return { from, to: this.n };
  }
  /** everything in these ranges is one blade, hanging from `foot`, ending at `tip` */
  bladeOf(ranges, foot, tip, nrm, id, others = []) {
    const ax0 = add(tip, foot, -1), L = len(ax0) || 1e-3, ax = unit(ax0), la = unit(cross(ax, nrm)); let hw = 1e-3; const vs = [];
    for (const r of ranges) for (let i = r.from; i < r.to; i++) { vs.push(i); const q = [this.p[i * 3] - foot[0], this.p[i * 3 + 1] - foot[1], this.p[i * 3 + 2] - foot[2]]; hw = Math.max(hw, Math.abs(dot(q, la))); }
    const put = (g, i) => { const q = [g.p[i * 3] - foot[0], g.p[i * 3 + 1] - foot[1], g.p[i * 3 + 2] - foot[2]], s = clamp(dot(q, ax) / L, 0, 1), sd = clamp(dot(q, la) / hw, -1, 1); for (let c = 0; c < 3; c++) { g.pv[i * 4 + c] = foot[c]; g.ax[i * 4 + c] = ax[c]; } g.pv[i * 4 + 3] = L; g.ax[i * 4 + 3] = id; g.lf[i * 4] = s; g.lf[i * 4 + 1] = sd; g.lf[i * 4 + 2] = hw; g.lf[i * 4 + 3] = 1; };
    for (const i of vs) put(this, i); for (const [g, r] of others) for (let i = r.from; i < r.to; i++) put(g, i);
    this.leaves.push({ piv: foot, ax, L, hw, la, n: cross(la, ax), id, verts: vs });
  }
  geo() {
    const g = new THREE.BufferGeometry(), f = (a, s) => new THREE.BufferAttribute(Float32Array.from(a), s);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('uv', f(this.uv, 2)); g.setAttribute('aAo', f(this.ao, 1)); g.setAttribute('aPiv', f(this.pv, 4)); g.setAttribute('aAxis', f(this.ax, 4)); g.setAttribute('aLeaf', f(this.lf, 4)); g.setAttribute('aTw', f(this.tw, 3));
    g.setIndex(new THREE.BufferAttribute(this.n > 65535 ? Uint32Array.from(this.i) : Uint16Array.from(this.i), 1)); g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
/** make the levels a Crowd wants from a leaf builder and a wood builder */
export function plant(id, leaf, wood, mats, { lods = [1, 0.35, 0.12], upto = [5, 11, 60], minL = 0.05 } = {}) {
  const gs = []; if (leaf && leaf.i.length) gs.push([leaf.geo(), mats.leaf]); if (wood && wood.i.length) gs.push([wood.geo(), mats.wood]);
  const hits = leaf && leaf.leaves.length ? hitPoints(gs[0][0], leaf.leaves, minL) : [], box = new THREE.Box3(); for (const [g] of gs) box.union(g.boundingBox);
  if (leaf) for (const l of leaf.leaves) { l.geo = gs[0][0]; l.mat = mats.leaf; }
  return { id, hits, units: leaf ? leaf.leaves : [], height: box.max.y, radius: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2, tris: gs.reduce((a, [g]) => a + g.index.count / 3, 0),
    levels: lods.map((k, l) => ({ upto: upto[l], parts: gs.map(([g, m]) => ({ geo: k >= 1 ? g : simplify(g, Math.max(24, Math.round(g.index.count / 3 * k))), mat: m })) })) };
}

// ---------------------------------------------------------------- scanned leaves, by the picture
const atl = new Map();
async function atlas(name) {
  if (atl.has(name)) return atl.get(name);
  const p = fetch(`assets/textures/${name}/atlas.json`).then((r) => r.json()).then((j) => ({ name, regions: j.regions.map((r) => {
    const { u0, v0, u1, v1 } = r.uv, [su, sv] = r.stem_point_uv || [(u0 + u1) / 2, v0], horiz = r.stem_edge_image === 'left' || r.stem_edge_image === 'right', [W, H] = j.size;
    // s runs from the stalk to the tip, x from edge to edge, with the stalk on the midline
    if (horiz) { const fl = r.stem_edge_image === 'right', hw = Math.max(sv - v0, v1 - sv); return { aspect: ((u1 - u0) * W) / (2 * hw * H), uv: (s, x) => [fl ? u1 - s * (u1 - u0) : u0 + s * (u1 - u0), clamp(sv + x * hw, v0 - 0.004, v1 + 0.004)] }; }
    const hw = Math.max(su - u0, u1 - su); return { aspect: ((v1 - v0) * H) / (2 * hw * W), uv: (s, x) => [clamp(su + x * hw, u0 - 0.004, u1 + 0.004), v0 + s * (v1 - v0)] };
  }) }));
  atl.set(name, p); return p;
}
const atlasLeafMat = (name, o = {}) => { const t = texSet(name, ['opacity']); return leafMat({ name, map: t.color, normal: t.normal, rough: t.rough, alpha: t.opacity, cut: 0.45, ns: 1.2, ...o }); };

// ---------------------------------------------------------------- painted blades: palm leaflet, banana, fan
function painted(w, h, f) {
  const col = new Uint8Array(w * h * 4), hgt = new Float32Array(w * h), rgh = new Uint8Array(w * h * 4), nor = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = f((x + 0.5) / w, (y + 0.5) / h), i = y * w + x; col.set([q.c[0] * 255, q.c[1] * 255, q.c[2] * 255, (q.a ?? 1) * 255].map((v) => clamp(v, 0, 255)), i * 4); hgt[i] = q.h; rgh.set([0, clamp(q.r * 255, 0, 255), 0, 255], i * 4); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, dx = hgt[y * w + Math.min(w - 1, x + 1)] - hgt[y * w + Math.max(0, x - 1)], dy = hgt[Math.min(h - 1, y + 1) * w + x] - hgt[Math.max(0, y - 1) * w + x], l = Math.hypot(dx, dy, 1); nor.set([127.5 - 127.5 * dx / l, 127.5 - 127.5 * dy / l, 127.5 + 127.5 / l, 255], i * 4); }
  const mk = (d, srgb) => { const t = new THREE.DataTexture(d, w, h); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
  return { map: mk(col, true), normal: mk(nor), rough: mk(rgh) };
}
const nz = (x, y, s) => noise2(x, y, s) * 0.5 + 0.5;
// one leaflet: ribs along its length, a pale midrib, a dry tip, stains
const palmTex = () => painted(128, 1024, (u, v) => {
  const x = Math.abs(u - 0.5) * 2, rib = 0.5 + 0.5 * Math.cos(u * 88), fine = nz(u * 60, v * 3, 3), st = nz(u * 3, v * 26, 9), sp = nz(u * 22, v * 130, 21), mid = Math.exp(-((x / 0.05) ** 2));
  let c = [0.2 + 0.07 * fine + 0.05 * st, 0.36 + 0.1 * fine + 0.08 * st, 0.13 + 0.04 * fine]; c = c.map((q) => q * (0.86 + 0.14 * rib)); c = c.map((q, i) => lerp(q, [0.5, 0.56, 0.28][i], mid * 0.7));
  const dry = clamp(smoothstep(0.93, 1.0, v + 0.05 * (st - 0.5)) + smoothstep(0.82, 0.9, sp) * 0.7 + smoothstep(0.9, 1.0, x + 0.12 * (st - 0.5)) * 0.35, 0, 1); c = c.map((q, i) => lerp(q, [0.42, 0.33, 0.19][i], dry));
  return { c, h: rib * 0.5 + mid * 2.2 + fine * 0.4, r: 0.42 + 0.2 * dry + 0.1 * st };
});
// half a banana blade: u from midrib to margin, v from stalk to tip; ribs sweep out and a little forward
const bananaTex = () => painted(512, 1024, (u, v) => {
  const t = v - 0.1 * u * u - 0.03 * u, rib = Math.pow(0.5 + 0.5 * Math.cos(t * 6.2832 * 46), 3), fine = nz(t * 620, u * 5, 4), st = nz(u * 4, t * 9, 12), bl = nz(u * 9, v * 16, 31), sp = nz(u * 40, v * 80, 51);
  let c = [0.2 + 0.06 * st, 0.4 + 0.09 * st, 0.12 + 0.03 * st]; c = c.map((q) => q * (0.9 + 0.14 * rib + 0.07 * (fine - 0.5)) * (0.85 + 0.3 * bl));
  const mid = smoothstep(0.035, 0.0, u); c = c.map((q, i) => lerp(q, [0.55, 0.62, 0.34][i], mid * 0.75));
  const dry = clamp(smoothstep(0.93, 1.0, u + 0.14 * (bl - 0.5)) + smoothstep(0.8, 0.86, sp) * 0.5 * smoothstep(0.4, 0.8, bl), 0, 1); c = c.map((q, i) => lerp(q, [0.34, 0.25, 0.13][i], dry));
  return { c, h: rib * 1.6 + fine * 0.3 + mid * 3, r: 0.36 + 0.25 * dry + 0.1 * st };
});
let M = null;
/** the shared materials for what is grown here */
export function growMats() {
  if (M) return M; const pt = palmTex(), bt = bananaTex(), dark = texSet('bark_rough_dark'), grey = texSet('bark_smooth_grey'), mossy = texSet('bark_mossy');
  M = {
    // tints bring each picture's mean down to what leaves of the dark floor really return: about 4 % of red, 7 % of green, 2 % of blue
    palm: leafMat({ name: 'palm', ...pt, skin: [0.05, 0.42], flutter: true, ns: 1.0, tint: [0.8, 0.5, 1.0], sway: 0.01 }),
    fan: leafMat({ name: 'fan', ...pt, skin: [0.12, 0.45], ns: 1.0, tint: [0.7, 0.46, 0.95], sway: 0.01 }),
    banana: leafMat({ name: 'banana', ...bt, skin: [0.26, 1.6], ns: 1.2, tint: [0.95, 0.48, 1.1], trans: [0.65, 1.1, 0.4], sway: 0.01, eaten: true }),
    veined: atlasLeafMat('atlas_veined_leaves', { tint: [0.09, 0.115, 0.2], eaten: true }), elong: atlasLeafMat('atlas_elongated_leaves', { tint: [0.145, 0.16, 0.27] }), heart: atlasLeafMat('atlas_heart_leaves', { tint: [0.125, 0.135, 0.45], sway: 0.002 }), broad: atlasLeafMat('atlas_broad_leaves', { tint: [0.2, 0.205, 0.3] }),
    dead: atlasLeafMat('atlas_dead_leaves', { tint: [0.13, 0.185, 0.19], trans: [0.5, 0.35, 0.25], sway: 0, green: 0.8 }), fresh: atlasLeafMat('atlas_elongated_leaves', { tint: [0.2, 0.115, 0.22], sway: 0, trans: [0.5, 0.5, 0.2] }),
    old: atlasLeafMat('atlas_veined_leaves', { name: 'old', tint: [0.11, 0.046, 0.17], trans: [0.5, 0.35, 0.25], sway: 0, eaten: true, green: 0.75 }), rot: atlasLeafMat('atlas_broad_leaves', { name: 'rot', tint: [0.17, 0.066, 0.2], trans: [0.4, 0.3, 0.2], sway: 0, eaten: true, green: 0.7 }),
    stem: solidMat({ name: 'stem', map: dark.color, normal: dark.normal, rough: dark.rough, tile: 0.5, leafy: true, tint: [1.9, 2.0, 1.4], moss: 0.3, sway: 0.012 }), petiole: solidMat({ name: 'petiole', tint: [0.11, 0.165, 0.05], roughK: 0.45, leafy: true, sway: 0.01 }),
    bark: solidMat({ name: 'bark', map: grey.color, normal: grey.normal, rough: grey.rough, tile: 1.6, moss: 0.62, ns: 1.5, tint: [0.95, 0.95, 0.9], ssr: true }), barkDark: solidMat({ name: 'barkDark', map: mossy.color, normal: mossy.normal, rough: mossy.rough, tile: 1.3, moss: 0.45, ns: 1.4, tint: [0.75, 0.75, 0.75] }), liana: solidMat({ name: 'liana', map: dark.color, normal: dark.normal, rough: dark.rough, tile: 0.45, moss: 0.5, ns: 1.3 }),
  };
  return M;
}

// ---------------------------------------------------------------- the plants
const UP = [0, 1, 0], round = (a) => [Math.cos(a), 0, Math.sin(a)];
/** a palm: fronds in a spiral, each a bowed rib with two rows of folded leaflets */
export function palm(seed, { fronds = 9, L = 1.9, trunk = 0.25, trunkR = 0.035, spread = 0.95, leaflet = 0.42, pairs = 34 } = {}) {
  const r = mulberry32(seed), lf = new Grow(), st = new Grow(), m = growMats(), top = [0.06 * trunk * (r() - 0.5), trunk, 0.06 * trunk * (r() - 0.5)];
  if (trunk > 0.3) { const pts = []; for (let j = 0; j <= 14; j++) { const s = j / 14; pts.push([top[0] * s * s, (trunk + 0.12) * s - 0.1, top[2] * s * s]); } st.tube(pts, (s) => trunkR * (1.25 - 0.4 * s) * (1 + 0.06 * Math.sin(s * trunk * 60)), { seg: 9, ao: 0.7 });
    // the fronds rise from a sheath, not from a cut end
    const sh = []; for (let j = 0; j <= 6; j++) sh.push([top[0], trunk - 0.16 + 0.07 * j * (L / 1.9), top[2]]); st.tube(sh, (s) => trunkR * lerp(1.0, 0.16, s * s) * (1 + 0.5 * Math.sin(Math.min(1, s * 1.5) * 3.1416)), { seg: 9, ao: 0.6 }); }
  for (let k = 0; k < fronds; k++) {
    const age = k / (fronds - 1), a = k * 2.39996 + r() * 0.5, el = lerp(1.42, 0.35, Math.pow(age, 0.8)) * lerp(1, 0.85, r()), fl = L * lerp(0.72, 1.05, Math.sin(age * 2.6) * 0.7 + 0.3 * r()), pet = 0.2 * fl, id = r();
    let d = unit(add([0, Math.sin(el), 0], round(a), Math.cos(el))), p = add(top, round(a), 0.02); const sd = unit(cross(d, UP)); const pts = [p], dirs = [d], N = 22, arch = spread * lerp(0.7, 1.35, r()) * (0.75 + 0.5 * age);
    for (let j = 1; j <= N; j++) { const da = arch * (Math.pow(j / N, 1.6) - Math.pow((j - 1) / N, 1.6)); d = turn(d, sd, -da); p = add(p, d, fl / N); pts.push(p); dirs.push(d); }
    const rr = [], at = (s) => { const f = clamp(s, 0, 1) * N, i = Math.min(N - 1, Math.floor(f)), t = f - i; return [add(pts[i], add(pts[i + 1], pts[i], -1), t), unit(add(dirs[i], add(dirs[i + 1], dirs[i], -1), t))]; };
    const rib = st.tube(pts, (s) => 0.0085 * (1 - 0.85 * s) * (L / 1.9) + 0.001, { seg: 5, ao: 0.8 });
    for (let q = 0; q < pairs; q++) for (const side of [-1, 1]) {
      const s = lerp(pet / fl, 0.985, (q + 0.25 * side + 0.25) / pairs) + (r() - 0.5) * 0.006, [o, dd] = at(s), up = unit(cross(sd, dd)), u = (s - pet / fl) / (1 - pet / fl), ll = leaflet * (L / 1.9) * Math.pow(Math.sin(clamp(0.12 + 0.8 * u, 0, 1) * Math.PI), 0.55) * lerp(0.88, 1.08, r());
      if (r() < 0.03 + 0.05 * age) continue;      // torn away long ago
      const fwd = lerp(1.0, 0.3, Math.pow(Math.max(u, 0), 1.4)), out = unit(add(add(dd, sd, side * fwd * 1.4 * -1), up, 0.32 + 0.18 * r())), nr = unit(add(up, sd, side * 0.25)), kink = r() < 0.07 ? 1.6 : 0, i2 = r();
      rr.push(lf.sheet({ o, dir: out, nrm: nr, L: ll, W: ll * 0.085 + 0.008, nu: 2, nv: 5, fold: 0.5, arch: 0.55 + 0.6 * r() + 0.5 * age + kink, twist: (r() - 0.5) * 0.5, shape: (t) => Math.min(1, 0.35 + t * 5) * Math.pow(Math.max(0, 1 - t * t * t), 0.7) + 0.015, uv: (t, x) => [0.5 + x * 0.5, t], ao: (t) => lerp(0.5, 1, clamp(0.25 + u * 0.6 + t * 0.4, 0, 1)), tw: (t) => [t, i2, ll] }));
    }
    lf.bladeOf(rr, pts[0], pts[N], UP, id, [[st, rib]]);
  }
  return plant('palm', lf, st, { leaf: m.palm, wood: m.petiole });
}
/** a fan palm (Licuala): round pleated leaves cut square at the rim, on long stalks */
export function fanPalm(seed, { leaves = 9, R = 0.42, stalk = 0.85 } = {}) {
  const r = mulberry32(seed), lf = new Grow(), st = new Grow(), m = growMats();
  for (let k = 0; k < leaves; k++) {
    const age = k / leaves, a = k * 2.39996 + r(), el = lerp(1.35, 0.45, age) * lerp(0.9, 1.05, r()), sl = stalk * lerp(0.75, 1.15, r()), id = r(); let d = unit(add([0, Math.sin(el), 0], round(a), Math.cos(el))), p = [0, 0.04, 0]; const sd = unit(cross(d, UP)), pts = [p];
    for (let j = 1; j <= 10; j++) { d = turn(d, sd, -0.05 * j * 0.3); p = add(p, d, sl / 10); pts.push(p); }
    const tb = st.tube(pts, (s) => 0.008 * (1 - 0.4 * s), { seg: 5, ao: 0.7 }), face = unit(add(turn(d, sd, -0.5 - 0.5 * age), [0, 0, 0])), up = unit(cross(sd, face)), RR = R * lerp(0.75, 1.1, r()), rr = [], W = 17, gap = 0.5;
    for (let w = 0; w < W; w++) {
      const th0 = -Math.PI + gap / 2 + (2 * Math.PI - gap) * (w / W), th1 = -Math.PI + gap / 2 + (2 * Math.PI - gap) * ((w + 1) / W), from = lf.n, nv = 7, pl = 3, droop = 0.1 + 0.16 * r();
      for (let j = 0; j <= nv; j++) { const s = j / nv, ra = RR * s * (1 - 0.06 * Math.abs((w + 0.5) / W - 0.5)); for (let i = 0; i <= 2 * pl; i++) { const x = i / (2 * pl), sp = w < W - 1 ? lerp(1, 0.965, smoothstep(0.55, 1, s)) : 1, th = lerp(th0, th0 + (th1 - th0) * sp, x), pleat = (i % 2 ? 1 : -1) * 0.011 * smoothstep(0, 0.25, s) * (1 + s), dr = -droop * RR * s * s * s - 0.12 * RR * s * s * Math.abs(Math.cos(th * 0.5 + 1.57));
          lf.v(add(add(add(p, face, Math.cos(th) * ra), sd, Math.sin(th) * ra), up, pleat + dr + 0.05 * RR * s), [x, 0.08 + 0.86 * s], lerp(0.65, 1, s)); } }
      for (let j = 0; j < nv; j++) for (let i = 0; i < 2 * pl; i++) { const q = from + j * (2 * pl + 1) + i; lf.i.push(q, q + 1, q + 2 * pl + 1, q + 1, q + 2 * pl + 2, q + 2 * pl + 1); }
      rr.push({ from, to: lf.n });
    }
    void tb; lf.bladeOf(rr, p, add(p, face, RR * 0.95), up, id);      // the fan nods on the end of its stalk
  }
  return plant('fan', lf, st, { leaf: m.fan, wood: m.petiole });
}
/** wild banana / heliconia: paddles torn along their ribs, the old ones hanging in strips */
export function banana(seed, { leaves = 8, L = 1.55, W = 0.52, stalk = 0.5, stem = 0.75 } = {}) {
  const r = mulberry32(seed), lf = new Grow(), st = new Grow(), m = growMats(), base = [0, stem, 0];
  st.tube([[0, -0.1, 0], [0.01, stem * 0.5, 0.01], [0, stem, 0], [0, stem + 0.25, 0.01]], (s) => lerp(0.055, 0.028, s) * (L / 1.5), { seg: 10, ao: 0.9 });
  for (let k = 0; k < leaves; k++) {
    const age = k / Math.max(1, leaves - 1), a = k * 2.5 + r() * 0.8, el = lerp(1.3, 0.35, Math.pow(age, 0.7)), bl = L * lerp(0.8, 1.1, r()) * (k ? 1 : 0.75), bw = W * lerp(0.85, 1.1, r()) * (k ? 1 : 0.13), id = r(); let d = unit(add([0, Math.sin(el), 0], round(a), Math.cos(el))), p = base.slice(); const sd = unit(cross(d, UP)), pts = [p];
    for (let j = 1; j <= 8; j++) { d = turn(d, sd, -0.02 - 0.03 * age); p = add(p, d, stalk / 8); pts.push(p); }
    const mid = [p], md = [d], N = 30, arch = (k ? lerp(1.0, 2.1, age) : 0.15) * lerp(0.8, 1.2, r()); for (let j = 1; j <= N; j++) { d = turn(d, sd, -arch * (Math.pow(j / N, 1.5) - Math.pow((j - 1) / N, 1.5))); p = add(p, d, bl / N); mid.push(p); md.push(d); }
    const tb = st.tube([...pts, ...mid.slice(1)], (s) => 0.0125 * (L / 1.5) * Math.pow(1 - s, 0.8) + 0.0012, { seg: 6, ao: 0.95 }), rr = [];
    const wid = (s) => Math.pow(Math.sin(Math.PI * clamp(0.04 + 0.955 * Math.pow(s, 0.8), 0, 1)), 0.55);
    for (const side of [-1, 1]) {
      // the half-blade, in strips: a tear is a gap between two strips that no longer hang alike
      let j = 0; while (j < N) {
        const tear = age < 0.15 ? 14 : Math.max(2, Math.round(lerp(13, 2.2, age) * (0.4 + 1.2 * r()))), j1 = Math.min(N, j + tear), hang = k ? 0.3 + 0.8 * age * r() : 1.6, nu = 6, from = lf.n, nar = age > 0.2 ? 0.012 : 0;
        for (let q = j; q <= j1; q++) { const s = q / N, o = mid[q], dd = md[q], up = unit(cross(sd, dd)), w = wid(s) * bw / 2; let pp = o.slice(), dir = unit(add(add([0, 0, 0], sd, -side * 1), up, 0.35)); dir = unit(add(dir, dd, 0.18)); const ax = unit(dd);
          for (let i = 0; i <= nu; i++) { const u = i / nu; if (i) { dir = turn(dir, ax, side * (hang + 0.35) * -1 / nu * (0.5 + u)); pp = add(pp, dir, w / nu); }
            const e = (q === j ? 1 : q === j1 ? -1 : 0) * nar * u, ruff = 0.012 * Math.sin(s * 40 + u * 5 + side) * u; lf.v(add(add(pp, dd, e * bl), up, ruff), [0.01 + 0.98 * u, clamp(s + 0.1 * u * u * 0, 0.005, 0.995)], lerp(0.75, 1, u)); } }
        for (let q = 0; q < j1 - j; q++) for (let i = 0; i < nu; i++) { const b = from + q * (nu + 1) + i; if (side > 0) lf.i.push(b, b + 1, b + nu + 1, b + 1, b + nu + 2, b + nu + 1); else lf.i.push(b, b + nu + 1, b + 1, b + 1, b + nu + 1, b + nu + 2); }
        rr.push({ from, to: lf.n }); j = j1;
      }
    }
    lf.bladeOf(rr, pts[0], mid[N], UP, id, [[st, tb]]);
  }
  return plant('banana', lf, st, { leaf: m.banana, wood: m.petiole });
}
/** a twig: leaves in pairs or alternating along a bent stem. Adds to lf / st and returns where it ends */
function twig(lf, st, at, r, { o, dir, L, n, leaf, pair = false, up = UP, r0 = 0.005, droop = 0.4, spread = 1.0, nu = 2, nv = 5, aoIn = 0.45, size = null, pet = 0.12, seg = 4, loose = 0.5 }) {
  let d = unit(dir), p = o.slice(); const sd = Math.abs(d[1]) > 0.97 ? [1, 0, 0] : unit(cross(d, up)), N = Math.max(4, Math.round(n / 2)), pts = [p], ds = [d];
  for (let j = 1; j <= N; j++) { d = unit(add(turn(d, sd, -droop / N), [(r() - 0.5) * 0.12, (r() - 0.5) * 0.08, (r() - 0.5) * 0.12])); p = add(p, d, L / N); pts.push(p); ds.push(d); }
  st.tube(pts, (s) => r0 * (1 - 0.75 * s), { seg, aoF: (s) => lerp(aoIn, 1, s) });
  for (let k = 0; k < n; k++) {
    if (r() < 0.07 && k < n - 1) continue; const s = clamp(lerp(0.12, 1, (k + 0.6 + (r() - 0.5) * loose) / n), 0.05, 1), f = s * N, i = Math.min(N - 1, Math.floor(f)), q = add(pts[i], add(pts[i + 1], pts[i], -1), f - i), dd = ds[i], across = unit(cross(dd, up)), upn = unit(cross(across, dd));
    for (const side of pair ? [-1, 1] : [k % 2 ? 1 : -1]) {
      const reg = at.regions[Math.floor(r() * at.regions.length)], ll = leaf * (size ? size(s) : lerp(0.75, 1.1, Math.sin(s * 2.8))) * lerp(1 - 0.4 * loose, 1 + 0.3 * loose, r()), fw = k === n - 1 ? 2.5 : lerp(0.35 - 0.3 * loose, 0.8 + 0.5 * loose, r()), out = unit(add(add(add([0, 0, 0], across, side * spread), dd, fw), upn, (0.25 + 0.7 * loose) * (r() - 0.35)));
      const foot = q, base = add(foot, out, ll * pet), tb = pet > 0 ? st.tube([foot, add(foot, out, ll * pet * 0.5), base], [0.0011 + r0 * 0.12, 0.001 + r0 * 0.1, 0.001 + r0 * 0.08], { seg: 3, ao: lerp(aoIn, 1, s) }) : null;
      const sh = lf.sheet({ o: base, dir: out, nrm: unit(add(add(upn, across, side * -0.15 + (r() - 0.5) * (0.4 + loose)), dd, (r() - 0.5) * loose)), L: ll, W: ll / reg.aspect, nu, nv, fold: 0.16 + 0.16 * r(), arch: 0.5 + 0.9 * r(), twist: (r() - 0.5) * 0.7, wave: 0.02, uv: reg.uv, seed: r(), ao: () => lerp(aoIn, 1, clamp(s * 0.8 + 0.25, 0, 1)) });
      lf.bladeOf([sh], foot, sh.tip, upn, r(), tb ? [[st, tb]] : []);
    }
  }
  return { tip: p, dir: d };
}
/** a shrub of the dark floor: a few arching stems, big veined leaves with drip tips */
export async function shrub(seed, { h = 1.4, stems = 5, kind = 'veined', leaf = 0.2, per = 16, lean = 0.5 } = {}) {
  const r = mulberry32(seed), at = await atlas({ veined: 'atlas_veined_leaves', elong: 'atlas_elongated_leaves', broad: 'atlas_broad_leaves', heart: 'atlas_heart_leaves' }[kind]), lf = new Grow(), st = new Grow(), m = growMats();
  for (let k = 0; k < stems; k++) {
    const a = k * 2.4 + r() * 1.2, L = h * lerp(0.65, 1.1, r()), d = unit(add(UP, round(a), lean * lerp(0.4, 1.3, r()))), N = 8; let p = add([0, -0.03, 0], round(a), 0.03), dd = d; const pts = [p], sd = unit(cross(d, UP));
    for (let j = 1; j <= N; j++) { dd = unit(add(turn(dd, sd, -0.1), [(r() - 0.5) * 0.3, 0.02, (r() - 0.5) * 0.3])); p = add(p, dd, L * 0.62 / N); pts.push(p); }
    st.tube(pts, (s) => lerp(0.0075, 0.004, s) * (h / 1.4), { seg: 6, aoF: (s) => lerp(0.35, 0.8, s) });
    twig(lf, st, at, r, { o: p, dir: dd, L: L * 0.42, n: Math.ceil(per * 0.5), pair: kind === 'veined', leaf, r0: 0.0038 * (h / 1.4), droop: 0.5, aoIn: 0.6, nu: 4, nv: 7 });
    for (let j = 2; j <= N; j++) { const aa = r() * 6.28, b = unit(add(add(dd, round(aa), 1.1), UP, 0.25)); twig(lf, st, at, r, { o: pts[j], dir: b, L: L * 0.36 * lerp(0.7, 1.2, r()), n: Math.ceil(per * 0.42), pair: kind === 'veined', leaf: leaf * 0.92, r0: 0.0028 * (h / 1.4), droop: 0.6, aoIn: 0.45, nu: 4, nv: 7 }); }
  }
  return plant('shrub', lf, st, { leaf: m[kind], wood: m.stem }, { lods: [1, 0.3, 0.1] });
}
/** a bough: the unit the roof and the middle storey are made of. Some two hundred leaves on real branching */
export async function bough(seed, { L = 2.4, kind = 'elong', leaf = 0.135, subs = 17, per = 21, droop = 0.35, loose = 0.8 } = {}) {
  const r = mulberry32(seed), at = await atlas({ elong: 'atlas_elongated_leaves', broad: 'atlas_broad_leaves', veined: 'atlas_veined_leaves' }[kind]), lf = new Grow(), st = new Grow(), m = growMats(); let p = [0, 0, 0], d = unit([1, 0.22, 0]); const pts = [p], ds = [d], N = 14;
  for (let j = 1; j <= N; j++) { d = unit(add(turn(d, [0, 0, 1], -droop / N), [0, (r() - 0.5) * 0.16, (r() - 0.5) * 0.2])); p = add(p, d, L / N); pts.push(p); ds.push(d); }
  st.tube(pts, (s) => lerp(0.02, 0.004, Math.pow(s, 0.7)) * (L / 2.4), { seg: 5, ao: 0.8 });
  for (let k = 0; k < subs; k++) { const s = lerp(0.14, 0.97, k / (subs - 1)), i = Math.min(N - 1, Math.floor(s * N)), side = k % 2 ? 1 : -1, dir = unit([ds[i][0] * 0.9, 0.12 + 0.35 * (r() - 0.35), side * lerp(1.1, 0.7, s) + (r() - 0.5) * 0.3]), sl = L * lerp(0.42, 0.2, s) * lerp(0.75, 1.2, r());
    twig(lf, st, at, r, { o: pts[i], dir, L: sl, n: Math.max(5, Math.round(per * sl / (L * 0.34))), leaf, r0: 0.0055 * (L / 2.4), droop: 0.45, aoIn: 0.55, nu: 2, nv: 3, pet: 0.1, seg: 3, loose }); }
  return plant('bough', lf, st, { leaf: m[kind], wood: m.stem }, { lods: [1, 0.45, 0.2], upto: [9, 18, 70], minL: 9 });
}
/** a climber on a trunk: a few stems, leaves of every age on long stalks, held out to the light and hanging by the tip.
 *  Made for a cylinder of radius R, its thickest side toward +Z */
export async function climber(seed, { R = 0.45, h = 2.6, n = 90, leaf = 0.17, arc = 2.0, stems = 6 } = {}) {
  const r = mulberry32(seed), at = await atlas('atlas_heart_leaves'), lf = new Grow(), st = new Grow(), m = growMats(), surf = (a, y, k = 0) => [Math.sin(a) * (R + k), y, Math.cos(a) * (R + k)];
  for (let v = 0; v < stems; v++) {
    let a = (v / (stems - 1) - 0.5) * arc + (r() - 0.5) * 0.5, y = r() * 0.3; const top = h * lerp(0.35, 1, Math.pow(r(), 0.7)), pts = []; let da = 0;
    while (y < top) { pts.push(surf(a, y, 0.01)); y += 0.05; da = da * 0.8 + (r() - 0.5) * 0.07; a += da; } if (pts.length < 4) continue; st.tube(pts, (s) => lerp(0.008, 0.0025, s), { seg: 5, ao: 0.6 });
    const cnt = Math.round(n / stems * (top / h) * lerp(0.7, 1.3, r()));
    for (let k = 0; k < cnt; k++) {
      const u = Math.pow((k + r()) / cnt, 0.75), q = pts[Math.min(pts.length - 1, Math.floor(u * pts.length))], aa = Math.atan2(q[0], q[2]), out = [Math.sin(aa), 0, Math.cos(aa)], tan = [Math.cos(aa), 0, -Math.sin(aa)], side = r() * 2 - 1, reg = at.regions[Math.floor(r() * at.regions.length)];
      const ll = leaf * lerp(0.35, 1.5, Math.pow(r(), 1.6)) * lerp(1.1, 0.7, u), pl = ll * lerp(0.4, 1.3, r()), pd = unit(add(add(add([0, 0, 0], out, lerp(0.6, 1.1, r())), tan, side * 1.1), UP, lerp(-0.1, 0.8, r()))), knee = add(q, pd, pl * 0.6), base = add(add(q, pd, pl), UP, -0.12 * pl), dir = unit(add(add(add([0, -1, 0], UP, 0.75 * r()), out, lerp(0.25, 1.1, r())), tan, side * lerp(0.2, 0.9, r()))), face = unit(add(add(out, UP, lerp(0.3, 1.6, r())), tan, (r() - 0.5) * 1.3));
      const tb = st.tube([q, knee, base], [0.0021, 0.0017, 0.0013], { seg: 4, ao: 0.7 }), sh = lf.sheet({ o: base, dir, nrm: face, L: ll, W: ll / reg.aspect * lerp(0.85, 1.1, r()), nu: 4, nv: 7, fold: 0.08 + 0.22 * r(), arch: 0.2 + 0.9 * r(), twist: (r() - 0.5) * 0.6, uv: reg.uv, seed: r(), wave: 0.015, waveN: 2, ao: () => 0.85 });
      lf.bladeOf([sh], q, sh.tip, out, r(), [[st, tb]]);
    }
  }
  return plant('climber', lf, st, { leaf: m.heart, wood: m.petiole }, { lods: [1, 0.4, 0.14] });
}
/** a fallen leaf, curled the way wet leaves dry and soften again */
export async function litterLeaf(seed, kind = 'dead') {
  const r = mulberry32(seed), at = await atlas({ dead: 'atlas_dead_leaves', fresh: 'atlas_elongated_leaves', old: 'atlas_veined_leaves', rot: 'atlas_broad_leaves' }[kind]), lf = new Grow(), reg = at.regions[seed % at.regions.length], L = 0.1, sh = lf.sheet({ o: [-L / 2, 0.008, 0], dir: unit([1, 0.12 + 0.2 * r(), 0]), nrm: UP, L, W: L / reg.aspect, nu: 4, nv: 5, fold: 0.1 + 0.5 * r(), arch: 0.3 + 0.9 * r(), twist: (r() - 0.5) * 1.0, uv: reg.uv, wave: 0.05, waveN: 2, seed: r() });
  lf.bladeOf([sh], [-L / 2, 0.008, 0], sh.tip, UP, r()); for (let i = 0; i < lf.lf.length; i += 4) lf.lf[i] *= 0.15;      // it lies on the ground: the drops barely stir it
  return plant('litter', lf, null, { leaf: growMats()[kind] }, { lods: [1, 0.25], upto: [4.5, 14], minL: 9 });
}
