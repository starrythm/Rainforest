// main.js — builds the place, then draws any moment of the thirty seconds on request.
import * as THREE from 'three';
import { G, loads, clamp, lerp } from './gl.js';
import { materials } from './shade.js';
import { patches } from './light.js';
import { Film } from './render.js';
import { buildGround } from './ground.js';
import { buildSet } from './set.js';
import { Rain } from './rain.js';
import { touch } from './touch.js';
import { FILM, pose, flashAt, iris, meter, fade, STORM, along } from './take.js';
import { pathAt, groundH } from './world.js';
import { roll, cut, keep, wav, tick } from './cut.js';

const q = new URLSearchParams(location.search), SC = Number(q.get('scale') || 1), W = Math.round(FILM.w * SC / 2) * 2, H = Math.round(FILM.h * SC / 2) * 2;
const canvas = document.getElementById('c'), note = document.getElementById('n'); canvas.width = W; canvas.height = H;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;
const gl = renderer.getContext(), film = new Film(renderer, W, H, { shadow: Number(q.get('shadow') || 2560) }), scene = new THREE.Scene(), rain = new Rain(film);
export const sync = async () => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); for (;;) { const w = gl.clientWaitSync(s, 0, 0); if (w === gl.ALREADY_SIGNALED || w === gl.CONDITION_SATISFIED) break; if (w === gl.WAIT_FAILED) throw new Error('GPU lost'); await tick(); } gl.deleteSync(s); };
const say = (s) => { if (note) note.textContent = s; take.phase = s; };

// the look of it, in one place
const LOOK = { sky: 1.0, skyCol: [0.66, 0.82, 1.12], flashCol: [0.68, 0.85, 1.22], ambUp: 0.036, ambDn: 0.015, glow: 0.2, ambCol: [0.75, 0.95, 1.0], ambDnCol: [0.8, 1.0, 0.7], fog: [0.02, 0.035, 0.7, 0.66], exposure: 2.35, moon: [0.2, 0.92, 5.5] };
const take = { phase: 'loading', film, G, LOOK, scene, rain, renderer, pose, THREE, sets: new Map(), N: 64 };
window.__take = take;

const ground = await (say('ground'), buildGround(scene));
const set = await buildSet(scene, { say }); take.set = set; take.ground = ground;
rain.open(); rain.drips(); rain.floor(); const lens = []; for (let t = 0; t <= FILM.dur; t += 0.25) lens.push(pose(t).p); 
await (say('leaves'), Promise.all(loads)); const view = []; for (let t = 0; t <= FILM.dur; t += 0.2) { const c = pose(t); view.push({ p: c.p, f: [-Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)] }); }
take.touch = q.get('touch') === '0' ? null : touch(set.crowds, view, { contact: q.get('touch') !== 'free', trace: q.has('trace') }); take.wet = rain.leaves(set.crowds, lens, { touch: take.touch });

