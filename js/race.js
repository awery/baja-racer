// Time-trial logic: laps, checkpoints, splits, best-lap persistence and ghost recording. DOM-free
// apart from localStorage (guarded).
// A point-to-point stage (track.open) is raced as one "lap" from its start line to its finish
// line, so its best lap, splits and ghost are those of the whole run.
const STORE_KEY = 'bajadust.v1';
export const TOTAL_LAPS = 3;
export const CHECKPOINTS = 6;
export const lapsFor = (track) => (track.open ? 1 : TOTAL_LAPS);
// Where the checkpoints are, as distances along the course. The first is the line that ends a
// lap (the start/finish line of a loop, the finish line of a stage); the others follow in the
// order they are met. A stage has one about every kilometre, or cuts its run into `sectors` parts.
export function checkpointsFor(track) {
  const cps = [];
  if (track.open) {
    const n = track.def.sectors || Math.max(2, Math.round(track.raceLength / 1000));
    cps.push(track.finishS);
    for (let i = 1; i < n; i++) cps.push(track.startS + (i * track.raceLength) / n);
  } else for (let i = 0; i < CHECKPOINTS; i++) cps.push((i * track.length) / CHECKPOINTS);
  return cps;
}
const GHOST_HZ = 12;
const STRIDE = 8;      // t, x, y, z, qx, qy, qz, qw

