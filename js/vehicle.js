// Trophy-truck physics: one rigid body, four ray-cast suspension corners, an arcade-leaning
// tyre model and chassis contact points. DOM-free so it can be tested in node.
//
// Body frame: +x = left, +y = up, +z = forward. Origin at the centre of gravity.
import { clamp, lerp, smoothstep } from './noise.js';

const G = 9.81;

export const SPEC = {
  mass: 2000,
  inertia: [4300, 3700, 1700],          // about body x (pitch), y (yaw), z (roll)
  cgHeight: 0.95,                        // above ground at rest
  wheelRadius: 0.5,
  wheelWidth: 0.36,
  wheelbase: 3.2,
  trackWidth: 2.08,
  // suspension corners: hardpoint (body frame), total travel, droop below ride height
  front: { z: 1.62, x: 1.04, hy: 0.12, travel: 0.50, droop: 0.2, k: 21000, cBump: 2500, cReb: 4300, arb: 9000 },
  rear: { z: -1.58, x: 1.04, hy: 0.16, travel: 0.68, droop: 0.27, k: 17000, cBump: 2300, cReb: 3900, arb: 4500 },
  maxSteerLow: 0.56, maxSteerHigh: 0.12,
  power: 440000, maxDrive: 15500, brakeForce: 30000,
  frontDrive: 0.3,                       // share of drive torque sent to the front axle
  tyrePressure: 22,                      // psi
  tyreCarcass: 24000, tyrePerPsi: 5700,  // tyre vertical rate (N/m) = carcass + per psi
  tyreSquash: [-0.03, 0.09],             // tyre squash beyond the stock tyre's (m): most a hard
                                         // tyre holds the truck up, and an aired-down one gives
                                         // before its rim meets the ground
  dragCoef: 3.0, downforce: 1.5,
  gearTop: [0, 17, 28, 39, 50, 63],     // m/s at the redline in each gear
  finalDrive: 3.73,                      // axle ratio the gear speeds above are for
  lowRange: 2.72,                        // transfer case low range (Proving Ground)
  redline: 7200, idle: 1300,
};

// Differentials: open (equal drive to both wheels, so the one with less grip sets it), limited-slip
// (stock: each wheel gets half and keeps what it can use) and locked (both wheels turn together).
export const DIFF_OPEN = 0, DIFF_LSD = 1, DIFF_LOCKED = 2;

// What the setup panel can change, as multipliers of SPEC (rideHeight in metres, frontDrive as
// the share of drive sent to the front axle, pressure in psi, finalDrive as the axle ratio, the
// diffs as DIFF_*, aids 1 or 0). At these stock values applySetup() changes nothing.
export const STOCK_SETUP = {
  springs: 1, damping: 1, rideHeight: 0, antiRoll: 1, power: 1, frontDrive: SPEC.frontDrive, grip: 1, pressure: SPEC.tyrePressure,
  finalDrive: SPEC.finalDrive, frontDiff: DIFF_LSD, rearDiff: DIFF_LSD, aids: 1,
};

// Tarmac (a course's paved stretches): the tyre's grip there, whatever the ground is around it,
// and how much freer it rolls than on packed dirt. Knobbly off-road tyres: more grip than on dirt,
// but nothing like a road tyre's.
const TARMAC_MU = 1.35, TARMAC_ROLL = 0.6;

const SLIDE_LOSS = 0.6;                  // share of its side grip a fully spun-up tyre loses (aid off)

// Points on the body that can touch the ground (body frame)
const BODY_POINTS = [
  [0.82, -0.2, 2.62], [-0.82, -0.2, 2.62], [0.86, -0.38, 1.9], [-0.86, -0.38, 1.9],
  [0.9, -0.42, 0.2], [-0.9, -0.42, 0.2], [0.86, -0.36, -1.9], [-0.86, -0.36, -1.9],
  [0.8, -0.1, -2.62], [-0.8, -0.1, -2.62],
  [0.68, 0.98, 0.55], [-0.68, 0.98, 0.55], [0.68, 0.98, -0.75], [-0.68, 0.98, -0.75],
  [0.9, 0.36, 2.3], [-0.9, 0.36, 2.3], [0.9, 0.5, -2.5], [-0.9, 0.5, -2.5],
  [1.24, -0.25, 1.62], [-1.24, -0.25, 1.62], [1.24, -0.25, -1.58], [-1.24, -0.25, -1.58],
];

// Spheres used against solid scenery (body frame z offsets, radius)
const HULL = [[2.05, 0.95], [0.9, 1.0], [-0.4, 1.0], [-1.9, 0.95]];

function makeWheel(cfg, side, front) {
  const staticLoad = 0; // filled in below
  return {
    front, driven: true, side,
    hx: cfg.x * side, hy: cfg.hy, hz: cfg.z,
    travel: cfg.travel, k: cfg.k, cBump: cfg.cBump, cReb: cfg.cReb, f0: 0, tMax: 0, staticLoad,
    // state
    comp: 0, compVis: 0, contact: false, load: 0, steer: 0,
    spin: 0, omega: 0, slipLat: 0, slipLong: 0, spinning: false, locked: false,
    cx: 0, cy: 0, cz: 0,            // contact point (world)
    nx: 0, ny: 1, nz: 0,            // ground normal
    avail: 0, vlong: 0,             // drive force the tyre can take, and its rolling speed (for the diffs)
    off: 0, playa: 0,               // surface under the wheel
    sand: 0, mud: 0, water: 0,      // soft sand / mud (0..1), depth of water (m)
    paved: 0,                       // tarmac under the wheel (0..1)
    fs: 0,
    defl: 0,                        // tyre squash beyond the stock tyre's (m; < 0 when pumped up)
    under: false,                   // the ground under the hub, not ahead or behind, holds the wheel
  };
}

