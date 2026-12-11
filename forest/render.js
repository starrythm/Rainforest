// render.js — one frame of film from many looks at the forest.
import * as THREE from 'three';
import { G, HEAD, LIGHT, noise3D } from './gl.js';

const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
class Pass {
  constructor(fs, uniforms, extra = {}) { this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...extra }); this.u = uniforms; const m = new THREE.Mesh(tri, this.mat); m.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(m); }
  draw(r, target) { r.setRenderTarget(target); r.render(this.scene, flat); }
}
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export const SKY = /* glsl */`
uniform vec3 uSkyTop, uSkyHor, uFlashSky; uniform vec4 uFlashAt, uMoon;
// low storm cloud: lumps within lumps, sliding; when lightning goes off inside it the folds show
vec3 skyAt( vec3 d, out float cloud ) {
  vec2 q = d.xz / max( d.y, 0.08 ); vec2 w = vec2( uT * 0.011, uT * 0.006 );
  float a = fbm2( q * 0.9 + w ), b = fbm2( q * 2.1 + w * 2.0 + a * 1.6 ), c = fbm2( q * 5.3 - w * 2.0 + b * 1.2 );
  cloud = a * 0.5 + b * 0.35 + c * 0.15;
  vec3 col = mix( uSkyHor, uSkyTop, smoothstep( 0.0, 0.7, d.y ) ) * mix( 0.5, 1.45, smoothstep( 0.25, 0.75, cloud ) ) * ( 1.0 + uMoon.w * exp( ( dot( d, uMoon.xyz ) - 1.0 ) * 11.0 ) * mix( 0.6, 1.3, smoothstep( 0.3, 0.7, cloud ) ) );
  float g = exp( - ( 1.0 - dot( d, uFlashAt.xyz ) ) * uFlashAt.w );
  col += uFlashSky * ( 0.12 + g ) * mix( 0.35, 1.7, smoothstep( 0.2, 0.75, cloud ) );
  // low down there is no sky: the forest goes on
  return col * smoothstep( 0.12, 0.5, d.y );
}
`;

