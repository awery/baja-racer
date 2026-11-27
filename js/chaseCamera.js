// Third-person chase camera with a little lag, speed-dependent FOV and impact shake.
// `lookTarget` swings it around the truck (side and front views) while a look control is held.
import * as THREE from 'three';

const MODES = [
  { name: 'Chase', dist: 7.4, height: 2.5, look: 1.1, fov: 60 },
  { name: 'Far chase', dist: 11.5, height: 3.9, look: 1.0, fov: 58 },
  { name: 'Low', dist: 5.6, height: 1.25, look: 0.95, fov: 66 },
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
  }

  get modeName() { return MODES[this.mode].name; }
  nextMode() { this.mode = (this.mode + 1) % MODES.length; }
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

  update(dt, v) {
    const M = MODES[this.mode];
    if (M.heli) { this.helicopter(dt, v); return; }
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
