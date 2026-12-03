// Physics and terrain regression checks. No browser, no DOM: about a minute.
//
//   node tools/dev/check.mjs            everything
//   node tools/dev/check.mjs laps       only the named groups: hash, ground, laps, tarmac, obstacles, banks, soft, climb, dunes, setup, articulation, frames, resolution
//
// What must hold:
//   hash       Mesa Loop's terrain is bit-identical to the reference (stored ghost laps depend on it;
//              a slight change off the road is allowed, on purpose, and updates the reference)
//   ground     no course has a cliff near its road: within 40 m of it, no two neighbouring height
//              cells differ by more than twice their width (a 200% slope; where two legs of the road
//              pull on the same hillside, a seam between them shows up as one)
//   laps       the autopilot's first lap on each race track, and its run of the stage (Vulture
//              Pass) and of the hill climb (Picacho Climb), take exactly the reference time, i.e. nothing changed in the driving
//              physics by accident; on the stage it then stops before the road ends
//   tarmac     only Ghost Highway has any; there the truck stops shorter from 160 km/h on the
//              tarmac than on the same ground without it, rolls freer, does not roll over when it
//              is thrown from lock to lock at 160 km/h, and is on dirt again one lane off the road
//   obstacles  the truck gets over every Proving Ground obstacle at 8 / 16 / 26 / 36 m/s
//              (flipping on the big whoops at the two higher speeds is the known, accepted outcome)
//   banks      the Proving Ground's banked turns are as steep as their boards say, join the road without
//              a step, and can be crawled round; the 30 degree one holds the truck on the road at 140 km/h,
//              where the corner left flat does not
//   soft       sand, mud and water slow the truck the way they are meant to, and it can pull away
//              from rest in each on full throttle
//   climb      a line threading the rock climb's boulders reaches the top at 5 and 8 m/s
//   setup      with every setup slider at either end the truck rests at the height asked for (less
//              what soft tyres squash, more what hard ones do not), does not creep, and the
//              simulation stays finite over the whoops (it may roll over); aired-down tyres pull
//              away in sand and mud better than stock, stock better than pumped up, soak up the
//              washboard better, and at 8 psi strike their rims on the big whoops; a shorter final
//              drive launches harder and the shortest meets the rev limiter; a locked rear axle
//              turns wider; low range creeps, holds the truck back downhill (in reverse too, and
//              to a crawl when it rolls against its gear) and tops out low; the
//              rear-drive truck does not slide on the skid pad with the stability aid on, and
//              with it off a driver who steers into the slide can hold it
//   dunes      the truck crosses the dune field with the wind at 10 and 18 m/s and against it at
//              10 m/s, and pulls away from rest in a trough
//   articulation  crawling the articulation lane at walking pace: open differentials are stuck even
//              on full throttle, the stock limited-slip ones are stuck on a light throttle and
//              get through on half, locked ones get through on a light throttle
//   frames     the truck is drawn moving evenly whatever the frames' lengths (js/drawnTruck.js), in
//              slow motion too, without the physics noticing; put somewhere else, it is there at once
//   resolution the dynamic resolution (js/resolution.js) leaves a fast GPU alone, settles on a slow
//              one instead of trying the same thing again and again, and comes back up when whatever
//              else the GPU was busy with is over
// If you change the physics or a course on purpose, update the reference values below in the
// same commit and say so in its message.
import { createHash } from 'crypto';
import { Track, trackById } from '../../js/track.js';
import { Terrain } from '../../js/terrain.js';
import { Vehicle, ColliderGrid, STOCK_SETUP } from '../../js/vehicle.js';
import { Autopilot } from '../../js/autopilot.js';
import { Race } from '../../js/race.js';
import { stampBounds } from '../../js/stamps.js';
import { DrawnTruck } from '../../js/drawnTruck.js';
import { Resolution } from '../../js/resolution.js';

const REF = {
  mesaHash: '2a79cd5808e8c8b8435bf4b92069c3e0955a8342',
  lap: { mesa: 120.74166666663902, ridge: 93.00833333333091, wash: 76.15416666667957, highway: 153.36249999994268, pass: 278.783333333162, peak: 75.96250000001308 },
};
const want = process.argv.slice(2);
const on = (g) => !want.length || want.includes(g);
const DT = 1 / 240;
let failed = 0;
const report = (ok, text) => { if (!ok) failed++; console.log((ok ? '  ok    ' : '  FAIL  ') + text); };

async function world(id) {
  const def = trackById(id), track = new Track(def), terrain = new Terrain(track);
  await terrain.generate();
  return { def, track, terrain };
}
// hold a heading of +x along z = zc
const along = (v, zc) => { const err = Math.PI / 2 - Math.atan2(v.R[2], v.R[8]); return Math.max(-1, Math.min(1, err * 2.2 + (v.pos.z - zc) * 0.06)); };

if (on('hash')) {
  console.log('hash');
  const { track, terrain } = await world('mesa');
  const h = createHash('sha1');
  h.update(Buffer.from(terrain.height.buffer)); h.update(Buffer.from(terrain.info.buffer)); h.update(Buffer.from(track.py.buffer));
  const got = h.digest('hex');
  report(got === REF.mesaHash, `Mesa Loop terrain ${got === REF.mesaHash ? 'unchanged' : 'CHANGED: ' + got}`);
}

