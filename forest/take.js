// take.js — the thirty seconds: where the walker is, how the camera rides on them, where they look,
// and when the sky lights up. Everything is a function of film time, so any frame can be drawn on its own.
import { clamp, lerp, smoothstep } from './gl.js';
import { pathAt, groundH, spot, EYE } from './world.js';

export const FILM = { dur: 30, fps: 60, w: 1920, h: 1080 };
const DT = 1 / 240, T_LEAD = 6.0, N = Math.round((FILM.dur + T_LEAD + 6) * 240);       // the tables start six seconds before zero and run on past the end
const bell = (t, c, w) => Math.exp(-(((t - c) / w) ** 2)), TAU = 2 * Math.PI;
const atT = (A, t) => { const f = clamp((t + T_LEAD) / DT, 0, N - 1.001), i = Math.floor(f); return A[i] + (A[i + 1] - A[i]) * (f - i); };
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

// ---- the walk
// Somebody who walks neither stops and starts nor turns the head in jerks. So everything below is first laid out roughly, and then drawn through a wide,
// soft, bell-shaped filter: speed and turning can only swell and fade. What the steps do comes on top, as one round swing running into the next.
/** the curve A drawn through a bell w seconds wide; past its ends it is taken to run on as it was going */
function soft(A, w) {
  const n = Math.ceil(3.3 * w / DT), K = new Float64Array(n + 1), L = A.length - 1, B = new Float64Array(A.length); let sum = 0;
  for (let k = 0; k <= n; k++) { K[k] = Math.exp(-0.5 * (k * DT / w) ** 2); sum += k ? 2 * K[k] : K[k]; }
  const X = new Float64Array(A.length + 2 * n); for (let i = 0; i < X.length; i++) { const j = i - n; X[i] = j < 0 ? 2 * A[0] - A[Math.min(L, -j)] : j > L ? 2 * A[L] - A[Math.max(0, 2 * L - j)] : A[j]; }
  for (let i = 0; i <= L; i++) { let v = K[0] * X[i + n]; for (let k = 1; k <= n; k++) v += K[k] * (X[i + n - k] + X[i + n + k]); B[i] = v / sum; }
  return B;
}
const each = (f) => { const A = new Float64Array(N); for (let i = 0; i < N; i++) A[i] = f(i * DT - T_LEAD, i); return A; };
// walking pace, m/s: an easy stroll, a shade slower where the eye is on the water, dying away to a stand
const pace = (t) => 0.606 * (1 - smoothstep(16.6, 23.2, t)) * (1 - 0.16 * bell(t, 8.9, 1.6));
let S = new Float64Array(N); for (let i = 1; i < N; i++) S[i] = S[i - 1] + pace((i - 0.5) * DT - T_LEAD) * DT; S = soft(S, 0.6); { const z = atT(S, 0); for (let i = 0; i < N; i++) S[i] -= z; }
const V = each((t, i) => (S[Math.min(N - 1, i + 1)] - S[Math.max(0, i - 1)]) / DT / (i && i < N - 1 ? 2 : 1));
export const along = (t) => atT(S, t);

// the feet: one fall every half metre or so, a little shorter when slow
const STEPS = [], PH = new Float64Array(N); for (let i = 1; i < N; i++) { const v = V[i], stride = lerp(0.36, 0.53, clamp(v / 0.6, 0, 1)); PH[i] = PH[i - 1] + (v / stride) * DT; if (Math.floor(PH[i]) !== Math.floor(PH[i - 1])) STEPS.push({ t: i * DT - T_LEAD, foot: Math.floor(PH[i]) & 1, v, k: Math.floor(PH[i]) }); }
export const steps = STEPS.filter((s) => s.t >= 0 && s.t < FILM.dur);

