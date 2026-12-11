// rain.js — water in the air, and what happens where it lands.
// Drops are drawn where they are at the instant of each sub-frame; the open shutter makes the streaks.
// A drop on a leaf is one event seen four ways: the drop arriving, the crown it throws up, the blade giving
// (shade.js, the same numbers), and later the water leaving by the tip.
import * as THREE from 'three';
import { G, HEAD, LIGHT, LEAFDYN, mulberry32 } from './gl.js';
import { RINGS, CELL } from './ground.js';
import { dripTip } from './touch.js';

const COMMON = /* glsl */`
#define STREAK 6.5      // film helps the rain along a little: so many times what the drop really covers
${HEAD}
${LIGHT}
uniform float uT0;
#define uT uT0      // the moment the shutter opens: every sub-frame draws the whole streak, so that it is lit evenly along its length
uniform float uPx, uW, uStep; uniform vec4 uLens; uniform vec2 uIris; uniform vec4 uFog; varying vec3 vC; varying vec4 vQ, vS; varying float vA;
// what a drop throws on of the light that falls on it from one side: most goes on through, a little comes back, hardly any goes sideways
float dropPh( float m ) { return 0.012 + 0.75 * pow( smoothstep( 0.45, 1.0, m ), 1.6 ) + 0.03 * smoothstep( 0.5, 1.0, - m ); }
vec3 lampOn( vec3 p, float lod ) {
  vec3 V = normalize( uEye - p ), c = vec3( 0.0 ); float a = roofT( p, uL0, lod ); if ( a > 0.004 ) c += uE0 * a * shadow0( p ) * dropPh( dot( uL0, - V ) );
  if ( uTwo == 1 ) { float b = roofT( p, uL1, lod ); if ( b > 0.004 ) c += uE1 * b * shadow1( p ) * dropPh( dot( uL1, - V ) ); }
  return c * 0.7;
}
float gK = 1.0;      // how much of this drop there is
// a drop of radius r that goes from a to b while the shutter is open
void draw( vec3 a, vec3 b, float r, vec3 lamp ) {
  // seen nearly end on, as when looking up, a streak is short: only its length across the line of sight counts
  vec3 mid = ( a + b ) * 0.5, V = uEye - mid, upv = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ); float d = length( V ), w = d * uPx * 0.6; V /= d; vec3 ab = b - a; ab -= V * dot( ab, V ); float l = length( ab );
  vec3 ax = l > 1e-5 ? ab / l : normalize( upv - V * dot( upv, V ) ); if ( dot( ax, upv ) < 0.0 ) ax = - ax; vec3 sd = cross( ax, V );
  // out of focus a drop is a disc of light. It is drawn as that disc: the few rays of one frame would show it as a handful of dots
  float z = max( dot( mid - uEye, vec3( - viewMatrix[0][2], - viewMatrix[1][2], - viewMatrix[2][2] ) ), 0.05 ), k = 1.0 - z / uIris.y, soft = uIris.x * abs( k ) * 0.6; mid += uLens.xyz * k;
  float rs = sqrt( r * r + soft * soft ), R = max( rs, w ), H = max( l * 0.5 + rs, w ); vec3 P = mid + sd * position.x * R + ax * position.y * H;
  // in the time the shutter is open the drop covers any one point of its path only for a moment: that is how much of what lies behind it takes away, and gives
  vC = lamp; vA = r * r / ( R * H ) * mix( 1.0, mix( STREAK, 1.2, max( smoothstep( 1.0, 5.0, soft / max( r, 1e-6 ) ), smoothstep( 1.5, 6.0, rs / w ) ) ), smoothstep( 1.0, 6.0, l / max( r, 1e-6 ) ) ) * gK * smoothstep( 0.4, 1.0, d ) * exp( - d * uFog.x * 1.2 );
  vQ = vec4( position.xy, H / R, clamp( 1.0 - r / R * 1.4, 0.0, 1.0 ) * step( w, rs ) ); vS = vec4( ( viewMatrix * vec4( sd, 0.0 ) ).xy, ( viewMatrix * vec4( ax, 0.0 ) ).xy ); gl_Position = projectionMatrix * viewMatrix * vec4( P, 1.0 );
}
// the breath of finest spray a drop leaves where it bursts: lit haze, gone in a tenth of a second
void puff( vec3 p, float R, vec3 lamp, float much ) { vec3 V = normalize( uEye - p ), sd = normalize( cross( vec3( 0.0, 1.0, 0.0 ), V ) ), ax = cross( V, sd ); p += V * R * 0.8; vC = lamp; vA = much * smoothstep( 0.5, 1.1, length( uEye - p ) ); vQ = vec4( position.xy, 1.0, 1.0 ); vS = vec4( 1.0, 0.0, 0.0, 1.0 ); gl_Position = projectionMatrix * viewMatrix * vec4( p + ( sd * position.x + ax * position.y ) * R, 1.0 ); }
void none() { vC = vec3( 0.0 ); vQ = vS = vec4( 0.0 ); vA = 0.0; gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); }
`;
// A drop has no colour of its own. It is a ball lens: the whole place stands in it, small and upside down, the bright sky at its foot and the
// dark ground at its crown. Before lit mist it all but vanishes, before a black trunk it shines: nothing is painted on, what is behind is replaced.
const FRAG = /* glsl */`
uniform sampler2D tZ, tBg, tE; uniform vec2 uRes, uTan; uniform float uW; varying vec3 vC; varying vec4 vQ, vS; varying float vA;
bool bad( vec3 c ) { return any( equal( floatBitsToUint( c ) & uvec3( 0x7f800000u ), uvec3( 0x7f800000u ) ) ); }
// a ray that enters q off the middle leaves bent back across the axis by 2 ( i - r )
vec3 lens( vec2 uv, vec2 q ) {
  float l = length( q ), m = min( l, 0.97 ); vec2 d = l > 1e-3 ? q / l : vec2( 0.0 ); float b = 2.0 * ( asin( m ) - asin( m * 0.75 ) );
  return texture2D( tE, clamp( uv - d * tan( b ) / ( 2.0 * uTan ), 0.02, 0.98 ) ).rgb * ( 1.0 - 0.8 * pow( m, 8.0 ) );
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; if ( gl_FragCoord.z > texture2D( tZ, uv ).x + 0.000004 ) discard;
  float y = max( abs( vQ.y ) * vQ.z - vQ.z + 1.0, 0.0 ), r = vQ.x * vQ.x + y * y; if ( r > 1.0 || bad( vC ) ) discard;
  // a streak is the drop smeared along its path, so every point of it has seen the drop from crown to foot; a drop at rest, or slow, is seen as it is
  float e = max( smoothstep( 1.15, 2.4, vQ.z ), vQ.w ), c = sqrt( 1.0 - vQ.x * vQ.x ); vec3 L = vec3( 0.0 );
  for ( int i = -1; i <= 1; i++ ) L += lens( uv, vS.xy * vQ.x * ( 1.0 - vQ.w ) + vS.zw * mix( y * sign( vQ.y ), float( i ) * 0.7 * c, e ) );
  L = L / 3.0 + vC;
  // a falling drop quivers, and its streak with it; the further out of focus, the softer its sides
  float a = vA * mix( 1.4 * ( 1.0 - r * 0.6 ), 1.9 * ( 1.0 - r ) * ( 1.0 - r ), vQ.w ) * mix( 1.0, ( 1.0 - pow( abs( vQ.y ), 4.0 ) ) * ( 1.0 + 0.4 * sin( vQ.y * 9.0 + vQ.z * 3.7 ) ), smoothstep( 2.0, 8.0, vQ.z ) );
  gl_FragColor = vec4( ( L - texture2D( tBg, uv ).rgb ) * min( a, 1.0 ) * uW, 1.0 );
}`;

