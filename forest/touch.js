// touch.js — leaves that touch. Near the lens every broad blade is a body of its own: it has weight, a spring in its joint, water
// gathering on it, and other blades over and under it. A drop does not only move the leaf it hits: that one comes down on the next,
// the two go together, and the water one lets go lands on another. All of it is worked out once, before the first frame, in steps of
// 1/480 s, and handed to the shaders (gl.js) as tables: how far every blade is bent and twisted at every moment, and the drops that did it.
// The spring, its pitch and its damping are those of gl.js (Bhosale et al. 2020).
import * as THREE from 'three';
import { G, mulberry32, smoothstep, clamp, lerp } from './gl.js';
import { groundH } from './world.js';

const T0 = -4, OUT0 = -0.6, OUT1 = 30.7, RATE = 240, H = 1 / 480, SKIN = 0.003;       // seconds, samples a second, the thickness kept between two blades
export const SPOTS = 10, EV = 11, NE = 290, PR = EV + NE, NP = 20, WIDE = PR + NP;      // the columns of the table of events
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const along = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k], fract = (x) => x - Math.floor(x);

// ---------------------------------------------------------------- the shape of a blade
// the cut-out of a leaf is in its picture: read it, so that what touches is what is seen
const stencils = new Map();
function stencil(mat) {
  if (!mat || !mat.uniforms) return null; if (stencils.has(mat)) return stencils.get(mat); let f = null;
  const sep = 'ALPHA_SEP' in mat.defines, map = 'ALPHA_MAP' in mat.defines, t = sep ? mat.uniforms.tAlpha.value : map ? mat.uniforms.tMap.value : null, im = t && t.image;
  if (im && im.width) { const N = 1024, c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, N, N); const d = g.getImageData(0, 0, N, N).data, ch = sep ? 0 : 3, cut = mat.uniforms.uCut.value * 255; f = (u, v) => { u = fract(u); v = fract(t.flipY ? 1 - v : v); return d[(Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N))) * 4 + ch] >= cut; }; }
  stencils.set(mat, f); return f;
}
/** where water leaves a blade: the far, low end of what is really leaf (the corners of the card it is painted on are air) */
export function dripTip(u) {
  if (u.drip !== undefined) return u.drip; const P = u.geo.attributes.position.array, UV = u.geo.attributes.uv && u.geo.attributes.uv.array, I = u.geo.index.array, cut = stencil(u.mat), T = blades(u); let best = -1e9, at = null;
  const n = T.length > 600 ? 2 : T.length > 150 ? 4 : 10, X = (i) => ((P[i * 3] - u.piv[0]) * u.ax[0] + (P[i * 3 + 1] - u.piv[1]) * u.ax[1] + (P[i * 3 + 2] - u.piv[2]) * u.ax[2]) / u.L;
  for (const t of T) { const a = I[t], b = I[t + 1], c = I[t + 2]; if (Math.max(X(a), X(b), X(c)) < 0.5) continue;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const w = [i / n, j / n, 1 - (i + j) / n], mix = (A, s, k) => A[a * s + k] * w[0] + A[b * s + k] * w[1] + A[c * s + k] * w[2]; if (cut && UV && !cut(mix(UV, 2, 0), mix(UV, 2, 1))) continue; const p = [mix(P, 3, 0), mix(P, 3, 1), mix(P, 3, 2)], q = sub(p, u.piv), x = dot(q, u.ax) / u.L, side = dot(q, u.la) / u.hw, f = x - 0.04 * Math.abs(side) - 0.3 * q[1] / u.L; if (f > best) { best = f; at = { p, s: Math.min(1, Math.abs(x)), side }; } } }
  return (u.drip = at);
}
/** the triangles of one blade */
function blades(u) { if (u.tris) return u.tris; const list = trisOf(u.geo), T = new Set(); for (const i of u.verts) for (const t of list.get(i) || []) T.add(t); return (u.tris = [...T]); }
const NX = 15, NY = 9;
/** a blade as a sheet over its own plane: at each knot (along, across) how high it stands, or that there is no leaf there */
function shape(u) {
  if (u.shape) return u.shape; const P = u.geo.attributes.position.array, UV = u.geo.attributes.uv && u.geo.attributes.uv.array, I = u.geo.index.array, cut = stencil(u.mat), loc = new Map(); let x0 = 0;
  for (const i of u.verts) { const q = sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], u.piv), x = dot(q, u.ax) / u.L; if (x < x0) x0 = x; loc.set(i, [x, dot(q, u.la) / u.hw, dot(q, u.n), UV ? UV[i * 2] : 0, UV ? UV[i * 2 + 1] : 0]); }
  const T = blades(u); x0 = Math.max(x0, -1); const h = new Float32Array(NX * NY), n = new Float32Array(NX * NY), sx = (NX - 1) / (1 - x0), sy = (NY - 1) / 2;
  for (const t of T) {
    const a = loc.get(I[t]), b = loc.get(I[t + 1]), c = loc.get(I[t + 2]); if (!a || !b || !c) continue; const X = [a, b, c].map((q) => (q[0] - x0) * sx), Y = [a, b, c].map((q) => (q[1] + 1) * sy), D = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (Math.abs(D) < 1e-9) continue;
    for (let i = Math.max(0, Math.ceil(Math.min(...X) - 1e-6)); i <= Math.min(NX - 1, Math.floor(Math.max(...X) + 1e-6)); i++) for (let j = Math.max(0, Math.ceil(Math.min(...Y) - 1e-6)); j <= Math.min(NY - 1, Math.floor(Math.max(...Y) + 1e-6)); j++) {
      const w1 = ((i - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (j - Y[0])) / D, w2 = ((X[1] - X[0]) * (j - Y[0]) - (i - X[0]) * (Y[1] - Y[0])) / D, w0 = 1 - w1 - w2; if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      if (cut && !cut(w0 * a[3] + w1 * b[3] + w2 * c[3], w0 * a[4] + w1 * b[4] + w2 * c[4])) continue; const k = i * NY + j; h[k] += w0 * a[2] + w1 * b[2] + w2 * c[2]; n[k]++;
    }
  }
  const knots = []; let cx = 0, cy = 0, cz = 0; for (let k = 0; k < h.length; k++) if (n[k]) { h[k] /= n[k]; n[k] = 1; const x = x0 + Math.floor(k / NY) / sx, y = (k % NY) / sy - 1; knots.push([x, y, h[k]]); cx += x * u.L; cy += y * u.hw; cz += h[k]; }
  const m = knots.length || 1; cx /= m; cy /= m; cz /= m; let r = 0; for (const q of knots) r = Math.max(r, Math.hypot(q[0] * u.L - cx, q[1] * u.hw - cy, q[2] - cz));
  return (u.shape = { x0, sx, sy, h, n, knots, mid: [cx, cy, cz], r, area: knots.length / (NX * NY) * (1 - x0) * u.L * 2 * u.hw });
}
const triLists = new WeakMap();
function trisOf(geo) { if (triLists.has(geo)) return triLists.get(geo); const m = new Map(), I = geo.index.array; for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) { const v = I[t + c]; if (!m.has(v)) m.set(v, []); m.get(v).push(t); } triLists.set(geo, m); return m; }
/** height of the sheet at (x, y), or null where there is no leaf */
function sheet(S, x, y) {
  const fx = (x - S.x0) * S.sx, fy = (y + 1) * S.sy; if (fx < 0 || fy < 0 || fx > NX - 1 || fy > NY - 1) return null; const i = Math.min(NX - 2, Math.floor(fx)), j = Math.min(NY - 2, Math.floor(fy)), a = fx - i, b = fy - j, k = i * NY + j;
  const w0 = (1 - a) * (1 - b) * S.n[k], w1 = (1 - a) * b * S.n[k + 1], w2 = a * (1 - b) * S.n[k + NY], w3 = a * b * S.n[k + NY + 1], w = w0 + w1 + w2 + w3; return w < 0.6 ? null : (w0 * S.h[k] + w1 * S.h[k + 1] + w2 * S.h[k + NY] + w3 * S.h[k + NY + 1]) / w;
}