// ---- what the eye goes to: [second, along, right, height above the ground there]. The gaze drifts from one to the next at an even rate
const LOOK = [[-6, 5.6, -0.2, 1.35], [2.0, 8.0, -0.6, 1.65], [4.7, 6.6, -1.75, 1.7], [5.5, 6.6, -1.55, 1.5], [8.3, 6.75, 0.05, 0.0], [9.5, 7.1, 0.05, 0.0], [12.1, 11.2, 0.45, 1.0], [14.4, 13.2, 0.75, 1.2], [17.6, 12.5, 1.25, 0.95], [20.6, 12.45, 1.3, 0.85], [23.3, 12.5, 1.32, 1.0], [28.2, 16.7, 1.95, 12.0], [36, 16.9, 2.0, 12.6]];
const FOCUS = [[-6, 2.6], [2, 3.0], [5, 4.2], [8.3, 2.9], [11, 4.0], [14, 4.5], [17.6, 2.6], [20, 1.95], [23.4, 1.75], [26.8, 9], [36, 14]];
const key = (K, t, f, ease = true) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return f(a, b, ease ? u * u * u * (u * (u * 6 - 15) + 10) : u); };
const aim = (e, c) => { const p = spot(c[1], c[2]), x = p.x - e[0], z = p.z - e[2]; return [Math.atan2(-x, -z), Math.atan2(groundH(p.x, p.z) + c[3] - e[1], Math.hypot(x, z))]; };
// where the walker is, without the steps: the trail as it winds, the ground as the legs take it up, the head as it turns
const GY = new Map(), gy = (s) => { const i = Math.round(s * 20); if (!GY.has(i)) { let h = 0, w = 0; for (let k = -6; k <= 6; k++) { const p = pathAt(i / 20 + k * 0.07), g = Math.exp(-(k * k) / 12); h += groundH(p.x, p.z) * g; w += g; } GY.set(i, h / w); } return GY.get(i); };
const BX = soft(each((t, i) => pathAt(S[i]).x), 0.5), BZ = soft(each((t, i) => pathAt(S[i]).z), 0.5), TX = soft(each((t, i) => pathAt(S[i]).tx), 0.5), TZ = soft(each((t, i) => pathAt(S[i]).tz), 0.5);
const BY = soft(each((t, i) => { const f = S[i] * 20, j = Math.floor(f); return lerp(gy(j / 20), gy((j + 1) / 20), f - j); }), 0.85);
const GAZE = [0, 1].map((c) => soft(each((t, i) => { const e = [BX[i], BY[i] + EYE, BZ[i]]; return key(LOOK, t, (a, b, u) => lerp(aim(e, a)[c], aim(e, b)[c], u), false); }), 0.75));
const FOC = soft(each((t) => Math.log(key(FOCUS, t, (a, b, u) => lerp(a[1], b[1], u)))), 0.4);

// The slow drift of a body that is never quite still: a few round swings of unrelated length, added up. Always moving, never sudden, never the same again
const DRIFT = [[0.10, 0.50], [0.17, 0.48], [0.29, 0.36], [0.47, 0.17]];
const drift = (t, q) => { let s = 0; for (let k = 0; k < DRIFT.length; k++) s += DRIFT[k][1] * Math.sin(TAU * (DRIFT[k][0] * (0.88 + 0.24 * hash(q * 7.1 + k)) * t + hash(q * 3.7 + k * 1.9))); return s; };