function quads(n, attrs) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, [a, s, per]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, s, false, per || 1)); g.instanceCount = n; return g;
}
const seeds = (n, s) => { const a = new Float32Array(n * 4), r = mulberry32(s); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };

export class Rain {
  constructor(film) {
    this.scene = new THREE.Scene(); this.u = { ...G, tZ: { value: null }, tBg: { value: null }, tE: { value: null }, uTan: { value: new THREE.Vector2(1, 1) }, uPx: { value: 0.001 }, uW: { value: 1 }, uStep: { value: 0.01 }, uT0: { value: 0 }, uLens: { value: new THREE.Vector4() }, uIris: { value: new THREE.Vector2(0.004, 3) }, uRes: { value: new THREE.Vector2(film.w, film.h) }, uVel: { value: new THREE.Vector3(0.75, -8.2, 0.35) } }; this.film = film;
  }
  mesh(g, vs, extra = {}) { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: COMMON + vs, fragmentShader: FRAG, uniforms: { ...this.u, ...extra }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor })); m.frustumCulled = false; this.scene.add(m); return m; }
  /** rain in the open: falls where there is a hole over it, near as separate drops, far as a veil */
  open(n = 250000) {
    for (const [cnt, box, seed] of [[Math.round(n * 0.36), [9, 9, 9], 11], [Math.round(n * 0.64), [26, 16, 26], 12]]) this.mesh(quads(cnt, { aS: [seeds(cnt, seed), 4] }), /* glsl */`
attribute vec4 aS; uniform vec3 uBox, uVel;
void main(){
  float D = mix( 0.0011, 0.0034, pow( aS.w, 3.0 ) ), sp = mix( 0.62, 1.08, smoothstep( 0.0011, 0.0032, D ) ); vec3 v = vec3( uVel.x, uVel.y * sp, uVel.z );
  vec3 p = mod( aS.xyz * uBox + v * uT - uEye + uBox * 0.5, uBox ) - uBox * 0.5 + uEye;
  if ( fract( aS.x * 57.3 + aS.z * 13.7 ) > roofT( p, normalize( vec3( - uVel.x, - uVel.y, - uVel.z ) ), 1.0 ) * uRainK || p.y < groundAt( p.xz ) ) { none(); return; }
  draw( p, p + v * uStep, D * 0.5, lampOn( p, 2.0 ) );
}`, { uBox: { value: new THREE.Vector3(...box) } });
  }
  /** under the roof it does not rain, it drips: fat drops from far up, each from its own leaf again and again */
  drips(n = 54000) {
    this.mesh(quads(n, { aS: [seeds(n, 21), 4] }), /* glsl */`
attribute vec4 aS;
void main(){
  vec3 B = vec3( 15.0, 1.0, 15.0 ); vec2 xz = mod( aS.xy * B.xz - uEye.xz + B.xz * 0.5, B.xz ) - B.xz * 0.5 + uEye.xz; float g = groundAt( xz ), h = 2.5 + 11.0 * aS.z * aS.z, vt = 8.4, T = h / vt + 0.5 + 1.3 * fract( aS.z * 17.3 ), a = fract( uT / T + aS.w ) * T;
  float x = 9.8 * a / vt, y = g + h - vt * vt / 9.8 * log( cosh( x ) ), sp = vt * tanh( x ); if ( y < g + 0.01 || fract( aS.x * 91.7 + aS.y * 37.1 ) > uRainK * 0.9 ) { none(); return; }
  vec3 p = vec3( xz.x, y, xz.y ); gK = smoothstep( 1.5, 4.0, sp ); draw( p, p - vec3( 0.0, sp * uStep, 0.0 ), mix( 0.0012, 0.0027, fract( aS.y * 7.7 ) ), lampOn( p, 2.0 ) );      // it is not seen letting go: there is no leaf there
}`);
  }
  /** every spot on every near blade that the rain knows: what lands there, what flies off it, what leaves by the tip */
  leaves(crowds, lens, { reach = 4.6, minL = 0.11, max = 60000, touch = null } = {}) {
    const E = [], m = new THREE.Matrix4(), v = new THREE.Vector3(), a = new THREE.Vector3(); let seen = 0;
    for (const c of crowds) { const hs = c.variant.hits; if (!hs || !hs.length) continue;
      for (const raw of c.mats) { const x = raw[12], z = raw[14]; let d = 1e9; for (const q of lens) { const e = (q[0] - x) ** 2 + (q[2] - z) ** 2; if (e < d) d = e; } d = Math.sqrt(d) - c.variant.radius * Math.hypot(raw[0], raw[1], raw[2]) * 0.5; if (d > reach) continue;
        m.fromArray(raw); m.elements[3] = m.elements[7] = m.elements[11] = 0; const sc = Math.hypot(raw[0], raw[1], raw[2]), n3 = new THREE.Matrix3().setFromMatrix4(m);
        for (const h0 of hs) { const end = h0.k === 4 && h0.l.mat ? dripTip(h0.l) : null, h = end ? { ...h0, ...end } : h0, L = h.l.L * sc, id = ((h.l.id + raw[3] * 7.31) % 1 + 1) % 1; if (Math.max(L, h.l.hw * sc * 1.6) < minL || (touch && touch.own.has(id))) continue; seen++; v.set(...h.p).applyMatrix4(m); const P = v.toArray(); v.set(...h.l.piv).applyMatrix4(m); const Q = v.toArray(); a.set(...h.l.ax).applyMatrix3(n3).normalize(); E.push([P, h.k === 4 ? -1 : h.k, Q, L, a.toArray(), id, h.s, h.side, h.l.hw * sc, d, -1e3]); } } }
    // the blades that touch.js looks after have spots of their own, only where the sky can reach them, and it is known what lies under their points
    if (touch) for (const b of touch.blades) { let d = 1e9; for (const q of lens) d = Math.min(d, Math.hypot(q[0] - b.c[0], q[1] - b.c[1], q[2] - b.c[2])); b.spots.forEach((s, k) => E.push([s.p, k, b.piv, b.L, b.ax, b.id, s.s, s.side, b.hw, d, -1e3])); E.push([b.tip, -1, b.piv, b.L, b.ax, b.id, b.tipS, b.tipSide, b.hw, d, b.floor]); }
    E.sort((p, q) => p[9] - q[9]); E.length = Math.min(E.length, max); const hit = E.filter((e) => e[1] >= 0), tip = E.filter((e) => e[1] < 0);
    const pack = (list) => { const n = list.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4), D = new Float32Array(n * 4); list.forEach((e, i) => { A.set([...e[0], e[1]], i * 4); B.set([...e[2], e[3]], i * 4); C.set([...e[4], e[5]], i * 4); D.set([e[6], e[7], e[8], e[10]], i * 4); }); return { n, A, B, C, D }; };
    const VARS = /* glsl */`attribute vec4 aA, aB, aC, aD; attribute float aJ;`, ship = (list, per, vs) => { const k = pack(list), N = k.n * per, j = new Float32Array(N), sp = (src) => { const o = new Float32Array(N * 4); for (let q = 0; q < per; q++) o.set(src, q * k.n * 4); return o; }; for (let q = 0; q < per; q++) j.fill(q, q * k.n, (q + 1) * k.n); return this.mesh(quads(N, { aA: [sp(k.A), 4], aB: [sp(k.B), 4], aC: [sp(k.C), 4], aD: [sp(k.D), 4], aJ: [j, 1] }), LEAFDYN + VARS + vs); };
    if (hit.length) ship(hit, 17, /* glsl */`
void main(){
  float L = aB.w, id = aC.w; gRow = heroRow( id, L ); float gap = dripGap( L ), ph = id * 71.3, n0 = floor( uT / gap + ph ); float age = 1e3, m = 0.0, sd = 0.0;
  for ( int i = -2; i < 4; i++ ) { vec3 e = drip( id, gap, n0 - float( i ), L ); if ( int( e.y + 0.5 ) != int( aA.w + 0.5 ) ) continue; float a = uT + ph * gap - e.x; if ( a > -0.14 && a < 0.34 && abs( a ) < abs( age ) ) { age = a; m = e.z; sd = h12( vec2( n0 - float( i ), id * 517.0 ) ); } }
  if ( age > 1.0 ) { none(); return; }
  float big = m / 3.1e-4, r0 = 0.0021 * pow( big, 0.333 ); if ( aJ < 15.5 && aJ > 1.0 + 14.0 * sqrt( big ) ) { none(); return; }      // a little drop throws up little
  if ( age < 0.0 ) {      // still falling toward the leaf
    if ( aJ > 0.5 ) { none(); return; } vec3 P = aA.xyz, N = vec3( 0.0, 1.0, 0.0 ); moveLeaf( P, N, aB.xyz, aC.xyz, L, aD.x, aD.y, aD.z, id, uT - age );
    vec3 v = vec3( 0.2, -7.4, 0.1 ), p = P + v * age; float s = min( uStep, - age ); gK = s / uStep; draw( p, p + v * s, r0, lampOn( p, 2.0 ) ); return; }
  vec3 P = aA.xyz, N = vec3( 0.0, 1.0, 0.0 ); moveLeaf( P, N, aB.xyz, aC.xyz, L, aD.x, aD.y, aD.z, id, uT - age );
  // the crown: a ring of small drops thrown out low and fast, a few higher and slower
  float q = h12( vec2( aJ, sd * 91.0 ) ), q2 = h12( vec2( aJ + 13.0, sd * 47.0 ) ), q3 = h12( vec2( aJ + 29.0, sd * 23.0 ) ), an = ( aJ + q ) * 0.4189;
  vec3 along = aC.xyz, n = normalize( cross( cross( along, vec3( 0.0, 1.0, 0.0 ) ), along ) ), ac = cross( along, n );
  if ( aJ > 15.5 ) { if ( age > 0.11 ) { none(); return; } float g = age / 0.11; vec3 p = P + n * ( 0.006 + 0.16 * age ); puff( p, ( 0.006 + 0.034 * sqrt( g ) ) * sqrt( big ), lampOn( p, 2.0 ), 0.22 * ( 1.0 - g ) * ( 1.0 - g ) * min( big, 1.2 ) ); return; }
  float out_ = mix( 0.35, 1.5, q2 ) * sqrt( big ), hi = mix( 0.5, 1.7, q3 * q3 ) * sqrt( big ) * ( aJ > 10.5 ? 1.3 : 0.75 );
  vec3 v = ( along * cos( an ) + ac * sin( an ) ) * out_ + n * hi; float life = mix( 0.1, 0.33, q3 ); if ( age > life ) { none(); return; }
  vec3 p = P + n * 0.003 + v * age - vec3( 0.0, 4.9 * age * age, 0.0 ), w = v - vec3( 0.0, 9.8 * age, 0.0 ); draw( p, p + w * uStep, mix( 0.0004, 0.0013, q * q ) * pow( big, 0.25 ) * ( 1.0 - smoothstep( life * 0.7, life, age ) ), lampOn( p, 2.0 ) );
}`);
    if (tip.length) ship(tip, 19, /* glsl */`
void main(){
  // the gathered water going all at once: a short rope of it, breaking into drops as it falls
  if ( aJ > 6.5 ) {
    float L = aB.w, id = aC.w; gRow = heroRow( id, L ); vec3 c = pour( id, uT ); float w = pourLoad( id, L, c.z - 1.0 ), q = h12( vec2( aJ, c.z + id * 71.0 ) ), a = c.x - ( aJ - 7.0 ) * 0.021 - 0.012 * q; if ( w < 0.028 || a < 0.0 || a > 0.75 || ( aJ - 7.0 ) / 12.0 > w * 9.0 ) { none(); return; }
    vec3 P = aA.xyz, N = vec3( 0.0, 1.0, 0.0 ); moveLeaf( P, N, aB.xyz, aC.xyz, L, aD.x, aD.y, aD.z, id, uT - a ); vec3 v = vec3( aC.x, 0.0, aC.z ) * mix( 0.16, 0.3, q ) + vec3( q - 0.5, 0.0, fract( q * 7.0 ) - 0.5 ) * 0.07 - vec3( 0.0, 0.25, 0.0 ), p = P + v * a - vec3( 0.0, 4.9 * a * a, 0.0 ), u = v - vec3( 0.0, 9.8 * a, 0.0 );
    if ( p.y < max( groundAt( p.xz ), aD.w ) ) { none(); return; } draw( p - u * 0.004, p + u * ( uStep + 0.004 ), mix( 0.0013, 0.0024, fract( q * 13.0 ) ), lampOn( p, 2.0 ) ); return; }
  float L = aB.w, id = aC.w, T = mix( 0.28, 2.4, fract( id * 37.7 ) ) / ( 0.35 + 0.65 * smoothstep( 0.1, 0.45, L ) ), k = uT / T + id * 53.0, a = fract( k ) * T, sd = floor( k ); vec3 P = aA.xyz, N = vec3( 0.0, 1.0, 0.0 );
  float R = mix( 0.0017, 0.0025, fract( id * 91.0 ) ); if ( h12( vec2( sd, id * 77.0 ) ) > uRainK * 0.94 ) { none(); return; }
  // the bead on the drip tip, filling
  if ( aJ < 0.5 ) { moveLeaf( P, N, aB.xyz, aC.xyz, L, aD.x, aD.y, aD.z, id, uT + uStep * 0.5 ); float f = a / T, rr = R * pow( f, 0.4 ); vec3 p = P - vec3( 0.0, rr * ( 1.0 + 0.6 * f ), 0.0 ); draw( p, p - vec3( 0.0, rr * 0.5 * f, 0.0 ), rr, lampOn( p, 2.0 ) ); return; }
  moveLeaf( P, N, aB.xyz, aC.xyz, L, aD.x, aD.y, aD.z, id, uT - a ); float g = max( groundAt( P.xz ), aD.w ), h = max( P.y - g - 0.004, 0.02 ), tf = sqrt( h / 4.9 );      // onto the ground, or the next leaf down
  if ( a < tf ) { if ( aJ > 1.5 ) { none(); return; } vec3 p = P - vec3( 0.0, 4.9 * a * a, 0.0 ); draw( p, p - vec3( 0.0, 9.8 * a * uStep, 0.0 ), R, lampOn( p, 2.0 ) ); return; }
  // and where it comes down
  float b = a - tf; if ( b > 0.16 || aJ < 1.5 ) { none(); return; } float q = h12( vec2( aJ, sd * 3.1 + id * 91.0 ) ), an = ( aJ + q ) * 1.257, s2 = sqrt( h ) * 0.9; vec3 v = vec3( cos( an ) * mix( 0.3, 0.9, q ), mix( 0.6, 1.5, fract( q * 7.7 ) ), sin( an ) * mix( 0.3, 0.9, q ) ) * s2;
  vec3 p = vec3( P.x, g + 0.004, P.z ) + v * b - vec3( 0.0, 4.9 * b * b, 0.0 ); if ( p.y < g ) { none(); return; } draw( p, p + ( v - vec3( 0.0, 9.8 * b, 0.0 ) ) * uStep, mix( 0.0003, 0.0008, q * q ), lampOn( p, 2.0 ) );
}`);
    this.count = { hit: hit.length, tip: tip.length, seen }; return this.count;
  }
  /** heavy drops on the floor: on water a crown and then a jet, on leaves and mud a low burst. The rings (ground.js) come from the same drops */
  floor(R = 4.8) {
    const c = Math.ceil(R / CELL), n = (2 * c + 1) ** 2, per = 13, N = n * per, a = new Float32Array(N * 3); let k = 0; for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) for (let q = 0; q < per; q++) a.set([i, j, q], 3 * k++);
    this.mesh(quads(N, { aC: [a, 3] }), RINGS + /* glsl */`
attribute vec3 aC;
void main(){
  vec2 fwd = vec2( - viewMatrix[0][2], - viewMatrix[2][2] ); vec2 cell = floor( ( uEye.xz + normalize( fwd + 1e-4 ) * 3.0 ) / CA ) + aC.xy; float n0 = floor( uT / TA ), age = 1e3; vec4 e = vec4( 0.0 );
  for ( int m = 0; m < 3; m++ ) { vec4 x = heavy( cell, n0 + 1.0 - float( m ) ); float b = uT - x.z; if ( b > -0.1 && b < 0.3 && abs( b ) < abs( age ) ) { age = b; e = x; } } if ( age > 1.0 ) { none(); return; }
  float op = roofT( vec3( e.x, uEye.y - 1.5, e.y ), vec3( 0.0, 1.0, 0.0 ), 3.0 ); if ( h12( cell + e.w ) > mix( 0.62, 1.0, op ) * uRainK ) { none(); return; }
  vec4 gd = texture2D( uGroundH, ( e.xy - uGroundBox.xy ) * uGroundBox.zw ); float g = gd.r, wet = step( 0.5, gd.g ), big = mix( 0.6, 1.5, e.w * e.w ), q = h12( vec2( aC.z, e.w * 913.0 ) ), q2 = h12( vec2( aC.z + 7.0, e.w * 571.0 ) );
  if ( age < 0.0 ) { if ( aC.z > 0.5 ) { none(); return; } vec3 v = vec3( 0.3, -7.8, 0.15 ), p = vec3( e.x, g, e.y ) + v * age; float s = min( uStep, - age ); gK = s / uStep; draw( p, p + v * s, 0.002 * big, lampOn( p, 2.0 ) ); return; }
  vec3 v, p; float r;
  if ( aC.z > 11.5 ) { if ( age > 0.12 ) { none(); return; } float f = age / 0.12; p = vec3( e.x, g + 0.008 + 0.2 * age, e.y ); puff( p, ( 0.008 + 0.04 * sqrt( f ) ) * big, lampOn( p, 2.0 ), 0.2 * ( 1.0 - f ) * ( 1.0 - f ) * min( big, 1.2 ) ); return; }
  if ( wet > 0.5 && aC.z > 9.5 ) {      // the cavity closes and throws a column up the middle
    float b = age - 0.045; if ( b < 0.0 || b > 0.2 ) { none(); return; } v = vec3( 0.0, ( aC.z > 10.5 ? 1.15 : 0.8 ) * sqrt( big ), 0.0 ); p = vec3( e.x, g, e.y ) + v * b - vec3( 0.0, 4.9 * b * b, 0.0 ); if ( p.y < g ) { none(); return; } draw( vec3( p.x, aC.z > 10.5 ? p.y - 0.002 : g, p.z ), p, aC.z > 10.5 ? 0.0016 * big : 0.0011 * big, lampOn( p, 2.0 ) ); return; }
  float an = ( aC.z + q ) * 0.6, lift = wet > 0.5 ? mix( 0.9, 1.7, q2 ) : mix( 0.5, 1.5, q2 * q2 ), o = wet > 0.5 ? mix( 0.35, 0.8, q ) : mix( 0.5, 1.5, q ); v = vec3( cos( an ) * o, lift, sin( an ) * o ) * sqrt( big ); r = mix( 0.00035, 0.0011, q * q2 ) * big; p = vec3( e.x, g + 0.002, e.y ) + v * age - vec3( 0.0, 4.9 * age * age, 0.0 );
  if ( p.y < g || age > mix( 0.12, 0.3, q2 ) ) { none(); return; } draw( p, p + ( v - vec3( 0.0, 9.8 * age, 0.0 ) ) * uStep, r, lampOn( p, 2.0 ) );
}`);
  }
  /** once per frame: opens at t for `open` seconds */
  tune(fov, t, open) { this.u.uPx.value = 2 * Math.tan(fov * Math.PI / 360) / this.film.h; this.u.uT0.value = t; this.u.uStep.value = open; }
}