export class Vehicle {
  constructor(terrain) {
    this.terrain = terrain;
    this.spec = SPEC;
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.quat = { x: 0, y: 0, z: 0, w: 1 };
    this.angVel = { x: 0, y: 0, z: 0 };
    this.R = new Float64Array(9);
    this.wheels = [
      makeWheel(SPEC.front, 1, true), makeWheel(SPEC.front, -1, true),
      makeWheel(SPEC.rear, 1, false), makeWheel(SPEC.rear, -1, false),
    ];
    // static loads, preload and geometry
    const wb = SPEC.front.z - SPEC.rear.z;
    const frontShare = -SPEC.rear.z / wb;
    for (const w of this.wheels) {
      const cfg = w.front ? SPEC.front : SPEC.rear;
      w.staticLoad = (SPEC.mass * G * (w.front ? frontShare : 1 - frontShare)) / 2;
      w.f0 = w.staticLoad - w.k * cfg.droop;
      const tStatic = w.hy + SPEC.cgHeight - SPEC.wheelRadius;   // hardpoint -> wheel centre at ride height
      w.tMax = tStatic + cfg.droop;
      w.comp = w.compVis = cfg.droop;
    }
    this.lowRange = false;
    this.applySetup(STOCK_SETUP);
    this.colliders = null;        // optional spatial hash of solid scenery
    this.steer = 0;               // current steering angle (rad, + = left)
    this.gear = 1;
    this.rpm = SPEC.idle;
    this.shiftTimer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.speed = 0;               // m/s, signed along forward
    this.airTime = 0;
    this.groundedWheels = 4;
    this.impact = 0;              // strongest suspension/body hit this step (N), decays
    this.rimHit = 0;              // strongest rim strike (m the tyre would have squashed more), decays
    this.hit = 0;                 // scenery collision strength (m/s), decays
    this.upsideDownTime = 0;
    this.surfaceOff = 0;
    this.surfacePaved = 0;        // share of the wheels on the ground that are on tarmac
    this.resets = 0;              // times it was put somewhere: the drawn truck does not glide there
    this._n = { x: 0, y: 1, z: 0 };
    this._surf = { lat: 0, off: 0, playa: 0 };
    this._updateBasis();
  }

  // Change the truck's setup; takes effect at once, also while driving. Springs, damping and
  // anti-roll scale the stock rates; ride height moves the point of the travel the truck rests
  // at (the travel itself and the fully extended length stay the same).
  applySetup(s) {
    const u = (this.setup = { ...STOCK_SETUP, ...s });
    for (const w of this.wheels) {
      const cfg = w.front ? SPEC.front : SPEC.rear;
      w.k = cfg.k * u.springs;
      w.cBump = cfg.cBump * u.damping; w.cReb = cfg.cReb * u.damping;
      w.rest = cfg.droop - u.rideHeight;             // suspension compression at rest
      w.f0 = w.staticLoad - w.k * w.rest;
    }
    this.arbK = u.antiRoll; this.powerK = u.power; this.gripK = u.grip; this.frontDrive = u.frontDrive;
    // Tyre pressure. Aired down, the footprint grows: the tyre floats on sand and mud instead of
    // digging in, but its sidewalls flex (lazier steering, a little less grip on hard ground at
    // the limit) and it rolls harder. Pumped up, it is sharp and free-rolling on hard ground but
    // sinks in soft ground and has less to grip with on loose dirt. Every factor is exactly 1 at
    // stock, so nothing moves on the race courses.
    const p = u.pressure / SPEC.tyrePressure;
    this.sinkK = p ** 0.8;                                 // how far sand and mud give under the tyre
    this.ploughSandK = p ** 1.1; this.ploughMudK = p ** 0.25;
    this.sandLoss = 0.22 * p ** 0.8; this.mudLoss = 0.5 * p ** 0.2;
    this.slipK = p ** -0.35;                               // slip angle at peak side force
    this.hardGripK = 1 - 0.07 * Math.max(0, 1 - p);
    this.looseGripK = 1 - 0.1 * Math.max(0, p - 1);
    this.rollK = p ** -0.6;
    // The tyre as a spring under the suspension. The stock truck treats its tyres as rigid (their
    // give is part of its spring rates), so only the difference from the stock tyre's compliance
    // is modelled: zero at stock, positive aired down (softer, sits lower), negative pumped up.
    const kt = (psi) => SPEC.tyreCarcass + SPEC.tyrePerPsi * psi;
    this.tyreC = u.pressure === SPEC.tyrePressure ? 0 : 1 / kt(u.pressure) - 1 / kt(SPEC.tyrePressure);
    this.tyreK = kt(u.pressure);
    // Load past which the difference from the stock tyre stops growing: aired down, the rim
    // meets the ground and takes the hit. (The suspension's loads in a hard hit are arcade-high;
    // these limits keep the squash to what a tyre has.)
    // Final drive, relative to stock: shorter (> 1) multiplies the drive the engine can put down
    // below its power limit and divides every gear's speed. The rev limiter only matters when top
    // gear runs out before the air does, so the stock truck (which tops out below its redline)
    // never meets it.
    this.gearK = u.finalDrive / SPEC.finalDrive;
    this._gearing();
    this.frontDiff = u.frontDiff; this.rearDiff = u.rearDiff;
    // The stability aid (stock: on) is two things: the yaw correction in step(), and spinning
    // wheels keeping their side grip. Off, the truck slides as far as it is driven to and
    // wheelspin breaks the driven axle loose, which is what a power slide or a drift needs.
    this.aids = u.aids !== 0;
    this.rimF = this.tyreC > 0 ? SPEC.tyreSquash[1] / this.tyreC : this.tyreC < 0 ? SPEC.tyreSquash[0] / this.tyreC : Infinity;
  }

