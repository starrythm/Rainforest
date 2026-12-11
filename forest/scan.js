// scan.js — scanned plants, logs, roots and stones (Poly Haven, CC0; assets/models/CREDITS.md).
// Each file is cut into its single plants; in each plant every blade is found, with the place it hangs from,
// so that rain can move it the way that blade would move.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry32, tex, loads } from './gl.js';
import { leafMat, solidMat } from './shade.js';
import { merge, simplify, leafAttributes, hitPoints } from './mesh.js';

const loader = new GLTFLoader(); let manP = null;
const manifest = () => (manP ||= fetch('assets/models/manifest.json').then((r) => r.json()).then((l) => new Map(l.map((m) => [m.id, m]))));

function plain(src, matrix) {
  const g = new THREE.BufferGeometry(), n = src.attributes.position.count;
  const copy = (a, size) => { const f = new Float32Array(n * size); for (let i = 0; i < n; i++) { f[i * size] = a.getX(i); f[i * size + 1] = a.getY(i); if (size > 2) f[i * size + 2] = a.getZ(i); } return new THREE.BufferAttribute(f, size); };
  g.setAttribute('position', copy(src.attributes.position, 3)); if (src.attributes.normal) g.setAttribute('normal', copy(src.attributes.normal, 3));
  g.setAttribute('uv', src.attributes.uv ? copy(src.attributes.uv, 2) : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setIndex(new THREE.BufferAttribute(src.index ? Uint32Array.from(src.index.array) : Uint32Array.from({ length: n }, (_, i) => i), 1));
  g.applyMatrix4(matrix); if (!g.attributes.normal) g.computeVertexNormals(); return g;
}

/**
 * opts: hide: names to leave out; lods: [share of triangles kept, …]; upto: [metres, …]; leaf: material options for the blades; wood: for the rest;
 *       allSolid: nothing in it is a leaf; minL: shortest blade that gets its own drops
 * returns variants: [{ levels, height, radius, hits, tris }] largest first
 */
export async function scan(id, opts = {}) {
  const info = (await manifest()).get(id); if (!info) throw new Error('no model ' + id);
  const gltf = await loader.loadAsync(info.gltf); gltf.scene.updateMatrixWorld(true);
  const hide = (opts.hide || []).map((s) => s.toLowerCase()), bits = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return; const nm = (o.name + ' ' + (o.parent ? o.parent.name : '') + ' ' + o.material.name).toLowerCase(); if (hide.some((h) => nm.includes(h))) return;
    const geo = plain(o.geometry, o.matrixWorld); geo.computeBoundingBox(); const b = geo.boundingBox;
    bits.push({ geo, src: o.material, nm, cx: (b.min.x + b.max.x) / 2, cz: (b.min.z + b.max.z) / 2, w: Math.max(b.max.x - b.min.x, b.max.z - b.min.z), g: -1 });
  });
  let ng = 0;
  for (const p of bits) { if (p.g >= 0) continue; p.g = ng++; for (let grew = true; grew;) { grew = false; for (const q of bits) if (q.g < 0) for (const r of bits) if (r.g === p.g && Math.hypot(q.cx - r.cx, q.cz - r.cz) < 0.3 * Math.max(q.w, r.w)) { q.g = p.g; grew = true; break; } } }
  const mats = new Map(), kind = (src) => {
    const mi = (info.materials || []).find((m) => m.name === src.name) || {}, sep = mi.maps && mi.maps.alphaMapSeparate;
    return { sep, leaf: !opts.allSolid && (!!sep || src.alphaTest > 0 || src.transparent || (opts.leafNames || []).some((s) => src.name.includes(s))) };
  };
  const matOf = (src) => {
    if (mats.has(src.uuid)) return mats.get(src.uuid); const k = kind(src); for (const t of [src.map, src.normalMap, src.roughnessMap]) if (t) t.anisotropy = 8;
    const base = { name: id, map: src.map, normal: src.normalMap, rough: src.roughnessMap };
    const m = k.leaf ? leafMat({ ...base, alpha: k.sep ? tex(`${info.folder}/${k.sep}`, { flipY: false }) : null, alphaInMap: !k.sep && (src.alphaTest > 0 || src.transparent), ...(opts.leaf || {}) }) : solidMat({ ...base, sway: opts.allSolid ? 0 : 0.012, ...(opts.wood || {}) });
    mats.set(src.uuid, m); return m;
  };
  const rng = mulberry32(id.length * 97 + id.charCodeAt(0)), out = [];
  for (let gi = 0; gi < ng; gi++) {
    const mine = bits.filter((p) => p.g === gi), box = new THREE.Box3(); for (const p of mine) box.union(p.geo.boundingBox);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, y0 = box.min.y + (opts.lift || 0), H = Math.max(box.max.y - y0, 1e-3), R = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
    const by = new Map(); for (const p of mine) { if (!by.has(p.src.uuid)) by.set(p.src.uuid, { src: p.src, geos: [] }); by.get(p.src.uuid).geos.push(p.geo); }
    const parts = []; for (const { src, geos } of by.values()) { const g = geos.length > 1 ? merge(geos) : geos[0]; g.translate(-cx, -y0, -cz); parts.push({ src, geo: g, leaf: kind(src).leaf }); }
    // blades hang from their stalks, or from the wood, or from the foot of the plant when there is neither
    const wood = []; if (!opts.allSolid) for (const p of parts) if (!p.leaf) { const a = p.geo.attributes.position.array; for (let i = 0; i < a.length; i += 3) wood.push(a[i], a[i + 1], a[i + 2]); }
    let hits = [], units = [], tris = 0; const note = {};
    for (const p of parts) {
      const P = p.geo.attributes.position.array, n = P.length / 3, ao = new Float32Array(n);
      for (let i = 0; i < n; i++) { const h = Math.min(1, Math.max(0, P[i * 3 + 1] / H)), r = Math.min(1, Math.hypot(P[i * 3], P[i * 3 + 2]) / (R || 1)); ao[i] = opts.allSolid ? 1 : 0.3 + 0.7 * Math.min(1, 0.15 + 0.6 * h + 0.5 * r); }
      p.geo.setAttribute('aAo', new THREE.BufferAttribute(ao, 1));
      if (p.leaf) { const lv = leafAttributes(p.geo, { wood, rng, weld: !!opts.weld, note }); hits = hits.concat(hitPoints(p.geo, lv, opts.minL ?? 0.05)); for (const l of lv) l.mat = matOf(p.src); units = units.concat(lv); }
      p.geo.computeBoundingSphere(); p.geo.computeBoundingBox(); tris += p.geo.index.count / 3;
    }
    const lods = opts.lods || [1, 0.3, 0.1], upto = opts.upto || [4, 9, 60];
    const levels = lods.map((k, l) => ({ upto: upto[l], parts: parts.map((p) => ({ geo: k >= 1 ? p.geo : simplify(p.geo, Math.max(12, Math.round(p.geo.index.count / 3 * k))), mat: matOf(p.src) })) }));
    out.push({ id, levels, height: H, radius: R, hits, units, note, tris: Math.round(tris) });
  }
  out.sort((a, b) => b.height * b.radius - a.height * a.radius); return out;
}
