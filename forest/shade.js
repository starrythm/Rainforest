// shade.js — the surfaces: leaves with water on them, bark, rock, moss.
// Every material draws depth when uPass is 1 and colour when it is 0, so the same geometry, moved the same way,
// throws the shadow and takes the light.
import * as THREE from 'three';
import { G, HEAD, LIGHT, LEAFDYN, texSet, mulberry32 } from './gl.js';

export const BRDF = /* glsl */`
float ggxD( float nh, float a ) { float a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.0; return a2 / ( PI * d * d ); }
float smV( float nl, float nv, float a ) { float k = a * 0.5; return 0.25 / ( ( nl * ( 1.0 - k ) + k ) * ( nv * ( 1.0 - k ) + k ) ); }
// A pixel takes in a piece of the surface, not a point. Where the surface turns within that piece the highlight is spread by as much; taken at a
// point, a stalk three pixels thick would show it as a hard white line in whichever row it happened to fall
float turning( vec3 n ) { vec3 x = dFdx( n ), y = dFdy( n ); return min( 0.5 * ( dot( x, x ) + dot( y, y ) ), 0.18 ); }
// sheen of one smooth layer, under a light that is itself a patch of sky of angular size la; tn: how much the surface turns within the pixel
float gloss( vec3 N, vec3 V, vec3 L, float a, float la, float f0, float tn ) {
  float nl = dot( N, L ); if ( nl <= 0.0 ) return 0.0;
  float nv = max( dot( N, V ), 0.04 ); vec3 H = normalize( L + V );
  a = min( sqrt( a * a + la * la + tn ), 1.0 );
  float f = f0 + ( 1.0 - f0 ) * pow( clamp( 1.0 - dot( H, V ), 0.0, 1.0 ), 5.0 );
  return ggxD( max( dot( N, H ), 0.0 ), a ) * smV( nl, nv, a ) * f * nl;
}
vec3 bump( vec3 P, vec3 N, vec2 uv, vec3 m ) {
  vec3 dp1 = dFdx( P ), dp2 = dFdy( P ); vec2 du1 = dFdx( uv ), du2 = dFdy( uv );
  vec3 q1 = cross( dp2, N ), q2 = cross( N, dp1 );
  vec3 T = q1 * du1.x + q2 * du2.x, B = q1 * du1.y + q2 * du2.y;
  float d = max( dot( T, T ), dot( B, B ) ); float k = d == 0.0 ? 0.0 : inversesqrt( d );
  return normalize( T * ( m.x * k ) + B * ( m.y * k ) + N * m.z );
}
`;

// what is mirrored sideways or downward: the last sub-frame's picture, looked up where the mirrored ray meets it
export const MIRROR = /* glsl */`
uniform sampler2D uPrev, uPrevZ; uniform mat4 uPrevVP, uPrevIVP; uniform vec3 uSkyTop, uSkyHor; uniform vec4 uMoon;
vec3 skyGlow( vec3 d ) { return mix( uSkyHor, uSkyTop, smoothstep( 0.0, 0.7, d.y ) ) * ( 1.0 + uMoon.w * exp( ( dot( d, uMoon.xyz ) - 1.0 ) * 11.0 ) ); }
// returns radiance along ( P, R ); falls back to the open sky through the roof, or to the mist between the trunks. a: 1 if something solid was met
vec4 mirrorA( vec3 P, vec3 R, float jit ) {
  vec4 fb = vec4( skyGlow( R ) * roofT( P, normalize( vec3( R.x, max( R.y, 0.05 ), R.z ) ), 2.0 ) * smoothstep( 0.02, 0.3, R.y ) + mistAt( P, R ) * ( 1.0 - smoothstep( 0.05, 0.5, R.y ) ) * 0.6 + uAmbDn * 0.12, 0.0 );
  float t = 0.05, pt = 0.0, ps = 0.0; bool front = true;
  for ( int i = 0; i < 24; i++ ) {
    float s = t + ( t - pt ) * ( jit - 0.5 ); vec3 p = P + R * s; vec4 c = uPrevVP * vec4( p, 1.0 ); if ( c.w < 0.05 ) return fb;
    vec3 n = c.xyz / c.w; if ( abs( n.x ) > 1.0 || abs( n.y ) > 1.0 ) return fb;
    vec2 uv = n.xy * 0.5 + 0.5; float zb = textureLod( uPrevZ, uv, 0.0 ).x;
    if ( zb < n.z * 0.5 + 0.5 ) {
      // Since the last step the ray has gone behind something. Find where, and whether it met it there or only passes behind:
      // without this a leaf over a puddle hangs a dark curtain under its mirror image
      if ( front ) {
        float a = ps, b = s, zz = zb;
        for ( int k = 0; k < 4; k++ ) { float m = ( a + b ) * 0.5; vec3 pm = P + R * m; vec4 cm = uPrevVP * vec4( pm, 1.0 ); vec3 nm = cm.xyz / cm.w; float zm = textureLod( uPrevZ, nm.xy * 0.5 + 0.5, 0.0 ).x; if ( zm < nm.z * 0.5 + 0.5 ) { b = m; uv = nm.xy * 0.5 + 0.5; zz = zm; p = pm; } else a = m; }
        vec4 q = uPrevIVP * vec4( uv * 2.0 - 1.0, zz * 2.0 - 1.0, 1.0 );
        if ( length( p - uEye ) - length( q.xyz / q.w - uEye ) < 0.02 + b * 0.05 ) return vec4( min( textureLod( uPrev, uv, 0.0 ).rgb, vec3( 60.0 ) ), 1.0 );
        front = false;
      }
    } else front = true;
    ps = s; pt = t; t *= 1.32; if ( t > 26.0 ) { if ( zb >= 1.0 ) return vec4( min( textureLod( uPrev, uv, 0.0 ).rgb, vec3( 60.0 ) ), 0.0 ); break; }
  }
  return fb;
}
vec3 mirror( vec3 P, vec3 R, float jit ) { return mirrorA( P, R, jit ).rgb; }
`;

