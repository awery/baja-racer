// Third-person chase camera with a little lag, speed-dependent FOV and impact shake.
// `lookTarget` swings it around the truck (side and front views) while a look control is held.
// Also the bumper camera, bolted to the truck's nose.
import * as THREE from 'three';

const MODES = [
  { name: 'Chase', dist: 7.4, height: 2.5, look: 1.1, fov: 60 },
  { name: 'Far chase', dist: 11.5, height: 3.9, look: 1.0, fov: 58 },
  { name: 'Low', dist: 5.6, height: 1.25, look: 0.95, fov: 66 },
  { name: 'Bumper', bumper: true },
  { name: 'Helicopter', heli: true },
];

export class ChaseCamera {
  constructor(camera, terrain) {
    this.camera = camera; this.terrain = terrain;
    this.mode = 0;
    this.yaw = 0;
    this.orbit = 0;               // current angle round the truck: 0 behind, + towards its left side, PI in front
    this.lookTarget = 0;          // where the look controls want it
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.shake = 0;
    this.time = 0;
    this.snap = true;
    this._t = new THREE.Vector3();
    this.heliT = 0;               // helicopter shot: clock for its slow drift, and its eased aim point
    this.heliAim = new THREE.Vector3();
    this.bDir = new THREE.Vector3();  // bumper camera: its eased view direction and up
    this.bUp = new THREE.Vector3();
    this.bBack = false;               // whether it is the view back from the tail
  }

  get modeName() { return MODES[this.mode].name; }
  get onBumper() { return !!MODES[this.mode].bumper; }
  nextMode() { this.mode = (this.mode + 1) % MODES.length; if (MODES[this.mode].bumper) this.snap = true; }
  reset() { this.snap = true; this.orbit = 0; }

  // Helicopter shot: high and well back on a long lens, floating after its station instead of
  // being pinned to it. `drift` is how far it swings from one side of the truck's tail to the
  // other (radians), `offset` turns the camera so the truck sits right of centre (the menu uses
  // both; while driving it stays behind the truck, and the look controls still swing it round).
  helicopter(dt, v, { drift = 0.25, offset = 0 } = {}) {
    this.heliT += dt;
    const t = this.heliT, p = v.pos, terrain = this.terrain, cam = this.camera;
    const od = this.lookTarget - this.orbit;
    this.orbit += Math.sign(od) * Math.min(Math.abs(od), Math.max(1.5, Math.abs(od) * 7) * dt);
    const a = v.heading + Math.PI + Math.sin(t * 0.09) * drift - this.orbit;
    const r = 60 + Math.sin(t * 0.06) * 10;
    const cx = p.x + Math.sin(a) * r, cz = p.z + Math.cos(a) * r;
    let cy = Math.max(p.y + 19 + Math.sin(t * 0.11) * 5, terrain.heightAt(cx, cz) + 10);
    // stay above anything between the helicopter and the truck (a mesa, a ridge)
    for (let k = 1; k < 6; k++) {
      const f = k / 6, gx = cx + (p.x - cx) * f, gz = cz + (p.z - cz) * f;
      const need = (terrain.heightAt(gx, gz) + 4 - (p.y + 1) * f) / (1 - f);
      if (need > cy) cy = need;
    }
    const snap = this.snap;
    cam.position.lerp(this._t.set(cx, cy, cz), snap ? 1 : Math.min(1, 1.1 * dt));
    // aim a little ahead of the truck, and ease the aim so the picture does not twitch
    this._t.set(p.x + v.vel.x * 0.5, p.y + 0.4, p.z + v.vel.z * 0.5);
    if (snap) this.heliAim.copy(this._t); else this.heliAim.lerp(this._t, Math.min(1, 4 * dt));
    cam.lookAt(this.heliAim);
    if (offset) cam.rotateY(offset);
    if (Math.abs(cam.fov - 36) > 0.05) { cam.fov = snap ? 36 : cam.fov + (36 - cam.fov) * Math.min(1, 3 * dt); cam.updateProjectionMatrix(); }
    // keep the chase camera's own state in step, so switching back to it is smooth
    this.yaw = v.heading; this.pos.copy(cam.position); this.look.copy(this.heliAim);
    this.snap = false;
  }