if (on('ground')) {
  console.log('ground');
  for (const id of ['mesa', 'ridge', 'wash', 'highway', 'pass', 'peak']) {
    const { terrain } = await world(id);
    const H = terrain.height, C = terrain.cell, NN = Math.round(Math.sqrt(H.length));
    let worst = 0, wx = 0, wz = 0;
    for (let iz = 0; iz < NN - 1; iz++) for (let ix = 0; ix < NN - 1; ix++) {
      const x = -terrain.half + ix * C, z = -terrain.half + iz * C;
      if (terrain.trackDistance(x, z) > 40) continue;
      const o = iz * NN + ix, d = Math.max(Math.abs(H[o + 1] - H[o]), Math.abs(H[o + NN] - H[o]));
      if (d > worst) { worst = d; wx = x; wz = z; }
    }
    report(worst <= 2 * C, `${id}: steepest step near the road ${worst.toFixed(2)} m between cells ${C} m apart, at (${wx.toFixed(0)}, ${wz.toFixed(0)})`);
  }
}

if (on('laps')) {
  console.log('laps');
  for (const id of ['mesa', 'ridge', 'wash', 'highway', 'pass', 'peak']) {
    const { def, track, terrain } = await world(id);
    const v = new Vehicle(terrain), ap = new Autopilot(track, def.autopilot), race = new Race(track);
    const s = {}; track.sample(track.gridS, s); v.reset(s.x, s.z, Math.atan2(s.tx, s.tz));
    race.startCountdown();
    const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: true };
    for (let i = 0; i < 400 * 240 && !race.lapTimes.length; i++) { const inp = ap.update(v); race.update(DT, v); v.step(DT, race.state === 'countdown' ? IDLE : inp); }
    const t = race.lapTimes[0];
    report(t === REF.lap[id], `${id}: autopilot ${track.open ? 'run' : 'lap'} ${t} s${t === REF.lap[id] ? '' : ' (reference ' + REF.lap[id] + ')'}`);
    if (track.open) {
      // one run ends the race; the truck must then pull up before the end of the road
      for (let i = 0; i < 30 * 240; i++) v.step(DT, ap.update(v));
      const end = track.nearest(v.pos.x, v.pos.z).s;
      report(race.state === 'finished' && Math.abs(v.speed) < 0.3 && end < track.length - 5, `${id}: finished after one run and stopped ${(track.length - end).toFixed(0)} m before the end of the road`);
    }
  }
}

if (on('tarmac')) {
  console.log('tarmac');
  const { TRACKS } = await import('../../js/track.js');
  const others = TRACKS.filter((d) => d.id !== 'highway' && new Track(d).paved).map((d) => d.id);
  report(!others.length, `no other course has tarmac${others.length ? ': ' + others.join(', ') : ''}`);
  const { track, terrain } = await world('highway');
  // the same ground with the tarmac taken away, to compare like with like
  const bare = Object.create(terrain); bare.surfaceAt = (x, z, out) => { terrain.surfaceAt(x, z, out); out.paved = 0; return out; };
  const p = {}; track.sample(track.length - 250, p);                    // on the lake straight, before the line
  const heading = Math.atan2(p.tx, p.tz), straight = (v) => { let e = heading - Math.atan2(v.R[2], v.R[8]); while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI; return Math.max(-1, Math.min(1, e * 2.2 - track.nearest(v.pos.x, v.pos.z).d * 0.06)); };
  const stop = (T) => {
    const v = new Vehicle(T); v.reset(p.x, p.z, heading, 44.4);
    let t = 0; do { v.step(DT, { throttle: 0, brake: 1, steer: straight(v), handbrake: false }); t += DT; } while (v.speed > 0.5 && t < 20);
    return Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
  };
  const run = (T) => {
    const v = new Vehicle(T); v.reset(p.x, p.z, heading, 27.8);
    for (let t = 0; t < 12; t += DT) v.step(DT, { throttle: 1, brake: 0, steer: straight(v), handbrake: false });
    return v.speed * 3.6;
  };
  const dT = stop(terrain), dD = stop(bare), vT = run(terrain), vD = run(bare);
  report(dT < dD * 0.92 && dT > dD * 0.7, `braking from 160 km/h: ${dT.toFixed(0)} m on tarmac, ${dD.toFixed(0)} m without it (expect 8 to 30% shorter)`);
  report(vT > vD + 1 && vT < vD + 15, `12 s flat out from 100 km/h: ${vT.toFixed(0)} km/h on tarmac, ${vD.toFixed(0)} km/h without it (expect 1 to 15 km/h more)`);
  const v = new Vehicle(terrain); v.reset(p.x, p.z, heading, 44.4);
  let lean = 0;
  for (let t = 0; t < 5 && v.upY > 0.2; t += DT) { v.step(DT, { throttle: 0.5, brake: 0, steer: t < 0.4 ? 0 : t < 1 ? 1 : t < 1.8 ? -1 : t < 2.4 ? 1 : 0, handbrake: false }); lean = Math.max(lean, Math.acos(Math.min(1, v.upY)) * 57.3); }
  report(v.upY > 0.2 && lean < 20, `lock to lock at 160 km/h: ${v.upY > 0.2 ? 'stays on its wheels' : 'ROLLED OVER'}, leans ${lean.toFixed(0)} degrees at most (expect < 20)`);
  const sf = {}, at = (lat) => terrain.surfaceAt(p.x + p.tz * lat, p.z - p.tx * lat, sf).paved;
  report(at(0) === 1 && at(3.5) === 1 && at(6.5) === 0 && track.pavedAt(1300) === 0, `tarmac on the lake straight: ${at(0)} on the centreline, ${at(3.5)} at 3.5 m, ${at(6.5)} on the shoulder at 6.5 m; none at 1300 m (${track.pavedAt(1300)})`);
}