  // Transfer case: low range multiplies the whole drivetrain's ratio. Only shift it near a stop.
  setLowRange(on) { this.lowRange = !!on; this._gearing(); }

  _gearing() {
    this.driveK = this.gearK * (this.lowRange ? SPEC.lowRange : 1);
    this.gearTop = SPEC.gearTop.map((v) => v / this.driveK);
  }

  reset(x, z, heading, speed = 0) {
    this.resets++;
    const y = this.terrain.heightAt(x, z) + SPEC.cgHeight + 0.06 + this.setup.rideHeight;
    this.pos.x = x; this.pos.y = y; this.pos.z = z;
    // align with the ground slope
    const n = this.terrain.normalAt(x, z, this._n);
    const fx = Math.sin(heading), fz = Math.cos(heading);
    // forward projected on the ground plane
    let d = fx * n.x + fz * n.z;
    let bzx = fx - n.x * d, bzy = -n.y * d, bzz = fz - n.z * d;
    const l = Math.hypot(bzx, bzy, bzz); bzx /= l; bzy /= l; bzz /= l;
    // left = up x forward
    const bxx = n.y * bzz - n.z * bzy, bxy = n.z * bzx - n.x * bzz, bxz = n.x * bzy - n.y * bzx;
    quatFromBasis(this.quat, bxx, bxy, bxz, n.x, n.y, n.z, bzx, bzy, bzz);
    this.vel.x = bzx * speed; this.vel.y = bzy * speed; this.vel.z = bzz * speed;
    this.angVel.x = this.angVel.y = this.angVel.z = 0;
    this.steer = 0; this.gear = 1; this.rpm = SPEC.idle; this.shiftTimer = 0;
    this.airTime = 0; this.impact = 0; this.hit = 0; this.rimHit = 0; this.upsideDownTime = 0;
    for (const w of this.wheels) {
      w.comp = w.compVis = w.rest;
      w.omega = speed / SPEC.wheelRadius; w.contact = true; w.steer = 0;
    }
    this._updateBasis();
  }

  _updateBasis() {
    const q = this.quat, R = this.R;
    const x = q.x, y = q.y, z = q.z, w = q.w;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
    R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
    R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
  }

  // body -> world for a local point
  localToWorld(lx, ly, lz, out) {
    const R = this.R, p = this.pos;
    out.x = p.x + R[0] * lx + R[1] * ly + R[2] * lz;
    out.y = p.y + R[3] * lx + R[4] * ly + R[5] * lz;
    out.z = p.z + R[6] * lx + R[7] * ly + R[8] * lz;
    return out;
  }

  get heading() { return Math.atan2(this.R[2], this.R[8]); }
  get upY() { return this.R[4]; }

