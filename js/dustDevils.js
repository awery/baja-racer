// Dust devils: whirlwinds of dust that wander across the flat ground on a hot day, a few hundred
// metres off, drifting downwind. Each is one open cylinder bent into a column in its vertex shader
// (a skirt of dust at the foot, flaring towards the top, its axis leaning downwind and snaking),
// with dust that spins and rises drawn in the fragment shader: denser where the line of sight
// crosses the middle of the column than along its edges, and lit on the sun's side.
// They come and go: a few at a time (`dustDevils` in the lighting preset; none at night), born
// on open flat ground (a dry lake by preference) in front of the camera, each for about a minute.
import * as THREE from 'three';

// the wind's direction (x, z), as in scenery.js and particles.js
const WIND = new THREE.Vector2(0.5, 0.2).normalize();

const VERT = /* glsl */`
  uniform float uTime, uH, uR0, uR1, uSkirt, uPhase;
  uniform vec3 uBase; uniform vec2 uLean;
  varying vec3 vN; varying float vF; varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    float f = pow(position.y, 1.7);              // rings bunched towards the foot, where the shape changes
    float h = f * uH;
    vec2 c = normalize(position.xz);
    float r = uR0 + (uR1 - uR0) * pow(f, 1.5) + uSkirt * exp(-h / 2.2);
    vec2 axis = uLean * f * f * uH
      + vec2(sin(h * 0.07 + uTime * 0.5 + uPhase), cos(h * 0.05 + uTime * 0.37 + uPhase * 1.3)) * (0.4 + h * 0.07);
    vec3 p = uBase + vec3(axis.x + c.x * r, h, axis.y + c.y * r);
    vN = vec3(c.x, 0.0, c.y); vF = f; vWorld = p;
    vec4 mvPosition = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG = /* glsl */`
  uniform float uTime, uH, uSpin, uAlpha, uPhase;
  uniform vec3 uLit, uShade, uSun;
  varying vec3 vN; varying float vF; varying vec3 vWorld;
  #include <fog_pars_fragment>
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
    float facing = abs(dot(N, V));               // through the middle of the column, or along its edge
    float h = vF * uH;
    // dust going round and up: noise in a frame that spins, faster low down, and climbs
    float a = atan(N.z, N.x) - uTime * uSpin * (1.4 - vF) - h * 0.05 + uPhase;
    vec3 q = vec3(cos(a), sin(a), h * 0.075 - uTime * 0.7);
    float n = vnoise(q) * 0.65 + vnoise(q * vec3(2.6, 2.6, 1.6) + 7.1) * 0.35;
    float dens = smoothstep(0.25, 0.75, n);
    // thick at the foot, a column above it, thinning out towards the top
    float prof = (0.5 + 0.8 * exp(-h / 3.0)) * (1.0 - smoothstep(0.2, 0.95, vF)) * smoothstep(0.0, 1.2, h);
    float alpha = 2.2 * uAlpha * prof * (0.25 + 0.75 * dens) * facing * facing;   // no hard outline
    if (alpha < 0.004) discard;
    vec3 col = mix(uShade, uLit, 0.3 + 0.7 * max(0.0, dot(N, uSun))) * (0.74 + 0.16 * n);
    gl_FragColor = vec4(col, min(alpha, 0.85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export function createDustDevils(terrain, lightDef) {
  const group = new THREE.Group();
  const want = lightDef.dustDevils ?? 0;
  if (!want) return { group, update() {}, list: [] };

  const geo = new THREE.CylinderGeometry(1, 1, 1, 28, 22, true).translate(0, 0.5, 0);
  const shared = {
    uTime: { value: 0 },
    uLit: { value: new THREE.Color().fromArray(lightDef.dustLit) },
    uShade: { value: new THREE.Color().fromArray(lightDef.dustShade) },
    uSun: { value: new THREE.Vector3().fromArray(lightDef.sunDir).normalize() },
  };
  const make = () => {
    const m = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uH: { value: 50 }, uR0: { value: 2 }, uR1: { value: 10 }, uSkirt: { value: 3 }, uPhase: { value: 0 },
        uBase: { value: new THREE.Vector3() }, uLean: { value: new THREE.Vector2() }, uSpin: { value: 2 }, uAlpha: { value: 0 },
      }]),
      vertexShader: VERT, fragmentShader: FRAG,
      // only the near wall: the far one's spiral runs the other way across the screen and the two
      // weave into a net (from inside the column, the wall all round)
      transparent: true, depthWrite: false, fog: true, side: THREE.FrontSide,
    });
    Object.assign(m.uniforms, shared);
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.visible = false;
    group.add(mesh);
    return { mesh, u: m.uniforms, alive: false, wait: 0, age: 0, life: 1, x: 0, z: 0, vx: 0, vz: 0 };
  };
  const devils = [];
  for (let i = 0; i < want; i++) { const d = make(); d.wait = i === 0 ? 0 : 6 + Math.random() * 25 * i; devils.push(d); }

  const so = {};
  const flat = (x, z) => {
    let lo = 1e9, hi = -1e9;
    for (const [dx, dz] of [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]]) { const h = terrain.heightAt(x + dx, z + dz); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return hi - lo;
  };
  // open flat ground in front of the camera, a dry lake if there is one in reach
  const spawn = (d, cam, yaw, first) => {
    for (let k = 0; k < 40; k++) {
      const a = yaw + (Math.random() - 0.5) * 1.5, r = 160 + Math.random() * 520;
      const x = cam.x + Math.sin(a) * r, z = cam.z + Math.cos(a) * r;
      if (!terrain.inBounds(x, z, 80)) continue;
      terrain.surfaceAt(x, z, so);
      if (so.water > 0.02 || so.mud > 0.3) continue;
      if (k < 25 && terrain.playa && so.playa < 0.5) continue;
      if (flat(x, z) > 2.2) continue;
      const big = Math.random();
      d.x = x; d.z = z;
      const sp = 2.2 + Math.random() * 2.2, side = (Math.random() - 0.5) * 2.4;
      d.vx = WIND.x * sp - WIND.y * side; d.vz = WIND.y * sp + WIND.x * side;
      d.life = 40 + Math.random() * 45; d.age = first ? d.life * (0.25 + Math.random() * 0.3) : 0;
      d.u.uH.value = 45 + big * 65; d.u.uR0.value = 2.5 + big * 2.5; d.u.uR1.value = 11 + big * 12;
      d.u.uSkirt.value = 4 + big * 5; d.u.uSpin.value = (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random());
      d.u.uPhase.value = Math.random() * 100;
      d.u.uLean.value.set(WIND.x, WIND.y).multiplyScalar(0.12 + Math.random() * 0.12);
      d.peak = 0.75 + big * 0.2;
      d.alive = true; d.mesh.visible = true;
      return;
    }
    d.wait = 3;            // nowhere suitable in view just now
  };

  let first = true;
  const dir = new THREE.Vector3();
  // dt: world time; camera: where they are born from (in front of it)
  const update = (dt, camera) => {
    shared.uTime.value += dt;
    camera.getWorldDirection(dir);
    const yaw = Math.atan2(dir.x, dir.z), cam = camera.position;
    for (const d of devils) {
      if (!d.alive) {
        if ((d.wait -= dt) <= 0) spawn(d, cam, yaw, first);
        continue;
      }
      d.age += dt;
      // rough ground breaks a whirlwind up: it ages faster there
      if (flat(d.x, d.z) > 3.5) d.age += dt * 3;
      d.x += d.vx * dt; d.z += d.vz * dt;
      const far = Math.hypot(d.x - cam.x, d.z - cam.z) > 1300;
      if (d.age >= d.life || far || !terrain.inBounds(d.x, d.z, 40)) {
        d.alive = false; d.mesh.visible = false; d.wait = 8 + Math.random() * 30;
        continue;
      }
      const t = d.age;
      d.u.uAlpha.value = d.peak * Math.min(1, t / 7, (d.life - t) / 9);
      d.u.uBase.value.set(d.x, terrain.heightAt(d.x, d.z) - 0.3, d.z);
      d.mesh.material.side = Math.hypot(d.x - cam.x, d.z - cam.z) < d.u.uR0.value + d.u.uSkirt.value + 3 ? THREE.BackSide : THREE.FrontSide;
    }
    first = false;
  };
  return { group, update, list: devils };
}