// beads of standing water, as a tile: RG slope, B how much of a bead there is here, A a number for each bead
function beadTile(n = 1024) {
  const H = new Float32Array(n * n), id = new Uint8Array(n * n), r = mulberry32(5), drops = [];
  for (let k = 0; k < 2600; k++) {
    // many tiny, few big; big ones are flattened and a little out of round
    const u = r(), R = (2.4 + 34 * Math.pow(u, 3.6)) * (n / 1024); drops.push([r() * n, r() * n, R, r() * 6.28, 0.12 * r(), r()]);
  }
  drops.sort((a, b) => b[2] - a[2]); const kept = [];
  for (const d of drops) {
    let ok = true; for (const q of kept) { let dx = Math.abs(d[0] - q[0]), dy = Math.abs(d[1] - q[1]); dx = Math.min(dx, n - dx); dy = Math.min(dy, n - dy); if (Math.hypot(dx, dy) < (d[2] + q[2]) * 1.12) { ok = false; break; } }
    if (!ok) continue; kept.push(d);
    const [cx, cy, R, ph, e, rn] = d, m = Math.ceil(R * 1.3);
    for (let y = -m; y <= m; y++) for (let x = -m; x <= m; x++) {
      const a = Math.atan2(y, x), rr = Math.hypot(x, y) / (R * (1 + e * Math.sin(2 * a + ph) + 0.5 * e * Math.sin(3 * a + ph * 2)));
      if (rr >= 1) continue;
      const px = ((Math.round(cx) + x) % n + n) % n, py = ((Math.round(cy) + y) % n + n) % n, i = py * n + px;
      const h = Math.sqrt(1 - rr * rr) * R * 0.62 * Math.min(1, 9 / R + 0.45); if (h > H[i]) { H[i] = h; id[i] = 1 + rn * 254; }
    }
  }
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, hx = H[y * n + (x + 1) % n] - H[y * n + (x + n - 1) % n], hy = H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x];
    out[i * 4] = Math.max(0, Math.min(255, 127.5 - hx * 46)); out[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 - hy * 46)); out[i * 4 + 2] = H[i] > 0 ? 255 : 0; out[i * 4 + 3] = id[i];
  }
  const t = new THREE.DataTexture(out, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
let beads = null; export const beadTex = () => (beads ||= beadTile());

const VERT = /* glsl */`
${HEAD}
${LEAFDYN}
#ifdef LEAF
attribute vec4 aPiv, aAxis, aLeaf;
#endif
#ifdef FLUTTER
attribute vec3 aTw;
#endif
attribute float aAo;
varying vec3 vP, vN, vOP, vON; varying vec2 vUv; varying vec4 vLf; varying float vAo; varying vec3 vIns;
#ifdef LEAF
varying vec4 vHa, vHb;
#endif
void main(){
  mat4 M = modelMatrix; vIns = vec3( 0.37, 0.5, 0.0 );
  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix; vIns = vec3( im[0].w, im[1].w, im[2].w ); im[0].w = im[1].w = im[2].w = 0.0; M = modelMatrix * im;
  #endif
  vec3 P = ( M * vec4( position, 1.0 ) ).xyz; mat3 R = mat3( M ); float sc = length( R[0] );
  vec3 N = normalize( R * normal );
  vOP = position * sc; vON = normal; vUv = uv; vAo = aAo; vLf = vec4( 0.0 );
  #ifdef LEAF
    vec3 piv = ( M * vec4( aPiv.xyz, 1.0 ) ).xyz, ax = normalize( R * aAxis.xyz ); float L = aPiv.w * sc, id = fract( aAxis.w + vIns.x * 7.31 );
    #ifdef FLUTTER
      // leaflets along a frond: each gives to its own drops
      { float w2 = 6.2832 * ( 6.0 + 4.0 * aTw.y ); vec2 sl = vec2( floor( uT * 0.45 + aTw.y * 37.0 + vIns.x * 91.0 ), fract( uT * 0.45 + aTw.y * 37.0 + vIns.x * 91.0 ) );
        float hit = step( h12( vec2( sl.x, aTw.y * 711.0 + vIns.x * 13.0 ) ), 0.65 * uRainK ), age = sl.y / 0.45 - 0.2;
        if ( age > 0.0 ) P.y -= hit * aTw.x * aTw.x * aTw.z * sc * 0.07 * exp( - age * 5.0 ) * sin( w2 * age ) * ( 1.0 - smoothstep( 1.5, 2.0, age ) ); }
    #endif
    if ( aLeaf.w > 0.5 ) moveLeaf( P, N, piv, ax, L, aLeaf.x, aLeaf.y, aLeaf.z * sc, id, uT ); else gHa = gHb = vec4( 0.0, 9.0, 0.0, 0.0 );      // stalks stand still
    vLf = vec4( aLeaf.x * L, aLeaf.y * aLeaf.z * sc, id, aLeaf.w ); vHa = vec4( hitAt( int( gHa.x ) ) * vec2( L, aLeaf.z * sc ), gHa.yz ); vHb = vec4( hitAt( int( gHb.x ) ) * vec2( L, aLeaf.z * sc ), gHb.yz );
  #endif
  // the little air there is under the roof
  #ifdef SWAY
    { float h = max( P.y - M[3].y, 0.0 ), ph = dot( M[3].xz, vec2( 0.37, 0.61 ) ) + vIns.x * 6.0;
      P.xz += vec2( 0.8, 0.45 ) * SWAY * uSway * h * ( sin( uT * 0.71 + ph ) * 0.6 + sin( uT * 1.33 + ph * 1.7 ) * 0.4 + 0.3 * sin( uT * 2.9 + ph * 3.1 ) ); }
  #endif
  vP = P; vN = N;
  gl_Position = projectionMatrix * viewMatrix * vec4( P, 1.0 );
}`;

const FRAG_LEAF = /* glsl */`
${HEAD}
${LIGHT}
${BRDF}
${MIRROR}
uniform sampler2D tMap, tNorm, tRough, tAlpha, tBead; uniform vec3 uTint, uTrans, uCoc; uniform float uNS, uRoughK, uWet, uCut, uGreen;
varying vec3 vP, vN, vOP, vON; varying vec2 vUv; varying vec4 vLf; varying float vAo; varying vec3 vIns; varying vec4 vHa, vHb;
// Where a drop has just struck: the water bursts outward in an uneven sheet with a thick rim, slides down the slope of the blade,
// and breaks up into beads again. h: spot (m), age, weight; g: the way down, as it lies on the blade. Returns slope; clear: how far the beads are gone
vec2 strike( vec4 h, vec2 g, inout float clear ) {
  float a = max( h.z, 0.0 ); if ( a > 0.5 ) return vec2( 0.0 );
  float k = pow( clamp( h.w, 0.05, 2.0 ), 0.4 ), gl = length( g ), run = gl * ( 0.05 * a + 0.22 * a * a ), s = h.x * 311.0 + h.y * 173.0; vec2 gd = gl > 1e-3 ? g / gl : vec2( 1.0, 0.0 ), d = vLf.xy - h.xy - gd * run;
  float da = dot( d, gd ); if ( da > 0.0 ) d -= gd * da * ( 1.0 - 1.0 / ( 1.0 + 2.8 * a * gl ) );
  float r = length( d ); vec2 u = d / max( r, 1e-4 ); float f = 1.0 + 0.5 * ( vn2( u * 2.1 + s ) - 0.5 ) + 0.36 * ( vn2( u * 5.3 + s * 1.7 ) - 0.5 );
  float R = ( 0.0025 + 0.062 * k * sqrt( a ) ) * f, Rc = ( 0.003 + 0.0125 * k * ( 1.0 - exp( - a * 45.0 ) ) ) * f, w = 0.002 + 0.010 * sqrt( a ), x = ( r - R ) / w, e = ( r - Rc ) / 0.0013;
  clear = max( clear, smoothstep( Rc, Rc * 0.55, r ) * smoothstep( 0.0, 0.25, vn2( vLf.xy * 330.0 + s ) * 0.6 + vn2( vLf.xy * 140.0 + s ) * 0.4 + 0.75 - a * 3.2 ) );
  vec2 o = u * e * exp( - e * e ) * 1.1 * ( 1.0 - smoothstep( 0.06, 0.24, a ) );
  return abs( x ) > 3.0 ? o : o + u * sin( x * 2.6 ) * exp( - x * x ) * exp( - a * 11.0 ) * min( k, 1.0 );
}
// the two directions of a pair of coordinates laid over the blade, as they lie in the world
void frame2( vec2 q, out vec3 T, out vec3 B ) {
  T = dFdx( vP ) * dFdy( q.y ) - dFdy( vP ) * dFdx( q.y ); B = dFdy( vP ) * dFdx( q.x ) - dFdx( vP ) * dFdy( q.x ); float dt = sign( dFdx( q.x ) * dFdy( q.y ) - dFdy( q.x ) * dFdx( q.y ) ); T *= dt; B *= dt;
  T = length( T ) > 1e-12 ? normalize( T ) : vec3( 1.0, 0.0, 0.0 ); B = length( B ) > 1e-12 ? normalize( B ) : vec3( 0.0, 0.0, 1.0 );
}
void main(){
  vec4 tx = texture2D( tMap, vUv, -1.0 );
  #ifdef ALPHA_SEP
    if ( texture2D( tAlpha, vUv, -1.0 ).r < uCut ) discard;
  #endif
  #ifdef ALPHA_MAP
    if ( tx.a < uCut ) discard;
  #endif
  #ifdef EATEN
    // no leaf in this forest is whole
    { float a = vn2( vLf.xy * 38.0 + vLf.z * 51.0 ), b = vn2( vLf.xy * 7.0 + vLf.z * 23.0 ); if ( a > 0.84 && b > 0.62 ) discard; }
  #endif
  if ( uPass == 1 ) { gl_FragColor = vec4( 0.0 ); return; }
  vec3 V = normalize( uEye - vP ), N = normalize( vN );
  float face = gl_FrontFacing ? 1.0 : -1.0; N *= face;
  // Out of focus a point is spread into a disc by the rays of one frame. They are too few to make a disc of a speck of light: it would stay a
  // handful of specks, sharp on a blurred leaf. So the fine relief is smoothed beforehand by as much as the rays lie apart
  float coc = uCoc.x * abs( 1.0 / uCoc.y - 1.0 / length( uEye - vP ) ) * uCoc.z, sf = log2( max( 1.0, coc * 0.4 ) ), blur = clamp( sf * 0.42, 0.0, 1.0 );
  // How much of the blade one pixel covers, seen square on. Droplets finer than that cannot be told apart any more: they are no longer drawn one
  // by one but only dull the sheen, otherwise each would throw its own hard white dot, even from the far side of the clearing
  float px = length( uEye - vP ) / uCoc.z, res = 1.0 - smoothstep( 0.0013, 0.0042, px * max( 1.0, coc * 0.8 ) );
  // Where a blade is seen edge on, the card has to guess what lies beside the edge, and guesses wildly. There the plain direction of the blade is used
  vec3 gx = dFdx( vP ), gy = dFdy( vP ), gn = cross( gx, gy ); float gl = length( gn ), wild = max( smoothstep( 5.0, 11.0, max( length( gx ), length( gy ) ) / px ), gl > 0.0 ? smoothstep( 0.72, 0.4, abs( dot( gn / gl, N ) ) ) : 1.0 );
  vec3 nm = texture2D( tNorm, vUv, sf - 1.0 ).xyz * 2.0 - 1.0; nm.xy *= uNS * face;
  vec3 Ns = normalize( mix( bump( vP, N, vUv, nm ), N, wild ) );
  if ( dot( Ns, V ) < 0.02 ) Ns = normalize( Ns + V * ( 0.04 - dot( Ns, V ) ) );
  #ifdef SKIN
    vec2 lm = vUv * SKIN + vLf.z * 3.1;
  #else
    vec2 lm = vLf.xy;
  #endif
  vec3 alb = tx.rgb * uTint;
  // no two plants, and no two blades, are the same green
  float v1 = h11( vLf.z * 311.0 + 1.0 ), v2 = h11( vIns.x * 173.0 + 5.0 );
  alb *= mix( 0.72, 1.18, v1 ) * mix( 0.8, 1.15, v2 );
  alb = mix( alb, alb * vec3( 1.5, 1.1, 0.45 ), smoothstep( 0.86, 1.0, v1 ) * 0.8 );                               // one in ten is going yellow
  float blotch = vn2( vLf.xy * 16.0 + vLf.z * 31.0 ) * 0.6 + vn2( lm * 55.0 + 9.0 ) * 0.4; alb *= 0.78 + 0.44 * blotch;
  #ifdef EATEN
    { float a = vn2( vLf.xy * 38.0 + vLf.z * 51.0 ), b = vn2( vLf.xy * 7.0 + vLf.z * 23.0 ); alb = mix( alb, vec3( 0.09, 0.055, 0.025 ), smoothstep( 0.76, 0.83, a ) * smoothstep( 0.55, 0.62, b ) ); }
  #endif
  float g = dot( alb, vec3( 0.25, 0.65, 0.1 ) ); alb = mix( vec3( g ), alb, uGreen );
  float rough = clamp( texture2D( tRough, vUv, sf - 1.0 ).g * uRoughK, 0.18, 1.0 );
  // the water on it: a film that fills the hollows, beads where it breaks, all of it on whichever side faces up
  float up = face * vN.y / length( vN ); float top = smoothstep( -0.1, 0.45, up );
  vec4 bd = texture2D( tBead, lm / 0.15 + vLf.z * 7.0, sf - 0.2 ), bs = texture2D( tBead, lm.yx / 0.08 + vLf.z * 3.0 + 0.37, sf - 0.2 );
  float film = smoothstep( 0.35, 0.75, vn2( lm * 22.0 + vLf.z * 77.0 ) ), swept = 0.0; vec3 hit = vec3( 0.0 );
  #ifndef FLUTTER
    if ( vHa.z < 0.5 ) { vec3 Ta, Ba; frame2( vLf.xy, Ta, Ba ); vec2 g = vec2( - Ta.y, - Ba.y ), q = strike( vHa, g, swept ) + strike( vHb, g, swept ); hit = ( Ta * q.x + Ba * q.y ) * top * uWet * ( 1.0 - wild ); }
  #endif
  swept *= top; film = max( film, swept * 0.75 );
  float bead = max( bd.b * step( 0.35, bd.a ), bs.b * step( 0.6, bs.a ) * 0.8 ) * mix( 0.12, 1.0, top ) * ( 1.0 - film * 0.6 ) * ( 1.0 - 0.9 * swept ) * uWet;
  vec2 sl = ( mix( bs.rg, bd.rg, step( bs.b, bd.b ) ) - 0.5 ) * 2.0 * bead * res * ( 1.0 - wild );
  // slope of the beads in the blade's own directions
  vec3 T, B; frame2( lm, T, B );
  vec3 Nw = normalize( mix( Ns, N, 0.55 * film ) + ( T * sl.x + B * sl.y ) * 1.15 + hit * 0.85 );
  float aw = mix( mix( mix( 0.16, 0.06, film ), mix( 0.24, 0.03, res ), bead ), 0.24, max( blur * 0.85, wild ) ), wetK = uWet * mix( 0.6, 1.0, max( film, bead ) ) * mix( 0.5, 1.0, top );
  alb *= mix( 1.0, 0.82, uWet * film );
  vec3 tr = alb * uTrans;      // what comes through a blade is about as much as what comes back off it, and greener
  float ao = vAo;
  // the film itself is smooth: it does not follow the finest grain of the leaf, so the roof stands in it in one piece, bent by the big folds of the blade
  vec3 nf = texture2D( tNorm, vUv, max( sf, 0.0 ) + 1.9 ).xyz * 2.0 - 1.0; nf.xy *= uNS * face * 0.8; vec3 Nf = normalize( mix( bump( vP, N, vUv, nf ), N, wild ) + hit * 0.85 );
  float gaps = mix( gapsIn( vP, reflect( - V, Nf ) ), 1.0, blur * 0.8 ), lay = ( 1.0 - bead ) * wetK, ts = turning( Ns ), tw = turning( Nw ), tf = turning( Nf );
  vec3 col = vec3( 0.0 );
  for ( int i = 0; i < 2; i++ ) {
    if ( i == 1 && uTwo == 0 ) break;
    vec3 L = i == 0 ? uL0 : uL1, E = i == 0 ? uE0 : uE1; float la = i == 0 ? uA0 : uA1;
    vec3 q = vP + L * 0.022 + N * sign( dot( N, L ) ) * 0.006;
    float vis = roofT( vP, L, 2.5 ) * inCrown( vP, L ); if ( vis > 0.002 ) vis *= i == 0 ? shadow0( q ) : shadow1( q );
    if ( vis <= 0.002 ) continue;
    float nl = dot( Ns, L ), ngl = dot( N, L );
    vec3 o = alb / PI * max( nl, 0.0 ) * step( 0.0, ngl ) + tr / PI * max( - mix( nl, ngl, 0.5 ), 0.0 );
    float fine = i == 0 ? 1.0 : mix( 0.4, 1.0, blur );      // the sky comes in broad patches; lightning is a thread of light, and its image in smooth water is narrow and fierce, not a veil over the blade
    if ( ngl > 0.0 ) o += vec3( gloss( Ns, V, L, rough * rough, la, 0.04, ts ) * ( 1.0 - 0.92 * wetK ) + gloss( Nw, V, L, aw * fine, la, 0.026, tw ) * ( wetK - 0.85 * lay ) + gloss( Nf, V, L, mix( 0.115, 0.24, blur * 0.85 ) * fine, la, 0.026, tf ) * 0.85 * lay * ( i == 0 ? gaps : 1.0 ) );
    // the rim of light a bead gathers on the side away from the lamp
    o += alb * bead * res * 0.5 / PI * pow( max( dot( normalize( Nw - 1.6 * N ), - L ), 0.0 ), 2.0 ) * step( 0.0, ngl );
    col += o * E * vis;
  }
  float op = ( 0.25 + 0.75 * openAt( vP ) ) * inCrown( vP, vec3( 0.0, 1.0, 0.0 ) ); vec3 amb = mix( uAmbDn, uAmbUp, N.y * 0.5 + 0.5 ) * op;
  col += ( ( alb + tr * 0.6 ) * amb + alb * glowOn( vP, Ns ) + tr * glowOn( vP, - Ns ) ) * ao;
  // the wet skin mirrors the mist and whatever stands in it; the sky itself has been counted above, patch by patch
  { float nv = clamp( dot( Nw, V ), 0.0, 1.0 ), f = ( 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ) ) * wetK; vec3 R = reflect( - V, normalize( Nw + ( vec3( h13( vP * 91.0 + uFrame ), h13( vP.zxy * 87.0 + uFrame ), h13( vP.yzx * 83.0 + uFrame ) ) - 0.5 ) * ( 0.06 + 0.8 * aw ) ) );
    if ( f > 0.012 && dot( R, N ) > 0.0 ) { vec4 m = mirrorA( vP + N * 0.012, R, JIT ); col += m.rgb * f * mix( 1.0 - smoothstep( 0.2, 0.55, R.y ), 1.0, m.a ) * mix( ao, 1.0, 0.4 ); }
    else col += mix( uAmbDn, uAmbUp, 0.5 ) * f * 0.5 * ao * op; }
  gl_FragColor = vec4( col, 1.0 );
}`;

const FRAG_SOLID = /* glsl */`
${HEAD}
${LIGHT}
${BRDF}
${MIRROR}
uniform sampler2D tMap, tNorm, tRough, tMoss, tMossN; uniform vec3 uTint; uniform float uNS, uRoughK, uWet, uMoss, uTile, uGreen;
varying vec3 vP, vN, vOP, vON; varying vec2 vUv; varying vec4 vLf; varying float vAo; varying vec3 vIns;
vec4 tri( sampler2D t, vec3 p, vec3 w ) { return texture2D( t, p.zy, -0.7 ) * w.x + texture2D( t, p.xz, -0.7 ) * w.y + texture2D( t, p.xy, -0.7 ) * w.z; }
vec3 triN( sampler2D t, vec3 p, vec3 w, vec3 n, float k ) {
  vec3 tx = texture2D( t, p.zy, -0.7 ).xyz * 2.0 - 1.0, ty = texture2D( t, p.xz, -0.7 ).xyz * 2.0 - 1.0, tz = texture2D( t, p.xy, -0.7 ).xyz * 2.0 - 1.0; tx.xy *= k; ty.xy *= k; tz.xy *= k;
  tx = vec3( tx.xy + n.zy, abs( tx.z ) * n.x ); ty = vec3( ty.xy + n.xz, abs( ty.z ) * n.y ); tz = vec3( tz.xy + n.xy, abs( tz.z ) * n.z );
  return normalize( tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z );
}
// how thick the water is that slides down there just now
float flow( vec3 p ) { return vn3( vec3( p.x * 23.0, p.y * 3.0 + uT * 3.4, p.z * 23.0 ) ) * 0.6 + vn3( vec3( p.x * 61.0, p.y * 9.0 + uT * 7.5, p.z * 61.0 ) ) * 0.4; }
void main(){
  if ( uPass == 1 ) { gl_FragColor = vec4( 0.0 ); return; }
  vec3 V = normalize( uEye - vP ), N = normalize( vN ) * ( gl_FrontFacing ? 1.0 : -1.0 );
  vec3 alb, Ns; float rough;
  vec3 w = pow( abs( N ), vec3( 4.0 ) ); w /= w.x + w.y + w.z;
  #ifdef TRI
    vec3 p = vP / uTile; alb = tri( tMap, p, w ).rgb; Ns = triN( tNorm, p, w, N, uNS ); rough = tri( tRough, p, w ).g;
  #else
    alb = texture2D( tMap, vUv, -0.8 ).rgb; vec3 nm = texture2D( tNorm, vUv, -0.8 ).xyz * 2.0 - 1.0; nm.xy *= uNS * ( gl_FrontFacing ? 1.0 : -1.0 ); Ns = bump( vP, N, vUv, nm ); rough = texture2D( tRough, vUv, -0.8 ).g;
  #endif
  alb *= uTint * mix( 0.8, 1.15, h11( vIns.x * 331.0 ) );
  rough = clamp( rough * uRoughK, 0.2, 1.0 );
  // moss: on what faces up, in what stays damp, broken by what wears it off
  float hag = vP.y - groundAt( vP.xz );
  float mn = vn3( vP * 2.3 ) * 0.5 + vn3( vP * 7.1 + 3.0 ) * 0.3 + vn3( vP * 21.0 ) * 0.2;
  float ms = uMoss > 0.0 ? smoothstep( 0.0, 0.22, uMoss * ( 0.42 + 0.5 * max( Ns.y, -0.2 ) + 0.22 * exp( - hag * 0.9 ) ) + ( mn - 0.5 ) * 1.25 - 0.28 ) : 0.0;
  vec3 mp = vP / 0.42; vec3 mc = vec3( 0.0 );
  if ( ms > 0.0 ) { mc = tri( tMoss, mp, w ).rgb; mc = mix( vec3( dot( mc, vec3( 0.3, 0.6, 0.1 ) ) ), mc, 0.62 ) * vec3( 0.85, 0.72, 0.62 ) * mix( 0.45, 1.25, vn3( vP * 31.0 ) * 0.6 + vn3( vP * 9.0 + 3.0 ) * 0.4 ); mc = mix( mc, mc * vec3( 1.5, 1.15, 0.6 ), vn3( vP * 3.7 + 8.0 ) ); vec3 mnr = triN( tMossN, mp, w, N, 1.1 ); Ns = normalize( mix( Ns, mnr, ms * 0.8 ) ); rough = mix( rough, 0.85, ms ); }
  // rain running down: it keeps to its own channels, and slides in pulses. Both hang on the place in space: straight down a bole the place across
  // stays the same, so a channel stays a channel
  vec3 hd = normalize( vec3( - N.z, 0.0, N.x ) + 1e-4 ); float steep = smoothstep( 0.85, 0.45, abs( N.y ) );
  #ifdef LEAF
    // a stalk is too thin for channels: one even skin of water lies on it
    float run = 0.25 * uWet, tilt = 0.0;
  #else
    vec3 cp = vP + vec3( vn3( vP * vec3( 3.1, 1.4, 3.1 ) ) - 0.5, 0.0, vn3( vP * vec3( 2.7, 1.1, 2.7 ) + 17.0 ) - 0.5 ) * 0.14;
    float chan = smoothstep( 0.46, 0.7, vn3( cp * vec3( 19.0, 0.7, 19.0 ) ) ), pulse = flow( cp ), run = steep * chan * smoothstep( 0.25, 0.65, pulse ) * ( 1.0 - ms ) * uWet;
    // the light slides along the flanks of the moving water: how its skin tilts from side to side
    float tilt = run > 0.0 ? clamp( ( flow( cp - hd * 0.003 ) - flow( cp + hd * 0.003 ) ) * 2.6, -0.5, 0.5 ) : 0.0;
  #endif
  // and it stands in the cracks and hollows of whatever faces up
  float sit = smoothstep( 0.15, 0.65, N.y ) * smoothstep( 0.4, 0.58, vn3( vP * vec3( 11.0, 7.0, 11.0 ) ) * 0.55 + vn3( vP * 37.0 ) * 0.45 ) * ( 1.0 - 0.75 * ms ) * uWet; run = max( run, sit );
  alb *= mix( 1.0, 0.5, uWet * ( 1.0 - 0.6 * ms ) );
  alb = mix( alb, mc * mix( 1.0, 0.7, uWet ), ms );
  float aw = mix( mix( rough * 0.5, 0.28, uWet * 0.7 ), 0.08, run ), wk = uWet * mix( 0.5, 1.0, run ) * ( 1.0 - 0.72 * ms );
  vec3 Nw = normalize( mix( Ns, N, 0.35 + 0.4 * run ) + hd * tilt * run );
  float gaps = mix( 1.0, gapsIn( vP, reflect( - V, normalize( mix( Nw, N, 0.5 ) ) ) ), run );
  float g = dot( alb, vec3( 0.25, 0.65, 0.1 ) ), ts = turning( Ns ), tw = turning( Nw ); alb = mix( vec3( g ), alb, uGreen );
  vec3 col = vec3( 0.0 );
  for ( int i = 0; i < 2; i++ ) {
    if ( i == 1 && uTwo == 0 ) break;
    vec3 L = i == 0 ? uL0 : uL1, E = i == 0 ? uE0 : uE1; float la = i == 0 ? uA0 : uA1; float ngl = dot( N, L );
    if ( ngl < - 0.15 ) continue;
    vec3 q = vP + N * 0.022 + L * 0.02;
    float vis = roofT( vP, L, 2.5 ) * inCrown( vP, L ); if ( vis > 0.002 ) vis *= i == 0 ? shadow0( q ) : shadow1( q );
    if ( vis <= 0.002 ) continue;
    vis *= smoothstep( -0.05, 0.08, ngl );
    float nl = max( dot( Ns, L ), 0.0 );
    vec3 o = alb / PI * mix( nl, max( ( dot( Ns, L ) + 0.4 ) / 1.4, 0.0 ), ms * 0.7 );
    o += mc * ms * 0.5 / PI * pow( clamp( 1.0 - dot( N, V ), 0.0, 1.0 ), 3.0 );                       // light caught in the moss's own fringe
    o += vec3( gloss( Ns, V, L, rough * rough, la, 0.04, ts ) * ( 1.0 - wk * 0.7 ) + gloss( Nw, V, L, i == 0 ? aw : aw * 0.55, la, 0.022, tw ) * wk * ( i == 0 ? gaps : 1.0 ) );
    col += o * E * vis;
  }
  vec3 amb = ( mix( uAmbDn, uAmbUp, clamp( mix( N.y, Ns.y, 0.8 ) * 0.5 + 0.5, 0.0, 1.0 ) ) * ( 0.25 + 0.75 * openAt( vP ) ) * ( 0.45 + 0.75 * smoothstep( 0.55, 1.0, dot( Ns, N ) ) ) + glowOn( vP, Ns ) ) * vAo;
  col += alb * amb;
  #ifdef SSR
    { float nv = clamp( dot( Nw, V ), 0.0, 1.0 ), f = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ); f *= ( 1.0 - 0.75 * aw ) * wk; if ( f > 0.003 ) { vec3 R = reflect( - V, normalize( Nw + ( vec3( h13( vP * 91.0 + uFrame ), h13( vP.zxy * 87.0 + uFrame ), h13( vP.yzx * 83.0 + uFrame ) ) - 0.5 ) * aw ) ); col += mirror( vP + N * 0.02, R, JIT ) * f; } }
  #endif
  gl_FragColor = vec4( col, 1.0 );
}`;

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
const flatN = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); flatN.needsUpdate = true;
const val = (v) => ({ value: v });
export const materials = [];