  // One physics step. input: { throttle 0..1, brake 0..1, steer -1..1 (+ = left), handbrake }
  step(dt, input) {
    const S = SPEC, T = this.terrain, R = this.R;
    const pos = this.pos, vel = this.vel, av = this.angVel;
    const m = S.mass;
    const bxx = R[0], bxy = R[3], bxz = R[6];     // left
    const byx = R[1], byy = R[4], byz = R[7];     // up
    const bzx = R[2], bzy = R[5], bzz = R[8];     // forward

    let Fx = 0, Fy = -m * G, Fz = 0;
    let Tx = 0, Ty = 0, Tz = 0;

    const vf = vel.x * bzx + vel.y * bzy + vel.z * bzz;
    const speedAbs = Math.hypot(vel.x, vel.y, vel.z);
    this.speed = vf;

    // ---- driver inputs -> drive / brake / steering --------------------------------
    let thr = clamp(input.throttle || 0, 0, 1), brk = clamp(input.brake || 0, 0, 1);
    const hand = !!input.handbrake;
    if (this.gear >= 1) {
      if (vf < 1.0 && brk > 0.2 && thr < 0.05) this.gear = -1;
    } else if (vf > -1.0 && thr > 0.2 && brk < 0.05) this.gear = 1;
    let drive = 0, brakeIn = 0;
    if (this.gear >= 1) {
      brakeIn = brk;
      const tq = 0.84 + 0.16 * Math.sin(Math.PI * clamp((this.rpm - 2200) / 5200, 0, 1));
      drive = thr * Math.min(S.maxDrive * this.powerK * this.driveK, (S.power * this.powerK) / Math.max(Math.abs(vf), 1)) * tq;
      if (this.shiftTimer > 0) drive *= 0.3;
      if (this.driveK !== 1 && this.gear === 5) drive *= clamp((S.redline + 100 - this.rpm) / 250, 0, 1);   // rev limiter
      if (this.lowRange) {
        // off the throttle in low range the engine holds the wheels near its idle speed in this
        // gear: the torque converter creeps the truck along below it, and above it the engine
        // brakes, which holds the truck back on a descent. A truck rolling backwards against the
        // gear drives the converter the wrong way, which resists harder the faster it rolls: it
        // comes back down a slope it cannot climb at a crawl, not in free fall.
        const vIdle = (this.gearTop[this.gear] * S.idle) / S.redline;
        drive += (1 - thr) * clamp(3000 * (vIdle - vf), -9000, Math.min(9000, 2500 + 3000 * Math.max(0, -vf)));
      }
    } else {
      brakeIn = thr;
      drive = -brk * 9000 * Math.min(this.driveK, 2) * clamp(1 - (-vf) / (14 / this.driveK), 0, 1);
      if (this.lowRange) {
        // the same in reverse, mirrored: it creeps backwards at idle, the engine holds it to that
        // when it backs down a slope, and rolling forwards against the gear is resisted
        const vIdle = ((14 / this.driveK) * S.idle) / S.redline;
        drive += (1 - brk) * clamp(3000 * (-vIdle - vf), -Math.min(9000, 2500 + 3000 * Math.max(0, vf)), 9000);
      }
    }
    this.throttle = this.gear >= 1 ? thr : brk;
    this.brake = brakeIn;

    const maxSteer = lerp(S.maxSteerLow, S.maxSteerHigh, smoothstep(2, 48, Math.abs(vf)));
    const steerTarget = clamp(input.steer || 0, -1, 1) * maxSteer;
    const steerRate = (Math.abs(steerTarget) < Math.abs(this.steer) ? 2.6 : 1.9) * dt;
    this.steer += clamp(steerTarget - this.steer, -steerRate, steerRate);
    this.steer = clamp(this.steer, -maxSteer - 0.02, maxSteer + 0.02);

    // ---- suspension: find compression of each corner -------------------------------
    const r = S.wheelRadius;
    const wheels = this.wheels;
    const dirx = -byx, diry = -byy, dirz = -byz;
    let grounded = 0;
    const upright = byy > 0.15;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const hx = pos.x + R[0] * w.hx + R[1] * w.hy + R[2] * w.hz;
      const hy = pos.y + R[3] * w.hx + R[4] * w.hy + R[5] * w.hz;
      const hz = pos.z + R[6] * w.hx + R[7] * w.hy + R[8] * w.hz;
      w.contact = false; w.fs = 0;
      let tBest = w.tMax, under = false;
      if (upright) {
        const tA = w.tMax, tB = w.tMax - w.travel - 0.35;
        for (let sIdx = -1; sIdx <= 1; sIdx++) {
          const o = sIdx * 0.56 * r;
          const rr = sIdx === 0 ? r : 0.83 * r;
          const ox = hx + bzx * o, oy = hy + bzy * o, oz = hz + bzz * o;
          // clearance of the tyre's lowest point with the suspension at length t
          const fA = oy + diry * (tA + rr) - T.heightAt(ox + dirx * (tA + rr), oz + dirz * (tA + rr));
          if (fA >= 0) continue;
          const fB = oy + diry * (tB + rr) - T.heightAt(ox + dirx * (tB + rr), oz + dirz * (tB + rr));
          let t;
          if (fB <= 0) t = tB;
          else {
            const slope = (fB - fA) / (tB - tA);
            t = tA - fA / slope;
            const f1 = oy + diry * (t + rr) - T.heightAt(ox + dirx * (t + rr), oz + dirz * (t + rr));
            t -= f1 / slope;
            if (t < tB) t = tB;
          }
          if (t < tBest) { tBest = t; under = sIdx === 0; }
        }
      }
      w.under = under;
      // soft ground gives under the tyre: less at speed, when it skims over the top
      let comp = w.tMax - tBest;
      if (w.sand > 0 || w.mud > 0) comp -= 0.08 * w.sand * (1 - 0.6 * smoothstep(4, 28, speedAbs)) * this.sinkK + 0.2 * w.mud * (1 - 0.4 * smoothstep(3, 20, speedAbs)) * this.sinkK;
      w._hx = hx; w._hy = hy; w._hz = hz;
      if (comp > 0) {
        w.contact = true; grounded++;
        w.comp = comp;
        // contact point = below the wheel centre
        const tc = tBest + r;
        w.cx = hx + dirx * tc; w.cz = hz + dirz * tc;
        w.cy = T.heightAt(w.cx, w.cz);
        const n = T.normalAt(w.cx, w.cz, this._n);
        w.nx = n.x; w.ny = n.y; w.nz = n.z;
        const sf = T.surfaceAt(w.cx, w.cz, this._surf);
        w.off = sf.off; w.playa = sf.playa;
        w.sand = sf.sand; w.mud = sf.mud; w.water = sf.water; w.paved = sf.paved;
      } else {
        w.comp = 0;
        w.sand = 0; w.mud = 0; w.water = 0; w.paved = 0;
      }
    }

    // ---- suspension + tyre forces --------------------------------------------------
    let surfOff = 0, surfPaved = 0;
    const C_STICK = (0.9 * (m / 4)) / dt;
    let maxFs = 0, rimN = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const cfg = w.front ? S.front : S.rear;
      // visual compression follows physics; droop extends at a finite rate. The tyre's own squash
      // (last step's) is not the suspension's.
      if (!w.contact) w.defl = 0;
      const target = clamp(w.comp - w.defl, 0, w.travel);
      if (target >= w.compVis) w.compVis = target; else w.compVis = Math.max(target, w.compVis - 3.2 * dt);
      w.load = 0; w.slipLat = 0; w.slipLong = 0; w.spinning = false; w.locked = false;

      // steering angle of this wheel
      w.steer = w.front ? this.steer : 0;