let pg = null;
const proving = async () => pg || (pg = await world('proving'));

if (on('obstacles')) {
  console.log('obstacles');
  const { def, terrain } = await proving();
  for (const st of def.terrain.stamps) {
    if (st.type === 'ring' || ['sandpit', 'mudbog', 'ford', 'rockclimb', 'dunes', 'bank'].includes(st.type)) continue;
    const b = stampBounds(st), res = [];
    let bad = false;
    for (const target of [8, 16, 26, 36]) {
      const v = new Vehicle(terrain); v.reset(b.x0 - 12, st.z, Math.PI / 2, target);
      let t = 0, air = 0, out = 'ok';
      while (v.pos.x < b.x1 + 25 && t < 30) { v.step(DT, { throttle: v.speed < target ? 1 : 0, brake: 0, steer: along(v, st.z), handbrake: false }); t += DT; air = Math.max(air, v.airTime); if (v.upY < 0.2) { out = 'flipped'; break; } }
      if (t >= 30) out = 'stuck';
      if (out !== 'ok' && !(st.label === 'BIG WHOOPS' && target >= 26 && out === 'flipped')) bad = true;
      res.push(`${target}: ${out}${air > 0.2 ? ' (air ' + air.toFixed(1) + ' s)' : ''}`);
    }
    report(!bad, `${(st.label || st.type).padEnd(16)} ${res.join(' | ')}`);
  }
}

if (on('banks')) {
  console.log('banks');
  const { def, track, terrain } = await proving();
  const p = {}, a = {}, near = {};
  // round the corner whose middle is at lap distance `mid`, aiming along the centreline: how far out it ran
  const round = (mid, speed) => {
    const v = new Vehicle(terrain); track.sample(mid - 125, p); v.reset(p.x, p.z, Math.atan2(p.tx, p.tz), speed);
    let hint = -1, wide = 0;
    for (let t = 0; t < 60; t += DT) {
      track.nearest(v.pos.x, v.pos.z, hint, near); hint = near.i;
      if (near.s > mid + 110) return wide;
      wide = Math.max(wide, near.dist);
      if (v.upY < 0.2 || near.dist > 40) return 99;
      track.sample(near.s + 7 + 0.45 * v.speed, a);
      let err = Math.atan2(a.x - v.pos.x, a.z - v.pos.z) - Math.atan2(v.R[2], v.R[8]);
      while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
      v.step(DT, { throttle: v.speed < speed ? 1 : 0, brake: 0, steer: Math.max(-1, Math.min(1, err * 3)), handbrake: false });
    }
    return 99;
  };
  const banks = def.terrain.stamps.filter((s) => s.type === 'bank');
  for (const st of banks) {
    const mid = st.s0 + st.len / 2;
    let sum = 0, n = 0, step = 0;
    for (let s = mid - 25; s <= mid + 25; s += 5) { track.sample(s, p); const h = (o) => terrain.heightAt(p.x - p.tz * o, p.z + p.tx * o); sum += Math.atan((h(6) - h(0)) / 6) * 57.3; n++; }
    // along the road, 5 m out: the steepest it gets over 2 m
    for (let s = st.s0 - 10, last = null; s < st.s0 + st.len + 10; s += 2) { track.sample(s, p); const h = terrain.heightAt(p.x - p.tz * 5, p.z + p.tx * 5); if (last !== null) step = Math.max(step, Math.abs(h - last) / 2); last = h; }
    const slow = round(mid, 5), fast = round(mid, 30);
    report(Math.abs(sum / n - st.angle) < 2 && step < 0.25 && slow < 3 && fast < 3, `${st.label}: ${(sum / n).toFixed(1)} degrees, grade along it up to ${(step * 100).toFixed(0)}% (expect < 25), at 18 / 108 km/h ${slow.toFixed(1)} / ${fast.toFixed(1)} m off the centreline (expect < 3)`);
  }
  // the corner without a bank: the tightest bend away from all of them
  let flat = 0, tight = 0;
  for (let s = 0; s < track.length; s += 5) if (!banks.some((b) => s > b.s0 - 20 && s < b.s0 + b.len + 20)) { const c = Math.abs(track.sample(s, p).curv); if (c > tight) { tight = c; flat = s; } }
  const steep = banks.find((b) => b.angle === 30), on30 = round(steep.s0 + steep.len / 2, 39), onFlat = round(flat, 39);
  report(on30 < track.halfWidth && onFlat > track.halfWidth + 3, `at 140 km/h the truck runs ${on30.toFixed(1)} m wide on the 30 degree bank (expect on the road, < 7.5) and ${onFlat > 90 ? 'right off' : onFlat.toFixed(1) + ' m'} in the flat corner (expect > 10.5)`);
}

