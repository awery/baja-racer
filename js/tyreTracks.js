// Tyre tracks: one fading ribbon per wheel laid on the ground behind the truck. On tarmac a
// rolling tyre leaves only the dirt it brought with it, for a while; one that slides or spins
// leaves rubber.
import * as THREE from 'three';

const SEG = 380;          // ribbon segments kept per wheel
const SPACING = 0.6;      // metres between ribbon cross-sections
const HALF_W = 0.2;

export class TyreTracks {
  constructor(scene, terrain) {
    this.terrain = terrain;
    const pairs = SEG * 4;
    this.pos = new Float32Array(pairs * 2 * 3);
    this.info = new Float32Array(pairs * 2 * 4);        // across (0 or 1; 2 more for a rubber mark), alpha, birth, distance
    const idx = new Uint32Array(pairs * 6);
    let k = 0;
    for (let w = 0; w < 4; w++) for (let i = 0; i < SEG; i++) {
      const a = (w * SEG + i) * 2, b = (w * SEG + ((i + 1) % SEG)) * 2;
      idx[k++] = a; idx[k++] = a + 1; idx[k++] = b;
      idx[k++] = a + 1; idx[k++] = b + 1; idx[k++] = b;
    }
    for (let i = 0; i < pairs; i++) { this.info[i * 8] = 0; this.info[i * 8 + 4] = 1; this.info[i * 8 + 2] = this.info[i * 8 + 6] = -1e6; }
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3); this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aInfo = new THREE.BufferAttribute(this.info, 4); this.aInfo.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aInfo', this.aInfo);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uColor: { value: new THREE.Color(0.3, 0.215, 0.14) } }]),
      vertexShader: /* glsl */`
        attribute vec4 aInfo; uniform float uTime;
        varying float vU; varying float vA; varying float vD; varying float vRubber;
        #include <fog_pars_vertex>
        void main() {
          vRubber = step(1.5, aInfo.x);
          vU = aInfo.x - 2.0 * vRubber; vD = aInfo.w;
          vA = aInfo.y * (1.0 - smoothstep(7.0, 13.0, uTime - aInfo.z));
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor;
        varying float vU; varying float vA; varying float vD; varying float vRubber;
        #include <fog_pars_fragment>
        void main() {
          float edge = smoothstep(0.0, 0.2, vU) * smoothstep(1.0, 0.8, vU);
          float lug = mix(0.72 + 0.28 * step(0.5, fract(vD * 4.2 + abs(vU - 0.5) * 1.6)), 1.0, vRubber);
          float a = vA * edge * lug;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * (1.0 - 0.86 * vRubber), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
    this.w = [0, 1, 2, 3].map(() => ({ head: 0, active: false, lx: 0, lz: 0, dist: 0, wet: 0, dirt: 0 }));
    this.time = 0;
  }

  _set(w, i, lx, ly, lz, rx, ry, rz, alpha, dist, rubber = 0) {
    const p = (w * SEG + i) * 6, f = (w * SEG + i) * 8;
    const P = this.pos, I = this.info;
    P[p] = lx; P[p + 1] = ly; P[p + 2] = lz; P[p + 3] = rx; P[p + 4] = ry; P[p + 5] = rz;
    I[f] = 2 * rubber; I[f + 1] = alpha; I[f + 2] = this.time; I[f + 3] = dist;
    I[f + 4] = 1 + 2 * rubber; I[f + 5] = alpha; I[f + 6] = this.time; I[f + 7] = dist;
  }

  // keep the cross-section after the head collapsed onto it, so the ring's wrap-around quad has no area
  _collapseNext(w, i) {
    const a = (w * SEG + i) * 6, b = (w * SEG + ((i + 1) % SEG)) * 6, P = this.pos;
    for (let k = 0; k < 6; k++) P[b + k] = P[a + k];
    const f = (w * SEG + ((i + 1) % SEG)) * 8;
    this.info[f + 1] = this.info[f + 5] = 0;
  }

  update(dt, v) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    const T = this.terrain, R = v.R;
    // body left axis, flattened
    let sx = R[0], sz = R[6];
    const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
    const moving = Math.hypot(v.vel.x, v.vel.z) > 0.8;
    for (let i = 0; i < 4; i++) {
      const pw = v.wheels[i], s = this.w[i];
      if (pw.contact && moving) {
        const cx = pw.cx, cz = pw.cz;
        const lx = cx + sx * HALF_W, lz = cz + sz * HALF_W, rx = cx - sx * HALF_W, rz = cz - sz * HALF_W;
        const ly = T.heightAt(lx, lz) + 0.035, ry = T.heightAt(rx, rz) + 0.035;
        const slide = Math.min(1, Math.abs(pw.slipLat) / 5) + (pw.spinning || pw.locked ? 0.5 : 0);
        // a tyre that has been through water or mud leaves dark tracks for a while afterwards
        if (pw.water > 0.03 || pw.mud > 0.3) s.wet = 1; else s.wet = Math.max(0, s.wet - Math.hypot(v.vel.x, v.vel.z) * dt / 45);
        let alpha = pw.water > 0.03 || pw.mud > 0.5 ? 0 : Math.min(0.85, (0.3 + 0.22 * pw.off - 0.1 * pw.playa + 0.3 * pw.mud + 0.4 * s.wet) * (0.8 + 0.7 * slide));
        // tarmac: the dirt on the tyre prints for sixty metres or so; rubber when it slides
        let rubber = 0;
        if (pw.paved > 0.5) {
          s.dirt = Math.max(0, s.dirt - Math.hypot(v.vel.x, v.vel.z) * dt / 60);
          // Rubber only from a tyre that has let go: sliding at three times the slip angle of its
          // best grip (a hard corner on full lock stays under that), dragged along locked, or spun
          // up from a standstill. By the angle, not the sideways speed: at 160 km/h a tyre well
          // within its grip moves sideways faster than one sliding at 40. (`spinning` alone will
          // not do: it is set whenever the engine offers more than the tyre can take.)
          const speed = Math.hypot(v.vel.x, v.vel.z);
          const scrub = Math.min(1, Math.max(0, (Math.atan2(Math.abs(pw.slipLat), Math.abs(pw.vlong) + 1.5) - 0.42) / 0.3))
            + (pw.locked ? 0.7 : pw.spinning ? 0.6 * Math.max(0, 1 - speed / 9) : 0);
          if (scrub > 0.05) { rubber = 1; alpha = Math.min(0.62, scrub * 0.7); }
          else alpha = Math.min(alpha, 0.34 * s.dirt + 0.4 * s.wet);
        } else s.dirt = 1;
        if (!s.active) {
          s.head = (s.head + 1) % SEG; this._set(i, s.head, lx, ly, lz, rx, ry, rz, 0, s.dist, rubber);
          s.head = (s.head + 1) % SEG;
          s.active = true; s.lx = cx; s.lz = cz;
        }
        const d = Math.hypot(cx - s.lx, cz - s.lz);
        this._set(i, s.head, lx, ly, lz, rx, ry, rz, alpha, s.dist + d, rubber);
        if (d > SPACING) {
          s.dist += d; s.lx = cx; s.lz = cz;
          s.head = (s.head + 1) % SEG;
          this._set(i, s.head, lx, ly, lz, rx, ry, rz, alpha, s.dist, rubber);
        }
        this._collapseNext(i, s.head);
      } else if (s.active) {
        const f = (i * SEG + s.head) * 8;
        this.info[f + 1] = this.info[f + 5] = 0;
        s.active = false;
      }
    }
    this.aPos.needsUpdate = true; this.aInfo.needsUpdate = true;
  }

  // call when the truck is teleported, so no ribbon is stretched across the jump
  cut() {
    for (let i = 0; i < 4; i++) {
      const s = this.w[i];
      if (s.active) { const f = (i * SEG + s.head) * 8; this.info[f + 1] = this.info[f + 5] = 0; s.active = false; }
    }
  }
}
