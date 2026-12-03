// The truck as it is drawn. The physics moves in steps of its own (240 a second) and the screen
// shows frames when it likes, so the steps that fall within a frame are not the same number every
// time: 1 or 2 on a 144 Hz screen, 3 or 4 at 75 Hz, and at 60 Hz, where 4 would fit, now and then a
// run of 3s and 5s, because Firefox's frame times wander by 0.7 ms. Drawn as it is after the last
// step, the truck and with it the whole view moves by that much too little or too much from one
// frame to the next. So what is drawn is a point between the last two steps, as far along as the
// frame's clock is past the last one: one step (4 ms) behind the clock, and even. DOM-free.
//
// `truck` reads like the Vehicle (everything not set here comes from it, the methods that use its
// pose work on the drawn one) and is for looking at only: the physics never sees it.
const WHEEL = ['cx', 'cy', 'cz', 'compVis', 'steer', 'spin'];
const CONTACT_POINT = 3;                    // the first three of those

export class DrawnTruck {
  constructor(vehicle) {
    this.vehicle = vehicle;
    const t = (this.truck = Object.create(vehicle));
    t.pos = { ...vehicle.pos }; t.vel = { ...vehicle.vel }; t.quat = { ...vehicle.quat };
    t.R = new Float64Array(9);
    t.wheels = vehicle.wheels.map((w) => Object.create(w));
    this.was = {                            // the physics as it was before the last step
      resets: -1, pos: { ...vehicle.pos }, vel: { ...vehicle.vel }, quat: { ...vehicle.quat },
      wheels: vehicle.wheels.map(() => ({ contact: false, v: new Float64Array(WHEEL.length) })),
    };
    this.update(1);
  }

  // Call before every physics step.
  beforeStep() {
    const v = this.vehicle, was = this.was;
    Object.assign(was.pos, v.pos); Object.assign(was.vel, v.vel); Object.assign(was.quat, v.quat);
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i], ww = was.wheels[i];
      ww.contact = w.contact;
      for (let k = 0; k < WHEEL.length; k++) ww.v[k] = w[WHEEL[k]];
    }
    was.resets = v.resets;
  }

  // Call once a frame, after its steps. f: how far the clock is past the last step (0 to 1 steps).
  update(f) {
    const v = this.vehicle, t = this.truck, was = this.was;
    // put somewhere else since (reset to the track, a new race): nothing to blend from
    if (was.resets !== v.resets || !(f < 1)) f = 1;
    for (const key of ['pos', 'vel']) {
      const a = was[key], b = v[key], o = t[key];
      o.x = a.x + (b.x - a.x) * f; o.y = a.y + (b.y - a.y) * f; o.z = a.z + (b.z - a.z) * f;
    }
    const a = was.quat, b = v.quat, q = t.quat;
    const g = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? f - 1 : 1 - f;     // the short way round
    q.x = a.x * g + b.x * f; q.y = a.y * g + b.y * f; q.z = a.z * g + b.z * f; q.w = a.w * g + b.w * f;
    const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    q.x /= l; q.y /= l; q.z /= l; q.w /= l;
    t._updateBasis();
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i], ww = was.wheels[i], o = t.wheels[i];
      for (let k = 0; k < WHEEL.length; k++) {
        // (a wheel that has just landed had its last contact point where it took off)
        const from = k < CONTACT_POINT && !ww.contact ? w[WHEEL[k]] : ww.v[k];
        o[WHEEL[k]] = from + (w[WHEEL[k]] - from) * f;
      }
    }
  }
}