  // Bumper camera: just ahead of the front bumper, so none of the truck is in the picture. Its
  // position is rigid (any lag at speed would put it inside the truck); its direction and roll
  // follow the body through a light filter, which keeps the pitching on whoops and landings and
  // takes out the physics' frame-to-frame jitter. The look keys turn it to either side; the
  // front view (B) becomes the view back from the tail.
  bumper(dt, v) {
    this.time += dt;
    const R = v.R, p = v.pos, cam = this.camera;
    const back = Math.abs(this.lookTarget) > 2;
    // a cut, not a swing: the filter would turn the view through the truck and over the vertical
    if (back !== this.bBack) { this.bBack = back; this.snap = true; }
    const side = back ? 0 : this.lookTarget;
    const od = side - this.orbit;
    this.orbit += Math.sign(od) * Math.min(Math.abs(od), Math.max(1.5, Math.abs(od) * 7) * dt);
    // mount point in the body frame (+x left, +y up, +z forward, origin at the centre of gravity);
    // turned to a side it moves out to that corner of the bumper, clear of the lamps
    const mx = back ? 0 : 0.8 * Math.sin(this.orbit), my = back ? 0.5 : 0.16, mz = back ? -2.95 : 3.0;
    cam.position.set(
      p.x + R[0] * mx + R[1] * my + R[2] * mz,
      p.y + R[3] * mx + R[4] * my + R[5] * mz,
      p.z + R[6] * mx + R[7] * my + R[8] * mz);
    const ground = this.terrain.heightAt(cam.position.x, cam.position.z) + 0.3;
    if (cam.position.y < ground) cam.position.y = ground;
    // the direction it looks in, turned about the body's up axis
    const a = back ? Math.PI : this.orbit, sa = Math.sin(a), ca = Math.cos(a);
    this._t.set(R[0] * sa + R[2] * ca, R[3] * sa + R[5] * ca, R[6] * sa + R[8] * ca);
    const k = this.snap ? 1 : Math.min(1, 25 * dt);
    this.bDir.lerp(this._t, k).normalize();
    this.bUp.lerp(this._t.set(R[1], R[4], R[7]), k).normalize();
    // a jolt on hard landings, which the body's own motion is too smooth to carry
    this.shake = Math.max(this.shake * Math.exp(-6 * dt), Math.min(1, v.impact * 0.35 + v.hit * 0.08));
    const t = this.time, amp = this.shake * 0.03;
    this._t.copy(cam.position).add(this.bDir);
    this._t.y += (Math.sin(t * 53.3 + 0.7) + Math.sin(t * 29.9)) * 0.5 * amp;
    cam.up.copy(this.bUp);
    cam.lookAt(this._t);
    cam.up.set(0, 1, 0);
    const speed = Math.hypot(v.vel.x, v.vel.z);
    const fov = 64 + Math.min(10, speed * 0.2);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = this.snap ? fov : cam.fov + (fov - cam.fov) * Math.min(1, 3 * dt); cam.updateProjectionMatrix(); }
    // keep the chase camera's own state in step, so switching on to it does not swoop
    this.yaw = v.heading; this.pos.copy(cam.position); this.look.set(p.x, p.y + 1, p.z);
    this.snap = false;
  }

  update(dt, v) {
    const M = MODES[this.mode];
    if (M.heli) { this.helicopter(dt, v); return; }
    if (M.bumper) { this.bumper(dt, v); return; }
    this.time += dt;
    const p = v.pos;
    const speed = Math.hypot(v.vel.x, v.vel.z);
    // follow a blend of where the truck points and where it is going
    let hx = v.R[2], hz = v.R[8];
    if (speed > 4) {
      const k = Math.min(0.6, (speed - 4) / 30);
      const dir = v.speed >= 0 ? 1 : -1;
      hx = hx * (1 - k) + (v.vel.x / speed) * k * dir; hz = hz * (1 - k) + (v.vel.z / speed) * k * dir;
    }
    const targetYaw = Math.atan2(hx, hz);
    if (this.snap) this.yaw = targetYaw;
    let dy = targetYaw - this.yaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    this.yaw += dy * Math.min(1, 4.2 * dt);

    // swing round the truck; no wrap-around, so the front view returns the way it came
    const od = this.lookTarget - this.orbit;
    this.orbit += Math.sign(od) * Math.min(Math.abs(od), Math.max(1.5, Math.abs(od) * 7) * dt);
    const camYaw = this.yaw - this.orbit;
    const dist = M.dist + Math.min(2.2, speed * 0.04);
    const tx = p.x - Math.sin(camYaw) * dist, tz = p.z - Math.cos(camYaw) * dist;
    let ty = p.y + M.height - 0.95 + 0.35;
    const ground = this.terrain.heightAt(tx, tz) + 0.7;
    if (ty < ground) ty = ground;
    if (this.snap) { this.pos.set(tx, ty, tz); this.look.set(p.x, p.y + M.look, p.z); }
    this.pos.x = tx; this.pos.z = tz;
    this.pos.y += (ty - this.pos.y) * Math.min(1, 5 * dt);
    if (this.pos.y < ground) this.pos.y = ground;
    // aim a little ahead of the truck when behind it, at the truck itself from the side or front
    const lead = 2.5 * Math.max(0, Math.cos(this.orbit));
    this._t.set(p.x + Math.sin(this.yaw) * lead, p.y + M.look, p.z + Math.cos(this.yaw) * lead);
    this.look.lerp(this._t, Math.min(1, 9 * dt));
    this.look.x = this._t.x; this.look.z = this._t.z;

    // shake: impacts + a little high-speed buzz
    this.shake = Math.max(this.shake * Math.exp(-5 * dt), Math.min(1, v.impact * 0.35 + v.hit * 0.08));
    const buzz = Math.min(1, speed / 55) * (v.groundedWheels > 0 ? 0.012 + 0.03 * v.surfaceOff : 0);
    const amp = this.shake * 0.22 + buzz;
    const t = this.time;
    const sx = (Math.sin(t * 47.1) + Math.sin(t * 31.7 + 1.3)) * 0.5 * amp;
    const sy = (Math.sin(t * 53.3 + 0.7) + Math.sin(t * 29.9)) * 0.5 * amp;

    const cam = this.camera;
    cam.position.copy(this.pos);
    cam.position.y += sy;
    cam.position.x += Math.cos(camYaw) * sx; cam.position.z -= Math.sin(camYaw) * sx;
    cam.lookAt(this.look);
    const fov = M.fov + Math.min(14, speed * 0.26);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, 3 * dt); cam.updateProjectionMatrix(); }
    this.snap = false;
  }
}