const AIR = /* glsl */`
precision highp sampler3D;
${HEAD}
${LIGHT}
${SKY}
// not a number, or past all numbers. Asked of the bits: some compilers reason a plain comparison away
bool bad( vec3 c ) { return any( equal( floatBitsToUint( c ) & uvec3( 0x7f800000u ), uvec3( 0x7f800000u ) ) ); }
varying vec2 vUv; uniform sampler2D tCol, tZ; uniform mat4 uIVP; uniform vec4 uFog; uniform sampler3D uNoise3;
float hg( float m, float g ) { return ( 1.0 - g * g ) / ( 12.566 * pow( 1.0 + g * g - 2.0 * g * m, 1.5 ) ); }
void main(){
  float z = texture2D( tZ, vUv ).x; vec3 c = texture2D( tCol, vUv ).rgb; if ( bad( c ) ) c = vec3( 0.0 );
  vec4 q = uIVP * vec4( vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0 ); vec3 p1 = q.xyz / q.w, rd = p1 - uEye; float dist = length( rd ); rd /= dist;
  if ( z >= 1.0 ) { float cl; c = skyAt( rd, cl ); dist = 90.0; }
  float far = min( dist, 90.0 ), T = 1.0, j = JIT; vec3 S = vec3( 0.0 );
  float ph0 = mix( 0.0796, hg( dot( rd, uL0 ), uFog.w ), 0.8 ), ph1 = mix( 0.0796, hg( dot( rd, uL1 ), uFog.w ), 0.8 );
  const int M = 11;
  for ( int i = 0; i < M; i++ ) {
    float a = float( i ) / float( M ), b = float( i + 1 ) / float( M ); a = pow( a, 1.6 ); b = pow( b, 1.6 );
    float dt = far * ( b - a ), t = far * mix( a, b, j ); vec3 p = uEye + rd * t;
    float h = max( p.y - groundAt( p.xz ), 0.0 );
    float n = texture( uNoise3, p * vec3( 0.045, 0.09, 0.045 ) + vec3( uT * 0.012, - uT * 0.004, uT * 0.008 ) ).r, n2 = texture( uNoise3, p * vec3( 0.14, 0.22, 0.14 ) + vec3( - uT * 0.02, uT * 0.006, uT * 0.017 ) ).r;
    float wisp = smoothstep( 0.35, 0.7, n * 0.7 + n2 * 0.3 );
    float sg = uFog.x * ( 0.7 + 0.6 * wisp ) * mix( 0.55, 1.0, smoothstep( 2.0, 8.0, t ) ) * mix( 1.0, 0.42, smoothstep( 5.0, 15.0, h ) ) * ( 1.0 - 0.8 * smoothstep( 24.0, 48.0, h ) ) * ( 1.0 + 1.1 * smoothstep( 9.0, 26.0, t ) ) + uFog.y * exp( - h / uFog.z ) * ( 0.25 + 1.5 * wisp ) * smoothstep( 0.5, 4.0, t );
    vec3 In = mix( uAmbDn, uAmbUp, 0.6 ) * 0.22 * ( 0.15 + 0.85 * openAt( p ) );
    float v0 = roofT( p, uL0, 3.0 ); if ( v0 > 0.004 ) v0 *= shadow0( p ); In += uE0 * v0 * ph0;
    if ( uTwo == 1 ) { float v1 = roofT( p, uL1, 3.0 ); if ( v1 > 0.004 ) v1 *= shadow1( p ); In += uE1 * v1 * ph1 * mix( 0.45, 1.0, smoothstep( 1.5, 9.0, t ) ); }
    In *= mix( 1.0, 0.6, smoothstep( 7.0, 30.0, t ) );
    float Ti = exp( - sg * dt ); S += T * In * ( 1.0 - Ti ) * 0.96; T *= Ti;
  }
  c = c * T + S; if ( bad( c ) ) c = vec3( 0.0 );
  gl_FragColor = vec4( c, 1.0 );
}`;