/**
 * crowds: the plants (set.js); view: [{ p, f }] where the lens is and looks, through the film.
 * Fills the shaders' tables; returns the blades it has taken over, with the spots on them that the sky can reach.
 */
export function touch(crowds, view, { reach = 4.0, minL = 0.1, seed = 7, contact = true, trace = false } = {}) {
  const t00 = performance.now(), B = [], m = new THREE.Matrix4(), v = new THREE.Vector3(), r = mulberry32(seed), inst = [];
  // ---------------- which blades
  for (const c of crowds) {
    const V = c.variant; if (!V.hits || !V.hits.length || !V.units || V.id === 'palm' || V.id === 'fern_02') continue; const tips = new Map(); for (const h of V.hits) if (h.k === 4) tips.set(h.l, h);
    for (const raw of c.mats) {
      let near = 1e9; for (const e of view) near = Math.min(near, (e.p[0] - raw[12]) ** 2 + (e.p[2] - raw[14]) ** 2); const sc = Math.hypot(raw[0], raw[1], raw[2]); if (Math.sqrt(near) > reach + V.radius * 1.5 * sc) continue;
      m.fromArray(raw); m.elements[3] = m.elements[7] = m.elements[11] = 0; const pt = (q) => v.set(...q).applyMatrix4(m).toArray(), R = (q) => { const e = m.elements; return unit([e[0] * q[0] + e[4] * q[1] + e[8] * q[2], e[1] * q[0] + e[5] * q[1] + e[9] * q[2], e[2] * q[0] + e[6] * q[1] + e[10] * q[2]]); }; let I = -1;
      for (const u of V.units) {
        const L = u.L * sc, hw = u.hw * sc; if (Math.max(L, hw * 1.6) < minL || !tips.has(u)) continue; const piv = pt(u.piv), ax = R(u.ax), la = R(u.la), n = R(u.n), mid = along(piv, ax, L * 0.5);
        let seen = false; for (const e of view) { const d = sub(mid, e.p), l = len(d); if (l < reach + L * 0.5 && (l < 0.9 || dot(d, e.f) > 0.64 * l)) { seen = true; break; } } if (!seen) continue;
        const S = shape(u); if (S.knots.length < 4) continue; if (I < 0) { I = inst.length; inst.push({ ph: raw[12] * 0.37 + raw[14] * 0.61 + raw[3] * 6, y: raw[13] }); }
        const fl = Math.hypot(ax[0], ax[2]), k = fl > 0.05 ? [ax[2] / fl, 0, -ax[0] / fl] : [1, 0, 0], id = ((u.id + raw[3] * 7.31) % 1 + 1) % 1, tp = dripTip(u) || tips.get(u);
        B.push({ u, S, sc, L, hw, piv, ax, la, n, k, fl, id, I, sway: parseFloat((u.mat && u.mat.defines && u.mat.defines.SWAY) || 0), c: along(along(along(piv, ax, S.mid[0] * sc), la, S.mid[1] * sc), n, S.mid[2] * sc), r: S.r * sc, tip: pt(tp.p), tipS: tp.s, tipSide: tp.side });
      }
    }
  }
  const N = B.length; if (!N) return null;
  const knot = (b, q) => along(along(along(b.piv, b.ax, q[0] * b.L), b.la, q[1] * b.hw), b.n, q[2] * b.sc);
  // where a point lies over blade b: along, across, and how far off the sheet
  const over = (b, p) => { const q = sub(p, b.piv), x = dot(q, b.ax) / b.L, y = dot(q, b.la) / b.hw, h = sheet(b.S, x, y); return h === null ? null : [x, y, dot(q, b.n) - h * b.sc]; };
  const grid = new Map(), cell = 0.6, gk = (x, y, z) => ((Math.floor(x / cell) + 512) * 1024 + Math.floor(y / cell) + 512) * 1024 + Math.floor(z / cell) + 512; B.forEach((b, i) => { b.i = i; const s = Math.ceil(b.r / cell); for (let x = -s; x <= s; x++) for (let y = -s; y <= s; y++) for (let z = -s; z <= s; z++) { const g = gk(b.c[0] + x * cell, b.c[1] + y * cell, b.c[2] + z * cell); if (!grid.has(g)) grid.set(g, []); grid.get(g).push(b); } });
  const none = [], about = (p) => grid.get(gk(p[0], p[1], p[2])) || none, t01 = performance.now();

  // ---------------- who touches whom
  const C = []; let crossing = 0, pairs = 0;
  if (contact) for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    const a = B[i], b = B[j], rr = a.r + b.r + 0.02; if ((a.c[0] - b.c[0]) ** 2 + (a.c[1] - b.c[1]) ** 2 + (a.c[2] - b.c[2]) ** 2 > rr * rr) continue; let any = false;
    for (const [p, q] of [[a, b], [b, a]]) {
      const S = []; let pos = 0, neg = 0; for (const kn of p.S.knots) { if (Math.abs(kn[0]) < 0.12) continue; const w = knot(p, kn), o = over(q, w); if (!o || Math.abs(o[2]) > 0.09 || Math.abs(o[0]) < 0.08) continue; S.push([w, o, Math.abs(kn[0])]); if (o[2] > 0) pos++; else neg++; } if (S.length < 2) continue;
      const g = pos >= neg ? 1 : -1; if (Math.min(pos, neg) > 0.25 * S.length) { crossing++; continue; }      // grown through each other: nothing to be done
      const K = S.filter((s) => g * s[1][2] > -0.02).map((s) => ({ g: g * s[1][2], w: s[0], o: s[1], s: s[2] })).sort((x, y) => x.g - y.g), got = []; for (const s of K) { if (got.length >= 6) break; if (got.every((e) => Math.hypot(...sub(e.w, s.w)) > 0.16 * q.L)) got.push(s); }
      for (const s of got) { const on = along(s.w, q.n, -s.o[2]), dp = sub(s.w, p.piv), dq = sub(on, q.piv), sj = Math.min(1, Math.abs(s.o[0]));
        const A = [g * s.s * dot(cross(p.k, dp), q.n), g * s.s * dot(cross(p.ax, dp), q.n), -g * sj * dot(cross(q.k, dq), q.n), -g * sj * dot(cross(q.ax, dq), q.n)]; const arm = Math.abs(A[0]) + Math.abs(A[1]) + Math.abs(A[2]) + Math.abs(A[3]); if (s.g > 0.4 * arm || s.g < -0.09 * arm) continue;
        const sw = g * (q.n[0] * 0.8 + q.n[2] * 0.45); C.push({ i: p.i, j: q.i, g: s.g - SKIN, A, si: p.I === q.I ? 0 : sw * p.sway * Math.max(0, s.w[1] - inst[p.I].y), sj: p.I === q.I ? 0 : -sw * q.sway * Math.max(0, on[1] - inst[q.I].y) }); any = true; }
    }
    if (any) pairs++;
  }

  // ---------------- what the sky can reach, and what the drops do
  const up = unit([-0.2, 7.4, -0.1]), tabE = new Float32Array(WIDE * N * 4), hits = [], push = Array.from({ length: N }, () => []); let shaded = 0, tried = 0;
  const put = (row, col, a, b = 0, c = 0, d = 0) => { const o = (row * WIDE + col) * 4; tabE[o] = a; tabE[o + 1] = b; tabE[o + 2] = c; tabE[o + 3] = d; };
  for (const b of B) {
    const { S, L, id } = b; b.area = S.area * b.sc * b.sc; b.M = Math.max(2e-5, 0.13 * b.area); b.w = 6.2832 * clamp(0.8 / L, 0.95, 9); b.z = lerp(0.11, 0.2, smoothstep(0.15, 0.6, L)); b.Ib = b.M * L * L / 5; b.It = b.M * b.hw * b.hw * 0.22; b.spots = [];
    const free = S.knots.filter((q) => q[0] > 0.12); let open = 0; const n0 = 36; for (let q = 0; q < n0 && free.length; q++) {
      const kn = free[Math.floor(r() * free.length)], x = clamp(kn[0] + (r() - 0.5) / S.sx, 0.1, 1), y = clamp(kn[1] + (r() - 0.5) / S.sy, -1, 1), h = sheet(S, x, y), K = h === null ? kn : [x, y, h], p = knot(b, K); tried++;
      let cover = false; for (let d = 0.03; d < 1.0 && !cover; d += 0.05) { const e = along(p, up, d); for (const o of about(e)) { if (o === b) continue; const s0 = over(o, e), s1 = over(o, along(e, up, 0.05)); if ((s0 || s1) && (s0 ? s0[2] : s1[2]) * (s1 ? s1[2] : s0[2]) <= 0) { cover = true; break; } } }
      if (cover) { shaded++; continue; } open++; if (b.spots.length < SPOTS) b.spots.push({ p, s: K[0], side: K[1] });
    }
    const flat = Math.abs(dot(b.n, up)), seenBySky = b.area * (0.15 + 0.85 * flat) * open / n0; b.gap = b.spots.length ? clamp(1 / (110 * seenBySky + 1e-4), 0.13, 1.8) : 1.8; b.spots.forEach((s, k) => put(b.i, k, s.s, s.side));
    const ph = id * 71.3, base = Math.floor(T0 / b.gap + ph), big = smoothstep(0.08, 0.28, L); let ne = 0;
    for (let e = 0; e < NE; e++) { const at = (base + e + 0.1 + 0.8 * r()) * b.gap, k = Math.floor(r() * Math.max(1, b.spots.length)), z = 3.1e-4 * lerp(lerp(0.08, 0.4, big), 1.9, Math.pow(r(), lerp(4, 1.8, big))), t = at - ph * b.gap; if (t > OUT1 + 2) break; ne++; const s = b.spots[k]; put(b.i, EV + e, s ? at : 1e6, k, z); if (s) push[b.i].push([t, s.s, s.side, z, b.n, dot(b.n, up) > 0 ? -1 : 1]); }
    const pT = lerp(2.2, 5.5, fract(id * 53.7)), pb = Math.floor(T0 / pT + id * 19); b.pT = pT; b.load = []; for (let e = 0; e < NP; e++) { const w = 0.2 * Math.min(L, 0.2025 / L) * lerp(0.45, 1.3, r()) * smoothstep(0.13, 0.26, L) * (0.2 + 0.8 * b.fl) * (0.35 + 0.65 * Math.min(1, open / n0 * 2)); b.load.push(w); put(b.i, PR + e, w); } b.pb = pb;
    put(b.i, SPOTS, base, pb, b.gap, ne); hits.push(b);
  }
  // what leaves one blade by its point lands on the next one down
  let onLeaf = 0; for (const b of B) {
    b.floor = -1e3; const g = groundH(b.tip[0], b.tip[2]); let to = null; for (let d = 0.02; d < Math.min(1.6, b.tip[1] - g) && !to; d += 0.02) { const e = [b.tip[0], b.tip[1] - d, b.tip[2]]; for (const o of about(e)) { if (o === b) continue; const s0 = over(o, e), s1 = over(o, [e[0], e[1] - 0.02, e[2]]); if (s0 && s1 && s0[2] * s1[2] <= 0) { const f = Math.abs(s0[2]) / (Math.abs(s0[2]) + Math.abs(s1[2]) + 1e-9); to = { o, y: e[1] - 0.02 * f, x: Math.min(1, Math.abs(s0[0])), side: s0[1], d }; break; } } }
    if (!to) continue; onLeaf++; b.floor = to.y; const L = b.L, T = lerp(0.28, 2.4, fract(b.id * 37.7)) / (0.35 + 0.65 * smoothstep(0.1, 0.45, L)), R = lerp(0.0017, 0.0025, fract(b.id * 91)), fall = Math.sqrt(to.d / 4.9), vel = Math.sqrt(19.6 * to.d), sg = dot(to.o.n, up) > 0 ? -1 : 1, P = push[to.o.i];
    for (let k = Math.ceil(T0 / T + b.id * 53); (k - b.id * 53) * T < OUT1; k++) P.push([(k - b.id * 53) * T + fall, to.x, to.side, 4189 * R * R * R * vel, to.o.n, sg]);
    for (let e = 0; e < NP - 1; e++) { const at = (b.pb + e + 1 - b.id * 19) * b.pT, w = b.load[e]; if (w < 0.028 || at > OUT1) continue; for (let q = 0; q < 6; q++) P.push([at + fall + q * 0.042, to.x, to.side, w * 2.2e-3 * vel / 2, to.o.n, sg]); }
  }

  // ---------------- thirty seconds of it
  const t02 = performance.now(), pT = Float64Array.from(B, (b) => b.pT), p0 = Float64Array.from(B, (b) => b.id * 19), pB = Int32Array.from(B, (b) => b.pb), ld = new Float64Array(N * (NP + 1)); for (const b of B) ld.set(b.load, b.i * (NP + 1));
  const F = (n) => new Float64Array(n), bx = F(N), bv = F(N), tx = F(N), tv = F(N), eq = F(N), ib = F(N), it = F(N), cb = F(N * 4), ct = F(N * 4), nb = F(N), nt = F(N), NT = Math.ceil((OUT1 - OUT0) * RATE) + 2, half = new Uint16Array(NT * N * 2), toH = THREE.DataUtils.toHalfFloat, ptr = new Int32Array(N), nxt = F(N).fill(-1e9);
  const step = (o, i, w, d) => { const e = Math.exp(-d * H), c = Math.cos(w * H), s = Math.sin(w * H); o[i * 4] = e * (c + d / w * s); o[i * 4 + 1] = e * s / w; o[i * 4 + 2] = -e * (w * w + d * d) / w * s; o[i * 4 + 3] = e * (c - d / w * s); };
  for (const b of B) { const i = b.i, w = b.w, d = b.z * w; ib[i] = 1 / b.Ib; it[i] = 1 / b.It; step(cb, i, w, d); step(ct, i, 1.75 * w, 1.5 * d); push[i].sort((p, q) => p[0] - q[0]); const s = Math.min(0.0008 / (b.L * b.L), 0.022) * 0.55; nb[i] = s * Math.sqrt(4 * d * (w * w + d * d) * H); nt[i] = 1.3 * s * Math.sqrt(4 * 1.5 * d * (3.06 * w * w + 2.25 * d * d) * H); }
  const gauss = new Float32Array(65536); for (let i = 0; i < gauss.length; i += 2) { const a = Math.sqrt(-2 * Math.log(r() + 1e-9)), q = 6.2832 * r(); gauss[i] = a * Math.cos(q); gauss[i + 1] = a * Math.sin(q); }
  const K = C.length, ci = Int32Array.from(C, (c) => c.i), cj = Int32Array.from(C, (c) => c.j), cg = Float64Array.from(C, (c) => c.g), ca = F(K * 4), cw = F(K), lam = F(K), cap = F(K), act = new Int32Array(K), hot = new Int32Array(K), si = Float64Array.from(C, (c) => c.si), sj = Float64Array.from(C, (c) => c.sj), tg = F(K); C.forEach((c, k) => { ca.set(c.A, k * 4); cw[k] = c.A[0] ** 2 * ib[c.i] + c.A[1] ** 2 * it[c.i] + c.A[2] ** 2 * ib[c.j] + c.A[3] ** 2 * it[c.j];
    // a blade is soft: it presses no harder than its own spring would if it were bent by this much, and then it gives way
    const a = B[c.i], b = B[c.j], f = (I, w, l) => I * w * w / (Math.abs(l) + 1e-6); cap[k] = H * 0.13 * Math.min(f(a.Ib, a.w, c.A[0]), 1.6 * f(a.It, 1.75 * a.w, c.A[1]), f(b.Ib, b.w, c.A[2]), 1.6 * f(b.It, 1.75 * b.w, c.A[3])); });
  const fi = Int32Array.from(C, (c) => B[c.i].I), fj = Int32Array.from(C, (c) => B[c.j].I), wind = F(inst.length); let worst = 0, deep = 0, met = new Uint8Array(K), gi = 0, nh = 0;
  const gapOf = (k) => { const i = ci[k], j = cj[k], o = k * 4; return cg[k] + ca[o] * bx[i] + ca[o + 1] * tx[i] + ca[o + 2] * bx[j] + ca[o + 3] * tx[j] + si[k] * wind[fi[k]] + sj[k] * wind[fj[k]]; };
  const total = Math.ceil((OUT1 - T0) / H) + 2; for (let q = 0; q < total; q++) {
    const t = T0 + q * H; gi = Math.floor(r() * 32768) * 2; if (q % 8 === 0) for (let a = 0; a < inst.length; a++) { const p = inst[a].ph; wind[a] = Math.sin(t * 0.71 + p) * 0.6 + Math.sin(t * 1.33 + p * 1.7) * 0.4 + 0.3 * Math.sin(t * 2.9 + p * 3.1); }
    for (let i = 0; i < N; i++) {
      const k = t / pT[i] + p0[i], n = Math.floor(k), l = n - pB[i], e = l >= 0 && l < NP ? ld[i * (NP + 1) + l] * (k - n) : 0, y = bx[i] - e, u = bv[i], x = tx[i], w = tv[i], o = i * 4; gi = (gi + 2) & 65534;
      bx[i] = e + cb[o] * y + cb[o + 1] * u; bv[i] = cb[o + 2] * y + cb[o + 3] * u + nb[i] * gauss[gi]; tx[i] = ct[o] * x + ct[o + 1] * w; tv[i] = ct[o + 2] * x + ct[o + 3] * w + nt[i] * gauss[gi + 1];
      if (nxt[i] > t) continue; const b = B[i], P = push[i]; while (ptr[i] < P.length && P[ptr[i]][0] <= t) {      // a drop pushes square to the blade, however steeply it falls on it
        const [, s, side, z, nn, sg] = P[ptr[i]++], pn = z * (0.25 + 0.75 * Math.abs(dot(nn, up))) * sg, at = [b.ax[0] * s * b.L + b.la[0] * side * b.hw, b.ax[1] * s * b.L + b.la[1] * side * b.hw, b.ax[2] * s * b.L + b.la[2] * side * b.hw], lim = 0.42 * b.w;
        bv[i] += clamp(s * dot(cross(b.k, at), nn) * pn * ib[i], -lim, lim); tv[i] += clamp(s * dot(cross(b.ax, at), nn) * pn * it[i], -lim * 1.4, lim * 1.4); }
      nxt[i] = ptr[i] < P.length ? P[ptr[i]][0] : 1e9;
    }
    if (q % 6 === 0) { nh = 0; for (let k = 0; k < K; k++) if (gapOf(k) < 0.02) hot[nh++] = k; }      // the rest cannot meet before the next look
    let na = 0; for (let h = 0; h < nh; h++) { const k = hot[h], g = gapOf(k); if (g < 0.0004) { act[na++] = k; lam[k] = 0; tg[k] = g < 0 ? Math.min(-g * 24, 0.3) : 0; met[k] = 1; if (t > 0) { if (-g - SKIN > worst) worst = -g - SKIN; if (-g > SKIN + 0.003) deep++; } } }
    if (na) for (let pass = 0; pass < 5; pass++) for (let a = 0; a < na; a++) { const k = act[a], i = ci[k], j = cj[k], o = k * 4; let d = (tg[k] - (ca[o] * bv[i] + ca[o + 1] * tv[i] + ca[o + 2] * bv[j] + ca[o + 3] * tv[j])) / cw[k]; const l = Math.min(cap[k], Math.max(0, lam[k] + d)); d = l - lam[k]; if (d === 0) continue; lam[k] = l; const x0 = ca[o] * d * ib[i], x1 = ca[o + 1] * d * it[i], x2 = ca[o + 2] * d * ib[j], x3 = ca[o + 3] * d * it[j]; bv[i] += x0; tv[i] += x1; bv[j] += x2; tv[j] += x3; bx[i] += x0 * H; tx[i] += x1 * H; bx[j] += x2 * H; tx[j] += x3 * H; }
    const f = (t - OUT0) * RATE; if (q % 2 === 0 && f >= -0.01) { const c = Math.round(f); if (c < NT) for (let i = 0; i < N; i++) { const o = (i * NT + c) * 2; half[o] = toH(bx[i]); half[o + 1] = toH(tx[i]); } }
  }

  // ---------------- to the graphics card
  const T = (data, w, h, fmt, type) => { const x = new THREE.DataTexture(data, w, h, fmt, type); x.onUpdate = () => { x.source.data = { data: null, width: w, height: h }; }; x.minFilter = x.magFilter = THREE.NearestFilter; x.generateMipmaps = false; x.unpackAlignment = 1; x.needsUpdate = true; return x; };
  const ids = new Float32Array(4096 * 6 * 4), fill = new Uint8Array(4096); let full = 0; for (const b of B) for (const c of new Set([Math.floor(b.id * 4096), Math.floor((b.id - 1e-5) * 4096), Math.floor((b.id + 1e-5) * 4096)])) { const q = c & 4095; if (fill[q] >= 6) { full++; continue; } ids.set([b.id, b.L, b.i + 1, 0], (fill[q]++ * 4096 + q) * 4); }
  G.uHeroId.value = T(ids, 4096, 6, THREE.RGBAFormat, THREE.FloatType); G.uHeroE.value = T(tabE, WIDE, N, THREE.RGBAFormat, THREE.FloatType); G.uHeroM.value = T(half, NT, N, THREE.RGFormat, THREE.HalfFloatType); G.uHeroT.value.set(OUT0, RATE, N, NT - 2);
  const own = new Map(); for (const b of B) own.set(b.id, b);
  return { blades: B, own, info: { blades: N, plants: inst.length, pairs, contacts: K, met: met.reduce((a, x) => a + x, 0), crossing, shaded: +(shaded / tried).toFixed(2), onLeaf, worst_mm: +(worst * 1000).toFixed(1), deep, full, ms: [Math.round(t01 - t00), Math.round(t02 - t01), Math.round(performance.now() - t02)] }, path: trace ? (i, t) => { const c = Math.round((t - OUT0) * RATE), o = (i * NT + c) * 2; return [THREE.DataUtils.fromHalfFloat(half[o]), THREE.DataUtils.fromHalfFloat(half[o + 1])]; } : null };
}
