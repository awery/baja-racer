// Dust: CPU-simulated, GPU-instanced camera-facing puffs.
import * as THREE from 'three';

const MAX = 1100;

function puffTexture() {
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
  constructor(scene) {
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
        #include <fog_pars_vertex>
        void main() {
          vUv = uv; vAlpha = aData.z; vTint = aData.w; vLit = aPos.w;
          float c = cos(aData.y), s = sin(aData.y);
          vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aData.x;
          vec4 mvPosition = viewMatrix * vec4(aPos.xyz, 1.0);
          mvPosition.xy += corner;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform vec3 uColor; uniform vec3 uColorPale; uniform vec3 uColorShade;
        varying vec2 vUv; varying float vAlpha; varying float vTint; varying float vLit;
        #include <fog_pars_fragment>
        void main() {
          float a = texture2D(uMap, vUv).a * vAlpha;
          if (a < 0.004) discard;
          // slightly brighter towards the top of each puff
          vec3 col = mix(uColorShade, mix(uColor, uColorPale, vTint), vLit) * (0.86 + 0.24 * vUv.y);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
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
      const dusty = 1 - 0.45 * w.playa;
      let rate = (Math.max(0, speed - 2.5) * (w.front ? 0.5 : 1.25) + slip * 26) * dusty;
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
          2.2 + j() * 2.6, 0.55 + j() * 0.3, (2.6 + j() * 2.4) * big, (0.26 + 0.2 * j()) * (0.6 + 0.4 * dusty), w.playa * 0.7 + j() * 0.2);
      }
    }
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
      const drag = Math.exp(-1.6 * dt);
      this.vx[i] = this.vx[i] * drag + 0.5 * dt; this.vz[i] = this.vz[i] * drag + 0.2 * dt;
      this.vy[i] = this.vy[i] * drag + 0.12 * dt;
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
