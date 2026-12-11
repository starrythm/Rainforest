// audio.js — what the place sounds like. Every sound is a field recording
// (assets/audio/CREDITS.md); nothing is synthesised. Code only decides when a
// recording plays, how loud, from which side and how muffled by distance.
import * as L from './layout.js';

const DIR = 'assets/audio/';
const FILES = {
  rain: 'rain_heavy_loop.mp3', leaves: 'rain_leaves_close.mp3', jungle: 'jungle_night_loop.mp3', stream: 'stream_loop.mp3', wind: 'wind_trees_loop.mp3', puddle: 'drips_puddle.mp3',
  close1: 'thunder_close_1.mp3', close2: 'thunder_close_2.mp3', close3: 'thunder_close_3.mp3', close4: 'thunder_close_alt.mp3', close5: 'thunder_close_alt2.mp3',
  far1: 'thunder_distant_1.mp3', far2: 'thunder_distant_2.mp3', far3: 'thunder_distant_3.mp3', far4: 'thunder_distant_alt.mp3',
  steps: 'footsteps_wet_mud_seq.mp3', steps2: 'footsteps_mud_walk_run.mp3',
};

function measure(buf) {
  let sum = 0, peak = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i += 7) { const v = d[i]; sum += v * v; n++; const a = v < 0 ? -v : v; if (a > peak) peak = a; }
  }
  return { rms: Math.sqrt(sum / Math.max(1, n)), peak };
}

/** how long a recording runs before its first loud moment (the crack of a thunder clip is rarely at its very start) */
function onsetOf(buf, peak) {
  const d = buf.getChannelData(0), th = peak * 0.22;
  for (let i = 0; i < d.length; i++) if (d[i] > th || d[i] < -th) return i / buf.sampleRate;
  return 0;
}

/** where the single footfalls are in a recording of someone walking */
function findSteps(buf, { from = 0, to = Infinity, minGap = 0.4 } = {}) {
  const d = buf.getChannelData(0), sr = buf.sampleRate, win = Math.floor(sr * 0.012);
  const env = [];
  for (let i = Math.floor(from * sr); i + win < Math.min(d.length, to * sr); i += win) { let s = 0; for (let k = 0; k < win; k++) s += d[i + k] * d[i + k]; env.push(Math.sqrt(s / win)); }
  const max = Math.max(...env);
  const steps = [];
  for (let i = 2; i < env.length - 2; i++) {
    if (env[i] > max * 0.3 && env[i] >= env[i - 1] && env[i] >= env[i + 1] && env[i] >= env[i - 2] && env[i] >= env[i + 2]) {
      const t = from + (i * win) / sr;
      if (steps.length && t - steps[steps.length - 1].t < minGap) { if (env[i] > steps[steps.length - 1].e) steps[steps.length - 1] = { t, e: env[i] }; continue; }
      steps.push({ t, e: env[i] });
    }
  }
  return steps.map((s) => ({ start: Math.max(0, s.t - 0.09), dur: 0.55, level: s.e }));
}