      if (!w.contact) {
        w.avail = 0;
        // free-spinning wheel
        if (w.driven && this.gear !== 0) {
          const tgt = (this.gear >= 1 ? 1 : -1) * (this.gearTop[Math.max(1, this.gear)] / r) * (0.25 + 0.75 * this.throttle);
          if (this.throttle > 0.05) w.omega += (tgt - w.omega) * Math.min(1, 2.5 * dt);
        }
        if (brakeIn > 0.1 || (hand && !w.front)) w.omega *= Math.max(0, 1 - 12 * dt);
        else w.omega *= 1 - 0.25 * dt;
        w.spin += w.omega * dt;
        continue;
      }
      surfOff += w.off; surfPaved += w.paved;
      const nx = w.nx, ny = w.ny, nz = w.nz;
      const rx = w.cx - pos.x, ry = w.cy - pos.y, rz = w.cz - pos.z;
      // velocity of the body at the contact point
      const vpx = vel.x + av.y * rz - av.z * ry;
      const vpy = vel.y + av.z * rx - av.x * rz;
      const vpz = vel.z + av.x * ry - av.y * rx;
      const vn = vpx * nx + vpy * ny + vpz * nz;
      const denom = Math.max(0.35, -(dirx * nx + diry * ny + dirz * nz));
      const xdot = -vn / denom;

      let fs = w.f0 + w.k * w.comp + (xdot > 0 ? w.cBump : w.cReb) * xdot;
      // anti-roll bar
      const other = wheels[i ^ 1];
      fs += cfg.arb * this.arbK * (clamp(w.comp, 0, w.travel) - clamp(other.comp, 0, other.travel));
      // tyre in series with the above: solved exactly for the linear part, so no extra state. The
      // tyre takes `defl` of the measured compression, the suspension the rest.
      let defl = 0;
      if (this.tyreC !== 0) {
        const fLin = fs / (1 + w.k * this.tyreC);
        if (fLin < this.rimF) { fs = fLin; defl = this.tyreC * Math.max(0, fLin); }
        else { defl = this.tyreC * this.rimF; fs -= w.k * defl; }      // squashed to the rim
      }
      // progressive bump stop
      const e = w.comp - defl - 0.78 * w.travel;
      if (e > 0) fs += 90000 * e + 500000 * e * e + (xdot > 0 ? 6500 * xdot : 0);
      if (fs < 0) fs = 0;
      const fsCap = m * G * 3.2;
      if (fs > fsCap) fs = fsCap;
      w.fs = fs;
      if (fs > maxFs) maxFs = fs;
      w.defl = this.tyreC * Math.min(fs, this.rimF);
      if (this.tyreC > 0 && fs > this.rimF) rimN = Math.max(rimN, this.tyreC * (fs - this.rimF));

      Fx += nx * fs; Fy += ny * fs; Fz += nz * fs;
      Tx += ry * nz * fs - rz * ny * fs;
      Ty += rz * nx * fs - rx * nz * fs;
      Tz += rx * ny * fs - ry * nx * fs;

      // --- tyre ---
      const load = Math.min(fs, w.staticLoad * 2.6);
      w.load = load;
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      let fwx = bzx * cs + bxx * sn, fwy = bzy * cs + bxy * sn, fwz = bzz * cs + bxz * sn;
      const dn = fwx * nx + fwy * ny + fwz * nz;
      fwx -= nx * dn; fwy -= ny * dn; fwz -= nz * dn;
      const fl = Math.hypot(fwx, fwy, fwz) || 1;
      fwx /= fl; fwy /= fl; fwz /= fl;
      // side = n x f (points left)
      const sx = ny * fwz - nz * fwy, sy = nz * fwx - nx * fwz, sz = nx * fwy - ny * fwx;
      const vlong = vpx * fwx + vpy * fwy + vpz * fwz;
      const vlat = vpx * sx + vpy * sy + vpz * sz;

      let mu = lerp(lerp(1.08, 1.0, w.playa), 0.86, w.off) * this.gripK * lerp(this.hardGripK, this.looseGripK, w.off);
      if (w.paved > 0) mu = lerp(mu, TARMAC_MU * this.gripK * this.hardGripK, w.paved);
      // soft ground: less grip, and it has to be ploughed through (applied below, outside the tyre's grip limit)
      let plough = 0;
      if (w.sand > 0 || w.mud > 0 || w.water > 0) {
        mu *= (1 - this.sandLoss * w.sand) * (1 - this.mudLoss * w.mud) * (1 - 0.25 * Math.min(1, w.water * 4));
        const sp = Math.abs(vlong);
        plough = load * (w.sand * lerp(0.25, 0.12, smoothstep(3, 30, sp)) * this.ploughSandK + w.mud * (0.32 + 0.012 * sp) * this.ploughMudK)
          + w.water * (150 * sp + 17 * sp * sp);                // water: mostly speed squared
        plough = Math.sign(vlong) * Math.min(plough, sp * C_STICK);
      }
      const maxF = mu * load;

      // lateral: slip-angle curve, damper at very low speed
      const alpha = Math.atan2(vlat, Math.abs(vlong) + 1.5);
      const a = Math.abs(alpha) / ((w.front ? 0.15 : 0.135) * this.slipK);
      const g = a < 1 ? 1.5 * a - 0.5 * a * a * a : 1 - 0.14 * smoothstep(1, 3.2, a);
      let fy = -Math.sign(vlat) * Math.min(maxF * g, Math.abs(vlat) * C_STICK);
      const lockedRear = hand && !w.front;
      if (lockedRear) fy *= 0.42;

