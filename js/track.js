// Track definition: closed spline centreline, resampled at 1 m, with authored
// features (jumps, whoops, dips). DOM-free.
import { clamp, smoothstep } from './noise.js';

// Control points (x, z) in metres. The loop runs counter-clockwise seen from above
// (x to the right, z towards the viewer). Point 0 is the start/finish line.
const CONTROL_POINTS = [
  [-70, 298], [60, 300], [170, 290], [280, 250], [350, 155], [336, 42],
  [252, -14], [168, 42], [84, 112], [-14, 84], [-42, -14], [28, -112],
  [154, -154], [280, -210], [322, -322], [238, -406], [98, -392], [-42, -322],
  [-168, -350], [-300, -308], [-378, -196], [-336, -70], [-238, -14], [-210, 91],
  [-322, 168], [-364, 240], [-290, 300], [-180, 300],
];

export const TRACK_HALF_WIDTH = 7.5;

// Authored features, positioned by distance along the lap (metres).
// jump:   smooth ramp of `len` metres rising to `h`, then a short drop
// whoops: train of rollers
// dip:    smooth depression (wash crossing)
// crest:  smooth rise (blind crest)
export const FEATURES = [
  { type: 'jump', s: 330, len: 16, h: 1.25 },
  { type: 'whoops', s0: 760, s1: 860, amp: 0.34, wl: 9.5 },
  { type: 'crest', s: 1160, len: 60, h: 2.4 },
  { type: 'jump', s: 1420, len: 18, h: 1.5 },
  { type: 'dip', s: 1700, len: 44, h: 1.7 },
  { type: 'jump', s: 2090, len: 20, h: 1.7 },
  { type: 'whoops', s0: 2360, s1: 2440, amp: 0.3, wl: 8.5 },
  { type: 'dip', s: 2700, len: 36, h: 1.3 },
  { type: 'jump', s: 3020, len: 15, h: 1.1 },
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class Track {
  constructor() {
    this.halfWidth = TRACK_HALF_WIDTH;
    this._build();
  }

  _build() {
    const cps = CONTROL_POINTS, n = cps.length;
    // dense sampling
    const dense = [];
    const SUB = 64;
    for (let i = 0; i < n; i++) {
      const p0 = cps[(i - 1 + n) % n], p1 = cps[i], p2 = cps[(i + 1) % n], p3 = cps[(i + 2) % n];
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
      }
    }
    // cumulative length
    const m = dense.length;
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) {
      const a = dense[i], b = dense[(i + 1) % m];
      cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const total = cum[m];
    const count = Math.round(total);       // ~1 m spacing
    const step = total / count;
    this.length = total;
    this.count = count;
    this.step = step;
    this.px = new Float32Array(count);
    this.pz = new Float32Array(count);
    this.tx = new Float32Array(count);
    this.tz = new Float32Array(count);
    this.curv = new Float32Array(count);
    this.py = new Float32Array(count);     // filled by terrain (final surface height)
    this.feat = new Float32Array(count);   // feature height offset along centreline
    let k = 0;
    for (let i = 0; i < count; i++) {
      const s = i * step;
      while (k < m - 1 && cum[k + 1] < s) k++;
      const a = dense[k], b = dense[(k + 1) % m];
      const f = (s - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]);
      this.px[i] = a[0] + (b[0] - a[0]) * f;
      this.pz[i] = a[1] + (b[1] - a[1]) * f;
    }
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count, b = (i + 1) % count;
      const dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    // signed curvature (positive = left turn), smoothed
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i - 3 + count) % count, b = (i + 3) % count;
      const cross = this.tz[a] * this.tx[b] - this.tx[a] * this.tz[b]; // sin of heading change (left positive)
      raw[i] = Math.asin(clamp(cross, -1, 1)) / (6 * step);
    }
    const W = 6;
    for (let i = 0; i < count; i++) {
      let s = 0;
      for (let j = -W; j <= W; j++) s += raw[(i + j + count) % count];
      this.curv[i] = s / (2 * W + 1);
    }
    for (let i = 0; i < count; i++) this.feat[i] = this.featureOffset(i * step);

    // coarse lookup grid for global nearest queries
    this._gridCell = 40;
    this._grid = new Map();
    for (let i = 0; i < count; i += 4) {
      const key = this._key(this.px[i], this.pz[i]);
      let arr = this._grid.get(key);
      if (!arr) this._grid.set(key, (arr = []));
      arr.push(i);
    }
  }

  _key(x, z) {
    return (Math.floor(x / this._gridCell) + 512) * 1024 + (Math.floor(z / this._gridCell) + 512);
  }

  wrapS(s) {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  // Height offset contributed by authored features at lap distance s
  featureOffset(s) {
    let h = 0;
    const L = this.length;
    for (const f of FEATURES) {
      if (f.type === 'whoops') {
        if (s > f.s0 && s < f.s1) {
          const env = smoothstep(f.s0, f.s0 + 10, s) * (1 - smoothstep(f.s1 - 10, f.s1, s));
          h += f.amp * env * (0.5 - 0.5 * Math.cos((2 * Math.PI * (s - f.s0)) / f.wl)) * 2 - f.amp * env * 0.6;
        }
        continue;
      }
      let d = s - f.s;
      if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
      if (f.type === 'jump') {
        // ramp up over len (ending at d=0), rounded lip, then drop over ~len*0.3
        if (d > -f.len && d <= 0) {
          const t = (d + f.len) / f.len;
          h += f.h * t * t * (3 - 2 * t) * (0.55 + 0.45 * t);
        } else if (d > 0 && d < f.len * 0.3) {
          const t = d / (f.len * 0.3);
          h += f.h * (1 - t * t * (3 - 2 * t));
        }
      } else if (f.type === 'dip' || f.type === 'crest') {
        const t = Math.abs(d) / (f.len * 0.5);
        if (t < 1) {
          const c = 0.5 + 0.5 * Math.cos(Math.PI * t);
          h += (f.type === 'dip' ? -1 : 1) * f.h * c;
        }
      }
    }
    return h;
  }

  // Nearest centreline point. `hint` is a previous sample index (or -1 for a global search).
  // Returns { i, s, d, dist } where d is the signed lateral offset (positive = left of travel).
  nearest(x, z, hint = -1, out = {}) {
    const n = this.count;
    let best = -1, bestD = Infinity;
    if (hint >= 0) {
      for (let j = -30; j <= 30; j++) {
        const i = (hint + j + n) % n;
        const dx = x - this.px[i], dz = z - this.pz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) { bestD = d2; best = i; }
      }
      if (bestD > 60 * 60) best = -1;       // lost: fall back to global search
    }
    if (best < 0) {
      bestD = Infinity;
      const gc = this._gridCell;
      const cx = Math.floor(x / gc), cz = Math.floor(z / gc);
      for (let r = 1; r <= 40 && best < 0; r++) {
        for (let ix = cx - r; ix <= cx + r; ix++) {
          for (let iz = cz - r; iz <= cz + r; iz++) {
            const arr = this._grid.get((ix + 512) * 1024 + (iz + 512));
            if (!arr) continue;
            for (const i of arr) {
              const dx = x - this.px[i], dz = z - this.pz[i];
              const d2 = dx * dx + dz * dz;
              if (d2 < bestD) { bestD = d2; best = i; }
            }
          }
        }
      }
      if (best < 0) best = 0;
      // refine around the coarse hit
      const c = best;
      for (let j = -4; j <= 4; j++) {
        const i = (c + j + n) % n;
        const dx = x - this.px[i], dz = z - this.pz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) { bestD = d2; best = i; }
      }
    }
    // project on the tangent for a fractional position
    const dx = x - this.px[best], dz = z - this.pz[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    const lat = dx * this.tz[best] - dz * this.tx[best];
    out.i = best;
    out.s = this.wrapS(best * this.step + along);
    out.d = lat;
    out.dist = Math.abs(lat);
    return out;
  }

  // Interpolated centreline sample at lap distance s
  sample(s, out = {}) {
    const n = this.count;
    const f = this.wrapS(s) / this.step;
    const i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
    out.x = this.px[i] + (this.px[j] - this.px[i]) * t;
    out.z = this.pz[i] + (this.pz[j] - this.pz[i]) * t;
    out.y = this.py[i] + (this.py[j] - this.py[i]) * t;
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t;
    const tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t;
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l;
    out.curv = this.curv[i] + (this.curv[j] - this.curv[i]) * t;
    out.i = i;
    return out;
  }

  // Largest |curvature| between s and s + ahead
  maxCurvature(s, ahead) {
    const n = this.count;
    const i0 = Math.floor(this.wrapS(s) / this.step);
    const cnt = Math.ceil(ahead / this.step);
    let m = 0;
    for (let k = 0; k <= cnt; k += 2) {
      const c = Math.abs(this.curv[(i0 + k) % n]);
      if (c > m) m = c;
    }
    return m;
  }
}
