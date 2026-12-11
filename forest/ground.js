// ground.js — the floor: worn mud, leaf litter, and the water lying on it.
import * as THREE from 'three';
import { G, HEAD, LIGHT, texSet, noise2, fbm2, smoothstep, clamp, lerp } from './gl.js';
import { BRDF, MIRROR, materials } from './shade.js';
import { pathAt, pathNear, groundH, puddleAt, PUDDLES, spot } from './world.js';

// Drops on standing water. The same numbers say where a ring spreads and where the splash stands up (rain.js),
// so every ring has its splash and every splash its ring.
// One cell of twelve centimetres is struck every 0.62 s: some 110 big drops a second on a square metre, as on the leaves.
export const CELL = 0.12;
export const RINGS = /* glsl */`
#define CA ${CELL.toFixed(3)}
#define TA 0.62
#define CB 0.075
#define TB 0.42
// the n-th heavy drop in a cell: xy where (metres), z when (seconds), w how big (0..1)
vec4 heavy( vec2 c, float n ) { vec2 a = h22( c + n * vec2( 0.371, 0.573 ) + 3.1 ), b = h22( c * 1.31 + n * vec2( 0.711, 0.297 ) + 8.3 ); return vec4( ( c + 0.08 + 0.84 * a ) * CA, ( n + b.x ) * TA - h12( c * 0.77 + 5.0 ) * TA, b.y ); }
vec4 light_( vec2 c, float n ) { vec2 a = h22( c + n * vec2( 0.513, 0.271 ) + 21.7 ), b = h22( c * 1.17 + n * vec2( 0.333, 0.617 ) + 1.9 ); return vec4( ( c + 0.08 + 0.84 * a ) * CB, ( n + b.x ) * TB - h12( c * 0.71 + 9.0 ) * TB, b.y ); }
vec2 ringsAt( vec2 p, float t, float k ) {
  vec2 s = vec2( 0.0 ); vec2 c = floor( p / CA );
  for ( int j = -3; j <= 3; j++ ) for ( int i = -3; i <= 3; i++ ) { vec2 q = c + vec2( float( i ), float( j ) ); float n0 = floor( t / TA );
    for ( int m = 0; m < 3; m++ ) { vec4 e = heavy( q, n0 + 1.0 - float( m ) ); float a = t - e.z; if ( a < 0.0 || a > 0.8 || h12( q + e.w ) > k ) continue;
      vec2 d = p - e.xy; float r = length( d ), R = 0.25 * a, w = 0.011 + 0.035 * a, x = ( r - R ) / w; if ( abs( x ) > 3.0 ) continue; float pw = 0.1 + 0.62 * e.w * e.w, y = ( r - 0.005 - 0.16 * a ) / 0.0045;
      s += d / max( r, 1e-3 ) * ( sin( ( r - R * 1.15 ) * ( 420.0 - 190.0 * a ) ) * exp( - x * x ) * exp( - a * 4.2 ) * pw * smoothstep( 0.0, 0.03, a ) - 1.6 * pw * y * exp( - y * y ) * exp( - a * 26.0 ) ); } }
  c = floor( p / CB );
  for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec2 q = c + vec2( float( i ), float( j ) ); float n0 = floor( t / TB );
    for ( int m = 0; m < 2; m++ ) { vec4 e = light_( q, n0 + 1.0 - float( m ) ); float a = t - e.z; if ( a < 0.0 || a > 0.3 || h12( q + e.w ) > k ) continue;
      vec2 d = p - e.xy; float r = length( d ), R = 0.22 * a, w = 0.006 + 0.02 * a, x = ( r - R ) / w; if ( abs( x ) > 3.0 ) continue;
      s += d / max( r, 1e-3 ) * sin( ( r - R ) * 720.0 ) * exp( - x * x ) * exp( - a * 10.0 ) * 0.26; } }
  return s;
}
// now and then a drop shuts some air in: a bubble that sits on the water for a moment, drifts, and is gone. xy: where on its dome, z how far from its middle, w 1 if there is one
vec4 bubbleAt( vec2 p, float t, float k ) {
  vec4 o = vec4( 0.0 ); vec2 c = floor( p / CA ); float n0 = floor( t / TA );
  for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) for ( int m = 0; m < 3; m++ ) { vec2 q = c + vec2( float( i ), float( j ) ); vec4 e = heavy( q, n0 + 1.0 - float( m ) ); float a = t - e.z, h = fract( e.w * 61.7 ); if ( h > 0.22 || a < 0.06 || a > 0.2 + fract( e.w * 17.3 ) || h12( q + e.w ) > k ) continue;
    float rb = mix( 0.0022, 0.0065, fract( e.w * 29.1 ) ) * smoothstep( 0.05, 0.12, a ); vec2 d = p - e.xy - ( vec2( fract( e.w * 7.7 ), fract( e.w * 3.1 ) ) - 0.5 ) * 0.06 * a; float l = length( d ) / rb; if ( l < 1.0 ) o = vec4( d / rb, l, 1.0 ); }
  return o;
}
`;