const FINAL = /* glsl */`
${HEAD}
varying vec2 vUv; uniform sampler2D tSum, tBloom; uniform float uExp, uFade, uGrain, uBloom, uPunch, uSat, uVig, uLow; uniform vec2 uRes; uniform vec3 uTone;
vec3 agxC( vec3 x ) { vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
vec3 agx( vec3 c ) {
  const mat3 A = mat3( vec3( 0.6274, 0.0691, 0.0164 ), vec3( 0.3293, 0.9195, 0.0880 ), vec3( 0.0433, 0.0113, 0.8956 ) ), B = mat3( vec3( 1.6605, - 0.1246, - 0.0182 ), vec3( - 0.5876, 1.1329, - 0.1006 ), vec3( - 0.0728, - 0.0083, 1.1187 ) );
  const mat3 I = mat3( vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ), vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ), vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 ) );
  const mat3 O = mat3( vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ), vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ), vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 ) );
  c = I * ( A * c ); c = clamp( ( log2( max( c, 1e-10 ) ) + 12.47393 ) / 16.5, 0.0, 1.0 ); c = agxC( c );
  // a little more contrast than the bare curve gives
  c = pow( max( c, 0.0 ), vec3( uPunch ) ); float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); c = l + ( c - l ) * uSat;
  c = O * c; c = pow( max( vec3( 0.0 ), c ), vec3( 2.2 ) ); return clamp( B * c, 0.0, 1.0 );
}
void main(){
  vec2 px = 1.0 / uRes; vec3 c = texture2D( tSum, vUv ).rgb;
  vec3 av = ( texture2D( tSum, vUv + vec2( px.x, 0.0 ) ).rgb + texture2D( tSum, vUv - vec2( px.x, 0.0 ) ).rgb + texture2D( tSum, vUv + vec2( 0.0, px.y ) ).rgb + texture2D( tSum, vUv - vec2( 0.0, px.y ) ).rgb ) * 0.25;
  c = max( c + clamp( c - av, - 0.3 * c, 0.3 * c ) * 0.35, 0.0 );
  c = mix( c, texture2D( tBloom, vUv ).rgb, uBloom );
  c *= uExp * uTone;
  // in the dark neither eye nor sensor has much colour left
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); c = mix( vec3( l ) * vec3( 0.93, 1.0, 1.12 ), c, mix( uLow, 1.0, smoothstep( 0.0, 0.3, l ) ) );
  vec2 q = ( vUv - 0.5 ) * vec2( uRes.x / uRes.y, 1.0 ); c *= 1.0 - uVig * smoothstep( 0.3, 1.1, length( q ) );
  c = agx( c ) * uFade; c = pow( c, vec3( 1.0 / 2.2 ) );
  // grain, as fine as the sensor, strongest in the lower middle of the scale
  float L = dot( c, vec3( 0.3, 0.6, 0.1 ) ), f = floor( uT * 60.0 + 0.5 ); vec2 g = gl_FragCoord.xy;
  float n = h12( g + f * 17.13 ) + h12( g * 1.37 + f * 7.7 ) - 1.0, n2 = h12( floor( g / 2.0 ) + f * 3.1 ) - 0.5, nc = h12( g * 0.91 + f * 5.3 ) - 0.5;
  float am = uGrain * ( 0.006 + 0.02 * smoothstep( 0.0, 0.12, L ) * ( 1.0 - 0.75 * smoothstep( 0.2, 0.8, L ) ) );
  c += ( n * 0.6 + n2 * 0.6 ) * am + vec3( nc, 0.0, - nc ) * am * 0.35;
  gl_FragColor = vec4( c, 1.0 );
}`;

