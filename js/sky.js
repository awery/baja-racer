// Sky, sun and atmosphere for a lighting preset (see presets.js).
//
// The sky is painted by a shader - gradient, sun or moon, clouds, stars - once, when the course
// loads, into two textures: a 4k backdrop (already tone-mapped and graded like the rest of the
// frame) and a small unclipped copy that lights the truck. After that it costs nothing per frame,
// exactly like a photograph would, but needs no image files. A directional light aligned with
// the sun / moon casts the real-time shadows.
import * as THREE from 'three';
import { lightUniforms } from './lighting.js';

function glareTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.04, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.3)'); g.addColorStop(0.35, 'rgba(255,255,255,0.09)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.02)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  // faint horizontal streak
  const s = ctx.createLinearGradient(0, 0, 256, 0);
  s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(0.5, 'rgba(255,255,255,0.22)'); s.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = s; ctx.fillRect(0, 125, 256, 6);
  return new THREE.CanvasTexture(c);
}

// The whole sky as a function of direction. Written for an equirectangular target: vUv.x is the
// compass angle, vUv.y the elevation (three.js's equirect convention, so it can be used directly
// as scene.background / scene.environment).
const SKY_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uSun;                       // towards the sun / moon
  uniform vec3 uZenith, uHorizon, uGround; // sky colours (linear, scene-referred)
  uniform vec3 uGlow; uniform float uGlowAmt;       // aureole round the sun
  uniform vec3 uDisk; uniform float uDiskSize;      // the disk itself (radius in radians)
  uniform vec3 uCloudLit, uCloudShade;
  uniform float uCover, uCirrus, uCloudScale, uSeed;
  uniform float uStars, uMoon, uFall, uEdge;
  uniform float uHdr;                      // 1: unclipped light for the environment map, 0: finished picture
  #include <common>
  #include <tonemapping_pars_fragment>

  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float hash31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p, int oct) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 7; i++) { if (i >= oct) break; s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 3.7); a *= 0.5; }
    return s;
  }
  // billowy noise: rounded lumps with creases between them, like the edge of a cumulus
  float billow(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * (1.0 - abs(2.0 * vnoise(p) - 1.0)); p = p * 2.1 + vec2(5.3, 9.1); a *= 0.5; }
    return s;
  }
  // cloud noise at a point of the cloud plane (about 0.1 .. 0.9)
  float cloudField(vec2 cp) {
    vec2 warp = vec2(fbm(cp * 0.55 + 7.3, 3), fbm(cp * 0.55 - 2.1, 3)) - 0.5;
    float n = fbm(cp + warp * 1.4, 6) + 0.2 * (billow(cp * 2.4 + warp) - 0.55) + 0.085 * (fbm(cp * 12.0 + warp * 3.0, 4) - 0.5);
    return n * (0.55 + 0.9 * fbm(cp * 0.19 + 3.0, 3));          // banks and clear stretches
  }

  void main() {
    float lon = (vUv.x - 0.5) * 6.28318530718, lat = (vUv.y - 0.5) * 3.14159265359;
    vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
    if (d.y < -0.23) {                                           // all ground haze down here: skip the work
      vec3 g = uHdr > 0.5 ? uGround : CustomToneMapping(uGround);
      gl_FragColor = vec4(g, 1.0); return;
    }
    float h = max(d.y, 0.0);
    float cs = max(dot(d, uSun), 0.0);

    // ---- clear sky: horizon haze up to the zenith colour, warmer and brighter round the sun
    vec3 col = mix(uHorizon, uZenith, pow(h, uFall));
    float low = 1.0 - 0.75 * smoothstep(0.0, 0.6, h);             // the glow hugs the horizon
    col += uGlow * uGlowAmt * (0.55 * pow(cs, 5.0) * low + 0.9 * pow(cs, 48.0) + 2.2 * pow(cs, 700.0));

    // ---- stars and the band of the Milky Way (night only)
    float starMask = uStars * smoothstep(0.02, 0.3, d.y);
    if (starMask > 0.0) {
      vec3 q = d * 150.0, c = floor(q);
      vec3 o = vec3(hash31(c), hash31(c + 11.7), hash31(c + 23.1));
      float r = length(q - c - o), b = hash31(c + 5.3);
      float band = smoothstep(0.72, 1.0, 1.0 - abs(dot(d, normalize(vec3(0.35, 0.55, -0.76)))));
      float star = smoothstep(0.2, 0.0, r) * pow(b, mix(9.0, 5.0, band)) * 26.0;
      vec3 tint = mix(vec3(1.0, 0.86, 0.72), vec3(0.76, 0.86, 1.0), hash31(c + 41.0));
      col += (star * tint + band * vec3(0.016, 0.018, 0.026) * (0.4 + 1.2 * fbm(d.xz * 9.0 + d.y * 5.0, 4))) * starMask;
    }

    // ---- sun / moon disk (left out of the environment map: the directional light is the sun there)
    if (uHdr < 0.5) {
      float ang = acos(min(dot(d, uSun), 1.0));
      float disk = smoothstep(uDiskSize, uDiskSize * 0.82, ang);
      vec3 face = uDisk;
      if (uMoon > 0.5) {
        // a hint of maria, and a darker limb
        vec3 rt = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), up = cross(rt, uSun);
        vec2 m = vec2(dot(d, rt), dot(d, up)) / uDiskSize;
        face *= (0.62 + 0.5 * fbm(m * 2.2 + 4.0, 4)) * (1.0 - 0.35 * dot(m, m));
      }
      col = mix(col, face, disk);
    }

    // ---- clouds: a noise field on a plane overhead, lit from the sun's side
    if (d.y > 0.0 && uCover > 0.0) {
      vec2 cp = d.xz / (d.y + 0.3) * uCloudScale + uSeed;
      float thr = mix(0.62, 0.3, uCover);
      float n = cloudField(cp);
      float dens = smoothstep(thr, thr + uEdge, n);
      // cirrus: thin streaks, higher and finer
      float ci = smoothstep(0.5, 0.78, fbm(vec2(cp.x * 0.4 + cp.y * 0.25, cp.y * 1.5 - cp.x * 0.2) * 0.7 + 31.0, 5)) * uCirrus;
      float a = max(dens, ci * 0.45);
      if (a > 0.001) {
        vec2 toSun = normalize(uSun.xz + 1e-4);
        // relief: where the cloud thins out towards the sun, that flank of the lump is lit; where it
        // thickens, it is in its own shade. Thick middles are darker underneath, thin rims glow.
        float n2 = cloudField(cp + toSun * 0.13);
        float relief = clamp(0.55 + (n - n2) * 5.0, 0.12, 1.0);
        float core = smoothstep(thr + 0.05, thr + 0.3, n);
        float lit = clamp(relief * (1.0 - 0.5 * core) + 0.3 * (1.0 - dens), 0.0, 1.0);
        vec3 cc = mix(uCloudShade, uCloudLit, lit);
        cc = mix(cc, uCloudLit, (1.0 - dens) * ci * 0.5);         // cirrus is thin, so it is all lit
        // thin edges towards the sun catch fire
        cc += uGlow * uGlowAmt * pow(cs, 10.0) * (1.0 - dens * 0.8) * 1.5;
        // far cloud melts into the horizon haze
        float fade = smoothstep(0.0, 0.3, d.y);
        cc = mix(uHorizon + uGlow * uGlowAmt * 0.4 * pow(cs, 5.0), cc, 0.25 + 0.75 * fade);
        col = mix(col, cc, a * smoothstep(0.0, 0.07, d.y));
      }
    }

    // ---- below the horizon: ground haze (the terrain hides nearly all of it)
    col = mix(col, uGround, smoothstep(0.0, -0.22, d.y));

    if (uHdr > 0.5) { gl_FragColor = vec4(min(col, vec3(6.0)), 1.0); return; }
    // the same tone curve and grade as every other pixel, so fogged terrain meets the sky seamlessly
    col = CustomToneMapping(col);
    // dither in display space: an 8-bit sky gradient bands badly without it, above all at night
    vec3 e = pow(col, vec3(1.0 / 2.2));
    e += (hash21(gl_FragCoord.xy) + hash21(gl_FragCoord.xy + 31.7) - 1.0) / 255.0;
    gl_FragColor = vec4(pow(max(e, 0.0), vec3(2.2)), 1.0);
  }`;

// Paint the sky for a preset. Returns { background, environment } textures.
function paintSky(renderer, preset) {
  const k = preset.sky, v3 = (a) => new THREE.Vector3().fromArray(a);
  const uniforms = {
    uSun: { value: v3(preset.sunDir).normalize() },
    uZenith: { value: v3(k.zenith) }, uHorizon: { value: v3(preset.fogColor) }, uGround: { value: v3(k.ground) },
    uGlow: { value: v3(k.glow) }, uGlowAmt: { value: k.glowAmt },
    uDisk: { value: v3(k.disk) }, uDiskSize: { value: k.diskSize },
    uCloudLit: { value: v3(k.cloudLit) }, uCloudShade: { value: v3(k.cloudShade) },
    uCover: { value: k.cover }, uCirrus: { value: k.cirrus }, uCloudScale: { value: k.cloudScale }, uSeed: { value: k.seed },
    uStars: { value: k.stars || 0 }, uMoon: { value: k.moon ? 1 : 0 }, uFall: { value: k.falloff }, uEdge: { value: k.edge },
    uHdr: { value: 0 }, toneMappingExposure: { value: renderer.toneMappingExposure },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, toneMapped: false, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: SKY_FRAG,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const W = Math.min(4096, renderer.capabilities.maxTextureSize);
  const opts = { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping };
  // backdrop: display-ready, stored as 8-bit sRGB
  const bg = new THREE.WebGLRenderTarget(W, W / 2, { ...opts, colorSpace: THREE.SRGBColorSpace });
  // light source for reflections: small, unclipped
  const env = new THREE.WebGLRenderTarget(512, 256, { ...opts, type: THREE.HalfFloatType });
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(bg); renderer.render(scene, cam);
  uniforms.uHdr.value = 1;
  renderer.setRenderTarget(env); renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  quad.geometry.dispose(); mat.dispose();
  for (const t of [bg.texture, env.texture]) t.mapping = THREE.EquirectangularReflectionMapping;
  return { background: bg.texture, environment: env.texture };
}

export async function setupSky(scene, renderer, preset) {
  const SUN_DIR = new THREE.Vector3().fromArray(preset.sunDir).normalize();
  const painted = paintSky(renderer, preset);
  scene.environment = painted.environment;
  scene.environmentIntensity = preset.envIntensity;
  scene.background = painted.background;
  scene.fog = new THREE.FogExp2(new THREE.Color().fromArray(preset.fogColor), preset.fogDensity);
  lightUniforms.uSkyAmb.value.fromArray(preset.ambientSky);
  lightUniforms.uGroundAmb.value.fromArray(preset.ambientGround);

  const sun = new THREE.DirectionalLight(new THREE.Color().fromArray(preset.sunColor), preset.sunIntensity);
  sun.castShadow = true;
  const MAP = 2048;
  sun.shadow.mapSize.set(MAP, MAP);
  const R = preset.shadowRange;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  // sun glare: a big soft additive sprite far away in the sun's direction (hidden by terrain like the sun is)
  const glare = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glareTexture(), color: new THREE.Color().fromArray(preset.glare.color).multiplyScalar(preset.glare.strength),
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, transparent: true,
  }));
  const GLARE_DIST = 9000;
  glare.scale.setScalar(GLARE_DIST * preset.glare.size);
  glare.renderOrder = 20;
  scene.add(glare);

  const texel = (2 * R) / MAP;
  const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3();
  _m.lookAt(SUN_DIR, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  _inv.copy(_m).invert();
  // Description of the real-time shadow area, for the stand-in shadows that take over outside it
  const shadowArea = {
    right: new THREE.Vector3().setFromMatrixColumn(_m, 0),
    up: new THREE.Vector3().setFromMatrixColumn(_m, 1),
    center: new THREE.Vector2(),
    range: R,
  };

  // Keep the shadow frustum centred on `focus`, snapped to shadow texels to avoid shimmering
  function update(focus, camera) {
    _v.copy(focus).applyMatrix4(_inv);
    _v.x = Math.round(_v.x / texel) * texel;
    _v.y = Math.round(_v.y / texel) * texel;
    shadowArea.center.set(_v.x, _v.y);
    _v.applyMatrix4(_m);
    sun.target.position.copy(_v);
    sun.position.copy(_v).addScaledVector(SUN_DIR, 420);
    sun.target.updateMatrixWorld();
    if (camera) glare.position.copy(camera.position).addScaledVector(SUN_DIR, GLARE_DIST);
  }
  update(new THREE.Vector3());
  return { sun, update, sunDir: SUN_DIR, shadowArea, preset };
}