      // longitudinal
      let fx = 0;
      let rollRes = ((12 + 60 * w.off) * vlong + Math.sign(vlong) * Math.min(Math.abs(vlong) * 200, 60 + 300 * w.off)) * this.rollK;
      if (w.paved > 0) rollRes *= lerp(1, TARMAC_ROLL, w.paved);
      fx -= rollRes;
      if (lockedRear) {
        fx -= Math.sign(vlong) * Math.min(maxF * 0.85, Math.abs(vlong) * C_STICK);
        w.locked = true;
      } else {
        const b = brakeIn * S.brakeForce * (w.front ? 0.31 : 0.19);
        if (b > 0) fx -= Math.sign(vlong) * Math.min(b, Math.abs(vlong) * C_STICK);
        if (w.driven && drive !== 0) {
          const latUse = Math.min(1, Math.abs(fy) / Math.max(1, maxF));
          const avail = maxF * Math.max(w.front ? 0.2 : 0.3, Math.sqrt(1 - latUse * latUse));
          let want = drive * 0.5 * (w.front ? this.frontDrive : 1 - this.frontDrive);
          const diff = w.front ? this.frontDiff : this.rearDiff;
          if (diff !== DIFF_LSD) {
            const other = wheels[i ^ 1].avail;           // the other wheel's, from its latest step
            // open: the wheel with less grip sets the drive to both (a wheel in the air: none);
            // locked: this wheel also takes what the other one cannot put down
            if (diff === DIFF_OPEN) want = Math.sign(want) * Math.min(Math.abs(want), other);
            else want += Math.sign(want) * Math.max(0, Math.abs(want) - other);
          }
          w.avail = avail;
          if (Math.abs(want) > avail) {
            w.spinning = true;
            if (this.aids) fx += Math.sign(want) * avail;
            else {
              // no aid: a tyre spun up by more drive than it can take grips along its spin, not
              // across it. The more it is over-driven, the less side force is left.
              fy *= 1 - SLIDE_LOSS * Math.min(1, (Math.abs(want) - avail) / Math.max(1, maxF));
              fx += Math.sign(want) * Math.min(Math.abs(want), Math.sqrt(Math.max(0, maxF * maxF - fy * fy)));
            }
          } else fx += want;
        }
        // a locked axle turns both wheels at one speed: in a turn its tyres scrub, the inner one
        // pushed and the outer one held back, which resists the turn
        if (w.driven && (w.front ? this.frontDiff : this.rearDiff) === DIFF_LOCKED && wheels[i ^ 1].contact) {
          fx += clamp(6000 * (wheels[i ^ 1].vlong - vlong), -0.1 * maxF, 0.1 * maxF);
        }
      }
      w.vlong = vlong;
      // friction circle
      const k = Math.hypot(fx / (maxF * 1.05 + 1), fy / (maxF + 1));
      if (k > 1) { fx /= k; fy /= k; }
      fx -= plough;
      w.slipLat = vlat; w.slipLong = w.spinning ? 1 : 0;

      const tfx = fwx * fx + sx * fy, tfy = fwy * fx + sy * fy, tfz = fwz * fx + sz * fy;
      // apply part-way up towards the CG height: less body roll, fewer rollovers (arcade)
      const lift = -0.55 * (rx * nx + ry * ny + rz * nz);
      const ax = rx + nx * lift, ay = ry + ny * lift, az = rz + nz * lift;
      Fx += tfx; Fy += tfy; Fz += tfz;
      Tx += ay * tfz - az * tfy;
      Ty += az * tfx - ax * tfz;
      Tz += ax * tfy - ay * tfx;

