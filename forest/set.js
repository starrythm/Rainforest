// set.js — dressing the place: which plant stands where, the trees, the roof and the holes in it.
import * as THREE from 'three';
import { G, mulberry32, noise2, fbm2, smoothstep, clamp, lerp } from './gl.js';
import { Grow, growMats, palm, fanPalm, banana, shrub, bough, climber, litterLeaf } from './grow.js';
import { scan } from './scan.js';
import { Crowd, place } from './mesh.js';
import { pathAt, pathNear, spot, groundH, PUDDLES, EYE } from './world.js';

// ---- holes in the roof: [x, z, radius] at the lower (14 m) and the upper (27 m) sheet
export const GAPS = { low: [[2.6, -18.6, 4.6], [1.4, -13.2, 2.6], [-6.5, -9.0, 1.7], [5.6, -5.0, 1.5], [-2.0, -1.0, 2.1], [-4.2, -17.5, 1.6], [9.5, -21, 2.2]], high: [[3.2, -23.5, 7.2], [1.6, -15.5, 4.2], [-9.5, -12.5, 2.6], [8.4, -8.6, 2.4], [-1.9, -0.6, 2.9], [12, -27, 3.5]] };

/** one copy after another into the Crowd of its plant */
export class Dresser {
  constructor() { this.lists = new Map(); this.lens = []; for (let s = -0.6; s <= 14.2; s += 0.12) { const p = pathAt(s); this.lens.push([p.x, groundH(p.x, p.z) + EYE, p.z]); } }
  /** does anything of it come closer to the lens than `gap`? */
  hitsLens(v, m, gap) {
    const x0 = m[12], z0 = m[14], sc = Math.hypot(m[0], m[1], m[2]), R = v.radius * 1.5 * sc + gap; const near = this.lens.filter((q) => (q[0] - x0) ** 2 + (q[2] - z0) ** 2 < R * R); if (!near.length) return false;
    for (const part of v.levels[v.levels.length - 1].parts) { const P = part.geo.attributes.position.array; for (let i = 0; i < P.length; i += 3) { const a = P[i], b = P[i + 1], c = P[i + 2], x = m[0] * a + m[4] * b + m[8] * c + m[12], y = m[1] * a + m[5] * b + m[9] * c + m[13], z = m[2] * a + m[6] * b + m[10] * c + m[14]; for (const q of near) { const dx = x - q[0], dz = z - q[2], dy = (y - q[1]) * (y > q[1] ? 1 : 0.75); if (dx * dx + dz * dz + dy * dy < gap * gap) return true; } } }
    return false;
  }
  add(v, m, gap = 0.34) { if (gap > 0 && this.hitsLens(v, m, gap)) return false; if (!this.lists.has(v)) this.lists.set(v, []); this.lists.get(v).push(m); return true; }
  build(scene, opt = {}) { const out = []; for (const [v, mats] of this.lists) { const c = new Crowd(v.id, v.levels, mats, { castFrom: v.castFrom ?? 1, noCast: v.noCast, ...opt }); c.variant = v; scene.add(c.group); out.push(c); } return out; }
}

// ---------------------------------------------------------------- trunks
/** a bole with plank buttresses; returns geometry standing at the origin */
function bole({ r = 0.6, top = 0.42, h = 16, butt = [], seed = 1, lean = [0, 0], segArc = 7, fine = 1, bend = 0, tip = 0 }) {
  const K = [-1, -0.82, -0.6, -0.36, -0.14, 0, 0.14, 0.36, 0.6, 0.82, 1], nb = butt.length, ys = []; for (let y = -0.35; y < 4.2; y += 0.05 / fine) ys.push(y); for (let y = 4.2; y <= h; y += 0.45) ys.push(y);
  const bs = butt.slice().sort((a, b) => a.a - b.a), M = nb ? nb * (K.length + segArc) : Math.round(26 * fine), P = new Float32Array(ys.length * (M + 1) * 3), I = []; let k = 0;
  for (const y of ys) {
    const t = clamp(y / h, 0, 1), rr = lerp(r, top, Math.pow(t, 0.8)) * (1 - tip * smoothstep(0.58, 1, t)) * (1 + 0.07 * noise2(y * 0.42, seed * 1.7, 41)) * (1 + (nb ? 0.12 : 0.35) * Math.exp(-Math.max(y, -0.2) * (nb ? 1.2 : 2.4))), cx = lean[0] * y + bend * Math.sin(t * 3.1 + seed) * t, cz = lean[1] * y + bend * Math.cos(t * 2.3 + seed * 2) * t, pts = [];
    if (nb) for (let b = 0; b < nb; b++) {
      const B = bs[b], N = bs[(b + 1) % nb], e = B.ext * Math.pow(clamp(1 - y / B.h, 0, 1), 2.1), a0 = B.a + 0.1 * Math.sin(y * 1.9 + b * 2 + seed), th = B.th * (1 + 0.8 * Math.exp(-Math.max(0, y) * 2));
      for (const q of K) { const aq = Math.abs(q), R = rr * (0.96 - 0.04 * aq) + e * Math.pow(1 - aq, 0.75), T = Math.sign(q) * th * (0.5 * Math.pow(aq, 0.35) * lerp(0.55, 1, aq) + 0.6 * Math.pow(aq, 6)), w = 0.07 * e * Math.sin(R * 3.1 + b * 1.7 + seed) * (1 - aq); pts.push([Math.cos(a0) * R - Math.sin(a0) * (T + w), Math.sin(a0) * R + Math.cos(a0) * (T + w)]); }
      const last = pts[pts.length - 1], a1 = Math.atan2(last[1], last[0]); let a2 = N.a + 0.1 * Math.sin(y * 1.9 + ((b + 1) % nb) * 2 + seed) - Math.asin(clamp(N.th * 1.1 / rr, 0, 0.9)); while (a2 <= a1) a2 += 6.28318; while (a2 - a1 > 6.28318) a2 -= 6.28318; const R1 = Math.hypot(last[0], last[1]);
      for (let i = 1; i <= segArc; i++) { const u = i / (segArc + 1), a = lerp(a1, a2, u), R = lerp(R1, rr, Math.sin(u * Math.PI)); pts.push([Math.cos(a) * R, Math.sin(a) * R]); }
    } else for (let i = 0; i < M; i++) { const a = (i / M) * 6.28318; pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
    for (let i = 0; i <= M; i++) { const q = pts[i % M], l = Math.hypot(q[0], q[1]) || 1, n = 0.045 * r * 2 * fbm2(q[0] * 2.1 + seed, y * 0.8 + q[1] * 2.1, 3, seed) + 0.012 * noise2(q[0] * 14 + q[1] * 9, y * 5, seed + 3); P.set([q[0] * (1 + n / l) + cx, y, q[1] * (1 + n / l) + cz], k * 3); k++; }
  }
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < M; i++) { const a = j * (M + 1) + i, b = a + 1, c = a + M + 1, d = c + 1; I.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); finish(g); return g;
}
/** the attributes the bark shader expects, for things that do not move */
function finish(g) { const n = g.attributes.position.count; if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); if (!g.attributes.aAo) g.setAttribute('aAo', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }

export async function buildSet(scene, { say = () => {} } = {}) {
  const r = mulberry32(20261), m = growMats(), D = new Dresser(), stat = [], big = [];
  const fixed = (g, mat, name, cast = true) => { for (const l of cast ? [0, 1] : [0]) { const o = new THREE.Mesh(g, mat); o.layers.set(l); o.name = name; o.frustumCulled = l === 0; scene.add(o); stat.push(o); } };
  // ---------------- materials for the scans
  const wood = { wet: 1, moss: 0.5, tint: [0.62, 0.66, 0.7], green: 0.65, ssr: true }, S = (o = {}) => ({ allSolid: true, lods: [1, 0.35, 0.12], upto: [4, 9, 40], wood: { ...wood, ...o } });
  say('scans');
  const [anth, cala, fern, xan, pach, ger, weed, sorrel, willow, log, thin, stump1, stump2, rocks, sticks, crumbs] = await Promise.all([
    scan('anthurium_botany_01', { weld: true, leaf: { tint: [0.95, 1.05, 1.1] } }), scan('calathea_orbifolia_01', { leaf: { tint: [0.62, 0.78, 0.75] }, lods: [1, 0.45, 0.16] }), scan('fern_02', { lods: [1, 1, 0.5], upto: [5, 11, 60], leaf: { tint: [0.58, 0.68, 0.9] } }),
    scan('potted_plant_02', { hide: ['_pot', '_dirt'], leaf: { tint: [0.27, 0.31, 0.3], green: 0.85 } }), scan('pachira_aquatica_01', { leaf: { tint: [0.55, 0.6, 0.95] }, lods: [1, 0.3, 0.09] }), scan('potted_plant_01', { hide: ['_pot_', 'pebbles', 'plant_01_pot '], lods: [0.3, 0.08, 0.02], upto: [4, 9, 50], minL: 0.07, leaf: { tint: [0.3, 0.4, 0.38] } }),
    scan('weed_plant_02', { leafNames: ['weed'], lods: [1, 0.4, 0.12], upto: [3.5, 7, 16], minL: 0.06, leaf: { tint: [0.55, 0.75, 0.9] } }), scan('shrub_sorrel_01', { leafNames: ['sorrel'], lods: [1, 0.5], upto: [3.5, 9], minL: 9, leaf: { tint: [0.24, 0.38, 0.26] } }), scan('shrub_02', { leafNames: ['shrub'], lods: [1, 0.5, 0.25], upto: [6, 12, 40], minL: 0.1, leaf: { tint: [0.25, 0.58, 0.35] } }),
    scan('dead_tree_trunk_02', S({ moss: 0.78 })), scan('dead_tree_trunk', S({ moss: 0.66 })), scan('tree_stump_01', S({ moss: 0.6 })), scan('tree_stump_02', S({ moss: 0.6 })), scan('rock_moss_set_02', S({ moss: 0.82, tint: [0.6, 0.6, 0.6] })), scan('dry_branches_medium_01', S({ moss: 0.3, ssr: false })), scan('bark_debris_01', { ...S({ moss: 0.2, ssr: false }), lods: [0.06, 0.02], upto: [4, 12] }),
  ]);
  say('grown');
  const palms = [palm(1), palm(2, { fronds: 11, L: 2.3, trunk: 1.1 }), palm(3, { fronds: 8, L: 1.5, spread: 1.2 }), palm(4, { fronds: 13, L: 2.7, trunk: 3.4, trunkR: 0.055, spread: 1.15 }), palm(5, { fronds: 12, L: 2.5, trunk: 5.2, trunkR: 0.06, spread: 1.25 })], fans = [fanPalm(11), fanPalm(12, { leaves: 12, stalk: 1.15, R: 0.46 }), fanPalm(13, { leaves: 7, stalk: 0.6, R: 0.36 })], bans = [banana(21), banana(22, { leaves: 9, L: 1.9, W: 0.56, stem: 1.1 }), banana(23, { leaves: 6, L: 1.2, W: 0.4, stem: 0.4 })];
  const shrubs = [await shrub(31), await shrub(32, { h: 1.9, leaf: 0.23 }), await shrub(33, { h: 0.9, leaf: 0.17, stems: 4 }), await shrub(34, { kind: 'elong', h: 1.7, leaf: 0.17 }), await shrub(35, { kind: 'elong', h: 2.3, leaf: 0.2, stems: 3, lean: 0.25 }), await shrub(36, { kind: 'broad', h: 1.3, leaf: 0.13, per: 20 })];
  const boughs = [await bough(41), await bough(42, { leaf: 0.16, subs: 15 }), await bough(43, { kind: 'broad', leaf: 0.12, per: 24 }), await bough(44, { kind: 'veined', leaf: 0.19, per: 15, subs: 14 })], crowns = [await bough(45, { leaf: 0.135, per: 25, subs: 19, loose: 1.3, droop: 0.5 }), await bough(46, { kind: 'veined', leaf: 0.12, per: 24, subs: 18, loose: 1.2, droop: 0.65 }), await bough(47, { leaf: 0.095, per: 38, subs: 21, loose: 1.4, droop: 0.2 })].map((b) => ({ ...b, id: 'crown', noCast: true, levels: b.levels.map((l, i) => ({ ...l, upto: [13, 24, 90][i] })) })), climbs = [await climber(51, { n: 110 }), await climber(52, { n: 120, h: 3.6, leaf: 0.22, R: 0.6, arc: 1.7 }), await climber(53, { n: 70, h: 2.2, leaf: 0.14, R: 0.45, arc: 2.8, stems: 5 })];
  const dead = []; for (let i = 0; i < 4; i++) dead.push(await litterLeaf(60 + i)); for (let i = 0; i < 4; i++) dead.push(await litterLeaf(70 + i, 'old')); for (let i = 0; i < 5; i++) dead.push(await litterLeaf(80 + i, 'rot')); dead.push(await litterLeaf(91, 'fresh'));
  for (const v of [...palms, ...fans, ...bans, ...shrubs, ...boughs]) v.castFrom = 1; for (const v of dead) v.castFrom = 1;

  // ---------------- by hand: what the eye goes to. [plant, along, right, scale, turn, lean]
  const up = (v, s, right, sc, yaw = r() * 6.28, o = {}) => { const p = spot(s, right); return D.add(v, place(p.x, groundH(p.x, p.z) - (o.sink ?? 0.03), p.z, { yaw: p.yaw + yaw, scale: sc, a: r(), ...o }), o.gap ?? 0.3); };
  const hero = [
    // the opening: an elephant ear to the right of the lens, ferns and a broad rosette to the left, the trail going off into the light
    [xan[0], 1.55, 0.98, 2.1, 2.6], [anth[0], 1.35, -0.92, 1.75, 0.6], [fern[0], 2.3, -1.15, 1.5, 1.2], [cala[0], 2.6, 1.25, 1.7, 4.0], [fern[1], 3.1, 0.95, 1.4, 2.2], [anth[1], 3.5, 1.3, 1.9, 5.0], [fern[0], 3.7, -0.95, 1.45, 4.2], [shrubs[0], 3.2, -1.9, 1.0, 1.0], [pach[1], 3.4, 2.2, 1.45, 0.3],
    // past the great tree
    [anth[0], 5.1, 1.05, 1.9, 1.9], [cala[1], 5.5, -1.0, 1.8, 0.7], [fern[1], 5.9, 1.0, 1.6, 3.9], [xan[0], 6.5, -1.35, 1.7, 1.5], [palms[0], 6.9, 2.1, 1.0, 2.0], [fans[0], 7.6, -1.75, 1.0, 0.4], [fern[0], 7.9, 0.98, 1.5, 5.1], [cala[0], 8.4, 1.25, 1.75, 2.4], [anth[2], 8.8, -0.95, 1.8, 3.3], [bans[0], 9.7, -2.0, 1.0, 5.6], [fern[1], 9.6, -1.0, 1.5, 0.9],
    // where the walk ends: the leaves the rain is seen on
    [anth[0], 11.2, 0.96, 2.15, 4.4], [xan[0], 12.2, 1.35, 1.95, 0.9], [cala[0], 13.15, 0.95, 2.0, 3.1], [anth[1], 13.6, 1.75, 2.2, 1.1], [fern[0], 12.7, -1.0, 1.6, 2.5], [anth[0], 14.6, 1.25, 2.1, 5.6], [fern[1], 14.4, -0.9, 1.5, 1.5], [bans[1], 15.8, -2.5, 1.0, 3.5], [palms[1], 16.2, 2.9, 1.0, 1.3], [fans[1], 15.2, -1.6, 1.0, 3.0], [cala[1], 15.5, 0.95, 1.9, 0.5],
  ]; let lost = 0; for (const [v, s, x, sc, yaw] of hero) if (!up(v, s, x, sc, yaw, { gap: 0.22 }) && !up(v, s, x * 1.35, sc * 0.9, yaw + 1, { gap: 0.22 })) lost++;

  // the great tree, left of the trail, and the roots it sends across
  const T0 = spot(5.6, -3.15), ty = groundH(T0.x, T0.z) - 0.12; { const g = bole({ r: 0.78, top: 0.6, h: 24, seed: 3, tip: 0.88, butt: [{ a: 0.25, ext: 1.35, h: 3.3, th: 0.1 }, { a: 1.35, ext: 1.0, h: 2.6, th: 0.09 }, { a: 2.5, ext: 1.2, h: 3.0, th: 0.1 }, { a: 3.7, ext: 1.1, h: 2.4, th: 0.09 }, { a: 5.05, ext: 1.5, h: 3.6, th: 0.11 }] }); g.translate(T0.x, ty, T0.z); fixed(g, m.bark, 'giant'); big.push({ x: T0.x, z: T0.z, r: 0.75, h: 24 }); }
  const creep = (pts, r0, r1, mat = m.bark) => { const B = new Grow(), N = pts.length * 9, cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], 0, p[1]))), P = []; for (let i = 0; i <= N; i++) { const q = cv.getPointAt(i / N), s = i / N, rr = lerp(r0, r1, s); P.push([q.x + 0.03 * noise2(s * 9, 1, 4), groundH(q.x, q.z) + rr * (0.35 + 0.35 * noise2(s * 7, 5, 9)) - 0.06 * Math.pow(s, 5), q.z + 0.03 * noise2(s * 9, 7, 4)]); } B.tube(P, (s) => lerp(r0, r1, s) * (1 + 0.22 * noise2(s * 14, 3, 7)), { seg: 10, rough: 0.25 }); const g = B.geo(); for (const k of ['aPiv', 'aAxis', 'aLeaf', 'aTw']) g.deleteAttribute(k); fixed(g, mat, 'root'); };
  const wp = (s, x) => { const p = spot(s, x); return [p.x, p.z]; };
  creep([[T0.x + 1.5, T0.z - 0.3], wp(5.2, -0.9), wp(5.0, -0.2), wp(5.25, 0.45), wp(4.8, 1.2), wp(4.9, 2.0)], 0.085, 0.022); creep([[T0.x + 1.2, T0.z - 1.1], wp(6.0, -1.2), wp(5.75, -0.4), wp(5.95, 0.3), wp(6.25, 1.1)], 0.055, 0.015); creep([[T0.x + 1.1, T0.z + 1.0], wp(4.4, -1.3), wp(4.15, -0.5), wp(4.45, 0.2), wp(4.2, 0.9)], 0.045, 0.012); creep([wp(8.7, -2.0), wp(8.45, -0.9), wp(8.2, -0.1), wp(8.5, 0.7), wp(8.3, 1.8)], 0.04, 0.014); creep([wp(10.4, 1.9), wp(10.6, 0.8), wp(10.3, 0.1), wp(10.7, -0.7), wp(10.5, -1.6)], 0.035, 0.012);

  // ---------------- the other trees. Poles and boles, thinning into the mist
  const trees = [], free = (x, z, q) => { const n = pathNear(x, z); if (n.s > -4 && n.d < q) return false; for (const t of trees) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (t.r + 1.3) ** 2) return false; return (T0.x - x) ** 2 + (T0.z - z) ** 2 > 5; };
  for (const [s, x, rr, h] of [[9.2, 3.6, 0.34, 26], [11.5, -3.7, 0.27, 24], [1.2, 3.9, 0.3, 25], [3.6, -5.2, 0.24, 22], [14.2, 5.0, 0.42, 28], [17.5, -3.4, 0.3, 25], [20.5, 4.4, 0.36, 27], [19.5, -6.8, 0.5, 29], [24, 1.2, 0.33, 26], [7.0, 6.2, 0.45, 28], [13.0, -7.0, 0.4, 27]]) { const p = spot(s, x); trees.push({ x: p.x, z: p.z, r: rr, h }); }
  for (let i = 0; i < 900 && trees.length < 72; i++) { const x = lerp(-26, 32, r()), z = lerp(5, -52, r()), rr = r() < 0.4 ? lerp(0.2, 0.5, r() * r()) : lerp(0.05, 0.12, r()); if (!free(x, z, 2.3 + rr * 2)) continue; trees.push({ x, z, r: rr, h: rr > 0.18 ? lerp(22, 30, r()) : lerp(6, 13, r()) }); }
  for (const t of trees) {
    const near = pathNear(t.x, t.z).d < 7.5, bt = t.r > 0.3 ? Array.from({ length: 4 }, (_, i) => ({ a: i * 1.57 + r() * 0.8, ext: t.r * lerp(0.9, 2.2, r()), h: lerp(1.0, 2.4, r()), th: 0.07 })) : []; t.seed = Math.floor(r() * 99); t.lean = [(r() - 0.5) * (t.r < 0.15 ? 0.34 : 0.13), (r() - 0.5) * (t.r < 0.15 ? 0.34 : 0.13)]; t.y = groundH(t.x, t.z) - 0.1;
    const g = bole({ r: t.r, top: t.r * (t.h < 14 ? 0.1 : 0.62), h: t.h, butt: bt, seed: t.seed, lean: t.lean, fine: near ? 0.6 : 0.28, segArc: near ? 4 : 2, bend: t.r < 0.15 ? 0.6 : 0.4, tip: t.h < 14 ? 0 : 0.88 }); g.translate(t.x, t.y, t.z); fixed(g, t.seed % 3 ? m.bark : m.barkDark, 'tree', near);
  }
  // what grows on them
  const cling = (t, v, y0, sc, yaw) => { D.add(v, place(t.x + (t.lean ? t.lean[0] : 0) * y0, t.y + y0, t.z + (t.lean ? t.lean[1] : 0) * y0, { yaw, scale: sc, a: r() }), 0.2); };
  cling({ ...T0, y: ty }, climbs[1], 0.9, 1.34, 1.15); cling({ ...T0, y: ty }, climbs[2], 2.2, 1.74, 0.25); cling({ ...T0, y: ty }, climbs[1], 4.4, 1.28, 0.8); cling({ ...T0, y: ty }, climbs[0], 3.6, 1.7, 2.6);
  for (const t of trees) if (t.r > 0.18 && pathNear(t.x, t.z).d < 9) { const v = climbs[Math.floor(r() * 3)], R = v === climbs[1] ? 0.6 : 0.45; if (r() < 0.6) { cling(t, v, 0.1 + r(), t.r * 1.12 / R, r() * 6.28); cling(t, v, 2 + r() * 2, t.r * 1.06 / R, r() * 6.28); } }
  // ferns that live in the forks and on the bark
  for (const t of [{ ...T0, y: ty, r: 0.78 }, ...trees.filter((q) => q.r > 0.18 && pathNear(q.x, q.z).d < 8)]) for (let k = 0; k < 3; k++) { const a = r() * 6.28, y = lerp(1.6, 7, r()); D.add(r() < 0.7 ? fern[Math.floor(r() * 3)] : anth[1], place(t.x + Math.cos(a) * t.r * 1.02, t.y + y, t.z + Math.sin(a) * t.r * 1.02, { yaw: r() * 6.28, scale: lerp(0.7, 1.2, r()), up: [Math.cos(a), 0.75, Math.sin(a)], a: r() })); }

  // the fallen tree that let the light in, and lesser wreckage
  { const p = spot(16.2, 2.3); D.add(log[0], place(p.x, groundH(p.x, p.z) - 0.05, p.z, { yaw: p.yaw + 0.62, scale: 1.6, a: 0.4 }), 0); const q = spot(10.1, 1.7); D.add(thin[0], place(q.x, groundH(q.x, q.z) - 0.02, q.z, { yaw: q.yaw + 0.9, scale: 1.15, a: 0.7 }), 0); const u = spot(2.4, -2.1); D.add(thin[0], place(u.x, groundH(u.x, u.z), u.z, { yaw: u.yaw - 0.9, scale: 1.25, a: 0.2 }), 0); const w = spot(8.9, 2.6); D.add(stump1[0], place(w.x, groundH(w.x, w.z) - 0.14, w.z, { yaw: 2, scale: 0.8, a: 0.2 }), 0); const e = spot(13.4, -2.1); D.add(stump2[0], place(e.x, groundH(e.x, e.z) - 0.14, e.z, { yaw: 4, scale: 0.85, a: 0.6 }), 0); }
  // ferns and broad leaves have taken the log
  for (let k = 0; k < 13; k++) { const p = spot(14.4 + k * 0.3, 1.1 + k * 0.2 + (r() - 0.5) * 0.3); D.add(k % 3 ? fern[k % 3] : anth[1 + (k % 2)], place(p.x, groundH(p.x, p.z) + 0.45 + 0.15 * r(), p.z, { yaw: r() * 6.28, scale: lerp(0.8, 1.25, r()), a: r() })); }

  // ---------------- the skeleton of the roof
  const r2 = mulberry32(8123), r3 = mulberry32(4407), one = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  /** the middle of a trunk at height y, and its thickness there */
  const core = (t, y) => { const w = clamp(y / t.h, 0, 1), b = t.bend ?? (t.r < 0.15 ? 0.6 : 0.4); return [t.x + t.lean[0] * y + b * Math.sin(w * 3.1 + t.seed) * w, t.y + y, t.z + t.lean[1] * y + b * Math.cos(w * 2.3 + t.seed * 2) * w, lerp(t.r, t.r * (t.h < 14 ? 0.1 : 0.62), Math.pow(w, 0.8)) * (t.h < 14 ? 1 : 1 - 0.88 * smoothstep(0.58, 1, w))]; };
  /** is this place under the open sky? The holes the light falls through are holes to the eye as well */
  const open = (x, y, z, t) => { const in_ = (gs, ks) => gs.some((g, i) => Math.hypot(x - g[0], z - g[1]) < g[2] * ks[i]); return (y < 21 && in_(GAPS.low, t.kl)) || (y > 17 && in_(GAPS.high, t.kh)); };
  /** a tree that stands at the rim of a hole holds its leaves away from it: for that tree the hole ends where its own trunk stands */
  const rim = (t) => { const f = (gs, y) => { const c = core(t, y); return gs.map((g) => Math.min(0.8, Math.hypot(c[0] - g[0], c[2] - g[1]) / g[2] * 0.92)); }; t.kl = f(GAPS.low, Math.min(14, t.h * 0.7)); t.kh = f(GAPS.high, t.h * 0.85); };
  const giant = { x: T0.x, y: ty, z: T0.z, r: 0.78, h: 24, lean: [0, 0], bend: 0, seed: 3 };
  // A grown tree carries its roof on a few great arms, and these fork again.
  for (const t of [...trees, giant]) {
    rim(t); t.kind = Math.floor(r3() * 3); t.size = lerp(0.62, 1.3, r3()); t.arms = []; if (t.h < 14 || pathNear(t.x, t.z).d > 14) continue; const B = new Grow(), n = 8 + Math.floor(r3() * 3);
    const arm = (o, d, L, ra, fork) => { const P = [o], Q = [d], N = 8; for (let j = 1; j <= N; j++) { d = one([d[0] + (r3() - 0.5) * 0.36, d[1] + (r3() - 0.46) * 0.24, d[2] + (r3() - 0.5) * 0.36]); o = [o[0] + d[0] * L / N, o[1] + d[1] * L / N, o[2] + d[2] * L / N]; P.push(o); Q.push(d); }
      if (open(...P[5], t) || open(...P[N], t)) return; const cv = new THREE.CatmullRomCurve3(P.map((p) => new THREE.Vector3(...p))), S = []; for (let j = 0; j <= 30; j++) { const q = cv.getPoint(j / 30); S.push([q.x, q.y, q.z]); } B.tube(S, (s) => ra * lerp(1, 0.2, Math.pow(s, 0.75)) * (1 + 0.5 * Math.exp(-s * 14)), { seg: 8, rough: 0.22 }); t.arms.push([P, Q]);
      for (let f = 0; f < fork; f++) { const i = 3 + Math.floor(r3() * 3), a = (f % 2 ? -1 : 1) * lerp(0.5, 1.0, r3()), e = Q[i], c = Math.cos(a), s = Math.sin(a); arm(P[i], one([e[0] * c - e[2] * s, e[1] + (r3() - 0.4) * 0.4, e[0] * s + e[2] * c]), L * lerp(0.5, 0.72, r3()), ra * 0.52, 0); } };
    for (let j = 0; j < n; j++) { const y = t.h * lerp(0.55, 0.93, (j + r3()) / n), c = core(t, y), a = j * 2.4 + r3() * 0.9, e = lerp(0.35, 1.0, r3()); arm([c[0], c[1], c[2]], [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], lerp(3.2, 5.8, r3()) * lerp(1.12, 0.65, (y / t.h - 0.55) / 0.38), c[3] * lerp(0.34, 0.58, r3()), 2); }
    const g = B.geo(); for (const k of ['aPiv', 'aAxis', 'aLeaf', 'aTw']) g.deleteAttribute(k); fixed(g, t.seed % 3 ? m.bark : m.barkDark, 'arm', false);
  }
  // a liana hangs from something: its upper end is made fast to the nearest arm or trunk
  const posts = []; for (const t of [...trees, giant]) { for (const [P] of t.arms) for (const q of P) if (q[1] - t.y > 8) posts.push(q); if (t.h >= 14) for (let y = 8; y < t.h * 0.9; y += 0.5) { const c = core(t, y); posts.push([c[0], c[1], c[2]]); } }
  const moor = (pts) => { pts = pts.map((q) => q.slice()); for (const [e, w] of [[0, 1], [pts.length - 1, -1]]) { const q = pts[e]; if (q[1] - groundH(q[0], q[2]) < 10) continue; let best = null, bd = 1e9; for (const c of posts) { const d = (c[0] - q[0]) ** 2 + (c[2] - q[2]) ** 2 + 0.2 * (c[1] - q[1]) ** 2; if (d < bd) { bd = d; best = c; } } const d = best.map((x, i) => x - q[i]); for (let i = 0; i < pts.length; i++) { const z = pts[e + w * i], f = Math.pow(0.5, i); if (!z || z[1] - groundH(z[0], z[2]) < 10) break; for (let j = 0; j < 3; j++) z[j] += d[j] * f; } } return pts; };

  // ---------------- lianas: slack loops and straight ropes
  const rope = (pts, r0, mat = m.liana, twist = 0) => { pts = moor(pts); const B = new Grow(), cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), L = cv.getLength(), N = Math.min(340, Math.round(L / 0.06)), still = twist ? 1 : 0.45; let S0 = null; for (let k = 0; k < (twist ? 2 : 1); k++) { const P = []; S0 ||= P; for (let i = 0; i <= N; i++) { const q = cv.getPointAt(i / N), l = i / N * L, a = l * 5 + 2.2 * noise2(l * 0.9, 2, 17) + k * Math.PI, o = twist ? r0 * (0.95 + 2.2 * Math.max(0, noise2(l * 0.7, k, 23) - 0.2)) : 0, K = Math.min(1, r0 / 0.012) * still; P.push([q.x + Math.cos(a) * o + K * (0.06 * noise2(l * 1.3, 0.5, 3) + 0.018 * noise2(l * 4.3, k, 5)), q.y + K * (0.05 * noise2(l * 1.1, 4.5, 4) + 0.015 * noise2(l * 4.7, k, 7)), q.z + Math.sin(a) * o + K * (0.06 * noise2(l * 1.2, 8.5, 8) + 0.018 * noise2(l * 4.1, k, 9))]); } const kr = r0 * (k ? 0.62 : 1), e = pts[pts.length - 1], hang = e[1] - groundH(e[0], e[2]) > 0.8 && e[1] < 8 ? Math.min(0.5, 0.9 / L) : 0; B.tube(P, (s) => (hang ? lerp(1, 0.12, smoothstep(1 - hang, 1, s)) : 1) * kr * (1 + 0.28 * noise2(s * L * 1.7, k, 6) + 0.5 * Math.pow(Math.max(0, noise2(s * L * 2.9, k + 4, 11)), 3)), { seg: 8, rough: 0.35 }); } const g = B.geo(); for (const k of ['aPiv', 'aAxis', 'aLeaf', 'aTw']) g.deleteAttribute(k); fixed(g, mat, 'liana'); return S0; };
  const at = (s, x, y) => { const p = spot(s, x); return [p.x, groundH(p.x, p.z) + y, p.z]; };
  const loop = [at(4.2, -3.1, 19), at(4.6, -2.6, 9), at(5.1, -2.2, 5.4), at(5.9, -1.5, 3.6), at(7.0, -0.1, 2.72), at(7.5, 0.9, 2.95), at(8.3, 2.3, 4.4), at(8.8, 2.9, 7.5), at(9.3, 3.4, 11), at(9.7, 3.9, 20)], hung = rope(loop, 0.024, m.liana, 1);
  // things root on it wherever it runs level
  let lo = 0; hung.forEach((p, i) => { if (p[1] < hung[lo][1]) lo = i; }); for (const [i, v, k] of [[-15, fern[1], 0.5], [-6, fern[2], 0.45], [2, fern[0], 0.6], [5, fern[1], 0.4], [13, anth[2], 0.6], [21, fern[2], 0.5]]) { const p = hung[lo + i]; D.add(v, place(p[0], p[1] - 0.012, p[2], { yaw: r() * 6.28, scale: k, a: r() }), 0.2); } rope([at(12.0, 5.3, 20), at(12.6, 4.6, 12), at(13.6, 3.2, 6.2), at(14.8, 1.6, 4.1), at(15.8, -0.4, 3.9), at(16.2, -2.4, 5.4), at(16.4, -3.6, 10), at(16.7, -4.4, 20)], 0.017); rope([at(1.9, 2.2, 18), at(2.2, 1.9, 8), at(2.6, 1.75, 4), at(2.9, 1.6, 1.2), at(3.0, 1.65, -0.1)], 0.014); rope([at(7.3, -3.0, 19), at(7.6, -2.6, 10), at(7.5, -2.3, 5), at(7.7, -2.2, 1.5), at(7.6, -2.0, -0.1)], 0.021, m.liana, 1); rope([at(13.9, -2.4, 20), at(13.6, -1.9, 11), at(13.4, -1.7, 6), at(13.7, -1.75, 2.2), at(13.5, -1.6, -0.1)], 0.018); rope([at(17.3, 2.9, 21), at(17, 2.0, 13), at(16.6, 1.2, 7.5), at(17.2, 0.2, 5.2), at(18.4, -1.2, 6.0), at(19, -2.4, 11), at(19.4, -3.0, 21)], 0.02);
  for (let k = 0; k < 26; k++) { const s = lerp(3, 24, r()), x = (r() < 0.5 ? -1 : 1) * lerp(1.5, 7, r()), y0 = lerp(16, 22, r()), y1 = r() < 0.5 ? -0.1 : lerp(1.6, 4, r()); rope([at(s + (r() - 0.5) * 1.6, x + (r() - 0.5) * 1.6, y0), at(s + 0.25 * (r() - 0.5), x + 0.3 * r(), lerp(y0, y1, 0.5)), at(s + 0.05, x + 0.2 * r(), y1)], lerp(0.003, 0.011, r() * r())); }

  // ---------------- by rule: the mass of it
  say('scatter');
  const pick = (a) => a[Math.floor(r() * a.length)], put = [], clash = (x, z, q) => { for (const p of put) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < (q * 0.5 + p[2] * 0.5) ** 2) return true; return false; };
  for (const [, s, x, sc] of hero) { const p = spot(s, x); put.push([p.x, p.z, 0.75 * sc * 0.4]); }
  const sow = (n, vs, { lat = [0.9, 8], s = [-2.5, 24], sc = [1, 1.6], q = 0.5, f = null, pw = 1, sink = 0.03, gap = 0.36, lean = 0.12, tries = 12 }) => { let c = 0; for (let i = 0; i < n * tries && c < n; i++) { const ss = lerp(s[0], s[1], r()), x = (r() < 0.5 ? -1 : 1) * lerp(lat[0], lat[1], Math.pow(r(), pw)), p = spot(ss, x); if (f && r() > f(p.x, p.z, ss, x)) continue; if (pathNear(p.x, p.z).d < lat[0] * 0.92) continue; const k = lerp(sc[0], sc[1], r()); if (clash(p.x, p.z, q * k)) continue; const v = pick(vs); if (!D.add(v, place(p.x, groundH(p.x, p.z) - sink, p.z, { yaw: r() * 6.28, scale: k, lean: r() * lean, leanDir: r() * 6.28, a: r() }), gap)) continue; put.push([p.x, p.z, q * k]); c++; } return c; };
  const cl = (k, o) => (x, z) => smoothstep(0.32, 0.66, noise2(x * k + o, z * k - o, 13) * 0.5 + 0.5), N = {};
  N.palm = sow(34, palms.slice(0, 3), { lat: [2.0, 10], sc: [0.85, 1.25], q: 1.15, s: [-2, 26] }); N.palmT = sow(12, palms.slice(3), { lat: [3.2, 12], sc: [0.8, 1.1], q: 1.6, s: [2, 28], gap: 0.6 }); N.ban = sow(13, bans, { lat: [2.3, 10], sc: [0.85, 1.2], q: 1.5, s: [1, 26] }); N.fan = sow(20, fans, { lat: [1.6, 9], sc: [0.85, 1.25], q: 1.1, f: cl(0.2, 4) });
  N.pach = sow(52, pach, { lat: [1.5, 10], sc: [1.1, 2.0], q: 0.75 }); N.ger = sow(26, ger, { lat: [1.5, 8], sc: [1.2, 2.1], q: 0.8, f: cl(0.22, 31) }); N.shr = sow(125, shrubs, { lat: [1.4, 11], sc: [0.75, 1.3], q: 0.8, pw: 1.0, tries: 20 }); N.wil = sow(16, willow, { lat: [2.4, 9], sc: [0.8, 1.2], q: 0.9 });
  N.xan = sow(40, xan, { lat: [1.15, 9], sc: [1.1, 2.3], q: 0.34, tries: 40 }); N.anth = sow(110, anth.slice(0, 4), { lat: [0.85, 8], sc: [1.1, 2.1], q: 0.28, pw: 1.3, tries: 30 }); N.cal = sow(90, cala.slice(0, 3), { lat: [0.8, 7], sc: [1.1, 2.1], q: 0.26, pw: 1.3, tries: 30 }); N.fern = sow(330, fern, { lat: [0.72, 10], sc: [0.9, 1.8], q: 0.28, pw: 1.15, tries: 24 });
  // wherever the ground still shows between them, something has sprouted
  N.fill = 0; for (let s = -2.5; s < 25; s += 0.5) for (let x = -9; x <= 9; x += 0.5) { if (Math.abs(x) < 0.95) continue; const p = spot(s + (r() - 0.5) * 0.45, x + (r() - 0.5) * 0.45); if (pathNear(p.x, p.z).d < 0.9 || clash(p.x, p.z, 0.62)) continue; const v = r() < 0.62 ? fern[Math.floor(r() * 3)] : r() < 0.6 ? pick(anth.slice(1, 4)) : pick(cala.slice(0, 3)), k = lerp(0.85, 1.7, r()); if (D.add(v, place(p.x, groundH(p.x, p.z) - 0.03, p.z, { yaw: r() * 6.28, scale: k, lean: r() * 0.15, leanDir: r() * 6.28, a: r() }), 0.36)) { put.push([p.x, p.z, 0.3 * k]); N.fill++; } }
  N.low = sow(420, [...weed, ...anth.slice(4), ...cala.slice(3), ...fern.slice(2)], { lat: [0.5, 5], sc: [0.8, 1.5], q: 0.13, pw: 1.5, gap: 0 }); N.sor = sow(260, sorrel.slice(0, 5), { lat: [0.42, 3.2], sc: [0.9, 1.6], q: 0.05, pw: 1.4, gap: 0, f: cl(0.6, 7) });
  N.stone = sow(60, rocks, { lat: [0.45, 5], sc: [0.07, 0.24], q: 0.3, sink: 0.04, gap: 0, pw: 1.3 }); N.rock = sow(8, rocks, { lat: [2, 8], sc: [0.4, 0.8], q: 1.6, sink: 0.22, gap: 0.4 }); N.stick = sow(130, sticks, { lat: [0.05, 5], sc: [0.5, 1.1], q: 0.08, sink: 0.015, gap: 0, pw: 1.3, lean: 0.06 }); N.crumb = sow(60, crumbs, { lat: [0.3, 4], sc: [0.4, 0.8], q: 0.15, sink: 0.02, gap: 0 });
  // behind, where only shapes are left
  N.farS = sow(170, [...shrubs, ...palms.slice(0, 3), ...pach.slice(0, 2)], { lat: [9, 24], s: [-2, 34], sc: [1.1, 1.9], q: 1.2, gap: 0, pw: 1.2 });
  // the floor's own skin
  let nl = 0; for (let i = 0; i < 60000 && nl < 12500; i++) { const s = lerp(-2.2, 18, r()), x = (r() - 0.5) * 2 * lerp(0.2, 4.2, Math.pow(r(), 0.8)), p = spot(s, x), d = Math.abs(x); if (d < 0.5 && r() > 0.3) continue; const y = groundH(p.x, p.z), e = 0.05, nx = groundH(p.x - e, p.z) - groundH(p.x + e, p.z), nz = groundH(p.x, p.z - e) - groundH(p.x, p.z + e); let wet = false; for (const q of PUDDLES) if (Math.hypot(q.x - p.x, q.z - p.z) < 1.4 && y < q.lvl) { wet = true; if (r() < 0.82) { wet = null; } else D.add(pick(dead), place(p.x, q.lvl - 0.006, p.z, { yaw: r() * 6.28, scale: lerp(0.5, 1.1, r()), a: r() }), 0); break; } if (wet !== false) continue; D.add(pick(dead), place(p.x, y + 0.012 * r(), p.z, { yaw: r() * 6.28, scale: lerp(0.55, 1.5, r() * r()), up: [nx + (r() - 0.5) * 0.09, 0.1, nz + (r() - 0.5) * 0.09], a: r() }), 0); nl++; }
  N.litter = nl;
  // A broken limb of the fallen tree ends a foot above the trail. Litter has caught under it, and ferns have come up round it, into it.
  { const r4 = mulberry32(991), c = [1.98, -14.42]; for (let i = 0; i < 46; i++) { const a = r4() * 6.28, d = 0.06 + 0.45 * Math.pow(r4(), 1.3), x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d * 0.8, h = 0.05 * Math.max(0, 1 - d / 0.2); D.add(dead[Math.floor(r4() * dead.length)], place(x, groundH(x, z) + 0.008 + h * r4(), z, { yaw: r4() * 6.28, scale: lerp(0.6, 1.5, r4()), up: [Math.cos(a) * 0.5 * r4(), 1, Math.sin(a) * 0.5 * r4()], a: r4() }), 0); }
    for (const [dx, dz, v, k] of [[-0.1, 0.23, fern[0], 1.2], [0.18, 0.29, fern[1], 1.15], [-0.32, -0.03, fern[1], 1.25], [0.12, -0.28, fern[0], 1.35], [0.4, 0.05, fern[2], 1.2], [0.02, 0.46, sorrel[0], 1.7], [-0.25, 0.4, weed[0], 1.5], [0.3, 0.5, sorrel[1], 1.6], [-0.4, 0.2, crumbs[0], 0.5], [0.22, 0.5, crumbs[0], 0.45]]) { const x = c[0] + dx, z = c[1] + dz; D.add(v, place(x, groundH(x, z) - 0.03, z, { yaw: r4() * 6.28, scale: k, lean: 0.1, leanDir: r4() * 6.28, a: r4() }), 0); } }

  // ---------------- the middle storey and the roof
  say('roof');
  /** a tuft of twigs and leaves somewhere along an arm, reaching away from it */
  const tuft = (t, k, v, a1, tilt, roll) => { for (let i = 0; i < 6; i++) { const [P, Q] = t.arms[Math.floor(r3() * t.arms.length)], f = lerp(0.3, 1, Math.pow(r3(), 0.65)) * (P.length - 1.001), j = Math.floor(f), u = f - j, p = [0, 1, 2].map((c) => lerp(P[j][c], P[j + 1][c], u)), yaw = Math.atan2(-Q[j][2], Q[j][0]) + (r3() - 0.5) * 2.4, sc = k * 0.6 * t.size, L = 2.4 * sc;
    if ([0.1, 0.5, 0.9].some((w) => open(p[0] + Math.cos(yaw) * L * w, p[1], p[2] - Math.sin(yaw) * L * w, t))) continue;
    const M = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, yaw, tilt, 'YXZ')), new THREE.Vector3(sc, sc, sc)).toArray(); M[3] = a1; M[7] = 0.5; M[11] = 0; D.add(v, Float32Array.from(M), 0); return; } };
  const leafy = (t, n) => { if (t.arms.length) for (let k = 0; k < n; k++) tuft(t, lerp(1.2, 2.8, r3()), r3() < 0.85 ? crowns[t.kind] : crowns[Math.floor(r3() * 3)], r3(), (r3() - 0.35) * 0.9, (r3() - 0.5) * 1.1); }; const crest = (t) => { if (!t.arms.length) return; const g = GAPS.high.reduce((a, q) => { const d = Math.hypot(q[0] - t.x, q[1] - t.z) / q[2]; return d < a[0] ? [d, q] : a; }, [9, null])[1], off = g ? Math.atan2(-(t.z - g[1]), t.x - g[0]) : 0;
    for (let k = 0; k < 13; k++) { const c = core(t, t.h * lerp(0.8, 1, (k + 1) / 13)), yaw = g ? off + (r3() - 0.5) * 4.2 : r3() * 6.28, sc = lerp(1.0, 1.7, r3()) * 0.6 * t.size, M = new THREE.Matrix4().compose(new THREE.Vector3(c[0], c[1], c[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler((r3() - 0.5) * 0.9, yaw, lerp(0, 0.95, k / 12) + (r3() - 0.5) * 0.4, 'YXZ')), new THREE.Vector3(sc, sc, sc)).toArray(); M[3] = r3(); M[7] = 0.5; M[11] = 0; D.add(crowns[t.kind], Float32Array.from(M), 0); } };
  leafy(giant, 90); for (const t of [...trees, giant]) crest(t);
  const limb = (t, y, k, vs) => { const a = r() * 6.28, tilt = lerp(-0.25, 0.75, r()), q = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.7, a, tilt * 0.6, 'YXZ')), M = new THREE.Matrix4().compose(new THREE.Vector3(t.x + t.lean[0] * y, t.y + y, t.z + t.lean[1] * y), q, new THREE.Vector3(k, k, k)).toArray(); const M3 = r(), v0 = pick(vs), roof = vs === crowns, v = roof && r3() < 0.85 ? crowns[t.kind] : v0, s3 = roof ? t.size : 1;
    if (roof && t.arms.length) { tuft(t, k, v, M3, (r3() - 0.35) * 0.9, (r3() - 0.5) * 1.1); return; } if (roof && open(M[12] + Math.cos(a) * 2 * k, M[13], M[14] - Math.sin(a) * 2 * k, t)) return;
    // every tree has leaves of its own kind and size, and no two limbs carry them at the same slant
    const e3 = new THREE.Quaternion().setFromEuler(new THREE.Euler((r3() - 0.5) * (roof ? 1.1 : 0.8), 0, (r3() - 0.42) * (roof ? 0.9 : 0.7))), M2 = new THREE.Matrix4().compose(new THREE.Vector3(M[12], M[13], M[14]), q.multiply(e3), new THREE.Vector3(k * s3, k * s3, k * s3)).toArray(); M2[3] = M3; M2[7] = 0.5; M2[11] = 0; D.add(v, Float32Array.from(M2), y < 8 ? 0.55 : 0); };
  for (const t of trees) {
    const close = pathNear(t.x, t.z).d < 14;
    if (t.h < 14) { const c = close ? 11 : 6; for (let k = 0; k < c; k++) limb(t, t.h * lerp(0.42, 1, (k + r()) / c), lerp(0.7, 1.25, r()), boughs);
      // the leader: a young tree ends in leaves, not in a pole
      for (let k = 0; k < 4; k++) { const y = t.h * (0.93 + 0.02 * k), q = new THREE.Quaternion().setFromEuler(new THREE.Euler((r2() - 0.5) * 0.6, k * 1.7 + r2(), lerp(0.35, 0.95, r2()), 'YXZ')), b = t.r < 0.15 ? 0.6 : 0.4, w = y / t.h, sc = lerp(0.55, 0.8, r2()), M = new THREE.Matrix4().compose(new THREE.Vector3(t.x + t.lean[0] * y + b * Math.sin(w * 3.1 + t.seed) * w, t.y + y, t.z + t.lean[1] * y + b * Math.cos(w * 2.3 + t.seed * 2) * w), q, new THREE.Vector3(sc, sc, sc)).toArray(); M[3] = r2(); M[7] = 0.5; M[11] = 0; D.add(boughs[Math.floor(r2() * 3)], Float32Array.from(M), 0); } }
    else { for (let k = 0; k < 5; k++) if (r() < 0.6) limb(t, lerp(5, 14, r()), lerp(0.8, 1.4, r()), boughs); const c = close ? 34 : 12; for (let k = 0; k < c; k++) { const y = lerp(0.62, 1, (k + r()) / c) * t.h; limb(t, y, lerp(1.6, 3.0, r()) * lerp(1.1, 0.7, (y / t.h - 0.62) / 0.38), crowns); } leafy(t, 44);
      // what climbs and sits on the bark, up where the eye goes at the end
      if (t.arms.length && pathNear(t.x, t.z).d < 10) { for (let k = 0; k < 4; k++) { const y = lerp(4.5, 13, (k + r3()) / 4), c = core(t, y), v = climbs[Math.floor(r3() * 3)]; if (r3() < 0.7) D.add(v, place(c[0], c[1], c[2], { yaw: r3() * 6.28, scale: c[3] * 1.1 / (v === climbs[1] ? 0.6 : 0.45), a: r3() }), 0.2); } for (let k = 0; k < 6; k++) { const a = r3() * 6.28, c = core(t, lerp(6, t.h * 0.75, r3())); D.add(fern[Math.floor(r3() * 3)], place(c[0] + Math.cos(a) * c[3] * 0.98, c[1], c[2] + Math.sin(a) * c[3] * 0.98, { yaw: r3() * 6.28, scale: lerp(0.8, 1.5, r3()), up: [Math.cos(a), 0.75, Math.sin(a)], a: r3() })); } } }
  }
  // Boughs above some thirteen metres never enter the shadow maps; for the light they are these two sheets, opaque but for the gaps and a scatter of small holes.
  const N2 = 512, box = [-34, -58, 74], sheet = (gaps, base, seed) => { const a = new Float32Array(N2 * N2); for (let j = 0; j < N2; j++) for (let i = 0; i < N2; i++) { const x = box[0] + (i + 0.5) / N2 * box[2], z = box[1] + (j + 0.5) / N2 * box[2]; let o = base; for (const [gx, gz, gr] of gaps) { const d = Math.hypot(x - gx, z - gz) * (1 + 0.22 * noise2(x * 0.9, z * 0.9, seed) + 0.12 * noise2(x * 2.7, z * 2.7, seed + 1)); o *= smoothstep(gr * 0.72, gr * 1.12, d); } const hole = smoothstep(0.5, 0.72, noise2(x * 0.75, z * 0.75, seed + 2) * 0.5 + noise2(x * 2.1, z * 2.1, seed + 3) * 0.35 + 0.42); a[j * N2 + i] = 1 - o * (1 - 0.75 * hole * hole); } return a; };
  const low = sheet(GAPS.low, 0.62, 5), high = sheet(GAPS.high, 0.9, 15), data = new Float32Array(N2 * N2 * 4); for (let i = 0; i < N2 * N2; i++) data.set([low[i], high[i], 0, 1], i * 4);
  const half = new Uint16Array(data.length); for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const t = new THREE.DataTexture(half, N2, N2, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; G.uRoof.value = t; G.uRoofBox.value.set(box[0], box[1], 1 / box[2], 1 / box[2]);
  const samp = (a, x, z) => a[clamp(Math.floor((z - box[1]) / box[2] * N2), 0, N2 - 1) * N2 + clamp(Math.floor((x - box[0]) / box[2] * N2), 0, N2 - 1)];
  /** the same question the shaders ask, for choosing where to look for light */
  const roofT = (x, y, z, d) => { const k = 1 / Math.max(d[1], 0.12); return samp(low, x + d[0] * k * (14 - y), z + d[2] * k * (14 - y)) * samp(high, x + d[0] * k * (27 - y), z + d[2] * k * (27 - y)); };

  say('crowds'); const crowds = D.build(scene);
  return { crowds, trees, roofT, counts: { ...N, lost, trees: trees.length }, stat, D };
}
