// The film helicopter that follows the truck: a procedural model (about the size of a light
// single-engine helicopter, rotor 10.6 m across) and the way it flies. It weaves from one side of
// the course to the other some way ahead of the truck, low enough to be seen from the chase
// camera, banks into its turns, keeps clear of the ground and the mesas, and hovers facing the
// truck when the truck stops. Body frame as for the truck: +x left, +y up, +z forward.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addSkyAmbient } from './lighting.js';

// a body of revolution lying along z: [z, radius] pairs from tail to nose, squashed to (sx, sy).
// `paint(z, up)` may return a colour per panel (as [r, g, b]), which makes windows and stripes.
function hull(profile, sx, sy, seg = 18, paint = null) {
  // resample the profile finely, so painted bands have clean edges
  const pts = [];
  const N = paint ? 30 : profile.length - 1;
  const z0 = profile[0][0], z1 = profile[profile.length - 1][0];
  for (let i = 0; i <= N; i++) {
    if (!paint) { pts.push(new THREE.Vector2(profile[i][1], profile[i][0])); continue; }
    const z = z0 + ((z1 - z0) * i) / N;
    let k = 0; while (k < profile.length - 2 && z > profile[k + 1][0]) k++;
    const t = (z - profile[k][0]) / (profile[k + 1][0] - profile[k][0]);
    // rounded interpolation of the radius between the given stations
    const r0 = profile[Math.max(0, k - 1)][1], r1 = profile[k][1], r2 = profile[k + 1][1], r3 = profile[Math.min(profile.length - 1, k + 2)][1];
    pts.push(new THREE.Vector2(Math.max(0, 0.5 * (2 * r1 + (r2 - r0) * t + (2 * r0 - 5 * r1 + 4 * r2 - r3) * t * t + (3 * r1 - r0 - 3 * r2 + r3) * t * t * t)), z));
  }
  let g = new THREE.LatheGeometry(pts, seg);
  g.rotateX(Math.PI / 2);                 // lathe axis y -> z
  g.scale(sx, sy, 1);
  g.computeVertexNormals();
  g = g.toNonIndexed();
  if (paint) {
    // one colour per panel (the two triangles between neighbouring rings and meridians), chosen by
    // where the panel sits: z along the body, and `up` from -1 (keel) to 1 (roof) round it. Bands
    // of `up` follow the meridians, so their edges are clean lines.
    const p = g.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 6) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 6; k++) { x += p.getX(i + k) / 6; y += p.getY(i + k) / 6; z += p.getZ(i + k) / 6; }
      const c = paint(z, (y / sy) / (Math.hypot(x / sx, y / sy) || 1));
      for (let k = 0; k < 6; k++) col.set(c, (i + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  return g;
}
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)));
  return g.translate(x, y, z).toNonIndexed();
};
function tube(a, b, r, seg = 8) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2).toNonIndexed();
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function discTexture() {
  // what a spinning rotor looks like: a faint disc, denser towards the tips, with a few blade ghosts
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 127);
  g.addColorStop(0, 'rgba(30,30,32,0.4)'); g.addColorStop(0.08, 'rgba(30,30,32,0.07)'); g.addColorStop(0.8, 'rgba(30,30,32,0.12)');
  g.addColorStop(0.96, 'rgba(240,220,90,0.22)'); g.addColorStop(1, 'rgba(30,30,32,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(128, 128, 127, 0, 7); ctx.fill();
  ctx.translate(128, 128);
  for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); const s = ctx.createLinearGradient(0, -9, 0, 9); s.addColorStop(0, 'rgba(20,20,22,0)'); s.addColorStop(0.5, 'rgba(20,20,22,0.16)'); s.addColorStop(1, 'rgba(20,20,22,0)'); ctx.fillStyle = s; ctx.fillRect(8, -9, 116, 18); }
  return new THREE.CanvasTexture(c);
}
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function buildModel(night) {
  const lam = (o) => addSkyAmbient(new THREE.MeshLambertMaterial(o), { noLightMap: true });
  const cabinMat = lam({ vertexColors: true }), orange = lam({ color: 0xff6a12 }), dark = lam({ color: 0x33363b });
  const root = new THREE.Group();
  root.name = 'helicopter';
  // cabin: glazed nose, painted rear
  // cabin: one shell, painted by face - glazed nose and side windows, an orange waistline, dark belly
  const WHITE = [0.89, 0.87, 0.82], GLASS = [0.07, 0.1, 0.14], ORANGE = [1.0, 0.17, 0.02], BELLY = [0.1, 0.11, 0.12];
  const cabin = [[-2.1, 0.2], [-1.7, 0.42], [-1.0, 0.78], [-0.2, 0.96], [0.55, 0.98], [1.1, 0.9], [1.6, 0.68], [1.95, 0.4], [2.12, 0.0]];
  root.add(new THREE.Mesh(hull(cabin, 0.86, 0.9, 28, (z, up) => {
    if (z > 1.0 && up > -0.5) return GLASS;                                 // windscreen and chin window
    if (z > -0.5 && z <= 1.0 && up > 0.1 && up < 0.8) return (z > 0.2 && z < 0.34) ? WHITE : GLASS;   // side windows, with a door pillar
    if (up < -0.75) return BELLY;
    if (up > -0.45 && up < -0.2 && z <= 1.0) return ORANGE;
    return WHITE;
  }), cabinMat));
  // tail boom, fin and stabiliser
  root.add(new THREE.Mesh(mergeGeometries([
    hull([[-6.5, 0.085], [-4.0, 0.14], [-1.7, 0.26]], 1, 1, 10).translate(0, 0.32, 0),     // tail boom
    box(0.05, 1.25, 0.75, 0, 0.9, -6.25, -0.35),               // fin
    box(1.5, 0.05, 0.42, 0, 0.42, -5.3),                        // stabiliser
  ]), orange));
  root.add(new THREE.Mesh(mergeGeometries([
    hull([[-1.9, 0.12], [-1.3, 0.42], [-0.3, 0.5], [0.5, 0.36], [0.9, 0.1]], 1.0, 0.72, 12).translate(0, 0.95, 0),   // cowl
    new THREE.CylinderGeometry(0.07, 0.09, 0.5, 8).translate(0, 1.5, -0.1).toNonIndexed(),                            // mast
    new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10).translate(0, 1.75, -0.1).toNonIndexed(),                          // hub
    // skids and their struts
    ...[1, -1].flatMap((s) => [
      tube(V(s * 0.95, -1.28, -1.3), V(s * 0.95, -1.28, 1.5), 0.045),
      tube(V(s * 0.95, -1.28, 1.5), V(s * 0.95, -1.12, 1.85), 0.045),
      tube(V(s * 0.5, -0.78, 0.9), V(s * 0.95, -1.28, 0.9), 0.035),
      tube(V(s * 0.5, -0.78, -0.8), V(s * 0.95, -1.28, -0.8), 0.035),
    ]),
    // camera ball under the nose, on its mount
    new THREE.SphereGeometry(0.24, 12, 10).translate(0, -1.0, 1.35).toNonIndexed(),
    box(0.12, 0.3, 0.12, 0, -0.78, 1.35),
    new THREE.CylinderGeometry(0.05, 0.05, 0.22, 8).rotateZ(Math.PI / 2).translate(0.13, 0.95, -6.25).toNonIndexed(),   // tail rotor hub
  ]), dark));
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // rotors: real blades turning, inside the blur disc that the eye sees
  const disc = discTexture();
  const blurMat = new THREE.MeshBasicMaterial({ map: disc, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, color: night ? 0x2a2c33 : 0xffffff });
  const bladeMat = new THREE.MeshLambertMaterial({ color: 0x24262a, transparent: true, opacity: 0.55 });
  const main = new THREE.Group();
  main.position.set(0, 1.8, -0.1);
  main.add(new THREE.Mesh(new THREE.CircleGeometry(5.3, 40).rotateX(-Math.PI / 2), blurMat));
  main.add(new THREE.Mesh(mergeGeometries([0, 1, 2].map((i) => new THREE.BoxGeometry(5.2, 0.03, 0.26).translate(2.7, 0, 0).rotateY((i * 2 * Math.PI) / 3))), bladeMat));
  const tail = new THREE.Group();
  tail.position.set(0.22, 0.95, -6.25);
  tail.add(new THREE.Mesh(new THREE.CircleGeometry(0.95, 20).rotateY(Math.PI / 2), blurMat));
  tail.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.8, 0.14), bladeMat));
  root.add(main, tail);

  // lights: red to port (left), green to starboard, a white strobe on the tail, a red beacon on top
  const glow = glowTexture();
  const lamp = (x, y, z, color, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.position.set(x, y, z); s.scale.setScalar(size * (night ? 2.2 : 1));
    root.add(s);
    return s;
  };
  lamp(0.9, -0.2, 0.3, 0xff2010, 0.5); lamp(-0.9, -0.2, 0.3, 0x18ff40, 0.5);
  const strobe = lamp(0, 1.5, -6.45, 0xffffff, 1.1), beacon = lamp(0, 1.42, -1.2, 0xff2010, 0.9);
  return { root, main, tail, strobe, beacon };
}