if (on('soft')) {
  console.log('soft');
  const { def, terrain } = await proving();
  // [type, slowest speed inside when entering flat out at 25 m/s must lie in this range (km/h)]
  for (const [type, lo, hi] of [['sandpit', 80, 115], ['mudbog', 45, 85], ['ford', 30, 65]]) {
    const st = def.terrain.stamps.find((s) => s.type === type);
    const v = new Vehicle(terrain); v.reset(st.x0 - 14, st.z, Math.PI / 2, 25);
    let t = 0, vmin = 99;
    while (v.pos.x < st.x1 + 10 && t < 40) { v.step(DT, { throttle: 1, brake: 0, steer: along(v, st.z), handbrake: false }); t += DT; if (v.pos.x > st.x0 + 6 && v.pos.x < st.x1) vmin = Math.min(vmin, v.speed); }
    const kmh = vmin * 3.6;
    // and from rest in the middle, on full throttle
    const u = new Vehicle(terrain); u.reset(type === 'ford' ? st.x0 + (st.x1 - st.x0) * 0.7 : (st.x0 + st.x1) / 2, st.z, Math.PI / 2, 0);
    for (let i = 0; i < 240; i++) u.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    const x0 = u.pos.x; for (let i = 0; i < 4 * 240; i++) u.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    const moved = u.pos.x - x0;
    report(t < 40 && kmh > lo && kmh < hi && moved > 5, `${st.label.padEnd(13)} flat out from 90 km/h: slowest ${kmh.toFixed(0)} km/h (expect ${lo}-${hi}); from rest: ${moved.toFixed(1)} m in 4 s (expect > 5)`);
  }
}

if (on('climb')) {
  console.log('climb');
  const { def, terrain } = await proving();
  const st = def.terrain.stamps.find((s) => s.type === 'rockclimb');
  const grid = new ColliderGrid(10);
  for (const [u, w, size] of st.boulders) { const x = st.x0 + u, z = st.z + w; grid.add({ x, z, r: size, top: terrain.heightAt(x, z) + size * 1.1 }); }
  const line = [[-10, 0], [8, 0], [19, -3.8], [28, 1.6], [36, -2.6], [45, 3.6], [53, -1], [61, 4.6], [69, 0.4], [78, -2.8], [88, 3.6], [100, 0], [125, 0], [140, 0]];
  for (const target of [5, 8]) {
    const v = new Vehicle(terrain); v.colliders = grid; v.reset(st.x0 - 18, st.z, Math.PI / 2, 4);
    let wi = 0, t = 0, out = 'up and over';
    while (t < 60 && wi < line.length) {
      const tx = st.x0 + line[wi][0], tz = st.z + line[wi][1];
      if (Math.hypot(tx - v.pos.x, tz - v.pos.z) < 3.2 || v.pos.x > tx) { wi++; continue; }
      let err = Math.atan2(tx - v.pos.x, tz - v.pos.z) - Math.atan2(v.R[2], v.R[8]);
      while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
      v.step(DT, { throttle: v.speed < target ? 0.9 : 0, brake: v.speed > target + 2 ? 0.4 : 0, steer: Math.max(-1, Math.min(1, err * 2.5)), handbrake: false }); t += DT;
      if (v.upY < 0.2) { out = 'flipped'; break; }
    }
    if (wi < line.length && out !== 'flipped') out = 'stuck ' + (v.pos.x - st.x0).toFixed(0) + ' m up';
    report(out === 'up and over', `rock climb, threading the boulders at ${target} m/s: ${out} in ${t.toFixed(0)} s`);
  }
}

if (on('dunes')) {
  console.log('dunes');
  const { def, terrain } = await proving();
  const st = def.terrain.stamps.find((s) => s.type === 'dunes');
  const cross = (heading, target, z) => {
    const dir = Math.sin(heading) > 0 ? 1 : -1, from = dir > 0 ? st.x0 - 10 : st.x1 + 8, to = dir > 0 ? st.x1 + 8 : st.x0 - 10;
    const v = new Vehicle(terrain); v.reset(from, z, heading, target * 0.8);
    let t = 0, out = 'through';
    while ((dir > 0 ? v.pos.x < to : v.pos.x > to) && t < 60) {
      let err = heading - Math.atan2(v.R[2], v.R[8]); while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
      v.step(DT, { throttle: v.speed < target ? 1 : 0, brake: 0, steer: Math.max(-1, Math.min(1, err * 2.2 + dir * (v.pos.z - z) * 0.05)), handbrake: false }); t += DT;
      if (v.upY < 0.2) { out = 'flipped'; break; }
    }
    if (t >= 60) out = 'stuck';
    report(out === 'through', `dunes ${dir > 0 ? 'with' : 'against'} the wind at ${target} m/s (z = ${z}): ${out} in ${t.toFixed(0)} s`);
  };
  cross(Math.PI / 2, 10, -60); cross(Math.PI / 2, 18, -60); cross(Math.PI / 2, 10, 30); cross(-Math.PI / 2, 10, -60); cross(-Math.PI / 2, 10, 30);
  let bx = 300, bh = 1e9; for (let x = 270; x < 360; x++) { const h = terrain.heightAt(x, -60); if (h < bh) { bh = h; bx = x; } }
  const v = new Vehicle(terrain); v.reset(bx, -60, Math.PI / 2, 0);
  for (let i = 0; i < 240; i++) v.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false });
  const x0 = v.pos.x; for (let i = 0; i < 6 * 240; i++) v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  report(v.pos.x - x0 > 15, `from rest in a trough, with the wind: ${(v.pos.x - x0).toFixed(0)} m in 6 s (expect > 15)`);
}