/** a leaf. map/normal/rough/alpha textures; trans: what comes through it; cut: alpha threshold; skin: size in metres of one uv tile, for blades made of many parts */
export function leafMat(o) {
  const d = { LEAF: '' }; if (o.alpha) d.ALPHA_SEP = ''; if (o.alphaInMap) d.ALPHA_MAP = ''; if (o.sway !== 0) d.SWAY = (o.sway ?? 0.012).toFixed(4); if (o.flutter) d.FLUTTER = ''; if (o.eaten) d.EATEN = ''; if (o.skin) d.SKIN = `vec2( ${o.skin[0].toFixed(3)}, ${o.skin[1].toFixed(3)} )`;
  const m = new THREE.ShaderMaterial({ defines: d, vertexShader: VERT, fragmentShader: FRAG_LEAF, side: THREE.DoubleSide, uniforms: {
    ...G, tMap: val(o.map || white), tNorm: val(o.normal || flatN), tRough: val(o.rough || white), tAlpha: val(o.alpha || white), tBead: val(beadTex()),
    uTint: val(new THREE.Vector3(...(o.tint || [1, 1, 1]))), uTrans: val(new THREE.Vector3(...(o.trans || [0.7, 1.25, 0.4]))), uNS: val(o.ns ?? 1), uRoughK: val(o.roughK ?? 1), uWet: val(o.wet ?? 1), uCut: val(o.cut ?? 0.5), uGreen: val(o.green ?? 0.85) } });
  m.name = o.name || 'leaf'; materials.push(m); return m;
}
/** bark, wood, rock. tile > 0: mapped from three sides at that many metres a tile; otherwise by its own uv */
export function solidMat(o) {
  const moss = texSet('moss'), d = {}; if (o.tile) d.TRI = ''; if (o.sway) d.SWAY = o.sway.toFixed(4); if (o.leafy) d.LEAF = ''; if (o.ssr) d.SSR = '';
  const m = new THREE.ShaderMaterial({ defines: d, vertexShader: VERT, fragmentShader: FRAG_SOLID, side: o.side ?? THREE.FrontSide, uniforms: {
    ...G, tMap: val(o.map || white), tNorm: val(o.normal || flatN), tRough: val(o.rough || white), tMoss: val(moss.color), tMossN: val(moss.normal),
    uTint: val(new THREE.Vector3(...(o.tint || [1, 1, 1]))), uNS: val(o.ns ?? 1), uRoughK: val(o.roughK ?? 1), uWet: val(o.wet ?? 1), uMoss: val(o.moss ?? 0), uTile: val(o.tile || 1), uGreen: val(o.green ?? 0.9) } });
  m.name = o.name || 'solid'; materials.push(m); return m;
}
