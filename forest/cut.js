// cut.js — from frames to a film. Every frame is kept as a picture on disk, so that a stretch can be drawn again
// without the rest; then the browser's own encoder makes them H.264, and the sound is laid under them.
import { FILM, STORM, pose, steps, along } from './take.js';
import { pathAt, puddleAt, groundH, spot, PUDDLES } from './world.js';
import { writeMp4 } from '../src/mp4.js';
import { buildAudio } from '../src/audio.js';

// timers crawl in a hidden tab; messages do not. One channel serves for all: a new one at every look at the clock leaves heaps to sweep up
export const tick = (() => { const c = new MessageChannel(), q = []; c.port1.onmessage = () => q.shift()(); return () => new Promise((r) => { q.push(r); c.port2.postMessage(0); }); })();
const save = async (name, blob) => { const r = await fetch('/__save/' + name, { method: 'POST', body: blob }); if (!r.ok) throw new Error('could not save ' + name); };
const N = FILM.dur * FILM.fps, file = (dir, i, ext = 'jpg') => `${dir}/${String(i).padStart(4, '0')}.${ext}`;

// pictures are packed and stored by a worker: in a page nobody is looking at, the canvas would take a second over each
const packer = new Worker(URL.createObjectURL(new Blob([`let c = null; onmessage = async (e) => { const { bm, url, q, id, type } = e.data; try { if (!c || c.width !== bm.width || c.height !== bm.height) c = new OffscreenCanvas(bm.width, bm.height); c.getContext('2d').drawImage(bm, 0, 0); bm.close(); const b = await c.convertToBlob({ type, quality: q }), r = await fetch(url, { method: 'POST', body: b }); postMessage({ id, ok: r.ok, bytes: b.size }); } catch (x) { postMessage({ id, ok: false, err: String(x) }); } };`], { type: 'text/javascript' }))), waits = new Map(); let pid = 0;
packer.onmessage = (e) => { const f = waits.get(e.data.id); waits.delete(e.data.id); f(e.data); };
export async function keep(canvas, name, q = 0.93) { const bm = await createImageBitmap(canvas), id = ++pid, p = new Promise((r) => waits.set(id, r)); packer.postMessage({ bm, url: location.origin + '/__save/' + name, q, id, type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' }, [bm]); const r = await p; if (!r.ok) throw new Error('could not store ' + name + ' ' + (r.err || '')); return r.bytes; }
/** draw frames from..to and keep each as a picture */
export async function roll(take, canvas, { from = 0, to = N, n = take.N, dir = 'film/f', every = 1, q = 0.97, ext = 'jpg' } = {}) {
  const st = take.roll = { from, to, i: from, ms: 0, t0: performance.now() };
  let last = null; for (let i = from; i < to; i += every) {
    const a = performance.now(); await take.frame(i, n); await last; last = keep(canvas, file(dir, i, ext), q);
    st.i = i + 1; st.ms = Math.round(performance.now() - a); if (st.stop) break;
  }
  await last;
  st.min = +((performance.now() - st.t0) / 60000).toFixed(1); return st;
}

// What the microphone is near to, at film time t, in the place that is seen: the water lying on the path, the leaves in front of the
// lens, the hole in the crowns at the end, and a stream that is never seen, off to the right behind the thicket.
const sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const CREEK = spot(14, 8.5);
function ear(t) {
  const c = pose(t), x = c.p[0], z = c.p[2]; let wet = 0; for (const p of PUDDLES) wet += Math.max(p.a, 0.8) / (1 + ((x - p.x) ** 2 + (z - p.z) ** 2) / 1.6);
  const up = sm(0.25, 1.0, c.pitch), close = 1 - sm(1.9, 3.4, c.focus), down = sm(-0.15, -0.5, c.pitch), d = Math.hypot(x - CREEK.x, z - CREEK.z);
  return { t, x, z, yaw: c.yaw, mix: { open: 0.25 + 0.55 * up, leaves: 0.85 + 0.85 * close - 0.3 * up, puddle: Math.min(1, 0.45 * wet * (1 + 0.8 * down)), stream: 0.9 / (1 + (d / 4) ** 2), sx: CREEK.x, sz: CREEK.z } };
}
/** what was recorded along the way, for the sound: rain and stream follow the walker, thunder comes after its light, feet fall where the camera feels them */
function score() {
  const frames = []; for (let i = 0; i < N; i++) frames.push(ear(i / FILM.fps));
  const feet = steps.map((s) => { const p = pathAt(along(s.t)), w = puddleAt(p.x, p.z); return { t: s.t, water: w.k > 0.004 && groundH(p.x, p.z) < w.lvl - 0.004, speed: s.v, foot: s.foot }; });
  return { frames, steps: feet, thunder: STORM.map((s) => { const delay = s.dist / 343; return { t: s.t, kind: s.kind, dist: s.dist, delay, amp: s.amp, k: s.k, pan: 0.5 * Math.sin(s.az + pose(Math.min(FILM.dur, s.t + delay)).yaw) }; }) };      // heard from the side it was seen on
}
let sound = null;
async function soundtrack() {
  if (sound) return sound; const A = await buildAudio({ player: {} }), rec = score(), buf = await A.renderOffline(FILM.dur, rec, 1 / FILM.fps), samples = []; let desc = null, err = null;
  const enc = new AudioEncoder({ output: (c, m) => { const d = m && m.decoderConfig && m.decoderConfig.description; if (d) desc = new Uint8Array(d.slice ? d.slice(0) : d); const b = new Uint8Array(c.byteLength); c.copyTo(b); samples.push({ data: b }); }, error: (e) => { err = e; } });
  enc.configure({ codec: 'mp4a.40.2', sampleRate: buf.sampleRate, numberOfChannels: 2, bitrate: 192000 }); const a = buf.getChannelData(0), b = buf.getChannelData(1), blk = 4096;
  for (let o = 0; o < buf.length; o += blk) { const n = Math.min(blk, buf.length - o), d = new Float32Array(n * 2); d.set(a.subarray(o, o + n), 0); d.set(b.subarray(o, o + n), n); const ad = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(o / buf.sampleRate * 1e6), data: d }); enc.encode(ad); ad.close(); if (o / blk % 16 === 0) await tick(); }
  await enc.flush(); enc.close(); if (err) throw err;
  return sound = { track: { sampleRate: buf.sampleRate, channels: 2, bitrate: 192000, description: desc, samples }, info: A.offlineInfo };
}
/** the sound alone, as plain numbers in a file, for a film that is cut elsewhere */
export async function wav(name = 'film/sound.wav') {
  const A = await buildAudio({ player: {} }), buf = await A.renderOffline(FILM.dur, score(), 1 / FILM.fps), n = buf.length, d = new DataView(new ArrayBuffer(44 + n * 8)), w = (o, s) => { for (let i = 0; i < 4; i++) d.setUint8(o + i, s.charCodeAt(i)); }, a = buf.getChannelData(0), b = buf.getChannelData(1);
  w(0, 'RIFF'); d.setUint32(4, 36 + n * 8, true); w(8, 'WAVE'); w(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 3, true); d.setUint16(22, 2, true); d.setUint32(24, buf.sampleRate, true); d.setUint32(28, buf.sampleRate * 8, true); d.setUint16(32, 8, true); d.setUint16(34, 32, true); w(36, 'data'); d.setUint32(40, n * 8, true);
  for (let i = 0; i < n; i++) { d.setFloat32(44 + i * 8, a[i], true); d.setFloat32(48 + i * 8, b[i], true); }
  await save(name, new Blob([d.buffer])); return { name, seconds: n / buf.sampleRate, info: A.offlineInfo };
}
/** the pictures, in order, with the sound, as one file */
export async function cut({ name = 'film/rainforest.mp4', dir = 'film/f', bitrate = 12e6, w = FILM.w, h = FILM.h, from = 0, to = N, every = 1, mute = false } = {}) {
  const out = []; let desc = null, cs = null, err = null; const fps = FILM.fps / every;
  const enc = new VideoEncoder({ output: (c, m) => { const k = m && m.decoderConfig; if (k && k.description) { desc = new Uint8Array(k.description.slice ? k.description.slice(0) : k.description); cs = k.colorSpace && { ...(k.colorSpace.toJSON?.() ?? k.colorSpace) }; } const b = new Uint8Array(c.byteLength); c.copyTo(b); out.push({ data: b, key: c.type === 'key', ts: c.timestamp }); }, error: (e) => { err = e; } });
  enc.configure({ codec: 'avc1.64002a', width: w, height: h, bitrate, framerate: fps, bitrateMode: 'variable', latencyMode: 'quality', avc: { format: 'avc' } });
  for (let i = from, k = 0; i < to; i += every, k++) {
    const r = await fetch(`/shots/${file(dir, i)}`); if (!r.ok) throw new Error('frame missing: ' + i); const bm = await createImageBitmap(await r.blob()), vf = new VideoFrame(bm, { timestamp: Math.round(k * 1e6 / fps), duration: Math.round(1e6 / fps) });
    enc.encode(vf, { keyFrame: k % 60 === 0 }); vf.close(); bm.close(); while (enc.encodeQueueSize > 6) await tick(); if (err) throw err;
  }
  await enc.flush(); enc.close(); if (err) throw err; for (let i = 1; i < out.length; i++) if (out[i].ts < out[i - 1].ts) throw new Error('encoder reordered frames');
  const s = mute ? null : await soundtrack(), blob = new Blob(writeMp4({ width: w, height: h, fps, description: desc, colorSpace: cs, samples: out }, s && s.track), { type: 'video/mp4' }); await save(name, blob);
  return { name, bytes: blob.size, mbps: +(blob.size * 8 / ((to - from) / FILM.fps) / 1e6).toFixed(2), frames: out.length, sound: s && s.info };
}