const VS = /* glsl */`
attribute vec3 aGr; varying vec3 vP, vN, vGr; void main(){ vec4 p = modelMatrix * vec4( position, 1.0 ); vP = p.xyz; vN = normal; vGr = aGr; gl_Position = projectionMatrix * viewMatrix * p; }`;
const FS_GROUND = /* glsl */`
${HEAD}
${LIGHT}
${BRDF}
${MIRROR}
uniform sampler2D tLc, tLn, tLr, tMc, tMn, tMr, tMossC; varying vec3 vP, vN, vGr;
void main(){
  if ( uPass == 1 ) { gl_FragColor = vec4( 0.0 ); return; }
  vec3 V = normalize( uEye - vP ), N = normalize( vN ); vec2 uA = vP.xz / 1.35, uB = vP.xz / 1.9;
  float lod = -0.8; vec3 lc = texture2D( tLc, uA, lod ).rgb, mc = texture2D( tMc, uB, lod ).rgb, ln = texture2D( tLn, uA, lod ).xyz * 2.0 - 1.0, mn = texture2D( tMn, uB, lod ).xyz * 2.0 - 1.0;
  float lr = texture2D( tLr, uA, lod ).g, mr = texture2D( tMr, uB, lod ).g, br = vn2( vP.xz * 5.0 ) * 0.6 + vn2( vP.xz * 17.0 ) * 0.4;
  float mud = smoothstep( 0.3, 0.6, vGr.x + ( br - 0.5 ) * 0.7 - ( dot( lc, vec3( 0.33 ) ) - 0.12 ) * 1.2 );
  mc = mix( vec3( dot( mc, vec3( 0.33 ) ) ), mc, 0.45 ) * 1.7; lc = mix( vec3( dot( lc, vec3( 0.33 ) ) ), lc, 0.75 ) * 1.1;
  vec3 alb = mix( lc, mc, mud ), nm = normalize( mix( ln * vec3( 1.25, 1.25, 1.0 ), mn * vec3( 1.3, 1.3, 1.0 ), mud ) ); float rough = mix( lr, mr, mud );
  // moss and slime where nobody treads
  float ms = smoothstep( 0.55, 0.72, vn2( vP.xz * 1.1 + 4.0 ) * 0.6 + vn2( vP.xz * 3.7 ) * 0.4 + 0.1 * smoothstep( 0.4, 0.0, vGr.x ) ) * ( 1.0 - mud ) * 0.75; alb = mix( alb, texture2D( tMossC, vP.xz / 0.5, lod ).rgb * vec3( 0.5, 0.52, 0.34 ), ms );
  vec3 Ns = normalize( vec3( N.x + nm.x * 0.9, N.y * nm.z, N.z - nm.y * 0.9 ) );
  // the sheen lies on whole leaves, not on every crumb of the relief
  vec3 lb = texture2D( tLn, uA, 1.6 ).xyz * 2.0 - 1.0, mb = texture2D( tMn, uB, 1.6 ).xyz * 2.0 - 1.0, nb = normalize( mix( lb, mb, mud ) ), Nb = normalize( vec3( N.x + nb.x * 0.9, N.y * nb.z, N.z - nb.y * 0.9 ) );
  // everything is soaked; near the pools it shines, and water creeps in the low lines of the trail
  float damp = smoothstep( 0.045, 0.0, vGr.y + 0.03 * ( br - 0.5 ) ), flow = smoothstep( 0.58, 0.76, vGr.z + 0.3 * ( vn2( vP.xz * 2.3 ) - 0.5 ) + 0.12 * ( vn2( vP.xz * 33.0 ) - 0.5 ) ) * mud;
  float wetK = clamp( 0.45 + 0.55 * max( damp, flow * 0.8 ) + 0.1 * mud, 0.0, 1.0 ); alb *= mix( 0.46, 0.3, max( damp, flow ) ); damp = 0.6 * smoothstep( 0.010, 0.001, vGr.y + 0.010 * ( br - 0.5 ) );      // soaked as far up as the mud draws the water; a film only where the pool itself laps
  vec2 rp = vec2( vn2( vP.xz * 42.0 + uT * vec2( 1.7, 5.0 ) ) - 0.5, vn2( vP.zx * 42.0 - uT * vec2( 4.0, 1.3 ) ) - 0.5 );
  vec3 Nw = normalize( mix( mix( Nb, Ns, 0.35 ), N, 0.2 + 0.4 * max( damp, flow ) ) + vec3( rp.x, 0.0, rp.y ) * 0.26 * max( damp, flow ) );
  float aw = mix( 0.3, 0.12, max( damp, flow ) ), tb = turning( Nb ), tw = turning( Nw ); rough = clamp( rough, 0.3, 1.0 );
  vec3 col = vec3( 0.0 );
  for ( int i = 0; i < 2; i++ ) {
    if ( i == 1 && uTwo == 0 ) break; vec3 L = i == 0 ? uL0 : uL1, E = i == 0 ? uE0 : uE1; float la = i == 0 ? uA0 : uA1;
    vec3 q = vP + N * 0.015 + L * 0.02; float vis = roofT( vP, L, 2.5 ); if ( vis > 0.002 ) vis *= i == 0 ? shadow0( q ) : shadow1( q ); if ( vis <= 0.002 ) continue;
    vec3 o = alb / PI * max( dot( Ns, L ), 0.0 ) + vec3( gloss( Nb, V, L, max( rough * rough, 0.2 ), la, 0.035, tb ) * ( 1.0 - 0.7 * wetK ) + gloss( Nw, V, L, i == 0 ? aw : aw * 0.55, la, 0.022, tw ) * wetK ) * mix( 0.45, 1.0, max( mud, damp ) ); col += o * E * vis;
  }
  col += alb * ( mix( uAmbDn, uAmbUp, 0.5 + 0.5 * N.y ) * ( 0.25 + 0.75 * openAt( vP ) ) * 0.8 + glowOn( vP, Ns ) );
  { float nv = clamp( dot( Nw, V ), 0.0, 1.0 ), f = ( 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ) ) * wetK * mix( 0.35, 1.0, max( damp, flow ) ); if ( f > 0.02 ) { vec3 R = reflect( - V, normalize( Nw + ( vec3( h13( vP * 91.0 + uFrame ), h13( vP.zxy * 87.0 + uFrame ), h13( vP.yzx * 83.0 + uFrame ) ) - 0.5 ) * aw ) ); R.y = abs( R.y ) + 0.01; col += mirror( vP + N * 0.02, normalize( R ), JIT ) * f; } }
  gl_FragColor = vec4( col, 1.0 );
}`;
const FS_WATER = /* glsl */`
${HEAD}
${LIGHT}
${BRDF}
${MIRROR}
${RINGS}
varying vec3 vP, vN, vGr;
void main(){
  // the edge of the water wets its way up the mud: no hard line
  if ( vGr.y < ( h13( vP * 731.0 + uFrame * 0.37 ) - 0.35 ) * 0.016 ) discard;
  if ( uPass == 1 ) { gl_FragColor = vec4( 0.0 ); return; }
  vec3 V = normalize( uEye - vP ); float op = roofT( vP, vec3( 0.0, 1.0, 0.0 ), 3.0 );
  float hard = mix( 0.62, 1.0, op ) * uRainK; vec2 s = ringsAt( vP.xz, uT, hard ) + ( vec2( vn2( vP.xz * 9.0 + uT * 0.6 ), vn2( vP.zx * 9.0 - uT * 0.5 ) ) - 0.5 ) * 0.03 + ( vec2( vn2( vP.xz * 74.0 + uT * vec2( 9.0, -7.0 ) ), vn2( vP.zx * 74.0 + uT * vec2( -8.0, 6.0 ) ) ) - 0.5 ) * 0.06 * hard;
  vec4 bb = bubbleAt( vP.xz, uT, hard ); vec3 N = bb.w > 0.5 ? normalize( vec3( bb.x, sqrt( max( 1.0 - bb.z * bb.z, 0.0 ) ) + 0.12, bb.y ) ) : normalize( vec3( - s.x, 1.0, - s.y ) ); if ( dot( N, V ) < 0.02 ) N = normalize( N + V * 0.1 );
  float deep = clamp( vGr.y / 0.05, 0.0, 1.0 ), tn = turning( N ), f = 0.02 + 0.98 * pow( clamp( 1.0 - dot( N, V ), 0.0, 1.0 ), 5.0 );
  // brown water: what little light goes in comes back muddy
  vec3 body = mix( vec3( 0.02, 0.016, 0.011 ), vec3( 0.026, 0.021, 0.014 ), deep ), col = body * mix( uAmbDn, uAmbUp, 1.0 ) * ( 0.25 + 0.75 * openAt( vP ) );
  for ( int i = 0; i < 2; i++ ) {
    if ( i == 1 && uTwo == 0 ) break; vec3 L = i == 0 ? uL0 : uL1, E = i == 0 ? uE0 : uE1; float la = i == 0 ? uA0 : uA1; vec3 q = vP + vec3( 0.0, 0.015, 0.0 ) + L * 0.02; float vis = roofT( vP, L, 2.0 ); if ( vis > 0.002 ) vis *= i == 0 ? shadow0( q ) : shadow1( q ); if ( vis <= 0.002 ) continue;
    col += ( body / PI * max( L.y, 0.0 ) + vec3( i == 1 ? gloss( N, V, L, 0.03, la, 0.02, tn ) : 0.0 ) ) * E * vis;
  }
  vec3 R = reflect( - V, N ); R.y = abs( R.y ) + 0.005; col += mirror( vP + vec3( 0.0, 0.01, 0.0 ), normalize( R ), JIT ) * min( f * ( 1.0 + bb.w ), mix( 1.0, 0.11, bb.w ) ); col *= 1.0 - 0.55 * bb.w * smoothstep( 0.78, 0.98, bb.z );
  gl_FragColor = vec4( col, 1.0 );
}`;