export async function buildAudio(ctx) {
  const raw = {};
  const loads = Object.entries(FILES).map(async ([k, f]) => { try { const r = await fetch(DIR + f); if (r.ok) raw[k] = await r.arrayBuffer(); } catch (e) { /* a missing recording is just silence */ } });
  const allLoaded = Promise.all(loads);
  let ac = null, master = null, buf = {}, lvl = {}, started = false, muted = false;
  const loops = {}; let stepSlices = [], stepSlices2 = [], lastThunder = -1, lastStep = -1;
  const pending = [];
  // the live page runs on the sound card's clock; the film mixes the same recordings against the picture's clock
  let clock = null, offline = 0;
  const now = () => (clock !== null ? clock : ac['currentTime']);

  class Loop {
    // two copies of the recording overlap by `xf` seconds, so the join is never heard
    constructor(key, target, { xf = 2.5, trim = 0.4 } = {}) {
      this.key = key; this.buf = buf[key]; this.xf = xf; this.trim = trim;
      this.out = ac.createGain(); this.out.gain.value = 0;
      this.norm = Math.min(30, target / Math.max(1e-4, lvl[key].rms));
      this.next = now() + 0.05; this.timer = null;
      this.schedule();
    }
    schedule() {
      const len = this.buf.duration - 2 * this.trim;
      while (this.next < (offline ? offline + 1 : now() + 6)) {
        const src = ac.createBufferSource(); src.buffer = this.buf;
        const g = ac.createGain();
        const t0 = this.next, t1 = t0 + len;
        const lead = offline && !this.begun; this.begun = true;       // the film opens with the rain already falling
        g.gain.setValueAtTime(lead ? this.norm : 0, t0); g.gain.linearRampToValueAtTime(this.norm, t0 + this.xf);
        g.gain.setValueAtTime(this.norm, t1 - this.xf); g.gain.linearRampToValueAtTime(0, t1);
        src.connect(g).connect(this.out);
        src.start(t0, this.trim, len + 0.05);
        this.next = t1 - this.xf;
      }
      if (!offline) this.timer = setTimeout(() => this.schedule(), 2000);
    }
    set(v, tc = 0.4) { this.out.gain.setTargetAtTime(v, now(), tc); }
  }

  function oneShot(b, { when = 0, gain = 1, rate = 1, lowpass = 0, pan = 0, offset = 0, dur = 0, fade = 0.03 } = {}) {
    const src = ac.createBufferSource(); src.buffer = b; src.playbackRate.value = rate;
    const g = ac.createGain();
    const t0 = now() + when, len = (dur || b.duration - offset) / rate;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + Math.min(fade, 0.01 + fade));
    g.gain.setValueAtTime(gain, t0 + Math.max(fade, len - Math.max(fade * 4, 0.12))); g.gain.linearRampToValueAtTime(0, t0 + len);
    let node = src.connect(g);
    if (lowpass) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; f.Q.value = 0.5; node = node.connect(f); }
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(master);
    src.start(t0, offset, dur || undefined);
  }

  const api = {
    get ready() { return started; },
    async start() {
      if (ac) { ac.resume(); return; }
      ac = new (window.AudioContext || window.webkitAudioContext)();
      await api.setup();
    },
    /** mix the sound of a finished take: rec = what happened and when (frames, thunder, footfalls), all in film seconds */
    async renderOffline(dur, rec, dt) {
      const sr = 48000;
      ac = new OfflineAudioContext(2, Math.ceil(dur * sr), sr); offline = dur; clock = 0;
      await api.setup();
      master.gain.setValueAtTime(0, 0); master.gain.linearRampToValueAtTime(0.86, 1.4); master.gain.setValueAtTime(0.86, dur - 1.2); master.gain.linearRampToValueAtTime(0, dur - 0.03);
      const ev = [...rec.thunder.map((e) => ({ t: e.t, th: e })), ...rec.steps.map((s) => ({ t: s.t, st: s }))].sort((a, b) => a.t - b.t);
      let j = 0;
      for (const f of rec.frames) {
        clock = Math.max(0, f.t);
        while (j < ev.length && ev[j].t <= f.t) { const e = ev[j++]; if (e.th) api.thunder(e.th); else api.step(e.st); }
        api.update(dt, f.t, { pos: { x: f.x, z: f.z }, yaw: f.yaw, mode: 'film', autoYaw: 0, mix: f.mix });
      }
      const out = await ac.startRendering();
      api.offlineInfo = { log: api.log.slice(), steps: api.nSteps || 0, missing: Object.keys(FILES).filter((k) => !buf[k]) };
      return out;
    },
    async setup() {
      master = ac.createGain(); master.gain.value = 0;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -9; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.35;
      master.connect(comp).connect(ac.destination);
      api.meter = ac.createAnalyser(); api.meter.fftSize = 2048; comp.connect(api.meter);
      await allLoaded;
      await Promise.all(Object.entries(raw).map(async ([k, ab]) => { try { buf[k] = await ac.decodeAudioData(ab.slice(0)); lvl[k] = measure(buf[k]); } catch (e) { console.warn('[rf] could not decode', k); } }));
      const mk = (key, target, opt) => (buf[key] ? new Loop(key, target, opt) : null);
      loops.rain = mk('rain', 0.085, { xf: 3 });
      loops.leaves = mk('leaves', 0.04, { xf: 3 });
      loops.jungle = mk('jungle', 0.016, { xf: 4, trim: 1.2 });
      loops.wind = mk('wind', 0.014, { xf: 4 });
      loops.stream = mk('stream', 0.075, { xf: 1.5, trim: 0.2 });
      loops.puddle = mk('puddle', 0.03, { xf: 1.5 });
      // rain sounds brighter in the open and duller under leaves
      api.rainTone = ac.createBiquadFilter(); api.rainTone.type = 'highshelf'; api.rainTone.frequency.value = 3200; api.rainTone.gain.value = 0;
      api.streamPan = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
      api.streamTone = ac.createBiquadFilter(); api.streamTone.type = 'lowpass'; api.streamTone.frequency.value = 9000;
      if (loops.rain) loops.rain.out.connect(api.rainTone).connect(master);
      for (const k of ['leaves', 'jungle', 'wind', 'puddle']) if (loops[k]) loops[k].out.connect(master);
      if (loops.stream) loops.stream.out.connect(api.streamTone).connect(api.streamPan).connect(master);
      if (buf.steps) stepSlices = findSteps(buf.steps, { minGap: 0.45 });
      if (buf.steps2) stepSlices2 = findSteps(buf.steps2, { from: 1, to: 17, minGap: 0.5 });
      if (!offline) master.gain.setTargetAtTime(muted ? 0 : 1, now(), 1.6);
      started = true;
      for (const e of pending.splice(0)) api.thunder(e);
    },
    /** what is actually coming out right now (for checks; nobody can listen from a test) */
    debug() {
      if (!ac) return { state: 'none' };
      const d = new Float32Array(api.meter.fftSize); api.meter.getFloatTimeDomainData(d);
      let s = 0, pk = 0; for (const v of d) { s += v * v; pk = Math.max(pk, Math.abs(v)); }
      return { state: ac.state, t: +now().toFixed(2), outRms: +Math.sqrt(s / d.length).toFixed(4), outPeak: +pk.toFixed(3), missing: Object.keys(FILES).filter((k) => !buf[k]),
        loops: Object.fromEntries(Object.entries(loops).map(([k, l]) => [k, l ? +l.out.gain.value.toFixed(2) : null])), steps: [stepSlices.length, stepSlices2.length],
        dur: Object.fromEntries(Object.entries(buf).map(([k, b]) => [k, +b.duration.toFixed(1)])) };
    },
    log: [],
    toggleMute() { muted = !muted; if (master) master.gain.setTargetAtTime(muted ? 0 : 1, now(), 0.15); },
    /** e: { kind: 'strike'|'sheet', dist (m), delay (s), amp 0..1 } */
    thunder(e) {
      if (!started) { if (pending.length < 2) pending.push(e); return; }
      const near = e.kind === 'strike' && e.dist < 900;
      const pool = (near ? ['close1', 'close2', 'close3', 'close4', 'close5'] : e.kind === 'strike' ? ['close1', 'close2', 'far1', 'far2', 'far3'] : ['far1', 'far2', 'far3', 'far4']).filter((k) => buf[k]);
      if (!pool.length) return;
      let k = e.k && buf[e.k] ? e.k : null;
      if (!k) do { k = pool[Math.floor(Math.random() * pool.length)]; } while (pool.length > 1 && k === lastThunder);
      lastThunder = k;
      const b = buf[k], peak = Math.max(0.05, lvl[k].peak);
      if (lvl[k].onset === undefined) lvl[k].onset = onsetOf(b, lvl[k].peak);
      const lead = Math.max(0, lvl[k].onset - 0.12);        // so the crack lands when sound from that distance would
      const d = Math.min(1, e.dist / 2500);
      // far thunder has lost its top and most of its level by the time it gets here
      const gain = (near ? 1.0 - 0.45 * (e.dist / 900) : e.kind === 'strike' ? 0.5 - 0.2 * d : (0.2 + 0.6 * e.amp) * (1 - 0.45 * d)) / peak;
      const lowpass = near ? 15000 - 9000 * (e.dist / 900) : k.startsWith('close') ? 2200 - 1000 * d : 5000 - 3200 * d;
      api.log.push({ what: 'thunder', k, kind: e.kind, dist: Math.round(e.dist), delay: +e.delay.toFixed(2), at: +now().toFixed(2), skipped: +lead.toFixed(2) });
      oneShot(b, { when: Math.min(e.delay, 11), offset: lead, gain, lowpass, rate: 0.93 + Math.random() * 0.12, pan: e.pan ?? (Math.random() - 0.5) * 0.7, fade: 0.04 });
    },
    step(s) {
      if (!started) return;
      const set = s.water || !stepSlices.length ? (stepSlices2.length ? stepSlices2 : stepSlices) : stepSlices;
      const b = set === stepSlices ? buf.steps : buf.steps2;
      if (!set.length || !b) return;
      let i; do { i = Math.floor(Math.random() * set.length); } while (set.length > 2 && i === lastStep);
      lastStep = i;
      const sl = set[i], k = b === buf.steps ? 'steps' : 'steps2';
      api.nSteps = (api.nSteps || 0) + 1;
      const g = (0.05 / Math.max(0.004, sl.level)) * (0.75 + 0.5 * Math.random()) * Math.min(1.5, 0.55 + s.speed * 0.4) * (s.water ? 1.25 : 1);
      oneShot(b, { offset: sl.start, dur: sl.dur, gain: Math.min(g, 6 / Math.max(0.05, lvl[k].peak) * 0.2), rate: (s.water ? 0.84 : 0.95) + Math.random() * 0.12, pan: s.foot ? 0.12 : -0.12, fade: 0.012 });
    },
    update(dt, t, player) {
      if (!started) return;
      const p = player.pos, m = player.mix;       // a film brings its own map of what is near
      const open = m ? m.open : L.smoothstep(L.GAP.r + 5, L.GAP.r - 3, Math.hypot(p.x - L.GAP.x, p.z - L.GAP.z));
      const swell = 1 + 0.1 * Math.sin(t * 0.11) + 0.06 * Math.sin(t * 0.27 + 1.3);       // squalls come and go
      loops.rain && loops.rain.set((0.72 + 0.28 * open) * swell);
      api.rainTone.gain.setTargetAtTime(-5 + 6 * open, now(), 0.5);
      loops.leaves && loops.leaves.set(m ? m.leaves : 1.0 - 0.55 * open);
      loops.jungle && loops.jungle.set(0.8);
      loops.wind && loops.wind.set(0.7 + 0.5 * Math.max(0, Math.sin(t * 0.07 + 2)));
      // the stream: heard from its nearest reach, and the cascade above all
      const st = L.nearest(L.STREAM, p.x, p.z);
      const cz = L.nearest(L.STREAM, L.CASCADE_X, -4.6);
      const dc = Math.hypot(p.x - L.CASCADE_X, p.z - cz.z);
      const gn = m ? m.stream : 0.5 / (1 + (st.d / 3.2) ** 2), gc = m ? 0 : 1.0 / (1 + (dc / 5.5) ** 2);
      const sx = m ? m.sx : gc > gn ? L.CASCADE_X : st.x, sz = m ? m.sz : gc > gn ? cz.z : st.z;
      loops.stream && loops.stream.set(Math.max(gn, gc), 0.25);
      api.streamTone.frequency.setTargetAtTime(2500 + 9000 * Math.max(gn, gc), now(), 0.3);
      if (api.streamPan.pan) {
        const yaw = player.yaw + (player.mode === 'auto' ? player.autoYaw : 0);
        const dx = sx - p.x, dz = sz - p.z, d = Math.hypot(dx, dz) || 1;
        const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d;
        api.streamPan.pan.setTargetAtTime(right * Math.min(1, d / 2.5) * 0.85, now(), 0.15);
      }
      // rain hammering standing water, near the trail's puddles and the stream
      loops.puddle && loops.puddle.set(m ? m.puddle : Math.min(1, L.puddleAt(p.x, p.z) * 0.9 + 0.8 / (1 + (st.d / 2.2) ** 2)), 0.4);
    },
  };
  ctx.player.onStep = (s) => api.step(s);
  return api;
}
