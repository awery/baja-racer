// Third-person chase camera with a little lag, speed-dependent FOV and impact shake.
import * as THREE from 'three';

const MODES = [
  { name: 'Chase', dist: 7.4, height: 2.5, look: 1.1, fov: 60 },
  { name: 'Far chase', dist: 11.5, height: 3.9, look: 1.0, fov: 58 },
  { name: 'Low', dist: 5.6, height: 1.25, look: 0.95, fov: 66 },
];

export class ChaseCamera {
  constructor(camera, terrain) {
    this.camera = camera; this.terrain = terrain;
    this.mode = 0;
    this.yaw = 0;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.shake = 0;
    this.time = 0;
    this.snap = true;
    this._t = new THREE.Vector3();
  }

  get modeName() { return MODES[this.mode].name; }
  nextMode() { this.mode = (this.mode + 1) % MODES.length; }
  reset() { this.snap = true; }

  update(dt, v) {
    const M = MODES[this.mode];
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

    const dist = M.dist + Math.min(2.2, speed * 0.04);
    const tx = p.x - Math.sin(this.yaw) * dist, tz = p.z - Math.cos(this.yaw) * dist;
    let ty = p.y + M.height - 0.95 + 0.35;
    const ground = this.terrain.heightAt(tx, tz) + 0.7;
    if (ty < ground) ty = ground;
    if (this.snap) { this.pos.set(tx, ty, tz); this.look.set(p.x, p.y + M.look, p.z); }
    this.pos.x = tx; this.pos.z = tz;
    this.pos.y += (ty - this.pos.y) * Math.min(1, 5 * dt);
    if (this.pos.y < ground) this.pos.y = ground;
    this._t.set(p.x + Math.sin(this.yaw) * 2.5, p.y + M.look, p.z + Math.cos(this.yaw) * 2.5);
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
    cam.position.x += Math.cos(this.yaw) * sx; cam.position.z -= Math.sin(this.yaw) * sx;
    cam.lookAt(this.look);
    const fov = M.fov + Math.min(14, speed * 0.26);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, 3 * dt); cam.updateProjectionMatrix(); }
    this.snap = false;
  }
}