export function createHelicopter(terrain, preset) {
  const m = buildModel(!!preset.night);
  const g = m.root;
  g.rotation.order = 'YXZ';
  const p = g.position, vel = new THREE.Vector3(), tgt = new THREE.Vector3(), dir = new THREE.Vector2(0, 1);
  let t = Math.random() * 100, yaw = 0, pitch = 0, roll = 0, placed = false;

  // where it wants to be, for a truck at `tp` travelling along `dir`
  function station(v) {
    const sp = Math.hypot(v.vel.x, v.vel.z);
    // direction of travel, turned slowly so the helicopter does not snap round with every slide
    const hx = sp > 3 ? v.vel.x / sp * Math.sign(v.speed || 1) : v.R[2], hz = sp > 3 ? v.vel.z / sp * Math.sign(v.speed || 1) : v.R[8];
    dir.x += (hx - dir.x) * 0.02; dir.y += (hz - dir.y) * 0.02; dir.normalize();
    const ahead = 62 + 26 * Math.sin(t * 0.11), side = 30 * Math.sin(t * 0.07 + 1), up = 26 + 5 * Math.sin(t * 0.19);
    tgt.set(v.pos.x + dir.x * ahead + dir.y * side, 0, v.pos.z + dir.y * ahead - dir.x * side);
    // above the truck's level, and well clear of whatever is below and just ahead of the helicopter
    const lead = 1.6;
    const ground = Math.max(terrain.heightAt(p.x, p.z), terrain.heightAt(p.x + vel.x * lead, p.z + vel.z * lead), terrain.heightAt(tgt.x, tgt.z));
    tgt.y = Math.max(v.pos.y + up, ground + 20);
  }

  // dt: seconds of world time; v: the truck. Returns nothing; the group is moved in place.
  function update(dt, v) {
    t += dt;
    station(v);
    if (!placed || p.distanceTo(tgt) > 350) { p.copy(tgt); vel.set(v.vel.x, 0, v.vel.z); placed = true; yaw = Math.atan2(dir.x, dir.y); }
    // follow as a critically damped spring on the station, which itself moves with the truck
    const W = 0.75, WY = 1.1;
    let ax = W * W * (tgt.x - p.x) + 2 * W * (v.vel.x - vel.x), az = W * W * (tgt.z - p.z) + 2 * W * (v.vel.z - vel.z);
    const am = Math.hypot(ax, az);
    if (am > 11) { ax *= 11 / am; az *= 11 / am; }
    const ay = Math.max(-6, Math.min(8, WY * WY * (tgt.y - p.y) - 2 * WY * vel.y));
    vel.x += ax * dt; vel.y += ay * dt; vel.z += az * dt;
    const hs = Math.hypot(vel.x, vel.z);
    if (hs > 68) { vel.x *= 68 / hs; vel.z *= 68 / hs; }           // about 245 km/h: as fast as such a machine goes
    p.x += vel.x * dt; p.y += vel.y * dt; p.z += vel.z * dt;
    const floor = terrain.heightAt(p.x, p.z) + 8;
    if (p.y < floor) { p.y = floor; if (vel.y < 0) vel.y = 0; }

    // attitude: nose along the flight path (towards the truck when hovering), down with speed, banked into turns
    const sp = Math.hypot(vel.x, vel.z);
    const toTruck = Math.atan2(v.pos.x - p.x, v.pos.z - p.z), along = Math.atan2(vel.x, vel.z);
    const k = Math.min(1, Math.max(0, (sp - 4) / 10));
    let want = toTruck + shortest(along - toTruck) * k * 0.8;
    yaw += shortest(want - yaw) * Math.min(1, 1.8 * dt);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const aF = ax * fx + az * fz, aL = ax * fz - az * fx, vF = vel.x * fx + vel.z * fz;
    pitch += (Math.max(-0.3, Math.min(0.38, 0.0055 * vF + 0.035 * aF)) - pitch) * Math.min(1, 2.5 * dt);
    roll += (Math.max(-0.5, Math.min(0.5, -0.05 * aL)) - roll) * Math.min(1, 2.5 * dt);
    g.rotation.set(pitch, yaw, roll);

    m.main.rotation.y -= 19 * dt; m.tail.rotation.x += 41 * dt;
    m.strobe.material.opacity = (t % 1.1) < 0.07 ? 1 : 0;
    m.beacon.material.opacity = 0.25 + 0.75 * Math.max(0, Math.sin(t * 5.2)) ** 6;
  }
  return { group: g, update };
}

function shortest(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