      // wheel rotation (visual)
      let wTarget = vlong / r;
      if (w.locked) wTarget = 0;
      else if (w.spinning) wTarget += Math.sign(drive) * (4 + 14 * this.throttle);
      w.omega += (wTarget - w.omega) * Math.min(1, 28 * dt);
      w.spin += w.omega * dt;
    }
    this.groundedWheels = grounded;
    this.surfaceOff = grounded ? surfOff / grounded : 0;
    this.surfacePaved = grounded ? surfPaved / grounded : 0;

    // ---- chassis contact points -----------------------------------------------------
    let bodyContacts = 0;
    for (let i = 0; i < BODY_POINTS.length; i++) {
      const bp = BODY_POINTS[i];
      const rx = R[0] * bp[0] + R[1] * bp[1] + R[2] * bp[2];
      const ry = R[3] * bp[0] + R[4] * bp[1] + R[5] * bp[2];
      const rz = R[6] * bp[0] + R[7] * bp[1] + R[8] * bp[2];
      const px = pos.x + rx, py = pos.y + ry, pz = pos.z + rz;
      const pen = T.heightAt(px, pz) - py;
      if (pen <= 0) continue;
      bodyContacts++;
      const n = T.normalAt(px, pz, this._n);
      const vpx = vel.x + av.y * rz - av.z * ry;
      const vpy = vel.y + av.z * rx - av.x * rz;
      const vpz = vel.z + av.x * ry - av.y * rx;
      const vn = vpx * n.x + vpy * n.y + vpz * n.z;
      let fn = 130000 * Math.min(pen, 0.6) - 11000 * vn;
      if (fn <= 0) continue;
      if (fn > m * G * 4) fn = m * G * 4;
      if (fn > maxFs) maxFs = fn;
      let fx = n.x * fn, fy = n.y * fn, fz = n.z * fn;
      // friction
      const tx = vpx - n.x * vn, ty = vpy - n.y * vn, tz = vpz - n.z * vn;
      const tl = Math.hypot(tx, ty, tz);
      if (tl > 1e-4) {
        const ff = Math.min(0.55 * fn, tl * C_STICK * 0.5) / tl;
        fx -= tx * ff; fy -= ty * ff; fz -= tz * ff;
      }
      Fx += fx; Fy += fy; Fz += fz;
      Tx += ry * fz - rz * fy;
      Ty += rz * fx - rx * fz;
      Tz += rx * fy - ry * fx;
    }

    // ---- aerodynamics ---------------------------------------------------------------
    Fx -= S.dragCoef * speedAbs * vel.x;
    Fy -= S.dragCoef * speedAbs * vel.y * 0.3;
    Fz -= S.dragCoef * speedAbs * vel.z;
    if (grounded > 0) {
      const df = S.downforce * vf * vf;
      Fx -= byx * df; Fy -= byy * df; Fz -= byz * df;
    }

    // ---- integrate ------------------------------------------------------------------
    vel.x += (Fx / m) * dt; vel.y += (Fy / m) * dt; vel.z += (Fz / m) * dt;
    // torque -> body frame
    let tbx = R[0] * Tx + R[3] * Ty + R[6] * Tz;
    let tby = R[1] * Tx + R[4] * Ty + R[7] * Tz;
    let tbz = R[2] * Tx + R[5] * Ty + R[8] * Tz;
    let wx = R[0] * av.x + R[3] * av.y + R[6] * av.z;
    let wy = R[1] * av.x + R[4] * av.y + R[7] * av.z;
    let wz = R[2] * av.x + R[5] * av.y + R[8] * av.z;
    const I = S.inertia;

    if (grounded === 0 && bodyContacts === 0) {
      // airborne: gentle self-levelling and a little air control (arcade)
      this.airTime += dt;
      // world up expressed in the body frame = (R[3], R[4], R[5]); error = by x up -> in body frame: (0,1,0) x upB
      const ux = R[3], uz = R[5];
      const lvl = byy > 0 ? 1 : 0.3;
      tbx += I[0] * (2.2 * lvl * uz - 1.6 * wx);             // pitch towards level
      tbz += I[2] * (-2.6 * lvl * ux - 1.8 * wz);            // roll towards level
      tby += I[1] * (-0.8 * wy);
      tbx += I[0] * 0.9 * ((input.brake || 0) - (input.throttle || 0)) * 0.6;
      tby += I[1] * 0.3 * clamp(input.steer || 0, -1, 1);
    } else {
      this.airTime = 0;
      if (grounded >= 2 && byy > 0.5) {
        // arcade stability aid: nudge the yaw rate towards what the steering asks for and
        // pull the nose back in line with the direction of travel when sliding wide
        const vlatB = vel.x * bxx + vel.y * bxy + vel.z * bxz;
        const sp = Math.abs(vf);
        const fade = smoothstep(3, 12, sp) * (grounded / 4);
        // (the handbrake, or the aid switched off in the setup, leaves the truck to slide: only a
        // slide past about 30 degrees is still reined in, which keeps it catchable on a keyboard)
        const loose = hand || !this.aids;
        const asst = loose ? 0.25 : 1;
        let rDes = (vf * Math.tan(this.steer)) / (S.wheelbase * (1 + (sp * sp) / 900));
        const rMax = (1.05 * G) / Math.max(sp, 6);
        rDes = clamp(rDes, -rMax, rMax);
        tby += I[1] * 3.2 * (rDes - wy) * fade * asst;
        const beta = Math.atan2(vlatB, sp + 2);
        const dead = loose ? 0.5 : 0.09;
        if (Math.abs(beta) > dead) tby += I[1] * 7.0 * (beta - Math.sign(beta) * dead) * fade;
      }
    }

    const dwx = (tbx - (wy * I[2] * wz - wz * I[1] * wy)) / I[0];
    const dwy = (tby - (wz * I[0] * wx - wx * I[2] * wz)) / I[1];
    const dwz = (tbz - (wx * I[1] * wy - wy * I[0] * wx)) / I[2];
    wx += dwx * dt; wy += dwy * dt; wz += dwz * dt;
    const damp = 1 - 0.12 * dt;
    wx *= damp; wy *= damp; wz *= damp;
    av.x = R[0] * wx + R[1] * wy + R[2] * wz;
    av.y = R[3] * wx + R[4] * wy + R[5] * wz;
    av.z = R[6] * wx + R[7] * wy + R[8] * wz;
    const wmag = Math.hypot(av.x, av.y, av.z);
    if (wmag > 9) { const s = 9 / wmag; av.x *= s; av.y *= s; av.z *= s; }

    pos.x += vel.x * dt; pos.y += vel.y * dt; pos.z += vel.z * dt;
    const q = this.quat;
    const hx = 0.5 * dt * av.x, hy = 0.5 * dt * av.y, hz = 0.5 * dt * av.z;
    const qx = q.x + hx * q.w + hy * q.z - hz * q.y;
    const qy = q.y + hy * q.w + hz * q.x - hx * q.z;
    const qz = q.z + hz * q.w + hx * q.y - hy * q.x;
    const qw = q.w - hx * q.x - hy * q.y - hz * q.z;
    const ql = 1 / Math.hypot(qx, qy, qz, qw);
    q.x = qx * ql; q.y = qy * ql; q.z = qz * ql; q.w = qw * ql;
    this._updateBasis();

    // ---- solid scenery ---------------------------------------------------------------
    if (this.colliders) this._collide();

    // never fall through the world
    const floor = T.heightAt(pos.x, pos.z) + 0.25;
    if (pos.y < floor) { pos.y = floor; if (vel.y < 0) vel.y = 0; }

    // ---- engine / gearbox (drives the audio and the HUD) ------------------------------
    const drivenOmega = 0.5 * (wheels[2].omega + wheels[3].omega);
    const wheelV = Math.abs(drivenOmega) * r;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (this.gear >= 1) {
      const top = this.gearTop;
      let rpm = (S.redline * wheelV) / top[this.gear];
      if (this.shiftTimer <= 0) {
        // shifts follow the wheels. With a shorter final drive or low range, not the overspeed of
        // spinning ones, which would shift up at walking pace and hunt between first and second;
        // the stock gearing keeps its original shift points so lap times and ghosts stay comparable.
        const sv = this.driveK === 1 ? wheelV : Math.min(wheelV, Math.abs(vf) + 2), srpm = (S.redline * sv) / top[this.gear];
        // (in low range, off the throttle, the box holds its gear so the engine keeps braking)
        if (srpm > 6750 && this.gear < 5 && !(this.lowRange && this.throttle < 0.1)) { this.gear++; this.shiftTimer = 0.16; }
        else if (this.gear > 1 && (S.redline * sv) / top[this.gear - 1] < 5200 && srpm < 3600) { this.gear--; this.shiftTimer = 0.1; }
        rpm = (S.redline * wheelV) / top[this.gear];
      }
      const launch = S.idle + this.throttle * 2600 * clamp(1 - wheelV / 9, 0, 1);
      rpm = Math.max(rpm, launch, S.idle);
      rpm = Math.min(rpm, S.redline + 150);
      this.rpm += (rpm - this.rpm) * Math.min(1, 14 * dt);
    } else {
      // (reverse is geared like the forward gears: low range or a shorter final drive rev it higher)
      const rpm = Math.max(S.idle + this.throttle * 1500, (S.redline * wheelV) / (15 / this.driveK));
      this.rpm += (Math.min(rpm, S.redline) - this.rpm) * Math.min(1, 14 * dt);
    }

    // impacts (for camera shake / sound)
    const hitN = Math.max(0, maxFs - m * G * 1.1) / (m * G);
    if (hitN > this.impact) this.impact = hitN; else this.impact *= Math.max(0, 1 - 6 * dt);
    // aired-down tyres squashed to the rim: how much further the tyre would have gone (m), decays
    if (rimN > this.rimHit) this.rimHit = rimN; else this.rimHit *= Math.max(0, 1 - 6 * dt);
    this.hit *= Math.max(0, 1 - 5 * dt);
    if (byy < 0.25 && speedAbs < 4) this.upsideDownTime += dt; else this.upsideDownTime = 0;
  }

  _collide() {
    const pos = this.pos, vel = this.vel, av = this.angVel, R = this.R, S = SPEC;
    const I = S.inertia;
    for (let hIdx = 0; hIdx < HULL.length; hIdx++) {
      const lz = HULL[hIdx][0], hr = HULL[hIdx][1];
      const rx = R[2] * lz, ry = R[5] * lz, rz = R[8] * lz;
      const cx = pos.x + rx, cy = pos.y + ry, cz = pos.z + rz;
      const list = this.colliders.query(cx, cz);
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const c = list[j];
        if (cy - 0.7 > c.top) continue;
        const dx = cx - c.x, dz = cz - c.z;
        const d2 = dx * dx + dz * dz, rad = hr + c.r;
        if (d2 >= rad * rad || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = rad - d;
        const vpx = vel.x + av.y * rz - av.z * ry;
        const vpz = vel.z + av.x * ry - av.y * rx;
        const vn = vpx * nx + vpz * nz;
        // positional push-out
        pos.x += nx * pen * 0.6; pos.z += nz * pen * 0.6;
        if (vn >= 0) continue;
        // impulse along n at the hull sphere centre (yaw response only, keeps it stable)
        const rxn = rz * nx - rx * nz;                 // (r x n).y
        const invMass = 1 / S.mass + (rxn * rxn) / I[1];
        const jImp = (-(1 + 0.22) * vn) / invMass;
        vel.x += (nx * jImp) / S.mass; vel.z += (nz * jImp) / S.mass;
        av.y += (0.4 * rxn * jImp) / I[1];              // damped: a glancing hit turns the truck, it does not spin it
        if (av.y > 3) av.y = 3; else if (av.y < -3) av.y = -3;
        // scrub some speed
        vel.x *= 0.985; vel.z *= 0.985;
        if (-vn > this.hit) this.hit = -vn;
        if (c.onHit) c.onHit(c, -vn);
      }
    }
  }
}