// light from the sky, as seen from along the trail: patches are small where the roof lets the sky through
const eyes = []; for (let s = 0; s < 18; s += 0.75) { const p = pathAt(s); eyes.push([p.x, groundH(p.x, p.z) + 1, p.z]); }
const through = (d) => { let a = 0; for (const e of eyes) a += set.roofT(e[0], e[1], e[2], d); return a / eyes.length; };
const md = [Math.sin(LOOK.moon[0]) * Math.cos(LOOK.moon[1]), Math.sin(LOOK.moon[1]), -Math.cos(LOOK.moon[0]) * Math.cos(LOOK.moon[1])]; G.uMoon.value.set(...md, LOOK.moon[2]);
function lights(n) {
  if (take.sets.has(n)) return take.sets.get(n); const s = {};
  s.sky = patches(n, (d) => { const L = (1 + 2 * d[1]) / 3 * 1.0 * (1 + LOOK.moon[2] * Math.exp((d[0] * md[0] + d[1] * md[1] + d[2] * md[2] - 1) * 11)); return [L, L * (through(d) + 0.012) * (0.25 + d[1])]; });
  s.storm = STORM.map((st, i) => { const p = patches(n, (d) => { // a sheet glows from a whole region of cloud; a stroke is an upright thread of light, narrow from side to side
    const m = d[0] * st.dir[0] + d[1] * st.dir[1] + d[2] * st.dir[2], az = Math.atan2(d[0], -d[2]) - st.az, el = Math.asin(d[1]), L = st.kind === 'sheet' ? Math.exp(-(1 - m) * st.wide) : Math.exp(-(((Math.atan2(Math.sin(az), Math.cos(az)) * Math.cos(el) - 0.05 * Math.sin(el * 9)) / 0.035) ** 2)) * Math.exp(-(((el - st.el) / 0.2) ** 2)); return [L, L * (through(d) + 0.05)]; }, { seed: 30 + i, cand: st.kind === 'sheet' ? undefined : 60000 }), e = p.reduce((a, x) => a + x.E, 0); for (const x of p) x.E /= e; return p; });
  take.sets.set(n, s); return s;
}
// with the open sky in the finder the iris closes by itself
const up = (p) => lerp(1, 0.13, clamp((p - 0.15) / 0.85, 0, 1) ** 0.8);
const frustum = new THREE.Frustum(), cam2 = new THREE.PerspectiveCamera(50, W / H, 0.05, 120), M4 = new THREE.Matrix4(), V3 = new THREE.Vector3();
/** draw film frame i (it may be a fraction) from n sub-frames */
take.frame = async (i, n = take.N) => {
  const t = i / FILM.fps, P = pose(t), L = lights(n), K = LOOK; film.frame = Math.max(0, Math.round(i));
  // what can be seen, and the ground whose shadows matter: a disc ahead of the walker
  cam2.fov = P.fov * 1.12; cam2.position.set(...P.p); cam2.rotation.set(P.pitch, P.yaw, P.roll, 'YXZ'); cam2.updateProjectionMatrix(); cam2.updateMatrixWorld(); frustum.setFromProjectionMatrix(M4.multiplyMatrices(cam2.projectionMatrix, cam2.matrixWorldInverse));
  const a = 7.2 * Math.cos(clamp(P.pitch, 0, 1.2)), bx = P.p[0] - Math.sin(P.yaw) * a, bz = P.p[2] - Math.cos(P.yaw) * a; film.box = { x: bx, y: groundH(bx, bz) + 1.5, z: bz, r: 11.5, up: 11 }; V3.set(...P.p);
  let tris = 0; for (const c of set.crowds) tris += c.update(frustum, V3, film.box); take.tris = tris; take.cast = set.crowds.reduce((s, c) => s + c.castTris, 0);
  G.uFog.value.set(...K.fog); rain.tune(P.fov, t, film.look.rain / FILM.fps);
  await film.shoot({ scene, overlay: rain.scene, overlayU: rain.u, materials, n, t0: t, dt: 1 / FILM.fps, pose, sync,
    light(tt, k) {
      const f = flashAt(tt), s = L.sky[k % L.sky.length], dome = K.sky * (1 + (f ? f.v * f.s.E * f.s.dome : 0)), mixF = f ? clamp(1 - K.sky / dome, 0, 1) : 0, c = [0, 1, 2].map((j) => lerp(K.skyCol[j], K.flashCol[j], mixF));
      G.uL0.value.copy(s.dir); G.uA0.value = s.a; G.uE0.value.set(...c).multiplyScalar(s.E * dome * L.sky.length);
      const bounce = f ? f.v * f.s.E * (f.s.kind === 'sheet' ? 0.035 : 0.009) : 0, tot = dome * 3 + bounce;      // a cloud lit from within shines in from everywhere; a near stroke comes from one place and leaves the far side of things dark
      G.uAmbUp.value.set(...K.ambCol).multiplyScalar(K.ambUp * tot); G.uAmbDn.value.set(...K.ambDnCol).multiplyScalar(K.ambDn * tot);
      G.uGlowE.value.set(...c).multiplyScalar(K.glow * (dome + bounce));
      G.uSkyTop.value.set(...c).multiplyScalar(dome * 0.72); G.uSkyHor.value.set(...c).multiplyScalar(dome * 0.38);
      if (f) { const st = L.storm[STORM.indexOf(f.s)], x = st[k % st.length]; G.uL1.value.copy(x.dir); G.uA1.value = x.a; G.uE1.value.set(...K.flashCol).multiplyScalar(x.E * f.v * f.s.E * st.length); film.uFlashAt.value.set(...f.s.dir, f.s.kind === 'sheet' ? 5 : 9); film.uFlashSky.value.set(...K.flashCol).multiplyScalar(f.v * f.s.E * (f.s.kind === 'sheet' ? 0.55 : 0.3)); return f.v * f.s.E * (1 - f.s.dome) > 0.02; }
      film.uFlashSky.value.set(0, 0, 0); return false;
    } });
  film.develop({ exposure: K.exposure * iris(t) * meter(t) * up(P.pitch), fade: take.noFade ? 1 : fade(t) }); await sync();
};
take.still = async (t, name, n) => { const t0 = performance.now(); await take.frame(t * FILM.fps, n); await keep(canvas, `take/${name}.jpg`); return Math.round(performance.now() - t0); };
/** a run of frames as pictures, for judging movement */
take.run = async (t, count, name, n = 16, every = 1) => { for (let i = 0; i < count; i++) await take.still(t + i * every / FILM.fps, `${name}-${String(i).padStart(3, '0')}`, n); return count; };
take.go = (f) => { take.err = take.res = null; f().then((r) => { take.res = r === undefined ? 'ok' : r; }, (e) => { take.err = String((e && e.stack) || e); }); return 'started'; };
take.rollFilm = (o) => roll(take, canvas, o); take.cut = cut; take.wav = wav;
await Promise.all(loads);
// once a thing is on the graphics card the copy of it in memory is let go: the machine has other work to do
{ const users = new Map(), all = new Set(); for (const m of materials) for (const [k, u] of Object.entries(m.uniforms)) { const t = u.value; if (k in G || !t || !t.isTexture || t.isDataTexture || !t.source || !t.image || !(t.image.width > 64)) continue; all.add(t); } for (const t of all) users.set(t.source, (users.get(t.source) || 0) + 1);
  for (const t of all) if (users.get(t.source) === 1) t.onUpdate = () => { const im = t.source.data; t.source.data = null; if (im && im.close) im.close(); };
  const drop = function () { this.array = null; }; if (!q.has('trace')) scene.traverse((o) => { if (!o.isMesh || !o.geometry) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); for (const a of [...Object.values(o.geometry.attributes), o.geometry.index]) if (a && !a.isInstancedBufferAttribute && a.usage === THREE.StaticDrawUsage) a.onUpload(drop); }); }
renderer.compile(scene, film.cam); take.s = along; say('ready'); take.ready = true;