export class Film {
  constructor(renderer, w, h, { shadow = 2560 } = {}) {
    this.r = renderer; this.w = w; this.h = h; renderer.autoClear = false;
    const mk = (W, H, o = {}) => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...o });
    const z = () => { const t = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); t.minFilter = t.magFilter = THREE.NearestFilter; return t; };
    this.scene2 = [0, 1].map(() => mk(w, h, { depthBuffer: true, depthTexture: z() })); this.lit = [0, 1].map(() => mk(w, h));
    this.sum = mk(w, h, { type: THREE.FloatType });
    this.shadow = [0, 1].map(() => { const t = new THREE.DepthTexture(shadow, shadow, THREE.UnsignedIntType); t.compareFunction = THREE.LessEqualCompare; t.minFilter = t.magFilter = THREE.LinearFilter; return mk(shadow, shadow, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: true, depthTexture: t }); });
    { const t = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); t.compareFunction = THREE.LessEqualCompare; t.minFilter = t.magFilter = THREE.LinearFilter; this.none = mk(4, 4, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: true, depthTexture: t }); }
    for (const t of [this.none, ...this.shadow]) { renderer.setRenderTarget(t); renderer.clear(); }       // a map that was never drawn cannot be asked about shadow
    G.uSh0.value = G.uSh1.value = this.none.depthTexture; G.uNoise3.value = noise3D(); G.uRes.value.set(w, h);
    this.sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.sunCam.layers.set(1); this.box = { x: 0, y: 0, z: 0, r: 13, up: 13 };
    this.uFlashSky = { value: new THREE.Vector3() }; this.uFlashAt = { value: new THREE.Vector4(0, 1, 0, 4) };
    this.air = new Pass(AIR, { ...G, tCol: { value: null }, tZ: { value: null }, uIVP: { value: new THREE.Matrix4() }, uFlashSky: this.uFlashSky, uFlashAt: this.uFlashAt });
    this.add = new Pass('bool bad( vec3 c ) { return any( equal( floatBitsToUint( c ) & uvec3( 0x7f800000u ), uvec3( 0x7f800000u ) ) ); } varying vec2 vUv; uniform sampler2D t, e; uniform float w; void main(){ vec3 c = texture2D( t, vUv ).rgb; if ( bad( c ) ) c = vec3( 0.0 ); float m = max( c.r, max( c.g, c.b ) ), k = dot( texture2D( e, vUv ).rgb, vec3( 0.4 ) ) * 40.0 + 1e-3; gl_FragColor = vec4( c * ( m > k ? k / m : 1.0 ) * w, 1.0 ); }', { t: { value: null }, e: { value: null }, w: { value: 1 } }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.down = new Pass('varying vec2 vUv; uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = texture2D( t, vUv ).rgb * 4.0; c += texture2D( t, vUv + p * vec2( -1, -1 ) ).rgb + texture2D( t, vUv + p * vec2( 1, -1 ) ).rgb + texture2D( t, vUv + p * vec2( -1, 1 ) ).rgb + texture2D( t, vUv + p * vec2( 1, 1 ) ).rgb; gl_FragColor = vec4( c / 8.0, 1.0 ); }', { t: { value: null }, p: { value: new THREE.Vector2() } });
    this.upP = new Pass('varying vec2 vUv; uniform sampler2D t, a; uniform vec2 p; void main(){ vec3 c = vec3( 0.0 ); c += texture2D( t, vUv + p * vec2( -1, 0 ) ).rgb + texture2D( t, vUv + p * vec2( 1, 0 ) ).rgb + texture2D( t, vUv + p * vec2( 0, -1 ) ).rgb + texture2D( t, vUv + p * vec2( 0, 1 ) ).rgb; c += 2.0 * ( texture2D( t, vUv + p * vec2( -0.5, -0.5 ) ).rgb + texture2D( t, vUv + p * vec2( 0.5, -0.5 ) ).rgb + texture2D( t, vUv + p * vec2( -0.5, 0.5 ) ).rgb + texture2D( t, vUv + p * vec2( 0.5, 0.5 ) ).rgb ); gl_FragColor = vec4( mix( texture2D( a, vUv ).rgb, c / 12.0, 0.62 ), 1.0 ); }', { t: { value: null }, a: { value: null }, p: { value: new THREE.Vector2() } });
    // the place as a drop of water shows it: the picture squeezed down three times by four
    this.env = [4, 16, 64].map((k) => mk(Math.ceil(w / k), Math.ceil(h / k)));
    this.shrink = new Pass('varying vec2 vUv; uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = vec3( 0.0 ); for ( int j = 0; j < 4; j++ ) for ( int i = 0; i < 4; i++ ) c += min( texture2D( t, vUv + p * ( vec2( float( i ), float( j ) ) - 1.5 ) ).rgb, vec3( 200.0 ) ); gl_FragColor = vec4( c / 16.0, 1.0 ); }', { t: { value: null }, p: { value: new THREE.Vector2() } });
    this.bl = [1, 2, 3, 4, 5, 6].map((k) => mk(Math.max(2, w >> k), Math.max(2, h >> k))); this.bu = [1, 2, 3, 4, 5].map((k) => mk(Math.max(2, w >> k), Math.max(2, h >> k)));
    this.look = { exposure: 1, punch: 1.12, sat: 1.05, bloom: 0.045, grain: 1, vig: 0.35, low: 0.36, tone: [1, 1, 1], lens: 0.0055, focus: 3, shutter: 0.8, rain: 1.0 };      // at night the shutter stays open almost until the next frame, and the rain draws itself out; the hand and the leaves are held a little sharper than that
    this.final = new Pass(FINAL, { ...G, tSum: { value: this.sum.texture }, tBloom: { value: null }, uExp: { value: 1 }, uFade: { value: 1 }, uGrain: { value: 1 }, uBloom: { value: 0.07 }, uPunch: { value: 1 }, uSat: { value: 1 }, uVig: { value: 0.35 }, uLow: { value: 0.45 }, uTone: { value: new THREE.Vector3(1, 1, 1) } });
    this.cam = new THREE.PerspectiveCamera(46, w / h, 0.08, 140); this.cam.matrixAutoUpdate = false; this.frame = 0; this.black = 0; this.out = null;
  }
  aim(k, dir) {
    const b = this.box, c = this.sunCam, up = Math.abs(dir.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const D = (b.up + 4) / Math.max(dir.y, 0.2) + b.r; c.position.set(b.x, b.y, b.z).addScaledVector(dir, D); c.up.copy(up); c.lookAt(b.x, b.y, b.z); c.updateMatrixWorld(true);
    // hold the map's grid still over the ground, so shadows do not crawl as the lens moves
    const texel = 2 * b.r / this.shadow[0].width, v = new THREE.Vector3(0, 0, 0).applyMatrix4(c.matrixWorldInverse), ox = -(v.x - Math.round(v.x / texel) * texel), oy = -(v.y - Math.round(v.y / texel) * texel);
    c.left = -b.r - ox; c.right = b.r - ox; c.bottom = -b.r - oy; c.top = b.r - oy; c.near = 0.1; c.far = D + b.r + 6; c.updateProjectionMatrix();
    const m = k ? G.uSM1.value : G.uSM0.value; m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  }
  /**
   * o: { scene, overlay, t0, dt (frame length), n, pose(t) → { p:[x,y,z], yaw, pitch, roll }, light(t) → sets U for the instant and returns flash level 0..,
   *      sky: patches, flash: patches | null, skyCol(t), flashCol(t), each(t): called per sub-frame, sync: async fn }
   */
  async shoot(o) {
    const r = this.r, n = o.n, L = this.look, cam = this.cam, e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3(), VP = new THREE.Matrix4();
    r.setRenderTarget(this.sum); r.setClearColor(0, 1); r.clear();
    for (let k = 0; k < n; k++) {
      const i = this.frame * n + k + 1, f = (k + halton(i, 11)) / n, t = o.t0 + f * L.shutter * o.dt, P = o.pose(t);
      G.uT.value = t; G.uFrame.value = k + (this.frame % 7) * n; G.uSeed.value = (this.frame * 17) % 911;
      const two = o.light(t, k); G.uTwo.value = two ? 1 : 0;
      // the lens: this ray bundle passes through one point of the open iris
      const ju = halton(k + 1, 5), jv = halton(k + 1, 7), rr = Math.sqrt(ju) * L.lens, ra = jv * 6.28318; const lx = Math.cos(ra) * rr, ly = Math.sin(ra) * rr;
      e.set(P.pitch, P.yaw, P.roll || 0); q.setFromEuler(e); right.set(1, 0, 0).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q);
      cam.position.set(...P.p).addScaledVector(right, lx).addScaledVector(up, ly); cam.quaternion.copy(q); cam.updateMatrix(); cam.updateMatrixWorld(true);
      cam.fov = P.fov || cam.fov; cam.updateProjectionMatrix(); const pm = cam.projectionMatrix.elements;
      // inside the pixel: a soft round footprint, a little wider than the pixel itself
      const g = (u) => (u < 0.5 ? Math.sqrt(2 * u) - 1 : 1 - Math.sqrt(2 - 2 * u)) * 0.85, jx = g(halton(k + 1, 2)), jy = g(halton(k + 1, 3)), F = P.focus || L.focus;
      pm[8] += (2 * jx) / this.w - (pm[0] * lx) / F; pm[9] += (2 * jy) / this.h - (pm[5] * ly) / F;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); G.uEye.value.copy(cam.position); G.uCoc.value.set(L.lens, F, this.h / 2 / Math.tan(cam.fov * Math.PI / 360));
      if (o.each) o.each(t, k);
      const a = this.frame * n + k & 1, b = a ^ 1;
      // shadows
      G.uPass.value = 1; G.uSh0.value = G.uSh1.value = this.none.depthTexture; G.uPrev.value = this.lit[b].texture; G.uPrevZ.value = this.scene2[b].depthTexture;
      for (let s = 0; s < (two ? 2 : 1); s++) { this.aim(s, s ? G.uL1.value : G.uL0.value); r.setRenderTarget(this.shadow[s]); r.clear(); r.render(o.scene, this.sunCam); }
      // depth first, then colour only where something is in front
      r.setRenderTarget(this.scene2[a]); r.setClearColor(0, 1); r.clear();
      G.uSh0.value = this.shadow[0].depthTexture; if (two) G.uSh1.value = this.shadow[1].depthTexture;
      for (const m of o.materials) { m.colorWrite = false; m.depthWrite = true; m.depthFunc = THREE.LessEqualDepth; } r.render(o.scene, cam);
      G.uPass.value = 0; for (const m of o.materials) { m.colorWrite = true; m.depthWrite = false; m.depthFunc = THREE.EqualDepth; } r.render(o.scene, cam);
      for (const m of o.materials) { m.depthWrite = true; m.depthFunc = THREE.LessEqualDepth; }
      VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const U = this.air.u; U.tCol.value = this.scene2[a].texture; U.tZ.value = this.scene2[a].depthTexture; U.uIVP.value.copy(VP).invert();
      this.air.draw(r, this.lit[a]);
      G.uPrevVP.value.copy(VP); G.uPrevIVP.value.copy(U.uIVP.value);
      let src = this.lit[a];
      let e0 = src; for (const e of this.env) { this.shrink.u.t.value = e0.texture; this.shrink.u.p.value.set(1 / e0.width, 1 / e0.height); this.shrink.draw(r, e); e0 = e; }
      // one ray in a hundred that happens to meet the lamp in a droplet must not burn a white dot into the frame: no ray counts for more than forty times its surroundings
      this.add.u.w.value = 1 / n; this.add.u.t.value = src.texture; this.add.u.e.value = e0.texture; this.add.draw(r, this.sum);
      if (o.overlay) { const th = Math.tan(cam.fov * Math.PI / 360); o.overlayU.tBg.value = src.texture; o.overlayU.tE.value = e0.texture; o.overlayU.uTan.value.set(th * cam.aspect, th);
        const lo = right.clone().multiplyScalar(lx).addScaledVector(up, ly); o.overlayU.uLens.value.set(lo.x, lo.y, lo.z, 0); o.overlayU.uIris.value.set(L.lens, F); o.overlayU.tZ.value = this.scene2[a].depthTexture; o.overlayU.uW.value = 1 / n; r.setRenderTarget(this.sum); r.render(o.overlay, cam); }
      if (o.sync && k % 6 === 5) await o.sync();
    }
    this.frame++;
  }
  develop({ exposure = 1, fade = 1 } = {}, target = null) {
    const r = this.r, L = this.look, d = this.down.u, u = this.upP.u, f = this.final.u; let src = this.sum;
    for (const t of this.bl) { d.t.value = src.texture; d.p.value.set(1 / src.width, 1 / src.height); this.down.draw(r, t); src = t; }
    let s = this.bl[5]; for (let i = 4; i >= 0; i--) { u.t.value = s.texture; u.a.value = this.bl[i].texture; u.p.value.set(1 / s.width, 1 / s.height); this.upP.draw(r, this.bu[i]); s = this.bu[i]; }
    f.tBloom.value = s.texture; f.uExp.value = L.exposure * exposure; f.uFade.value = fade; f.uGrain.value = L.grain; f.uBloom.value = L.bloom; f.uPunch.value = L.punch; f.uSat.value = L.sat; f.uVig.value = L.vig; f.uLow.value = L.low; f.uTone.value.set(...L.tone);
    this.final.draw(r, target);
  }
}