async function heights(url, n = 1024) { const im = await createImageBitmap(await (await fetch(url)).blob()), c = new OffscreenCanvas(n, n), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, n, n); const d = g.getImageData(0, 0, n, n).data, f = new Float32Array(n * n); for (let i = 0; i < f.length; i++) f[i] = d[i * 4] / 255;
  return (u, v) => { const x = (((u % 1) + 1) % 1) * n, y = (((-v % 1) + 1) % 1) * n, i = Math.floor(x) % n, j = Math.floor(y) % n, a = x - Math.floor(x), b = y - Math.floor(y), i1 = (i + 1) % n, j1 = (j + 1) % n; return (f[j * n + i] * (1 - a) + f[j * n + i1] * a) * (1 - b) + (f[j1 * n + i] * (1 - a) + f[j1 * n + i1] * a) * b; }; }

export async function buildGround(scene) {
  const L = texSet('floor_leaf_litter'), Md = texSet('floor_mud'), Mo = texSet('moss'), hL = await heights('assets/textures/floor_leaf_litter/height.jpg'), hM = await heights('assets/textures/floor_mud/height.jpg'), val = (v) => ({ value: v });
  const gm = new THREE.ShaderMaterial({ defines: {}, vertexShader: VS, fragmentShader: FS_GROUND, uniforms: { ...G, tLc: val(L.color), tLn: val(L.normal), tLr: val(L.rough), tMc: val(Md.color), tMn: val(Md.normal), tMr: val(Md.rough), tMossC: val(Mo.color) } }), wm = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS_WATER, uniforms: { ...G } }); materials.push(gm, wm);
  const sheet = (nu, nv, pos, fine) => {
    const P = new Float32Array((nu + 1) * (nv + 1) * 3), A = new Float32Array((nu + 1) * (nv + 1) * 3), I = new Uint32Array(nu * nv * 6); let k = 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const [x, z] = pos(i / nu, j / nv), n = pathNear(x, z), mud = smoothstep(0.95, 0.35, n.d + 0.22 * noise2(x * 1.4, z * 1.4, 71)) * 0.9, pu = puddleAt(x, z); let y = groundH(x, z) - (fine ? 0 : 0.09 * smoothstep(5.2, 4.2, Math.abs(n.lat)) * smoothstep(-4.6, -3.6, n.s));
      let low = 0.5; if (fine) { const mm = smoothstep(0.35, 0.6, mud), a = hL(x / 1.35, z / 1.35) - 0.5, b = hM(x / 1.9, z / 1.9) - 0.5; y += lerp(a * 0.034, b * 0.026, mm); low = clamp(0.5 - 1.1 * lerp(a, b, mm), 0, 1); }
      P.set([x, y, z], k * 3); A.set([mud, pu.k > 0.004 ? y - pu.lvl : 0.1, low], k * 3); k++;      // low: how far down in the relief, for that is where the film of water lies
    }
    k = 0; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; I.set([a, b, c, b, d, c], k); k += 6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aGr', new THREE.BufferAttribute(A, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeVertexNormals(); if (g.attributes.normal.array[1 + 3 * Math.floor(nu / 2)] < 0) { for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } g.computeVertexNormals(); } return g;
  };
  const put = (g, m, name, layers = [0, 1]) => layers.map((l) => { const o = new THREE.Mesh(g, m); o.layers.set(l); o.frustumCulled = false; o.name = name; scene.add(o); return o; });
  // close to the trail every three centimetres; beyond that the fog and the leaves do not let one see
  const lat = (u) => { const q = 2 * u - 1; return Math.sign(q) * (1.1 * Math.abs(q) + 3.7 * Math.pow(Math.abs(q), 2.6)); };
  put(sheet(230, 860, (u, v) => { const s = lerp(-4, 22, v), p = pathAt(s), r = lat(u); return [p.x - p.tz * r, p.z + p.tx * r]; }, true), gm, 'trail');
  put(sheet(200, 200, (u, v) => [lerp(-34, 40, u), lerp(16, -58, v)], false), gm, 'floor');
  const pools = []; for (const p of PUDDLES) { const R = Math.max(p.a, p.b) * 2.4, n = 56, g = sheet(n, n, (u, v) => [p.x + (u - 0.5) * 2 * R, p.z + (v - 0.5) * 2 * R], false), P = g.attributes.position.array, A = g.attributes.aGr.array, keep = [], I = g.index.array; for (let i = 0; i < P.length / 3; i++) { A[i * 3 + 1] = p.lvl - groundH(P[i * 3], P[i * 3 + 2]); P[i * 3 + 1] = p.lvl; } for (let i = 0; i < I.length; i += 3) if (Math.max(A[I[i] * 3 + 1], A[I[i + 1] * 3 + 1], A[I[i + 2] * 3 + 1]) > -0.03) keep.push(I[i], I[i + 1], I[i + 2]); g.setIndex(keep); g.computeVertexNormals(); pools.push(...put(g, wm, 'pool', [0])); }
  // the height of the land, for the mist and the rain to ask
  const N = 512, H = new Float32Array(N * N * 4), bx = [-34, -58, 1 / 74, 1 / 74]; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = bx[0] + ((i + 0.5) / N) / bx[2], z = bx[1] + ((j + 0.5) / N) / bx[3], pu = puddleAt(x, z), y = groundH(x, z), w = pu.k > 0.004 && y < pu.lvl; H.set([w ? pu.lvl : y, w ? 1 : 0, 0, 1], (j * N + i) * 4); }
  const t = new THREE.DataTexture(H, N, N, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; G.uGroundH.value = t; G.uGroundBox.value.set(...bx);
  return { gm, wm, pools };
}