if (on('setup')) {
  console.log('setup');
  const { def, terrain } = await proving();
  const none = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const cases = {
    'softest, highest': { springs: 0.5, damping: 0.4, rideHeight: 0.12, antiRoll: 0, power: 1.5, frontDrive: 0, grip: 1.3, pressure: 8, finalDrive: 5.38, frontDiff: 0, rearDiff: 0 },
    'stiffest, lowest': { springs: 2, damping: 2, rideHeight: -0.1, antiRoll: 2.5, power: 1.5, frontDrive: 1, grip: 0.7, pressure: 40, finalDrive: 3.73, frontDiff: 2, rearDiff: 2 },
    'soft and low': { ...STOCK_SETUP, springs: 0.5, rideHeight: -0.1 },
    'stiff and high': { ...STOCK_SETUP, springs: 2, rideHeight: 0.12, damping: 0.4 },
  };
  for (const [name, setup] of Object.entries(cases)) {
    const v = new Vehicle(terrain); v.applySetup(setup); v.reset(0, 52, Math.PI / 2, 0);
    for (let i = 0; i < 4 * 240; i++) v.step(DT, none);
    const h = v.pos.y - terrain.heightAt(v.pos.x, v.pos.z), want = v.spec.cgHeight + setup.rideHeight - v.tyreC * (v.spec.mass * 9.81 / 4), creep = Math.hypot(v.vel.x, v.vel.y, v.vel.z);
    const w = new Vehicle(terrain); w.applySetup(setup); w.reset(-185, 100, Math.PI / 2, 20);
    let finite = true, n = 0;
    while (w.pos.x < -50 && n++ < 12 * 240 && w.upY > 0.2) { w.step(DT, { throttle: w.speed < 20 ? 1 : 0, brake: 0, steer: along(w, 100), handbrake: false }); if (!isFinite(w.pos.x + w.pos.y + w.pos.z + w.vel.x + w.angVel.x)) { finite = false; break; } }
    report(Math.abs(h - want) < 0.02 && creep < 0.05 && finite, `${name.padEnd(17)} rests ${h.toFixed(3)} m up (expect ${want.toFixed(2)}), creep ${creep.toFixed(3)} m/s, whoops: ${!finite ? 'NOT FINITE' : w.upY > 0.2 ? 'through' : 'rolled over'}`);
  }
  // tyre pressure: aired down pulls away from rest in soft ground better, and pumped up still moves
  for (const type of ['sandpit', 'mudbog']) {
    const st = def.terrain.stamps.find((s) => s.type === type), got = [];
    for (const pressure of [8, 22, 40]) {
      const v = new Vehicle(terrain); v.applySetup({ ...STOCK_SETUP, pressure }); v.reset((st.x0 + st.x1) / 2, st.z, Math.PI / 2, 0);
      for (let i = 0; i < 240; i++) v.step(DT, none);
      const x0 = v.pos.x; for (let i = 0; i < 4 * 240; i++) v.step(DT, { throttle: 1, brake: 0, steer: along(v, st.z), handbrake: false });
      got.push(v.pos.x - x0);
    }
    report(got[0] > got[1] + 3 && got[1] > got[2] + 3 && got[2] > 2, `${st.label.padEnd(13)} from rest at 8 / 22 / 40 psi: ${got.map((d) => d.toFixed(1)).join(' / ')} m in 4 s (expect falling, each step > 3 m, last > 2)`);
  }
  // soft tyres soak up the washboard; aired right down they strike their rims on the big whoops
  const run = (label, speed, pressure) => {
    const st = def.terrain.stamps.find((s) => s.label === label), b = stampBounds(st);
    const v = new Vehicle(terrain); v.applySetup({ ...STOCK_SETUP, pressure }); v.reset(b.x0 - 15, st.z, Math.PI / 2, speed);
    let vy = v.vel.y, n = 0, sum = 0, rims = 0, prev = 0, t = 0;
    while (v.pos.x < b.x1 && t < 30 && v.upY > 0.2) {
      v.step(DT, { throttle: v.speed < speed ? 0.7 : 0, brake: 0, steer: along(v, st.z), handbrake: false }); t += DT;
      if (v.pos.x > b.x0 + 2) { n++; sum += ((v.vel.y - vy) / DT) ** 2; }
      vy = v.vel.y;
      if (v.rimHit > 0.08 && prev <= 0.08) rims++;
      prev = v.rimHit;
    }
    return { rms: Math.sqrt(sum / n) / 9.81, rims };
  };
  const wb = [8, 22, 40].map((p) => run('WASHBOARD', 15, p).rms);
  report(wb[0] < wb[1] * 0.92 && wb[1] < wb[2], `washboard at 15 m/s, body shaking at 8 / 22 / 40 psi: ${wb.map((x) => x.toFixed(3)).join(' / ')} g rms (expect 8 psi > 8% below stock, 40 psi above)`);
  const rims = [8, 16].map((p) => run('BIG WHOOPS', 20, p).rims);
  report(rims[0] > 0 && rims[1] === 0, `big whoops at 20 m/s, rim strikes at 8 / 16 psi: ${rims.join(' / ')} (expect some / none)`);
  // final drive: shorter launches harder; the shortest runs into the rev limiter in top gear
  const flat = (setup, secs, until) => {
    const v = new Vehicle(terrain); v.applySetup({ ...STOCK_SETUP, ...setup }); v.reset(-240, -130, Math.PI / 2, until ? 0 : 40);
    let t = 0, vmax = 0;
    for (; t < secs; t += DT) {
      v.step(DT, { throttle: 1, brake: 0, steer: along(v, -130), handbrake: false });
      if (v.pos.x > 230) { const g = v.gear, sp = v.speed; v.reset(-240, -130, Math.PI / 2, sp); v.gear = g; }
      vmax = Math.max(vmax, v.speed * 3.6);
      if (until && vmax >= until) break;
    }
    return until ? t : vmax;
  };
  const t100 = [3.73, 4.56].map((fd) => flat({ finalDrive: fd }, 20, 100)), top = flat({ finalDrive: 5.38 }, 60);
  report(t100[1] < t100[0] - 0.4 && top > 145 && top < 160, `0-100 km/h at 3.73 / 4.56 : 1: ${t100.map((t) => t.toFixed(2)).join(' / ')} s (expect 4.56 > 0.4 s quicker); top speed at 5.38 : 1: ${top.toFixed(0)} km/h (expect 145-160, rev limiter)`);
  // diffs: a locked rear axle pushes wide on the skid pad
  const radius = (setup) => {
    const v = new Vehicle(terrain); v.applySetup({ ...STOCK_SETUP, ...setup }); v.reset(165, -20, Math.PI / 2, 15);
    let r = 0, n = 0;
    for (let t = 0; t < 10; t += DT) { v.step(DT, { throttle: v.speed < 15 ? 0.8 : 0, brake: 0, steer: 0.5, handbrake: false }); if (t > 5) { r += Math.abs(v.speed / (v.angVel.y || 1e-6)); n++; } }
    return r / n;
  };
  const rad = [{}, { rearDiff: 2 }].map(radius);
  report(rad[1] > rad[0] * 1.1, `turning circle at 15 m/s, half lock, LSD / locked rear: ${rad.map((r) => r.toFixed(1)).join(' / ')} m (expect locked > 10% wider)`);
  // stability aid: on, wheelspin does not turn into a slide; off, a slide can be caught and held
  const slide = (aids) => {
    const v = new Vehicle(terrain); v.applySetup({ ...STOCK_SETUP, frontDrive: 0, power: 1.2, antiRoll: 1.3, rearDiff: 2, aids }); v.reset(165, -25, Math.PI / 2, 10);
    let max = 0, held = 0;
    for (let t = 0; t < 14; t += DT) {
      // the nose's angle to the direction of travel; the driver turns in, then steers to hold 25 degrees of it
      const b = Math.atan2(v.vel.x * v.R[0] + v.vel.y * v.R[3] + v.vel.z * v.R[6], Math.abs(v.speed) + 0.5) * 57.3;
      v.step(DT, { throttle: Math.abs(b) > 40 ? 0.3 : 1, brake: 0, steer: t < 1.2 ? 1 : Math.max(-1, Math.min(1, (-25 - b) * -0.06 + 0.25)), handbrake: false });
      if (t > 2) { max = Math.max(max, Math.abs(b)); if (Math.abs(b) > 15 && Math.abs(b) < 60) held += DT; }
    }
    return { max, held, moving: v.speed > 2 };
  };
  const sOn = slide(1), sOff = slide(0);
  report(sOn.max < 8 && sOff.held > 9 && sOff.moving, `rear-drive on the skid pad, steering into the slide: aid on, at most ${sOn.max.toFixed(0)} degrees of slide (expect < 8); aid off, 15-60 degrees held for ${sOff.held.toFixed(1)} s of 12 (expect > 9) and ${sOff.moving ? 'still moving' : 'SPUN TO A STOP'}`);
  // low range: creeps on the flat, holds the truck back down a 40 % slope, tops out near 85 km/h
  const low = (on) => {
    const st = def.terrain.stamps.find((x) => x.label === 'CLIMB 40%'), b = stampBounds(st);
    const v = new Vehicle(terrain); v.setLowRange(on); v.reset(b.x0 + st.up + st.top - 1, st.z, Math.PI / 2, 1.5);
    let down = 0; for (let t = 0; v.pos.x < b.x1 + 2 && t < 30; t += DT) { v.step(DT, { throttle: 0, brake: 0, steer: along(v, st.z), handbrake: false }); down = Math.max(down, v.speed * 3.6); }
    const c = new Vehicle(terrain); c.setLowRange(on); c.reset(-200, -130, Math.PI / 2, 0);
    for (let i = 0; i < 10 * 240; i++) c.step(DT, { throttle: 0, brake: 0, steer: along(c, -130), handbrake: false });
    return { down, creep: c.speed * 3.6 };
  };
  const hi = low(false), lo = low(true);
  const t = new Vehicle(terrain); t.setLowRange(true); t.reset(-240, -130, Math.PI / 2, 0);
  let lowTop = 0; for (let i = 0; i < 25 * 240 && t.pos.x < 230; i++) { t.step(DT, { throttle: 1, brake: 0, steer: along(t, -130), handbrake: false }); lowTop = Math.max(lowTop, t.speed * 3.6); }
  // and in reverse: on the 40 % slope off the pedals, low range holds the truck backing down it, and
  // holds it to a crawl when it rolls forwards against the gear; on the flat it creeps backwards
  const rev = (heading, on) => {
    const st = def.terrain.stamps.find((x) => x.label === 'CLIMB 40%');
    const v = new Vehicle(terrain); v.setLowRange(on); v.reset(st.x0 + 7, st.z, heading, 0); v.gear = -1;
    let peak = 0; for (let i = 0; i < 6 * 240 && Math.abs(v.pos.x - st.x0 - 7) < 9; i++) { v.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false }); peak = Math.max(peak, Math.abs(v.speed) * 3.6); }
    return peak;
  };
  const backHi = rev(Math.PI / 2, false), backLo = rev(Math.PI / 2, true), against = rev(-Math.PI / 2, true);
  const rc = new Vehicle(terrain); rc.setLowRange(true); rc.reset(-200, -130, Math.PI / 2, 0); rc.gear = -1;
  for (let i = 0; i < 8 * 240; i++) rc.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false });
  report(backLo < 15 && backHi > 20 && against < 9 && rc.speed * 3.6 < -1.5 && rc.speed * 3.6 > -6,
    `low range in reverse: backing down a 40 % slope ${backLo.toFixed(0)} km/h (high range ${backHi.toFixed(0)}; expect < 15 and > 20), rolling forwards against the gear ${against.toFixed(0)} km/h (expect < 9), creep ${(rc.speed * 3.6).toFixed(1)} km/h (expect -6 to -1.5)`);
  report(lo.down < 18 && hi.down > 30 && lo.creep > 2 && lo.creep < 6 && lowTop > 75 && lowTop < 90,
    `low range: down a 40 % slope coasting ${lo.down.toFixed(0)} km/h (high range ${hi.down.toFixed(0)}; expect < 18 and > 30), creep ${lo.creep.toFixed(1)} km/h (expect 2-6), top ${lowTop.toFixed(0)} km/h (expect 75-90)`);
}