// the first track keeps the original key so records set before tracks were selectable survive
const storeKey = (id) => (id === 'mesa' ? STORE_KEY : `${STORE_KEY}.${id}`);
function loadStore(id) {
  try { return JSON.parse(localStorage.getItem(storeKey(id))) || {}; } catch { return {}; }
}
function saveStore(id, o) {
  try { localStorage.setItem(storeKey(id), JSON.stringify(o)); } catch { /* storage unavailable */ }
}
export function bestLapFor(id) {
  return loadStore(id).bestLap ?? null;
}
function f32ToB64(a) {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToF32(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Float32Array(u.buffer);
}

export class Race {
  constructor(track) {
    this.track = track;
    this.cpS = checkpointsFor(track);
    this.laps = lapsFor(track);
    const st = loadStore(track.id);
    this.bestLap = st.bestLap ?? null;
    this.bestSplits = st.bestSplits ?? null;
    this.bestRace = st.bestRace ?? null;
    this.ghost = null;
    try { if (st.ghost) this.ghost = b64ToF32(st.ghost); } catch { this.ghost = null; }
    this.events = [];
    this._near = {};
    this.resetState();
  }

  resetState() {
    this.state = 'idle';            // idle | countdown | racing | finished | free
    this.countdown = 0;
    this.lap = 1;
    this.lapTime = 0; this.raceTime = 0;
    this.lapTimes = []; this.splits = [];
    this.lastSplit = null;          // time at the last checkpoint passed; outlives the lap, unlike `splits`
    this.nextCp = 1;
    this.hint = -1;
    this.s = 0; this.lateral = 0;
    this.wrongWay = 0;
    this.lastSafeS = this.track.gridS;
    this.rec = []; this.recAcc = 0;
    this.newBest = false;
    this.events.length = 0;
    this._lastBeep = 4;
  }

  startCountdown() {
    this.resetState();
    this.state = 'countdown';
    this.countdown = 3.6;
  }

  // Proving ground: no countdown, laps or clock. update() then only tracks where the truck is.
  startFree() {
    this.resetState();
    this.state = 'free';
  }

  emit(type, data) { this.events.push({ type, ...data }); }

  // `seen`: the truck as it is drawn, if that is not quite where the physics has it (the clock goes
  // by the physics, a ghost is something to look at)
  update(dt, v, seen = v) {
    const tr = this.track;
    const near = tr.nearest(v.pos.x, v.pos.z, this.hint, this._near);
    this.hint = near.i; this.s = near.s; this.lateral = near.d;

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this._lastBeep && n >= 0 && n <= 3) { this._lastBeep = n; this.emit(n === 0 ? 'go' : 'count', { n }); }
      if (this.countdown <= 0) { this.state = 'racing'; this.lapTime = 0; this.raceTime = 0; }
      return;
    }
    if (this.state !== 'racing') return;

    this.lapTime += dt; this.raceTime += dt;

    // remember the last sensible place on the course for resets
    if (near.dist < tr.halfWidth + 2 && v.groundedWheels >= 3 && v.upY > 0.8) this.lastSafeS = near.s;

    // wrong way?
    const along = v.vel.x * tr.tx[near.i] + v.vel.z * tr.tz[near.i];
    this.wrongWay = along < -4 && near.dist < 40 ? this.wrongWay + dt : 0;

    // ghost recording
    this.recAcc += dt;
    if (this.recAcc >= 1 / GHOST_HZ) {
      this.recAcc -= 1 / GHOST_HZ;
      this.rec.push(this.lapTime, seen.pos.x, seen.pos.y, seen.pos.z, seen.quat.x, seen.quat.y, seen.quat.z, seen.quat.w);
    }

    // checkpoints, in order; the start line (cp 0) closes the lap
    const cp = this.cpS[this.nextCp];
    let ds = near.s - cp;
    if (!tr.open) { if (ds > tr.length / 2) ds -= tr.length; else if (ds < -tr.length / 2) ds += tr.length; }
    if (ds >= 0 && ds < 45 && near.dist < 45 && along > 0) {
      if (this.nextCp === 0) this._finishLap(seen);
      else {
        this.splits.push(this.lapTime); this.lastSplit = this.lapTime;
        const ref = this.bestSplits ? this.bestSplits[this.nextCp - 1] : null;
        this.emit('checkpoint', { index: this.nextCp, time: this.lapTime, delta: ref != null ? this.lapTime - ref : null });
        this.nextCp = (this.nextCp + 1) % this.cpS.length;
      }
    }
  }

  _finishLap(seen) {
    const t = this.lapTime;
    this.lapTimes.push(t);
    const prevBest = this.bestLap;
    const isBest = prevBest == null || t < prevBest;
    this.rec.push(t, seen.pos.x, seen.pos.y, seen.pos.z, seen.quat.x, seen.quat.y, seen.quat.z, seen.quat.w);
    if (isBest) {
      this.bestLap = t; this.bestSplits = this.splits.slice();
      this.ghost = new Float32Array(this.rec);
      this.newBest = true;
    }
    this.emit('lap', { lap: this.lap, time: t, best: isBest, delta: prevBest != null ? t - prevBest : null });
    this.rec = []; this.recAcc = 0; this.splits = [];
    this.lapTime = 0; this.nextCp = 1;
    if (this.lap >= this.laps) {
      this.state = 'finished';
      const recordRace = this.bestRace == null || this.raceTime < this.bestRace;
      if (recordRace) this.bestRace = this.raceTime;
      this.emit('finish', { total: this.raceTime, laps: this.lapTimes.slice(), recordRace, delta: prevBest != null ? t - prevBest : null });
    } else this.lap++;
    if (isBest || this.state === 'finished') this.persist();
  }

  persist() {
    const o = { bestLap: this.bestLap, bestSplits: this.bestSplits, bestRace: this.bestRace };
    if (this.ghost) o.ghost = f32ToB64(this.ghost);
    saveStore(this.track.id, o);
  }

  clearRecords() {
    this.bestLap = this.bestSplits = this.bestRace = this.ghost = null;
    saveStore(this.track.id, {});
  }

  // Ghost pose at lap time t -> writes into out {x,y,z,qx,qy,qz,qw}; returns false when there is none
  ghostPose(t, out) {
    const g = this.ghost;
    if (!g || g.length < STRIDE * 2) return false;
    const n = g.length / STRIDE;
    if (t >= g[(n - 1) * STRIDE]) return false;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (g[mid * STRIDE] <= t) lo = mid; else hi = mid; }
    const a = lo * STRIDE, b = hi * STRIDE;
    const f = Math.min(1, Math.max(0, (t - g[a]) / Math.max(1e-4, g[b] - g[a])));
    out.x = g[a + 1] + (g[b + 1] - g[a + 1]) * f; out.y = g[a + 2] + (g[b + 2] - g[a + 2]) * f; out.z = g[a + 3] + (g[b + 3] - g[a + 3]) * f;
    // nlerp, shortest path
    let dot = g[a + 4] * g[b + 4] + g[a + 5] * g[b + 5] + g[a + 6] * g[b + 6] + g[a + 7] * g[b + 7];
    const sg = dot < 0 ? -1 : 1;
    let qx = g[a + 4] + (sg * g[b + 4] - g[a + 4]) * f, qy = g[a + 5] + (sg * g[b + 5] - g[a + 5]) * f;
    let qz = g[a + 6] + (sg * g[b + 6] - g[a + 6]) * f, qw = g[a + 7] + (sg * g[b + 7] - g[a + 7]) * f;
    const l = Math.hypot(qx, qy, qz, qw) || 1;
    out.qx = qx / l; out.qy = qy / l; out.qz = qz / l; out.qw = qw / l;
    return true;
  }
}

export function formatTime(t, signed = false) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const sign = t < 0 ? '-' : signed ? '+' : '';
  // round to hundredths first, so 69.996 reads 1:10.00 rather than 1:010.00
  t = Math.round(Math.abs(t) * 100) / 100;
  const m = Math.floor(t / 60), s = t - m * 60;
  if (signed) return `${sign}${t.toFixed(2)}`;
  return `${sign}${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
