// Dust: CPU-simulated, GPU-instanced camera-facing puffs. The same class, set up to fall instead
// of float, does water spray and thrown mud (see `Dust.splash`).
import * as THREE from 'three';

const MAX = 1100;

// The truck's lamps, which light the puffs at night: the two rear lamps (tail, brake and reverse
// light come out of the same two places) and the headlights' beam. main.js keeps them up to date.
export const lampUniforms = {
  uRear: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uRearDir: { value: new THREE.Vector3(0, 0, -1) }, uRearColor: { value: new THREE.Color(0, 0, 0) },
  uBeam: { value: new THREE.Vector3() }, uBeamDir: { value: new THREE.Vector3(0, 0, 1) },
  uBeamCos: { value: 0.8 }, uBeamColor: { value: new THREE.Color(0, 0, 0) },
};

export function puffTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  // soft blob with lumpy edges
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lumps = [];
  for (let i = 0; i < 14; i++) lumps.push([0.5 + (rnd() - 0.5) * 0.42, 0.5 + (rnd() - 0.5) * 0.42, 0.14 + rnd() * 0.16]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let a = 0;
    for (const l of lumps) { const d = Math.hypot(u - l[0], v - l[1]) / l[2]; if (d < 1) a += (1 - d * d) * (1 - d * d) * 0.42; }
    const edge = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 2);
    a = Math.min(1, a) * Math.min(1, edge * 3);
    const o = (y * S + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class Dust {
  // opts.fall   downward acceleration (m/s2); dust has none and drifts up slightly instead
  // opts.drag   how fast a particle loses its speed (1/s)
  // opts.wind   whether the particles drift with the breeze
  // opts.lamps  whether the truck's lamps light them
  constructor(scene, opts = {}) {
    this.fall = opts.fall ?? -0.12; this.drag = opts.drag ?? 1.6; this.wind = opts.wind ?? true;
    this.windK = 1;            // how hard the wind carries the dust off (a dust storm sets more)
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);          // xyz + sunlit amount
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);   // size, rotation, alpha, tint
    this.aPos.setUsage(THREE.DynamicDrawUsage); this.aData.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.aPos);
    g.setAttribute('aData', this.aData);
    g.instanceCount = 0;
    this.geometry = g;

    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uMap: { value: null },
        uColor: { value: new THREE.Color(0.74, 0.62, 0.47) },
        uColorPale: { value: new THREE.Color(0.86, 0.8, 0.7) },
        uColorShade: { value: new THREE.Color(0.42, 0.42, 0.44) },
      }]),
      vertexShader: /* glsl */`
        attribute vec4 aPos; attribute vec4 aData;
        varying vec2 vUv; varying float vAlpha; varying float vTint; varying float vLit;
        #ifdef LAMPS
          uniform vec3 uRear[2]; uniform vec3 uRearDir; uniform vec3 uRearColor;
          uniform vec3 uBeam; uniform vec3 uBeamDir; uniform float uBeamCos; uniform vec3 uBeamColor;
          varying vec3 vLamp;
          // what reaches a point of the puff: worked out at its corners, so it costs next to nothing
          vec3 lampLight(vec3 p) {
            vec3 sum = vec3(0.0);
            for (int i = 0; i < 2; i++) {
              vec3 d = p - uRear[i]; float d2 = dot(d, d);
              sum += uRearColor * smoothstep(-0.35, 0.8, dot(d, uRearDir) / sqrt(d2 + 0.04)) / (1.0 + 0.5 * d2);
            }
            vec3 b = p - uBeam; float bd = length(b) + 0.01;
            return sum + min(uBeamColor * smoothstep(uBeamCos, 1.0, dot(b, uBeamDir) / bd) / pow(bd, 1.2), vec3(0.7));
          }
        #endif
        #include <fog_pars_vertex>
        void main() {
          vUv = uv; vAlpha = aData.z; vTint = aData.w; vLit = aPos.w;
          float c = cos(aData.y), s = sin(aData.y);
          vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aData.x;
          vec4 mvPosition = viewMatrix * vec4(aPos.xyz, 1.0);
          // a puff the camera is about to go through thins out instead of filling the picture and
          // being cut off (and one that has gone costs nothing: all its corners are in one place)
          vAlpha *= smoothstep(NEAR_GONE, NEAR_FULL, -mvPosition.z);
          if (vAlpha <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          mvPosition.xy += corner;
          gl_Position = projectionMatrix * mvPosition;
          #ifdef LAMPS
            // (half way out to the corner: the middle of the puff, where most of it is, counts most)
            vLamp = lampLight(aPos.xyz + 0.5 * (transpose(mat3(viewMatrix)) * vec3(corner, 0.0)));
          #endif
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform vec3 uColor; uniform vec3 uColorPale; uniform vec3 uColorShade;
        varying vec2 vUv; varying float vAlpha; varying float vTint; varying float vLit;
        #ifdef LAMPS
          varying vec3 vLamp;
        #endif
        #include <fog_pars_fragment>
        void main() {
          float a = texture2D(uMap, vUv).a * vAlpha;
          if (a < 0.004) discard;
          // slightly brighter towards the top of each puff
          vec3 col = mix(uColorShade, mix(uColor, uColorPale, vTint), vLit) * (0.86 + 0.24 * vUv.y);
          #ifdef LAMPS
            col += vLamp * vec3(0.8, 0.68, 0.54);
          #endif
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
      defines: { NEAR_GONE: '0.7', NEAR_FULL: '3.0', ...(opts.lamps ? { LAMPS: 1 } : {}) },
    });
    if (opts.lamps) Object.assign(this.material.uniforms, lampUniforms);
    this.material.uniforms.uMap.value = puffTexture();
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);

    this.n = 0;
    this.px = new Float32Array(MAX); this.py = new Float32Array(MAX); this.pz = new Float32Array(MAX);
    this.vx = new Float32Array(MAX); this.vy = new Float32Array(MAX); this.vz = new Float32Array(MAX);
    this.age = new Float32Array(MAX); this.life = new Float32Array(MAX);
    this.s0 = new Float32Array(MAX); this.s1 = new Float32Array(MAX);
    this.rot = new Float32Array(MAX); this.spin = new Float32Array(MAX);
    this.a0 = new Float32Array(MAX); this.tint = new Float32Array(MAX); this.lit = new Float32Array(MAX);
    this.sunVis = null;            // optional (x, z) => 0..1, set by the game
    this.acc = [0, 0, 0, 0];
  }

  spawn(x, y, z, vx, vy, vz, life, s0, s1, alpha, tint) {
    let i = this.n;
    if (i >= MAX) {
      // recycle the oldest-looking particle
      i = (Math.random() * MAX) | 0;
    } else this.n++;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1;
    this.rot[i] = Math.random() * 6.28; this.spin[i] = (Math.random() - 0.5) * 0.9;
    this.a0[i] = alpha; this.tint[i] = tint;
    this.lit[i] = this.sunVis ? this.sunVis(x, z) : 1;
  }

  // Emit from the truck's wheels
  emitFromVehicle(v, dt) {
    const speed = Math.hypot(v.vel.x, v.vel.y, v.vel.z);
    const R = v.R;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      if (!w.contact) { this.acc[i] = 0; continue; }
      // a locked wheel only raises dust while it is being dragged along; held on the handbrake
      // at a standstill (the start-line countdown) it raises none
      const dragged = Math.min(1, Math.max(0, (speed - 0.8) / 3));
      const slip = Math.min(1, Math.abs(w.slipLat) / 6) + (w.spinning ? 0.9 : 0) + (w.locked ? 0.8 * dragged : 0);
      // soft sand throws up more; mud and water none (they have their own spray)
      let dusty = (1 - 0.45 * w.playa) * (1 + 1.3 * w.sand) * (1 - w.mud) * (1 - Math.min(1, w.water * 6));
      // tarmac: only the dust that lies on it; a tyre that slides or spins there smokes instead
      const tar = w.paved > 0.5;
      if (w.paved > 0) dusty *= 1 - 0.88 * w.paved;
      let rate = (Math.max(0, speed - 2.5) * (w.front ? 0.5 : 1.25) + slip * 26) * dusty;
      if (tar) rate += Math.max(0, Math.atan2(Math.abs(w.slipLat), Math.abs(w.vlong) + 1.5) - 0.42) * 70 + (w.locked ? 14 * dragged : w.spinning ? 12 * Math.max(0, 1 - speed / 9) : 0);
      if (rate > 60) rate = 60;
      this.acc[i] += rate * dt;
      while (this.acc[i] >= 1) {
        this.acc[i] -= 1;
        const j = Math.random;
        const kick = w.spinning ? 3 + j() * 4 : 0;
        const vx = v.vel.x * 0.16 - R[2] * kick + (j() - 0.5) * 1.6;
        const vz = v.vel.z * 0.16 - R[8] * kick + (j() - 0.5) * 1.6;
        const vy = 0.5 + j() * 1.3 + slip * 1.1 + kick * 0.35;
        const big = 0.6 + Math.min(1.6, speed / 22) + slip * 0.6;
        this.spawn(w.cx + (j() - 0.5) * 0.4, w.cy + 0.15, w.cz + (j() - 0.5) * 0.4, vx, vy, vz,
          2.2 + j() * 2.6, 0.55 + j() * 0.3, (2.6 + j() * 2.4) * big, (0.26 + 0.2 * j()) * (0.6 + 0.4 * dusty), tar ? 0.8 + j() * 0.2 : w.playa * 0.7 + j() * 0.2);
      }
    }
  }

  // Water spray and mud from the wheels. Call on a Dust made by Dust.splash(); `state` is a
  // per-vehicle scratch object ({}), `onEntry(strength)` is called when a wheel hits water at speed.
  emitSoft(v, dt, state, onEntry) {
    const R = v.R, j = Math.random;
    const speed = Math.hypot(v.vel.x, v.vel.z);
    const prev = state.water || (state.water = [0, 0, 0, 0]), acc = state.acc || (state.acc = [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const depth = w.contact ? w.water : 0, mud = w.contact ? w.mud : 0;
      const side = i % 2 === 0 ? 1 : -1;              // +1 = left wheel: throws to the left
      if (depth > 0.04) {
        const y = w.cy + depth;
        if (prev[i] <= 0.04 && speed > 4) {
          // the wheel hits the water: a sheet thrown up and out
          const n = Math.min(22, (6 + speed * 0.7) | 0);
          for (let k = 0; k < n; k++) {
            const out = (1.5 + j() * 4.5) * side, up = 2.5 + j() * (3 + speed * 0.22), fw = (0.15 + 0.45 * j()) * speed;
            this.spawn(w.cx, y + 0.1, w.cz, R[0] * out + R[2] * fw, up, R[6] * out + R[8] * fw, 0.7 + j() * 0.6, 0.4, 1.3 + j() * 1.6, 0.5, 1);
          }
          if (onEntry) onEntry(Math.min(1, speed / 25));
        }
        acc[i] += Math.min(45, speed * (1.2 + 5 * depth)) * dt;
        while (acc[i] >= 1) {
          acc[i] -= 1;
          const out = (0.8 + j() * 3.2) * side * (0.4 + speed / 18), up = 1.2 + j() * (1.5 + speed * 0.16);
          this.spawn(w.cx + (j() - 0.5) * 0.5, y + 0.05, w.cz + (j() - 0.5) * 0.5, R[0] * out + v.vel.x * 0.45, up, R[6] * out + v.vel.z * 0.45,
            0.45 + j() * 0.45, 0.25, 0.8 + j() * 1.1, 0.42, 1);
        }
      } else if (mud > 0.3 && (w.spinning || speed > 2.5)) {
        // clods off the tyre: a rooster tail when the wheels spin
        acc[i] += (4 + (w.spinning ? 26 : 0) + speed * 0.7) * mud * dt;
        while (acc[i] >= 1) {
          acc[i] -= 1;
          const back = w.spinning ? 3 + j() * 6 : speed * (0.1 + 0.25 * j()), out = (j() - 0.3) * 1.6 * side;
          this.spawn(w.cx + (j() - 0.5) * 0.3, w.cy + 0.2, w.cz + (j() - 0.5) * 0.3,
            v.vel.x * 0.5 - R[2] * back + R[0] * out, 1.6 + j() * 3.2 + (w.spinning ? 1.5 : 0), v.vel.z * 0.5 - R[8] * back + R[6] * out,
            0.7 + j() * 0.5, 0.1 + j() * 0.1, 0.22 + j() * 0.2, 0.95, 0);
        }
      } else acc[i] = 0;
      prev[i] = depth;
    }
  }

  // A particle system for water spray (tint 1) and mud (tint 0): the particles fall
  static splash(scene, lit, lamps = false) {
    const d = new Dust(scene, { fall: 9, drag: 0.55, wind: false, lamps });
    const u = d.material.uniforms;
    u.uColor.value.setRGB(0.2 * lit, 0.14 * lit, 0.09 * lit);          // mud
    u.uColorPale.value.setRGB(0.86 * lit, 0.9 * lit, 0.95 * lit);      // water
    u.uColorShade.value.setRGB(0.3 * lit, 0.32 * lit, 0.36 * lit);
    return d;
  }

  burst(x, y, z, strength) {
    const n = Math.min(26, (6 + strength * 9) | 0);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.28, sp = 1.5 + Math.random() * 3.5 * strength;
      this.spawn(x + Math.cos(a) * 0.5, y + 0.2, z + Math.sin(a) * 0.5, Math.cos(a) * sp, 0.8 + Math.random() * 1.6, Math.sin(a) * sp,
        1.6 + Math.random() * 1.8, 0.7, 3 + Math.random() * 2.5, 0.34, Math.random() * 0.3);
    }
  }

  update(dt) {
    const pos = this.aPos.array, data = this.aData.array;
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        // swap-remove
        n--;
        for (const arr of [this.px, this.py, this.pz, this.vx, this.vy, this.vz, this.age, this.life, this.s0, this.s1, this.rot, this.spin, this.a0, this.tint, this.lit]) arr[i] = arr[n];
        i--;
        continue;
      }
      const drag = Math.exp(-this.drag * dt), wind = this.wind ? dt : 0;
      this.vx[i] = this.vx[i] * drag + 0.5 * wind * this.windK; this.vz[i] = this.vz[i] * drag + 0.2 * wind * this.windK;
      this.vy[i] = this.vy[i] * drag - this.fall * dt;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.spin[i] * dt;
      const t = this.age[i] / this.life[i];
      const size = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - (1 - t) * (1 - t));
      const alpha = this.a0[i] * Math.min(1, t * 12) * (1 - t) * (1 - t);
      pos[i * 4] = this.px[i]; pos[i * 4 + 1] = this.py[i] + size * 0.22; pos[i * 4 + 2] = this.pz[i]; pos[i * 4 + 3] = this.lit[i];
      data[i * 4] = size; data[i * 4 + 1] = this.rot[i]; data[i * 4 + 2] = alpha; data[i * 4 + 3] = this.tint[i];
    }
    this.n = n;
    this.geometry.instanceCount = n;
    this.aPos.needsUpdate = true; this.aData.needsUpdate = true;
  }

  clear() { this.n = 0; this.geometry.instanceCount = 0; }
}