/** the camera at film time t */
export function pose(t) {
  const s = along(t), tx = atT(TX, t), tz = atT(TZ, t), ph = atT(PH, t), v = clamp(atT(V, t) / 0.6, 0, 1), walk = v * v * (3 - 2 * v);
  // Walking draws a lying eight in the air: the weight goes over to one leg and back to the other, and rises a little over each. Everything the body
  // does with it, lean, turn and nod, follows the same swing a moment later. No two steps are quite alike, and none has an edge
  const a1 = walk * (1 + 0.22 * drift(t * 1.7, 21)), a2 = walk * (1 + 0.25 * drift(t * 1.9, 22)), side = Math.PI * ph, lift = TAU * ph;
  const dx = 0.020 * a1 * Math.sin(side) + 0.010 * drift(t, 1), dy = -0.0125 * a2 * Math.cos(lift) + 0.005 * drift(t, 2), dz = 0.004 * a2 * Math.sin(lift + 0.5);
  const yaw = 0.0052 * a1 * Math.sin(side - 0.55) + 0.0075 * drift(t, 3), pitch = 0.0026 * a2 * Math.cos(lift - 0.7) + 0.0058 * drift(t, 4), roll = 0.0068 * a1 * Math.sin(side - 0.35) + 0.0046 * drift(t, 5);
  return { p: [atT(BX, t) - tz * dx + tx * dz, atT(BY, t) + EYE + dy, atT(BZ, t) + tx * dx + tz * dz], yaw: atT(GAZE[0], t) + yaw, pitch: atT(GAZE[1], t) + pitch, roll, fov: 47, focus: Math.exp(atT(FOC, t)), s };
}

// ---- the storm. Light first; the sound follows at 343 m/s
export const STORM = [
  { t: 3.4, kind: 'strike', az: -0.62, el: 0.86, dist: 430, k: 'close2', amp: 1, E: 62, wide: 40, dome: 0.02, pulses: [[0, 1, 0.06], [0.13, 0.6, 0.05], [0.24, 0.95, 0.11], [0.24, 0.2, 0.45]] },
  { t: 11.6, kind: 'sheet', az: 0.5, el: 0.9, dist: 1900, k: 'far2', amp: 1, E: 6.5, wide: 5, dome: 0.35, pulses: [[0, 0.5, 0.12], [0.16, 1, 0.16], [0.42, 0.5, 0.3]] },
  { t: 20.4, kind: 'strike', az: 1.15, el: 0.95, dist: 185, k: 'close1', amp: 1, E: 60, wide: 34, dome: 0.015, pulses: [[0, 0.7, 0.04], [0.1, 1, 0.07], [0.24, 0.45, 0.05], [0.37, 0.95, 0.12], [0.37, 0.2, 0.5]] },
  { t: 27.3, kind: 'sheet', az: -0.15, el: 1.15, dist: 470, k: 'far3', amp: 0.6, E: 7.0, wide: 6, dome: 0.3, pulses: [[0, 0.6, 0.1], [0.2, 1, 0.2], [0.55, 0.4, 0.35]] },
];
// az is measured from straight ahead (-Z), to the right
for (const s of STORM) s.dir = [Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), -Math.cos(s.az) * Math.cos(s.el)];
export const flashAt = (t) => { let b = null, v = 0; for (const s of STORM) { let x = 0; for (const [t0, a, tau] of s.pulses) { const d = t - s.t - t0; if (d >= 0) x += a * Math.exp(-d / tau) * Math.min(1, 0.35 + d / 0.005); } if (x > v) { v = x; b = s; } } return v > 0.004 ? { s: b, v } : null; };

// the iris gives way slowly: a stroke is over before it has closed by half, so every return stroke is seen
const AD = new Float32Array(N); { let a = 1; for (let i = 0; i < N; i++) { const f = flashAt(i * DT - T_LEAD), tg = f ? Math.pow(1 + f.v * f.s.E * 0.12, -0.43) : 1; a += (tg - a) * (1 - Math.exp(-DT / (tg < a ? 0.3 : 0.7))); AD[i] = a; } }
export const iris = (t) => atT(AD, t);
// and it opens slowly by itself when the great trunk fills a third of the picture, or the lens looks down into the dark
const METER = [[-2, 1], [3.8, 1], [5.2, 1.4], [6.4, 1.32], [7.8, 1.2], [10.4, 1.15], [12.6, 1], [15.5, 1.15], [19, 1.5], [23.4, 1.5], [26.4, 1], [32, 1]];
export const meter = (t) => key(METER, t, (a, b, k) => lerp(a[1], b[1], k));
export const fade = (t) => smoothstep(0, 1.1, t) * (1 - smoothstep(FILM.dur - 1.3, FILM.dur - 0.08, t));