if (on('articulation')) {
  console.log('articulation');
  const { def, terrain } = await proving();
  const st = def.terrain.stamps.find((s) => s.type === 'articulation'), b = stampBounds(st);
  // never faster than 1.5 m/s, so momentum cannot carry the truck over a hole
  const crawl = (setup, throttle) => {
    const v = new Vehicle(terrain); v.applySetup({ ...STOCK_SETUP, ...setup }); v.reset(b.x0 - 5, st.z, Math.PI / 2, 1);
    let t = 0;
    while (v.pos.x < b.x1 + 4 && t < 60 && v.upY > 0.2) { v.step(DT, { throttle: v.speed < 1.5 ? throttle : 0, brake: 0, steer: Math.max(-1, Math.min(1, (Math.PI / 2 - Math.atan2(v.R[2], v.R[8])) * 2.2 + (v.pos.z - st.z) * 0.25)), handbrake: false }); t += DT; }
    return v.upY <= 0.2 ? 'rolled over' : t >= 60 ? `stuck ${(v.pos.x - b.x0).toFixed(0)} m in` : `through in ${t.toFixed(0)} s`;
  };
  const open = { frontDiff: 0, rearDiff: 0 }, locked = { frontDiff: 2, rearDiff: 2 };
  for (const [name, setup, throttle, through] of [['open', open, 1, false], ['limited-slip', {}, 0.25, false], ['limited-slip', {}, 0.5, true], ['locked', locked, 0.25, true]]) {
    const got = crawl(setup, throttle);
    report(got.startsWith(through ? 'through' : 'stuck'), `${name.padEnd(12)} differentials, ${throttle * 100}% throttle: ${got} (expect ${through ? 'through' : 'stuck'})`);
  }
}

