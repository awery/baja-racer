// Turkey vultures soaring in thermals: small groups circling over the desert near the course,
// 30 to 90 m up, wings held in a shallow V, banked into the turn and rocking from side to side
// as they do (they hardly ever flap). Each group circles one way round a thermal that drifts
// slowly downwind and back. More of them over Vulture Pass, which is long and named for them.
// Daytime only (they roost at night): `birds` in the lighting preset, true unless it is night.
//
// One instanced mesh for every bird; the poses are set on the CPU each frame (a few dozen).
// Bird frame: +x left, +y up, +z forward.
import * as THREE from 'three';
import { addSkyAmbient } from './lighting.js';
import { mulberry32 } from './noise.js';

const WIND = new THREE.Vector2(0.5, 0.2).normalize();
const SCALE = 1.45;        // a turkey vulture spans 1.75 m; a little more, or they are lost as specks

function birdGeometry() {
  const pos = [], col = [];
  const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
  const DARK = lin(0x2b231e), BROWN = lin(0x3d3029), SILVER = lin(0x8d8882), HEAD = lin(0x8a3a2c);
  // a triangle, with its colour, facing up (`up` +1), down (-1), or away from the point `out`
  const tri = (a, b, c, colour, up = 0, out = null) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    let flip = false;
    if (up) flip = Math.sign(n[1]) !== up;
    else if (out) flip = n[0] * (a[0] - out[0]) + n[1] * (a[1] - out[1]) + n[2] * (a[2] - out[2]) < 0;
    if (flip) [b, c] = [c, b];
    for (const p of [a, b, c]) { pos.push(p[0] * SCALE, p[1] * SCALE, p[2] * SCALE); col.push(...colour); }
  };
  // a wing: root at x = 0.04 (inside the body), tip at 0.9, raised to a dihedral of about 14 degrees; the front
  // half is the dark coverts, the back half the flight feathers, silver underneath
  for (const s of [1, -1]) {
    const lift = (x) => (x - 0.04) * 0.25;
    const P = (x, z) => [s * x, lift(x), z];
    const lead = [P(0.04, 0.13), P(0.45, 0.12), P(0.8, 0.06), P(0.9, 0.0)];
    const mid = [P(0.04, -0.02), P(0.45, -0.03), P(0.8, -0.04), P(0.9, 0.0)];
    const trail = [P(0.04, -0.22), P(0.45, -0.24), P(0.8, -0.16), P(0.9, 0.0)];
    for (let i = 0; i < 3; i++) {
      for (const up of [1, -1]) {
        const o = up * 0.004, U = (p) => [p[0], p[1] + o, p[2]];
        tri(U(lead[i]), U(lead[i + 1]), U(mid[i]), DARK, up);
        tri(U(lead[i + 1]), U(mid[i + 1]), U(mid[i]), DARK, up);
        const back = up > 0 ? BROWN : SILVER;
        tri(U(mid[i]), U(mid[i + 1]), U(trail[i]), back, up);
        tri(U(mid[i + 1]), U(trail[i + 1]), U(trail[i]), back, up);
      }
    }
  }
  // body: a spindle, and the tail fanned behind it
  const nose = [0, 0, 0.34], back = [0, 0.01, -0.18], top = [0, 0.07, 0.06], bot = [0, -0.06, 0.06], l = [0.08, 0, 0.06], r = [-0.08, 0, 0.06];
  const mid = [0, 0, 0.06];
  for (const [a, b] of [[top, l], [l, bot], [bot, r], [r, top]]) { tri(nose, a, b, DARK, 0, mid); tri(back, b, a, DARK, 0, mid); }
  for (const up of [1, -1]) tri([0, 0.004 * up, 0.38], [0.03, 0.004 * up, 0.3], [-0.03, 0.004 * up, 0.3], HEAD, up);
  for (const up of [1, -1]) tri([0.05, up * 0.003, -0.14], [0.11, up * 0.003, -0.44], [-0.11, up * 0.003, -0.44], DARK, up), tri([0.05, up * 0.003, -0.14], [-0.11, up * 0.003, -0.44], [-0.05, up * 0.003, -0.14], DARK, up);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function createVultures(terrain, track, lightDef) {
  const group = new THREE.Group();
  if (!(lightDef.birds ?? !lightDef.night)) return { group, update() {}, birds: [] };
  const rnd = mulberry32(0x7a1f);
  const L = track.length, pass = track.def && track.def.id === 'pass';
  const nK = Math.max(2, Math.min(8, Math.round(L / 1200)));
  const smp = {}, kettles = [], birds = [];
  for (let k = 0; k < nK; k++) {
    // off to one side of the course, somewhere along it
    let cx = 0, cz = 0, ok = false;
    for (let tries = 0; tries < 20 && !ok; tries++) {
      track.sample(((k + 0.5 + (rnd() - 0.5) * 0.6) / nK) * L, smp);
      const side = (rnd() < 0.5 ? -1 : 1) * (50 + rnd() * 130);
      cx = smp.x + smp.tz * side; cz = smp.z - smp.tx * side;
      ok = terrain.inBounds(cx, cz, 150);
    }
    if (!ok) continue;
    // high enough over all the ground the circles cover as the thermal drifts
    const sway = 40 + rnd() * 80;
    let top = -1e9;
    for (let f = -1; f <= 1.001; f += 0.25) {
      const x = cx + WIND.x * f * sway, z = cz + WIND.y * f * sway;
      for (let a = 0; a < 12; a++) for (const r of [0, 30, 55]) top = Math.max(top, terrain.heightAt(x + Math.cos(a / 1.91) * r, z + Math.sin(a / 1.91) * r));
    }
    const kt = { cx, cz, y: top + 30 + rnd() * 45, dir: rnd() < 0.5 ? -1 : 1, ph: rnd() * 100, sway };
    kettles.push(kt);
    const n = (pass ? 3 : 2) + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const r = 18 + rnd() * 30, v = 10 + rnd() * 2.5;
      birds.push({ kt, r, w: (v / r) * kt.dir, th: rnd() * Math.PI * 2, dy: (rnd() - 0.5) * 25, ph: rnd() * 100, bank: Math.atan((v * v) / (9.8 * r)) });
    }
  }
  const mat = addSkyAmbient(new THREE.MeshLambertMaterial({ vertexColors: true }), { noLightMap: true });
  const mesh = new THREE.InstancedMesh(birdGeometry(), mat, Math.max(1, birds.length));
  mesh.count = birds.length; mesh.frustumCulled = false;
  group.add(mesh);

  const o = new THREE.Object3D(), qr = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
  let time = 0;
  const update = (dt) => {
    time += dt;
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i], k = b.kt;
      // the thermal wanders downwind and back over a few minutes
      const drift = Math.sin(time * 0.004 + k.ph) * k.sway;
      const cx = k.cx + WIND.x * drift, cz = k.cz + WIND.y * drift;
      const th = b.th + b.w * time;
      o.position.set(cx + Math.cos(th) * b.r, k.y + b.dy + 6 * Math.sin(time * 0.05 + b.ph), cz + Math.sin(th) * b.r);
      // heading along the circle; banked towards its centre, and the vulture's rocking on top
      const fx = -Math.sin(th) * k.dir, fz = Math.cos(th) * k.dir;
      o.quaternion.setFromAxisAngle(Y, Math.atan2(fx, fz));
      const teeter = 0.13 * Math.sin(time * 1.6 + b.ph) + 0.07 * Math.sin(time * 2.9 + b.ph * 1.7);
      // circling with dir +1 the centre is on the bird's right (-x): a positive roll about +z lowers
      // the right wing
      o.quaternion.multiply(qr.setFromAxisAngle(Z, k.dir * b.bank + teeter));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { group, update, birds };
}