function quatFromBasis(q, m00, m10, m20, m01, m11, m21, m02, m12, m22) {
  // columns: x axis (m00,m10,m20), y axis (m01,m11,m21), z axis (m02,m12,m22)
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q.w = 0.25 / s; q.x = (m21 - m12) * s; q.y = (m02 - m20) * s; q.z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q.w = (m21 - m12) / s; q.x = 0.25 * s; q.y = (m01 + m10) / s; q.z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q.w = (m02 - m20) / s; q.x = (m01 + m10) / s; q.y = 0.25 * s; q.z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q.w = (m10 - m01) / s; q.x = (m02 + m20) / s; q.y = (m12 + m21) / s; q.z = 0.25 * s;
  }
}

// Simple spatial hash for solid scenery: items are { x, z, r, top }
export class ColliderGrid {
  constructor(cell = 10) { this.cell = cell; this.map = new Map(); }
  _key(ix, iz) { return (ix + 4096) * 8192 + (iz + 4096); }
  add(item) {
    const c = this.cell, reach = item.r + 1.2;
    const x0 = Math.floor((item.x - reach) / c), x1 = Math.floor((item.x + reach) / c);
    const z0 = Math.floor((item.z - reach) / c), z1 = Math.floor((item.z + reach) / c);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = this._key(ix, iz);
      let arr = this.map.get(k);
      if (!arr) this.map.set(k, (arr = []));
      arr.push(item);
    }
  }
  query(x, z) {
    return this.map.get(this._key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
  }
}