if (on('frames')) {
  console.log('frames');
  const { def, track, terrain } = await world('mesa');
  // a minute of Mesa Loop in frames as Firefox times them at 60 Hz (16.67 ms, give or take 0.7), at
  // the worst moment for the steps: every frame ends just where a step does
  const drive = (scale, look) => {
    const v = new Vehicle(terrain), ap = new Autopilot(track, def.autopilot), drawn = look && new DrawnTruck(v), s = {};
    track.sample(track.gridS, s); v.reset(s.x, s.z, Math.atan2(s.tx, s.tz));
    let seed = 7, at = 0, acc = 0, still = 0, n = 0, stray = 0; const worst = { steps: 0, drawn: 0 }, was = { steps: null, drawn: null };
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 1; k < 60 * 60; k++) {
      const now = k / 60 + (rnd() - 0.5) * 0.0014, dt = (now - at) * scale; at = now;
      const inp = ap.update(v);
      for (acc += dt; acc >= DT; acc -= DT) { if (drawn) drawn.beforeStep(); v.step(DT, inp); }
      if (!drawn) continue;
      drawn.update(acc / DT);
      const speed = Math.hypot(v.vel.x, v.vel.y, v.vel.z);
      for (const [key, p] of [['steps', v.pos], ['drawn', drawn.truck.pos]]) {
        const q = was[key]; was[key] = { ...p };
        if (!q || speed < 15 || v.hit > 0 || v.impact > 0.5) continue;
        const moved = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
        worst[key] = Math.max(worst[key], Math.abs(moved / (speed * dt) - 1));
        if (key === 'drawn') { n++; if (moved < 0.2 * speed * dt) still++; }
      }
      for (let i = 0; i < 4; i++) { const w = drawn.truck.wheels[i]; if (w.contact) stray = Math.max(stray, Math.hypot(w.cx - drawn.truck.pos.x, w.cz - drawn.truck.pos.z)); }
    }
    return { v, worst, still, n, stray };
  };
  for (const scale of [1, 0.25]) {
    const d = drive(scale, true);
    report(d.n > 500 && d.worst.drawn < 0.05 && d.still === 0, `${scale === 1 ? 'full speed' : 'slow motion'}: from one frame to the next the drawn truck moves within ${(100 * d.worst.drawn).toFixed(1)}% of its speed (expect < 5; the bare steps: ${(100 * d.worst.steps).toFixed(0)}%)`);
    if (scale < 1) continue;
    const bare = drive(1, false).v;
    report(['pos', 'vel', 'quat'].every((k) => Object.keys(bare[k]).every((c) => bare[k][c] === d.v[k][c])), 'the physics goes exactly as it does with nobody looking');
    report(d.stray < 3.5, `tyres touch the ground under the truck, also on landing (within ${d.stray.toFixed(1)} m of its middle)`);
  }
  const v = new Vehicle(terrain), drawn = new DrawnTruck(v), s = {};
  track.sample(400, s); v.reset(s.x, s.z, 0, 30); drawn.beforeStep(); v.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  track.sample(900, s); v.reset(s.x, s.z, 1, 0); drawn.update(0.5);
  report(drawn.truck.pos.x === v.pos.x && drawn.truck.pos.z === v.pos.z && Math.abs(drawn.truck.heading - v.heading) < 1e-9, 'put back on the track, it is drawn there at once');
}

