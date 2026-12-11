// mesh.js — geometry tools: thinning a mesh for distance, finding the single leaves in a scanned plant,
// and drawing thousands of copies of a plant with only those in view.
import * as THREE from 'three';

/** thin a mesh to about `target` triangles by collapsing the edges that matter least. Vertices that stay keep all their attributes. */
export function simplify(geo, target) {
  const P = geo.attributes.position.array, I0 = geo.index.array, nv = P.length / 3, nt = I0.length / 3;
  if (nt <= target) return geo;
  const I = Int32Array.from(I0), alive = new Uint8Array(nt).fill(1), Q = new Float64Array(nv * 10), faces = Array.from({ length: nv }, () => []);
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) faces[I[t * 3 + c]].push(t);
  const addPlane = (v, a, b, c, d, w) => { const o = v * 10; Q[o] += w * a * a; Q[o + 1] += w * a * b; Q[o + 2] += w * a * c; Q[o + 3] += w * a * d; Q[o + 4] += w * b * b; Q[o + 5] += w * b * c; Q[o + 6] += w * b * d; Q[o + 7] += w * c * c; Q[o + 8] += w * c * d; Q[o + 9] += w * d * d; };
  const nrm = (i, j, k, out) => {
    const ax = P[j * 3] - P[i * 3], ay = P[j * 3 + 1] - P[i * 3 + 1], az = P[j * 3 + 2] - P[i * 3 + 2], bx = P[k * 3] - P[i * 3], by = P[k * 3 + 1] - P[i * 3 + 1], bz = P[k * 3 + 2] - P[i * 3 + 2];
    out[0] = ay * bz - az * by; out[1] = az * bx - ax * bz; out[2] = ax * by - ay * bx; const l = Math.hypot(out[0], out[1], out[2]); if (l > 1e-20) { out[0] /= l; out[1] /= l; out[2] /= l; } return l * 0.5;
  };
  const n = [0, 0, 0], m = [0, 0, 0], edge = new Map(), key = (a, b) => (a < b ? a * nv + b : b * nv + a);
  for (let t = 0; t < nt; t++) {
    const i = I[t * 3], j = I[t * 3 + 1], k = I[t * 3 + 2], A = nrm(i, j, k, n), d = -(n[0] * P[i * 3] + n[1] * P[i * 3 + 1] + n[2] * P[i * 3 + 2]);
    for (const v of [i, j, k]) addPlane(v, n[0], n[1], n[2], d, A);
    for (const [a, b] of [[i, j], [j, k], [k, i]]) { const e = key(a, b); edge.set(e, (edge.get(e) || 0) + 1); }
  }
  const border = new Uint8Array(nv);
  for (let t = 0; t < nt; t++) {
    const tri = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]]; nrm(tri[0], tri[1], tri[2], n);
    for (let c = 0; c < 3; c++) {
      const a = tri[c], b = tri[(c + 1) % 3]; if (edge.get(key(a, b)) !== 1) continue; border[a] = border[b] = 1;
      const ex = P[b * 3] - P[a * 3], ey = P[b * 3 + 1] - P[a * 3 + 1], ez = P[b * 3 + 2] - P[a * 3 + 2], l2 = ex * ex + ey * ey + ez * ez;
      let px = ey * n[2] - ez * n[1], py = ez * n[0] - ex * n[2], pz = ex * n[1] - ey * n[0]; const l = Math.hypot(px, py, pz) || 1; px /= l; py /= l; pz /= l;
      const d = -(px * P[a * 3] + py * P[a * 3 + 1] + pz * P[a * 3 + 2]); addPlane(a, px, py, pz, d, l2 * 3); addPlane(b, px, py, pz, d, l2 * 3);
    }
  }
  const cost = (a, b) => { const x = P[b * 3], y = P[b * 3 + 1], z = P[b * 3 + 2]; let s = 0; for (const v of [a, b]) { const o = v * 10; s += Q[o] * x * x + 2 * Q[o + 1] * x * y + 2 * Q[o + 2] * x * z + 2 * Q[o + 3] * x + Q[o + 4] * y * y + 2 * Q[o + 5] * y * z + 2 * Q[o + 6] * y + Q[o + 7] * z * z + 2 * Q[o + 8] * z + Q[o + 9]; } return s; };
  // a heap of collapses, stale ones thrown away when they surface
  const heap = [], ver = new Int32Array(nv), dead = new Uint8Array(nv);
  const push = (e) => { let i = heap.length; heap.push(e); while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; } heap[i] = e; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; } heap[i] = last; } return top; };
  const offer = (a, b, isBorder) => {
    let best = null;
    if (!border[a] || (border[b] && isBorder)) best = [cost(a, b), a, b, ver[a], ver[b]];
    if (!border[b] || (border[a] && isBorder)) { const c = cost(b, a); if (!best || c < best[0]) best = [c, b, a, ver[b], ver[a]]; }
    if (best) push(best);
  };
  for (const [e, c] of edge) offer(Math.floor(e / nv), e % nv, c === 1);
  let left = nt;
  while (left > target && heap.length) {
    const [, a, b, va, vb] = pop(); if (dead[a] || dead[b] || ver[a] !== va || ver[b] !== vb) continue;
    // does anything turn over?
    let bad = false;
    for (const t of faces[a]) {
      if (!alive[t]) continue; const i = I[t * 3], j = I[t * 3 + 1], k = I[t * 3 + 2]; if (i === b || j === b || k === b) continue;
      nrm(i, j, k, n); const A = nrm(i === a ? b : i, j === a ? b : j, k === a ? b : k, m); if (A < 1e-14 || n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0.25) { bad = true; break; }
    }
    if (bad) continue;
    for (const t of faces[a]) {
      if (!alive[t]) continue; const o = t * 3;
      if (I[o] === b || I[o + 1] === b || I[o + 2] === b) { alive[t] = 0; left--; } else { for (let c = 0; c < 3; c++) if (I[o + c] === a) I[o + c] = b; faces[b].push(t); }
    }
    for (let c = 0; c < 10; c++) Q[b * 10 + c] += Q[a * 10 + c];
    dead[a] = 1; ver[b]++;
    const cnt = new Map(); faces[b] = faces[b].filter((t) => alive[t]);
    for (const t of faces[b]) for (let c = 0; c < 3; c++) { const v = I[t * 3 + c]; if (v !== b) cnt.set(v, (cnt.get(v) || 0) + 1); }
    for (const [v, c] of cnt) offer(v, b, c === 1);
  }
  const map = new Int32Array(nv).fill(-1), order = [], idx = [];
  for (let t = 0; t < nt; t++) if (alive[t]) for (let c = 0; c < 3; c++) { const v = I[t * 3 + c]; if (map[v] < 0) { map[v] = order.length; order.push(v); } idx.push(map[v]); }
  return pick(geo, order, idx);
}
/** a geometry made of some of another's vertices */
export function pick(geo, order, idx) {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) {
    const s = a.itemSize, src = a.array, dst = new src.constructor(order.length * s);
    for (let i = 0; i < order.length; i++) for (let c = 0; c < s; c++) dst[i * s + c] = src[order[i] * s + c];
    out.setAttribute(name, new THREE.BufferAttribute(dst, s, a.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(order.length > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), 1)); out.computeBoundingSphere(); out.computeBoundingBox(); return out;
}
/** put several geometries (same attributes) into one */
export function merge(list) {
  const names = Object.keys(list[0].attributes), out = new THREE.BufferGeometry(); let nv = 0, ni = 0; for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  for (const k of names) { const s = list[0].attributes[k].itemSize, dst = new Float32Array(nv * s); let o = 0; for (const g of list) { dst.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(dst, s)); }
  const idx = new Uint32Array(ni); let o = 0, b = 0; for (const g of list) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[o++] = a[i] + b; b += g.attributes.position.count; }
  out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere(); out.computeBoundingBox(); return out;
}
/** label the connected pieces of a mesh; vertices in the same place count as one */
export function pieces(geo) {
  const P = geo.attributes.position.array, n = P.length / 3, par = new Int32Array(n).map((_, i) => i), at = new Map();
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[b] = a; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`; const j = at.get(k); if (j === undefined) at.set(k, i); else join(j, i); }
  const I = geo.index.array; for (let t = 0; t < I.length; t += 3) { join(I[t], I[t + 1]); join(I[t], I[t + 2]); }
  const lab = new Int32Array(n), ids = new Map(); for (let i = 0; i < n; i++) { const r = find(i); if (!ids.has(r)) ids.set(r, ids.size); lab[i] = ids.get(r); }
  return { label: lab, count: ids.size };
}

const _sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], _dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], _crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], _unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/**
 * Give every vertex of a scanned plant what the rain needs to know: the joint its blade hangs from, the way the blade points, how far out
 * along it and how far across it the vertex lies. A scan is a heap of loose pieces, so first it is found out what is a stalk and what is a blade
 * (a stalk is far longer than it is wide), and then which stalk carries which blade. Blades nod on the ends of their stalks; stalks stand still.
 * wood: points of the woody parts, if they are a mesh of their own; weld: blade and stalk are one mesh here, and the joint is where it widens.
 */
export function leafAttributes(geo, { wood = null, rng = Math.random, weld = false, note = null } = {}) {
  const P = geo.attributes.position.array, n = P.length / 3, I = geo.index.array, { label: lab, count: nc } = pieces(geo), at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const piv = new Float32Array(n * 4), axi = new Float32Array(n * 4), lf = new Float32Array(n * 4), members = Array.from({ length: nc }, () => []), tris = Array.from({ length: nc }, () => []), area = new Float64Array(nc), triA = new Float64Array(I.length / 3), leaves = [];
  for (let i = 0; i < n; i++) members[lab[i]].push(i);
  for (let t = 0; t < I.length; t += 3) { const a = at(I[t]), c = _crs(_sub(at(I[t + 1]), a), _sub(at(I[t + 2]), a)), q = Math.hypot(...c) / 2; triA[t / 3] = q; area[lab[I[t]]] += q; tris[lab[I[t]]].push(t); }
  // the two ends of a piece, along its longest direction
  const ends = (M) => {
    let m = [0, 0, 0]; for (const i of M) { m[0] += P[i * 3]; m[1] += P[i * 3 + 1]; m[2] += P[i * 3 + 2]; } m = m.map((v) => v / M.length);
    let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0; for (const i of M) { const x = P[i * 3] - m[0], y = P[i * 3 + 1] - m[1], z = P[i * 3 + 2] - m[2]; xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z; }
    let e = [0.6, 0.5, 0.62]; for (let k = 0; k < 40; k++) e = _unit([xx * e[0] + xy * e[1] + xz * e[2], xy * e[0] + yy * e[1] + yz * e[2], xz * e[0] + yz * e[1] + zz * e[2]]);
    const t = M.map((i) => [_dot(_sub(at(i), m), e), i]).sort((a, b) => a[0] - b[0]), k = Math.max(1, Math.round(M.length * 0.03)), mean = (arr) => { const o = [0, 0, 0]; for (const [, i] of arr) { o[0] += P[i * 3]; o[1] += P[i * 3 + 1]; o[2] += P[i * 3 + 2]; } return o.map((v) => v / arr.length); };
    return [mean(t.slice(0, k)), mean(t.slice(-k)), t[t.length - 1][0] - t[0][0]];
  };
  const low = (q) => Math.hypot(q[0], q[2]) + 0.5 * q[1], E = members.map((M) => (M.length ? ends(M) : null)), stalk = members.map((M, c) => M.length && area[c] / (E[c][2] * E[c][2] + 1e-9) < 0.097);
  const posts = []; for (let c = 0; c < nc; c++) if (stalk[c]) for (const q of E[c].slice(0, 2)) posts.push(q);
  const props = []; for (let c = 0; c < nc; c++) if (stalk[c]) for (const i of members[c]) props.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); if (wood) for (const v of wood) props.push(v);
  // the blade's own frame, written to its vertices
  const blade = (c, M, T, A) => {
    let far = A, fd = 0; for (const i of M) { const q = at(i), d = Math.hypot(..._sub(q, A)); if (d > fd) { fd = d; far = q; } } const L = fd || 1e-4, ax = _unit(_sub(far, A)), N = [0, 0, 0];
    for (const t of T) { const a = at(I[t]); let x = _crs(_sub(at(I[t + 1]), a), _sub(at(I[t + 2]), a)); if (x[1] < 0) x = x.map((v) => -v); N[0] += x[0]; N[1] += x[1]; N[2] += x[2]; }
    const la = _unit(_crs(ax, N)), nn = _crs(la, ax); let hw = 1e-4; for (const i of M) hw = Math.max(hw, Math.abs(_dot(_sub(at(i), A), la))); const id = rng();
    for (const i of M) { const q = _sub(at(i), A); piv.set([A[0], A[1], A[2], L], i * 4); axi.set([ax[0], ax[1], ax[2], id], i * 4); lf.set([Math.min(1, Math.abs(_dot(q, ax)) / L), _dot(q, la) / hw, hw, 1], i * 4); }      // lobes behind the joint rise as the point goes down
    leaves.push({ piv: A, ax, L, hw, la, id, n: nn, verts: M, tris: T, geo });
  };
  const still = (M, e) => { const [a, b] = low(e[0]) < low(e[1]) ? [e[0], e[1]] : [e[1], e[0]], ax = _unit(_sub(b, a)), id = rng(); for (const i of M) { const q = _sub(at(i), a), s = _dot(q, ax); piv.set([a[0], a[1], a[2], 1], i * 4); axi.set([ax[0], ax[1], ax[2], id], i * 4); lf.set([s, 0, 0.01, 0], i * 4); } };
  const tally = { stalks: 0, onEnd: 0, onSide: 0, joint: 0, whole: 0, loose: 0 };
  for (let c = 0; c < nc; c++) {
    const M = members[c]; if (!M.length) continue; if (stalk[c]) { still(M, E[c]); tally.stalks++; continue; }
    if (weld) {
      // walk out from the foot along the mesh; where it suddenly widens the stalk ends and the blade begins
      let f = M[0]; for (const i of M) if (low(at(i)) < low(at(f))) f = i; const D = walk(P, I, tris[c], M, f), far = Math.max(...M.map((i) => D.get(i))), B = 48, w = new Float64Array(B); for (const t of tris[c]) w[Math.min(B - 1, Math.floor((D.get(I[t]) + D.get(I[t + 1]) + D.get(I[t + 2])) / 3 / far * B))] += triA[t / 3];
      const wm = Math.max(...w), wp = [...w.slice(1, 8)].sort((a, b) => a - b)[3]; let k = -1; if (wp < 0.22 * wm) { k = 1; while (k < B - 1 && !(w[k] > wp * 2.2 && w[k + 1] > wp * 2.2)) k++; }
      if (k > 1 && k < B * 0.8) { const d0 = k / B * far, ring = M.filter((i) => Math.abs(D.get(i) - d0) < far / B * 1.2), A = ring.reduce((a, i) => [a[0] + P[i * 3] / ring.length, a[1] + P[i * 3 + 1] / ring.length, a[2] + P[i * 3 + 2] / ring.length], [0, 0, 0]), out = M.filter((i) => D.get(i) > d0), inn = M.filter((i) => D.get(i) <= d0), T = tris[c].filter((t) => D.get(I[t]) > d0 && D.get(I[t + 1]) > d0 && D.get(I[t + 2]) > d0); still(inn, [at(f), A]); blade(c, out, T, A); tally.joint++; continue; }
    } else if (posts.length || props.length) {
      let bd = 1e9, A = null; for (const q of posts) for (const i of M) { const d = (P[i * 3] - q[0]) ** 2 + (P[i * 3 + 1] - q[1]) ** 2 + (P[i * 3 + 2] - q[2]) ** 2; if (d < bd) { bd = d; A = q; } }
      if (Math.sqrt(bd) < 0.012) { blade(c, M, tris[c], A); tally.onEnd++; continue; }
      let b2 = 1e9, A2 = null; for (let k = 0; k < props.length; k += 3) for (let m = 0; m < M.length; m += 1) { const i = M[m], d = (P[i * 3] - props[k]) ** 2 + (P[i * 3 + 1] - props[k + 1]) ** 2 + (P[i * 3 + 2] - props[k + 2]) ** 2; if (d < b2) { b2 = d; A2 = [props[k], props[k + 1], props[k + 2]]; } }
      if (Math.sqrt(b2) < 0.02) { blade(c, M, tris[c], A2); tally.onSide++; continue; } if (Math.sqrt(bd) < 0.05) { blade(c, M, tris[c], A); tally.onEnd++; continue; } tally.loose++;
    } else tally.whole++;
    const [a, b] = E[c]; blade(c, M, tris[c], low(a) < low(b) ? a : b);
  }
  if (note) Object.assign(note, tally);
  geo.setAttribute('aPiv', new THREE.BufferAttribute(piv, 4)); geo.setAttribute('aAxis', new THREE.BufferAttribute(axi, 4)); geo.setAttribute('aLeaf', new THREE.BufferAttribute(lf, 4));
  return leaves;
}
/** how far every vertex of a piece is from one of them, going along the mesh (vertices in the same place are one) */
function walk(P, I, T, M, from) {
  const key = (i) => `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`, rep = new Map(), of = new Map(); for (const i of M) { const k = key(i); if (!rep.has(k)) rep.set(k, i); of.set(i, rep.get(k)); }
  const nb = new Map(), link = (a, b) => { a = of.get(a); b = of.get(b); if (a === b) return; const d = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); if (!nb.has(a)) nb.set(a, []); if (!nb.has(b)) nb.set(b, []); nb.get(a).push([b, d]); nb.get(b).push([a, d]); };
  for (const t of T) { link(I[t], I[t + 1]); link(I[t + 1], I[t + 2]); link(I[t + 2], I[t]); }
  const D = new Map([[of.get(from), 0]]), heap = [[0, of.get(from)]], up = (k) => { while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } }, down = (k) => { for (;;) { let m = k; const a = 2 * k + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } };
  while (heap.length) { const [d, v] = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; down(0); } if (d > D.get(v)) continue; for (const [u, e] of nb.get(v) || []) { const x = d + e; if (x < (D.get(u) ?? 1e9)) { D.set(u, x); heap.push([x, u]); up(heap.length - 1); } } }
  const out = new Map(); for (const i of M) out.set(i, D.get(of.get(i)) ?? 0); return out;
}
/** points on each blade where the drops land (the four places the shader knows), with the blade's own numbers */
export function hitPoints(geo, leaves, minL = 0.05) {
  const P = geo.attributes.position.array, F = geo.attributes.aLeaf.array, want = [[0.88, 0.12], [0.68, -0.5], [0.55, 0.45], [0.78, 0.3]], out = [];
  for (const l of leaves) {
    l.geo = geo; if (Math.max(l.L, l.hw * 1.6) < minL) continue;
    want.forEach((w, k) => { let b = -1, bd = 1e9; for (const i of l.verts) { const d = (F[i * 4] - w[0]) ** 2 + ((F[i * 4 + 1] - w[1]) * 0.6) ** 2; if (d < bd) { bd = d; b = i; } } if (b >= 0) out.push({ p: [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], k, s: F[b * 4], side: F[b * 4 + 1], l }); });
    let tip = -1, ts = -1; for (const i of l.verts) { const s = F[i * 4] - 0.15 * Math.abs(F[i * 4 + 1]) - 0.25 * (P[i * 3 + 1] - l.piv[1]) / l.L; if (s > ts) { ts = s; tip = i; } }
    if (tip >= 0) out.push({ p: [P[tip * 3], P[tip * 3 + 1], P[tip * 3 + 2]], k: 4, s: F[tip * 4], side: F[tip * 4 + 1], l });
  }
  return out;
}

// ---------------------------------------------------------------- many copies
const _m = new THREE.Matrix4(), _s = new THREE.Sphere(), _v = new THREE.Vector3();
/**
 * All copies of one plant. levels: [{ parts: [{ geo, mat }], upto }] from finest to coarsest (upto = metres from the lens).
 * Before each frame `update` hands the graphics card only the copies the lens sees, and separately those that can throw a shadow into view.
 */
export class Crowd {
  constructor(name, levels, mats, { radius, height, castFrom = 1, noCast = false } = {}) {
    this.name = name; this.levels = levels; this.n = mats.length; this.mats = mats; this.group = new THREE.Group(); this.group.name = name; this.castFrom = Math.min(castFrom, levels.length - 1); this.noCast = noCast;
    this.center = new Float32Array(this.n * 3); this.rad = new Float32Array(this.n);
    const bs = new THREE.Sphere(); let first = true; for (const p of levels[0].parts) { if (first) { bs.copy(p.geo.boundingSphere); first = false; } else bs.union(p.geo.boundingSphere); }
    for (let i = 0; i < this.n; i++) { _m.fromArray(mats[i]); _m.elements[3] = _m.elements[7] = _m.elements[11] = 0; _v.copy(bs.center).applyMatrix4(_m); this.center.set([_v.x, _v.y, _v.z], i * 3); this.rad[i] = bs.radius * Math.hypot(mats[i][0], mats[i][1], mats[i][2]) + 0.1; }
    const mk = (geo, mat, layer) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, this.n)); m.frustumCulled = false; m.layers.set(layer); m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); return m; };
    this.main = levels.map((l) => l.parts.map((p) => mk(p.geo, p.mat, 0)));
    this.cast = noCast ? [] : levels[this.castFrom].parts.map((p) => mk(p.geo, p.mat, 1));
  }
  /** frustum: what the lens sees; eye: where it is; box: the stretch of ground whose shadows are being drawn */
  update(frustum, eye, box) {
    const cnt = this.levels.map(() => 0); let cc = 0, tris = 0;
    for (let i = 0; i < this.n; i++) {
      const x = this.center[i * 3], y = this.center[i * 3 + 1], z = this.center[i * 3 + 2], r = this.rad[i]; _s.center.set(x, y, z); _s.radius = r;
      const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z) - r;
      if (frustum.intersectsSphere(_s)) { let l = 0; while (l < this.levels.length && d > this.levels[l].upto) l++; if (l < this.levels.length) { for (const m of this.main[l]) m.instanceMatrix.array.set(this.mats[i], cnt[l] * 16); cnt[l]++; } }
      if (!this.noCast && Math.hypot(x - box.x, z - box.z) < box.r + r) { for (const m of this.cast) m.instanceMatrix.array.set(this.mats[i], cc * 16); cc++; }
    }
    this.main.forEach((ms, l) => { for (const m of ms) { m.count = cnt[l]; m.visible = cnt[l] > 0; if (cnt[l]) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, cnt[l] * 16); m.instanceMatrix.needsUpdate = true; tris += cnt[l] * m.geometry.index.count / 3; } } });
    for (const m of this.cast) { m.count = cc; m.visible = cc > 0; if (cc) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, cc * 16); m.instanceMatrix.needsUpdate = true; } }
    this.seen = cnt; this.cast_n = cc; this.tris = tris; this.castTris = cc * this.cast.reduce((a, m) => a + m.geometry.index.count / 3, 0); return tris;
  }
}
/** one copy: where it stands, its turn, size and lean; three spare numbers ride along (a: its own random, b: how open the sky is, c: free) */
export function place(x, y, z, { yaw = 0, scale = 1, lean = 0, leanDir = 0, up = null, a = 0.5, b = 0.5, c = 0 } = {}) {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  if (lean) q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(leanDir), 0, Math.sin(leanDir)), lean));
  if (up) q.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...up).normalize()));
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(scale, scale, scale)).toArray(); m[3] = a; m[7] = b; m[11] = c; return Float32Array.from(m);
}
