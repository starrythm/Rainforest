// gl.js — what every shader in the place shares: the clock, the light being sampled right now,
// the roof overhead, the air, and the way a leaf answers a drop of water.
//
// The film is not drawn in real time. Each frame is the sum of many sub-frames; every sub-frame
// sees the forest lit from ONE direction of the sky (with its own shadow map), at one instant
// inside the open shutter, through one point of the lens. Added up, they are soft sky light with
// true occlusion, motion blur and depth of field — computed, not graded in afterwards.
import * as THREE from 'three';
import { mulberry32, noise2, fbm2, smoothstep, clamp, lerp } from '../src/layout.js';
export { mulberry32, noise2, fbm2, smoothstep, clamp, lerp };

const v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), blank = () => { const t = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
export const G = {
  uT: { value: 0 },                 // seconds
  uPass: { value: 0 },              // 0 colour, 1 depth only
  uEye: v3(),
  uJit: { value: new THREE.Vector4() },
  uFrame: { value: 0 }, uSeed: { value: 0 },
  // light 0: this sub-frame's piece of the sky; light 1: its piece of the lightning
  uL0: v3(0, 1, 0), uE0: v3(), uA0: { value: 0.1 }, uSh0: { value: null }, uSM0: { value: new THREE.Matrix4() },
  uL1: v3(0, 1, 0), uE1: v3(), uA1: { value: 0.1 }, uSh1: { value: null }, uSM1: { value: new THREE.Matrix4() },
  uTwo: { value: 0 },
  uAmbUp: v3(), uAmbDn: v3(),       // what reaches a surface after bouncing about
  uRoof: { value: null },           // R: lower roof (14 m), G: upper roof (27 m) — how much light each lets through
  uRoofBox: { value: new THREE.Vector4(-40, -60, 1 / 80, 1 / 80) },
  uGroundH: { value: null }, uGroundBox: { value: new THREE.Vector4(-40, -60, 1 / 80, 1 / 80) },
  uFog: { value: new THREE.Vector4(0.03, 0.05, 1.2, 0.62) },   // base density, ground mist, its height, phase g
  uNoise3: { value: null },
  uRainK: { value: 1 },             // how hard it rains (0 = dry look-dev)
  uSway: { value: 1 },
  uPrev: { value: null }, uPrevZ: { value: null }, uPrevVP: { value: new THREE.Matrix4() }, uPrevIVP: { value: new THREE.Matrix4() },
  uRes: { value: new THREE.Vector2(1920, 1080) },
  uCoc: { value: new THREE.Vector3(0, 3, 1000) },      // the iris: its radius (m), the distance in focus, pixels to one unit of tangent
  uSkyTop: v3(), uSkyHor: v3(),     // the sky as the lens and the puddles see it
  uMoon: { value: new THREE.Vector4(0, 1, 0, 0) },      // where the moon stands behind the cloud, and how much brighter the cloud is there
  uGlowP: { value: new THREE.Vector4(2.6, 6.5, -18.6, 6) }, uGlowE: v3(),      // the lit mist under the hole in the roof: where, how wide, how bright
  // the blades near the lens, worked out beforehand (touch.js): who they are, what hits them, how they move; first moment, moments a second, how many, last moment
  uHeroId: { value: blank() }, uHeroE: { value: blank() }, uHeroM: { value: blank() }, uHeroT: { value: new THREE.Vector4(0, 1, 0, 0) },
};

// ---------------------------------------------------------------- textures
const loader = new THREE.TextureLoader();
export const loads = [];
export function tex(url, { srgb = false, repeat = true, aniso = 8, flipY = true } = {}) {
  let t; loads.push(new Promise((r) => { t = loader.load(url, () => r(), undefined, () => { console.warn('[rf] texture failed', url); r(); }); }));
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.anisotropy = aniso; t.flipY = flipY;
  return t;
}
const sets = new Map();
export function texSet(dir, extra = []) {
  if (sets.has(dir)) return sets.get(dir);
  const b = `assets/textures/${dir}/`, s = { color: tex(b + 'color.jpg', { srgb: true }), normal: tex(b + 'normal.jpg'), rough: tex(b + 'roughness.jpg') };
  for (const e of extra) s[e] = tex(b + e + '.jpg');
  sets.set(dir, s); return s;
}

// a tiling block of value noise, for the drift of the mist
export function noise3D(n = 48) {
  const data = new Uint8Array(n * n * n), lat = (m, seed) => { const a = new Float32Array(m * m * m), r = mulberry32(seed); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const octs = [[4, 0.5, lat(4, 1)], [8, 0.28, lat(8, 2)], [16, 0.15, lat(16, 3)], [24, 0.07, lat(24, 4)]], sm = (t) => t * t * (3 - 2 * t);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0;
    for (const [m, w, a] of octs) {
      const fx = (x / n) * m, fy = (y / n) * m, fz = (z / n) * m, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz), u = sm(fx - ix), vv = sm(fy - iy), ww = sm(fz - iz);
      const g = (i, j, k) => a[(((iz + k) % m) * m + ((iy + j) % m)) * m + ((ix + i) % m)], l = (p, q, t) => p + (q - p) * t;
      v += w * l(l(l(g(0, 0, 0), g(1, 0, 0), u), l(g(0, 1, 0), g(1, 1, 0), u), vv), l(l(g(0, 0, 1), g(1, 0, 1), u), l(g(0, 1, 1), g(1, 1, 1), u), vv), ww);
    }
    data[(z * n + y) * n + x] = clamp(v * 255, 0, 255);
  }
  const t = new THREE.Data3DTexture(data, n, n, n); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- GLSL
export const HEAD = /* glsl */`
#define PI 3.14159265
uniform float uT, uFrame, uSeed, uRainK, uSway; uniform int uPass; uniform vec3 uEye; uniform vec4 uJit;
float h11( float n ) { n = fract( n * 0.1031 ); n *= n + 33.33; n *= n + n; return fract( n ); }
float h12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
vec2 h22( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.xx + p3.yz ) * p3.zy ); }
float h13( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float vn2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h12( i ), h12( i + vec2( 1, 0 ) ), f.x ), mix( h12( i + vec2( 0, 1 ) ), h12( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float vn3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h13( i ), h13( i + vec3( 1, 0, 0 ) ), f.x ), mix( h13( i + vec3( 0, 1, 0 ) ), h13( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( h13( i + vec3( 0, 0, 1 ) ), h13( i + vec3( 1, 0, 1 ) ), f.x ), mix( h13( i + vec3( 0, 1, 1 ) ), h13( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
float fbm2( vec2 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 4; i++ ) { s += a * vn2( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// where along its way a ray takes its samples in this sub-frame. Every pixel starts somewhere of its own and then goes round in even steps, so what is left
// of the error is fine grain, not a weave
#define JIT fract( h12( gl_FragCoord.xy + uSeed ) + uFrame * 0.61803399 )
`;

// the light of this sub-frame, and what stands in its way
export const LIGHT = /* glsl */`
precision highp sampler2DShadow;
uniform vec3 uL0, uE0, uL1, uE1, uAmbUp, uAmbDn; uniform float uA0, uA1; uniform int uTwo;
uniform sampler2DShadow uSh0, uSh1; uniform mat4 uSM0, uSM1;
uniform sampler2D uRoof; uniform vec4 uRoofBox; uniform sampler2D uGroundH; uniform vec4 uGroundBox;
float groundAt( vec2 xz ) { return texture2D( uGroundH, ( xz - uGroundBox.xy ) * uGroundBox.zw ).r; }
// the roof of the forest, as two sheets with holes in them; a ray to the sky crosses both
float roofT( vec3 p, vec3 d, float lod ) {
  float k = 1.0 / max( d.y, 0.12 );
  float a = textureLod( uRoof, ( p.xz + d.xz * k * max( 14.0 - p.y, 0.0 ) - uRoofBox.xy ) * uRoofBox.zw, lod ).r;
  float b = textureLod( uRoof, ( p.xz + d.xz * k * max( 27.0 - p.y, 0.0 ) - uRoofBox.xy ) * uRoofBox.zw, lod ).g;
  return mix( a, 1.0, smoothstep( 12.0, 16.0, p.y ) ) * mix( b, 1.0, smoothstep( 24.0, 30.0, p.y ) );
}
// How the roof looks in a mirror, against its own average over as wide a piece of sky as one sub-frame's light stands for. The light comes in
// broad patches; wet things show the roof as it is, every gap between the leaves a bright speck. This puts the gaps back into the patch
float gapsIn( vec3 p, vec3 d ) {
  if ( d.y < 0.06 ) return 1.0; vec2 h = p.xz + d.xz / max( d.y, 0.12 ) * max( 14.0 - p.y, 0.0 );
  h += ( vec2( vn2( h * 1.3 + 3.0 ), vn2( h.yx * 1.3 + 17.0 ) ) - 0.5 ) * 0.5; const mat2 R = mat2( 0.8, 0.6, - 0.6, 0.8 ); vec2 h2 = R * h, h3 = R * h2;      // leaves have no sides: the grain of each scale is turned and bent against the next
  float f = vn2( h * 0.8 ) * 0.54 + vn2( h2 * 1.9 + 5.0 ) * 0.32 + vn2( h3 * 4.2 + 9.0 ) * 0.14; return 0.32 + 0.68 * clamp( roofT( p, d, 0.5 ) / max( roofT( p, d, 4.6 ), 0.02 ), 0.0, 3.0 ) * 3.1 * smoothstep( 0.44, 0.72, f );
}
// High in the roof the leaves stand in each other's way. The shadow map does not reach up there, so the light is dimmed by the clumps it has to
// cross: the top of a clump is bright, what hangs under it dark
float clumps( vec3 p ) { return smoothstep( 0.38, 0.66, vn3( p * 0.85 ) * 0.6 + vn3( p * 2.4 + 7.0 ) * 0.4 ); }
float inCrown( vec3 p, vec3 d ) { float h = smoothstep( 8.0, 12.0, p.y ); return h > 0.0 ? mix( 1.0, 0.1 + 2.3 * exp( - 1.5 * ( clumps( p + d * 0.45 ) + clumps( p + d * 1.3 ) ) ), h ) : 1.0; }
float shadow0( vec3 p ) { vec4 c = uSM0 * vec4( p, 1.0 ); vec3 q = c.xyz; if ( any( lessThan( q, vec3( 0.0 ) ) ) || any( greaterThan( q, vec3( 1.0 ) ) ) ) return 1.0; return texture( uSh0, q ); }
float shadow1( vec3 p ) { vec4 c = uSM1 * vec4( p, 1.0 ); vec3 q = c.xyz; if ( any( lessThan( q, vec3( 0.0 ) ) ) || any( greaterThan( q, vec3( 1.0 ) ) ) ) return 1.0; return texture( uSh1, q ); }
// the column of lit mist under the hole in the roof is a lamp of its own, broad and low: what it gives a surface that faces it
uniform vec4 uGlowP; uniform vec3 uGlowE;
vec3 glowOn( vec3 p, vec3 n ) { vec3 d = uGlowP.xyz - p; float l2 = dot( d, d ), r2 = uGlowP.w * uGlowP.w, c = 0.5 + 0.5 * dot( n, d ) * inversesqrt( l2 ); return uGlowE * ( c * c * r2 / ( r2 + l2 ) ); }
// and how bright the mist is, looking along r
vec3 mistAt( vec3 p, vec3 r ) { float c = 0.5 + 0.5 * dot( r, normalize( uGlowP.xyz - p ) ); return uGlowE * ( 0.18 + 0.82 * c * c * c * c ); }
// how open the place is overhead, for light that has no one direction
float openAt( vec3 p ) { return roofT( p, vec3( 0.0, 1.0, 0.0 ), 5.0 ); }
`;

// how a blade answers the water that hits it.
// A blade on its stalk is a damped spring with two motions: it bends and it twists, the twist 1.5–2 times quicker
// (Bhosale et al. 2020). What one drop does follows from angular momentum: theta = 3 m v b / ( M L^2 w ).
// A hand-sized leaf jumps; an elephant ear as long as an arm moves by the width of a finger.
export const LEAFDYN = /* glsl */`
// Blades near the lens are not left to a formula: they touch each other, so their movement has been worked out beforehand (touch.js).
// gRow: the line of the tables that belongs to this blade, or -1
uniform sampler2D uHeroId, uHeroE, uHeroM; uniform vec4 uHeroT; int gRow = -1;
int heroRow( float id, float L ) { if ( uHeroT.z < 0.5 ) return -1; int b = int( id * 4096.0 ) & 4095; for ( int k = 0; k < 6; k++ ) { vec3 e = texelFetch( uHeroId, ivec2( b, k ), 0 ).xyz; if ( e.z < 0.5 ) return -1; if ( abs( e.x - id ) < 8e-6 && abs( e.y - L ) < 0.003 * L ) return int( e.z + 0.5 ) - 1; } return -1; }
vec4 heroE( int c ) { return texelFetch( uHeroE, ivec2( c, gRow ), 0 ); }
// where on the blade the k-th kind of hit lands: how far out, how far to the side
vec2 hitAt( int k ) { if ( gRow >= 0 ) return heroE( k ).xy; return k == 0 ? vec2( 0.88, 0.12 ) : k == 1 ? vec2( 0.68, -0.5 ) : k == 2 ? vec2( 0.55, 0.45 ) : vec2( 0.78, 0.3 ); }
float leafHz( float L ) { return clamp( 0.8 / L, 0.95, 9.0 ); }
// Seconds between the hits a blade feels. In a tropical downpour (60 to 100 mm an hour) the roof gathers the rain into some hundred big drops
// a second on every square metre; a blade as long as an arm is struck several times a second, a small leaf once in a while and then mostly by little ones.
float dripGap( float L ) { if ( gRow >= 0 ) return heroE( 10 ).z; return clamp( 1.0 / ( uRainK * 110.0 * 0.25 * L * L + 1e-4 ), 0.2, 1.5 ); }
// the n-th drip of a blade: x its moment, y which spot, z how heavy (kg m/s)
vec3 drip( float id, float gap, float n, float L ) {
  if ( gRow >= 0 ) { vec4 m = heroE( 10 ); float i = n - m.x; return i < -0.5 || i > m.w - 0.5 ? vec3( 1e6, 0.0, 0.0 ) : heroE( 11 + int( i + 0.5 ) ).xyz; }
  float a = h12( vec2( n, id * 917.0 ) ), b = h12( vec2( n + 31.7, id * 613.0 ) ), c = h12( vec2( n + 77.1, id * 431.0 ) );
  float big = smoothstep( 0.08, 0.28, L ); return vec3( ( n + 0.1 + 0.8 * a ) * gap, floor( b * 4.0 ), 3.1e-4 * mix( mix( 0.08, 0.4, big ), 1.9, pow( c, mix( 4.0, 1.8, big ) ) ) );
}
// A broad blade gathers water as well. It sinks under the load until the water finds the point and goes; then it springs back.
// x: seconds since it last let go, y: length of its round, z: which round
vec3 pour( float id, float t ) { float T = mix( 2.2, 5.5, fract( id * 53.7 ) ), k = t / T + id * 19.0, n = floor( k ); return vec3( ( k - n ) * T, T, n ); }
float pourLoad( float id, float L, float n ) { if ( gRow >= 0 ) return heroE( 301 + int( clamp( n - heroE( 10 ).y, 0.0, 19.0 ) + 0.5 ) ).x; return uRainK * 0.2 * min( L, 0.2025 / L ) * mix( 0.45, 1.3, h12( vec2( n, id * 331.0 ) ) ) * smoothstep( 0.13, 0.26, L ); }      // radians it hangs lower when full; the longest blades are ribbed and torn and hold little
vec4 gHa, gHb;      // the last two hits: which spot, how long ago, how heavy
// x: bend (radians, down), y: twist, zw: the last hit — its age, and which spot
vec4 leafAnswer( float id, float L, float t ) {
  gRow = heroRow( id, L );
  float w = 6.2832 * leafHz( L ), z = mix( 0.11, 0.2, smoothstep( 0.15, 0.6, L ) ), gap = dripGap( L );
  float J = 9.55 / ( L * L );
  float ph = id * 71.3, n0 = floor( t / gap + ph );
  vec4 r = vec4( 0.0, 0.0, 1e3, 0.0 ); gHa = gHb = vec4( 0.0, 9.0, 0.0, 0.0 );
  for ( int i = 0; i < 6; i++ ) {
    vec3 e = drip( id, gap, n0 - float( i ), L ); float age = t + ph * gap - e.x;
    if ( age < 0.0 ) continue;
    vec2 at = hitAt( int( e.y ) );
    float fadeOut = 1.0 - smoothstep( 4.2, 5.0, age / gap );
    float amp = min( J * e.z * at.x, 0.5 );
    r.x += amp * exp( - z * w * age ) * sin( w * age ) * fadeOut;
    r.y += amp * at.y * 1.7 * exp( - z * w * 1.5 * age ) * sin( 1.75 * w * age ) * fadeOut;
    if ( age < r.z ) { r.z = age; r.w = e.y; }
    if ( gHa.y > 8.0 ) gHa = vec4( e.y, age, e.z / 3.1e-4, 0.0 ); else if ( gHb.y > 8.0 ) gHb = vec4( e.y, age, e.z / 3.1e-4, 0.0 );
  }
  if ( gRow >= 0 ) { float f = clamp( ( t - uHeroT.x ) * uHeroT.y, 0.0, uHeroT.w ); int i = int( f ); r.xy = mix( texelFetch( uHeroM, ivec2( i, gRow ), 0 ).xy, texelFetch( uHeroM, ivec2( i + 1, gRow ), 0 ).xy, f - float( i ) ); return r; }
  if ( L > 0.13 ) { vec3 p = pour( id, t ); r.x += pourLoad( id, L, p.z ) * p.x / p.y + pourLoad( id, L, p.z - 1.0 ) * exp( - z * w * p.x ) * cos( w * p.x ); }
  // the fine rain between the drips: a small leaf shivers with it, a big one hardly knows
  float s = uRainK * min( 0.0008 / ( L * L ), 0.022 );
  r.x += s * ( sin( w * 1.07 * t + id * 40.0 ) * sin( t * 1.9 + id * 91.0 ) + 0.6 * sin( w * 0.93 * t + id * 17.0 ) * sin( t * 3.1 + id * 23.0 ) );
  r.y += s * 1.3 * sin( w * 1.8 * t + id * 61.0 ) * sin( t * 2.3 + id * 13.0 );
  return r;
}
vec3 rotAbout( vec3 v, vec3 k, float a ) { float c = cos( a ), s = sin( a ); return v * c + cross( k, v ) * s + k * dot( k, v ) * ( 1.0 - c ); }
// move a point of a blade. piv, ax: foot of the blade and the way it points (world); s: how far out (0..1); side: -1..1 across
void moveLeaf( inout vec3 P, inout vec3 N, vec3 piv, vec3 ax, float L, float s, float side, float hw, float id, float t ) {
  vec4 a = leafAnswer( id, L, t );
  vec3 flat_ = vec3( ax.z, 0.0, - ax.x ); float fl = length( flat_ );
  vec3 k = fl > 0.05 ? flat_ / fl : vec3( 1.0, 0.0, 0.0 );       // the level line across the blade; turning about it lowers the tip
  float bend = a.x * s, twist = a.y * s;
  vec3 q = P - piv;
  q = rotAbout( q, k, bend ); N = rotAbout( N, k, bend );
  vec3 ax2 = rotAbout( ax, k, bend );
  q = rotAbout( q, ax2, twist ); N = rotAbout( N, ax2, twist );
  P = piv + q;
  // round the spot itself a broad blade dimples for a tenth of a second
  vec2 at = hitAt( int( a.w ) ); vec2 d = vec2( ( s - at.x ) * L, ( side - at.y ) * hw );
  float dim = exp( - dot( d, d ) / 0.0016 ) * exp( - a.z * 22.0 ) * sin( a.z * 95.0 ) * smoothstep( 0.12, 0.3, L );
  P -= N * sign( N.y + 1e-4 ) * dim * 0.0035;
}
`;
