// Simple centreline-following driver. Used for the attract mode and for headless tests.
import { clamp } from './noise.js';

export class Autopilot {
  constructor(track, opts = {}) {
    this.track = track;
    this.hint = -1;
    this.aLat = opts.aLat ?? 9.0;       // lateral acceleration budget (m/s^2)
    this.aLatPaved = opts.aLatPaved;    // the same on tarmac, where there is more grip (optional)
    this.vMax = opts.vMax ?? 52;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.done = false;                  // a stage's autopilot has reached the end of the road
    this._near = {}; this._t = {};
  }

  update(vehicle) {
    const tr = this.track, p = vehicle.pos;
    const near = tr.nearest(p.x, p.z, this.hint, this._near);
    this.hint = near.i;
    this.input.handbrake = false;
    const v = Math.max(0, vehicle.speed);
    const look = 9 + 0.6 * v;
    const t = tr.sample(near.s + look, this._t);
    const dx = t.x - p.x, dz = t.z - p.z;
    const dl = Math.hypot(dx, dz) || 1;
    const fx = vehicle.R[2], fz = vehicle.R[8];
    const fl = Math.hypot(fx, fz) || 1;
    const sinA = (fz * dx - fx * dz) / (dl * fl);
    const cosA = (fx * dx + fz * dz) / (dl * fl);
    const ang = Math.atan2(sinA, cosA);
    // pure pursuit: curvature = 2 sin(a) / L, converted to a steering fraction
    const wantCurv = (2 * Math.sin(ang)) / dl;
    const steerAngle = Math.atan(wantCurv * vehicle.spec.wheelbase) * (1.15 + v * v / 900);
    // normalise against the speed-dependent lock
    const s = vehicle.spec;
    const k = Math.min(1, Math.max(0, (Math.abs(vehicle.speed) - 2) / 46));
    const lock = s.maxSteerLow + (s.maxSteerHigh - s.maxSteerLow) * (k * k * (3 - 2 * k));
    this.input.steer = clamp(steerAngle / lock, -1, 1);

    const kappa = tr.maxCurvature(near.s + 4, 14 + v * 1.9);
    // (tarmac's budget only where the truck is on it and the bends it is braking for are too)
    const aLat = this.aLatPaved && tr.pavedAt(near.s) > 0.5 && tr.pavedAt(near.s + 18 + v * 1.9) > 0.5 ? this.aLatPaved : this.aLat;
    let vT = Math.min(this.vMax, Math.sqrt(aLat / Math.max(kappa, 1e-4)));
    if (Math.abs(ang) > 0.5) vT = Math.min(vT, 12);
    if (tr.open) {
      // a stage ends: slow for the end of the road and stop there
      const left = tr.length - 35 - near.s;
      this.done = left <= 0;
      // (on the handbrake alone: the foot brake below walking pace selects reverse, and the game
      // reads the driver once a frame for several physics steps, so it would always get there)
      if (this.done) { this.input.throttle = 0; this.input.brake = 0; this.input.steer = 0; this.input.handbrake = true; return this.input; }
      vT = Math.min(vT, Math.sqrt(2 * 5 * left) + 2);
    }
    if (v < vT - 1) { this.input.throttle = 1; this.input.brake = 0; }
    else if (v > vT + 2) { this.input.throttle = 0; this.input.brake = clamp((v - vT) / 7, 0.15, 1); }
    else { this.input.throttle = 0.45; this.input.brake = 0; }
    return this.input;
  }
}