if (on('resolution')) {
  console.log('resolution');
  // a GPU that takes `fixed` ms a frame and `full` more for all the pixels, on a 60 Hz screen: a
  // frame that is not ready in time is shown one refresh later
  const play = (minutes, cost, start) => {
    const r = new Resolution(1, 0.55, start); let t = 0, changes = 0, late = 0, slow = 0, seed = 3;
    while (t < minutes * 60) {
      seed = (seed * 16807) % 2147483647;
      const dt = Math.max(1, Math.ceil((cost(t, r.ratio) * (0.95 + 0.1 * (seed / 2147483647)) * 60) / 1000)) / 60;
      t += dt; if (dt > 0.0195) slow += dt;
      if (r.frame(dt, true)) { changes++; if (t > minutes * 30) late++; }
    }
    return { ratio: r.ratio, changes, late, slow: (100 * slow) / t };
  };
  const gpu = (fixed, full) => (t, r) => fixed + full * r * r;
  const fast = play(20, gpu(4, 9));
  report(fast.changes === 0 && fast.ratio === 1, 'a fast GPU keeps every pixel');
  const mid = play(20, gpu(5, 20));                  // just manages 16.7 ms at 0.76
  report(mid.ratio > 0.68 && mid.ratio < 0.86 && mid.late <= 6 && mid.slow < 4, `a slower one settles at ${mid.ratio.toFixed(2)} (expect 0.68-0.86): ${mid.changes} changes in 20 minutes, ${mid.late} in the last 10 (expect at most 6), slow ${mid.slow.toFixed(1)}% of the time (expect < 4)`);
  const laps = play(20, (t, r) => 5 + (t % 90 < 30 ? 24 : 17) * r * r);
  report(laps.late <= 12 && laps.slow < 4, `with a third of every lap heavier than the rest: ${laps.changes} changes in 20 minutes, ${laps.late} in the last 10 (expect at most 12), slow ${laps.slow.toFixed(1)}% of the time (expect < 4)`);
  const again = play(5, gpu(5, 20), mid.ratio);
  report(again.slow < 4, `and starts there the next time: slow ${again.slow.toFixed(1)}% of the first 5 minutes (expect < 4)`);
  const busy = play(15, (t, r) => (t < 180 ? 8 + 26 * r * r : 4 + 9 * r * r));
  report(busy.ratio === 1, `after three minutes of something else keeping the GPU busy it comes back to ${busy.ratio.toFixed(2)} (expect 1.00)`);
  const floor = play(5, () => 33);
  report(floor.ratio === 0.55, 'and it never goes below the floor');
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
