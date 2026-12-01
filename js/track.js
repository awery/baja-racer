// Track definition: closed spline centreline, resampled at 1 m, with authored
// features (jumps, whoops, dips). DOM-free.
import { clamp, smoothstep } from './noise.js';

export const TRACK_HALF_WIDTH = 7.5;

// Course definitions.
//
// points:   control points (x, z) in metres. The loop runs counter-clockwise seen from above
//           (x to the right, z towards the viewer). Point 0 is the start/finish line.
// features: authored bumps, positioned by distance along the lap (metres)
//             jump   - smooth ramp of `len` metres rising to `h`, then a short drop
//             whoops - train of rollers between s0 and s1
//             dip    - smooth depression (wash crossing)
//             crest  - smooth rise (blind crest)
// terrain:  landscape parameters (see terrain.js)
//             mesas  - [x, z, rx, rz, rotation (deg), height, upper tier (0..1)]
//             playa  - dry lake bed [x, z, rx, rz], or null
// A course with `playground: true` has no race: it is a free-drive area. Its extras:
// spawn:    where free drive starts [x, z, heading in degrees (90 = towards +x)]
// terrain.freeRoam - the lake bed counts as a driving surface everywhere (no off-track drag)
// terrain.stamps   - obstacles and soft ground pressed into the terrain (see stamps.js): lanes along +x
//                    in world space (x0, z), or laid along a course (s0, len, w);
//                    `label` puts up a name board (at `sign: [x, z]` if given, else at the lane's entry)
export const TRACKS = [
  {
    id: 'mesa',
    name: 'Mesa Loop',
    blurb: 'Fast and flowing, out across the dry lake',
    points: [
      [-70, 298], [60, 300], [170, 290], [280, 250], [350, 155], [336, 42],
      [252, -14], [168, 42], [84, 112], [-14, 84], [-42, -14], [28, -112],
      [154, -154], [280, -210], [322, -322], [238, -406], [98, -392], [-42, -322],
      [-168, -350], [-300, -308], [-378, -196], [-336, -70], [-238, -14], [-210, 91],
      [-322, 168], [-364, 240], [-290, 300], [-180, 300],
    ],
    features: [
      { type: 'jump', s: 330, len: 16, h: 1.25 },
      { type: 'whoops', s0: 760, s1: 860, amp: 0.34, wl: 9.5 },
      { type: 'crest', s: 1160, len: 60, h: 2.4 },
      { type: 'jump', s: 1420, len: 18, h: 1.5 },
      { type: 'dip', s: 1700, len: 44, h: 1.7 },
      { type: 'jump', s: 2090, len: 20, h: 1.7 },
      { type: 'whoops', s0: 2360, s1: 2440, amp: 0.3, wl: 8.5 },
      { type: 'dip', s: 2700, len: 36, h: 1.3 },
      { type: 'jump', s: 3020, len: 15, h: 1.1 },
    ],
    autopilot: { aLat: 8.5, vMax: 52 },
    terrain: {
      seed: 20261127,
      hillAmp: 24, hillScale: 360, midAmp: 4.5, midScale: 95, badlands: 9,
      profileWindow: 22, trackRough: 1,
      mesas: [
        [150, -30, 52, 78, 35, 36, 0.5], [128, -268, 44, 60, -20, 30, 0], [-140, 185, 70, 44, 15, 34, 0.6],
        [-200, -170, 120, 78, -35, 62, 0.7], [470, -60, 70, 120, 10, 56, 0.4], [78, 196, 30, 36, 0, 20, 0],
        [-545, 60, 100, 150, 20, 76, 0.6], [490, 400, 130, 90, -25, 48, 0.3], [-90, 540, 170, 80, 8, 64, 0.5],
        [330, -600, 150, 85, 15, 70, 0.6], [-500, -530, 150, 120, 40, 86, 0.7], [575, -330, 80, 110, -15, 60, 0.2],
        [-610, 420, 90, 130, -30, 70, 0.5], [215, 520, 60, 48, 50, 30, 0], [-338, 418, 34, 40, 0, 26, 0.8],
        [20, -640, 110, 60, -10, 52, 0.4], [660, 130, 70, 100, 25, 66, 0.5], [-660, -190, 80, 120, 5, 64, 0.3],
        [36, 20, 16, 20, 0, 15, 0], [410, 250, 26, 22, 30, 17, 0], [-455, -330, 30, 40, 60, 24, 0.7],
      ],
      playa: [-70, -352, 255, 92],
    },
  },
  {
    id: 'ridge',
    name: 'Rattlesnake Ridge',
    blurb: 'Short, steep and rough: crests, whoops and jumps',
    points: [
      [-34, 196], [60, 197], [144, 174], [200, 110], [191, 26], [128, -26],
      [51, 8], [-8, 68], [-76, 51], [-94, -26], [-34, -94], [60, -110],
      [144, -153], [162, -230], [94, -280], [-8, -255], [-102, -212], [-196, -196],
      [-255, -119], [-238, -26], [-187, 51], [-212, 128], [-162, 191], [-94, 197],
    ],
    features: [
      { type: 'whoops', s0: 45, s1: 120, amp: 0.36, wl: 9 },
      { type: 'jump', s: 212, len: 16, h: 1.4 },
      { type: 'crest', s: 357, len: 50, h: 2.2 },
      { type: 'jump', s: 510, len: 18, h: 1.7 },
      { type: 'dip', s: 586, len: 36, h: 1.6 },
      { type: 'jump', s: 935, len: 18, h: 1.6 },
      { type: 'jump', s: 996, len: 16, h: 1.3 },
      { type: 'jump', s: 1285, len: 20, h: 1.7 },
      { type: 'whoops', s0: 1340, s1: 1412, amp: 0.38, wl: 10 },
      { type: 'jump', s: 1496, len: 16, h: 1.4 },
      { type: 'whoops', s0: 1904, s1: 1980, amp: 0.34, wl: 9 },
      { type: 'jump', s: 2057, len: 15, h: 1.2 },
    ],
    autopilot: { aLat: 8, vMax: 40 },
    terrain: {
      seed: 20270311,
      hillAmp: 30, hillScale: 250, midAmp: 6, midScale: 80, badlands: 10,
      profileWindow: 13, trackRough: 1.8,
      mesas: [
        [-166, -60, 34, 52, 15, 28, 0.6], [42, -189, 36, 30, 0, 24, 0.8], [81, 106, 48, 34, -20, 30, 0.5],
        [-136, 119, 26, 30, 0, 20, 0], [380, -90, 80, 130, 10, 60, 0.5], [350, 310, 110, 80, -25, 50, 0.4],
        [-480, 80, 90, 140, 15, 70, 0.6], [-420, -420, 120, 90, 35, 66, 0.6], [330, -480, 110, 70, 20, 58, 0.5],
        [-60, 450, 160, 70, 5, 56, 0.5], [-430, 380, 80, 100, -20, 60, 0.3], [600, 180, 80, 110, 20, 64, 0.5],
        [-640, -150, 80, 120, 5, 62, 0.3], [60, -620, 130, 70, -10, 60, 0.4], [620, -420, 90, 110, -15, 62, 0.3],
        [-40, -430, 230, 50, 6, 55, 0.4],
      ],
      playa: null,
    },
  },
  {
    id: 'wash',
    name: 'Coyote Wash',
    blurb: 'Dunes, a sandy wash, a lake crossing and mud',
    // start line on the north straight, heading west; then south through the hills, east over the
    // dunes with the wind, north across the dry lake (which is not dry everywhere) and back
    points: [
      [60, -250], [-60, -255], [-170, -235], [-260, -170], [-290, -70], [-230, 10],
      [-290, 90], [-300, 180], [-240, 250], [-140, 275], [-20, 280], [100, 270],
      [200, 235], [280, 160], [310, 60], [300, -50], [330, -150], [280, -230], [170, -250],
    ],
    features: [
      { type: 'whoops', s0: 350, s1: 420, amp: 0.32, wl: 9.5 },
      { type: 'jump', s: 1335, len: 16, h: 1.2 },
      { type: 'jump', s: 1900, len: 16, h: 1.3 },
    ],
    autopilot: { aLat: 8, vMax: 44 },
    terrain: {
      seed: 20281203,
      hillAmp: 22, hillScale: 320, midAmp: 4.5, midScale: 90, badlands: 8,
      profileWindow: 20, trackRough: 1.1,
      mesas: [
        [0, 0, 60, 90, 20, 40, 0.5], [-110, 80, 40, 50, -10, 28, 0.6], [120, -110, 50, 40, 10, 30, 0.4],
        [-480, -60, 80, 130, 10, 60, 0.5], [-430, 330, 90, 80, -20, 55, 0.4], [20, -470, 150, 70, 5, 58, 0.5],
        [520, -330, 100, 90, 25, 62, 0.4], [600, 120, 70, 130, -10, 64, 0.6], [330, 470, 120, 70, 15, 56, 0.3],
        [-140, 520, 140, 60, -5, 54, 0.5], [-620, 300, 90, 110, 20, 60, 0.3], [-560, -420, 110, 90, 30, 64, 0.5],
        [640, -560, 100, 90, 0, 60, 0.4],
      ],
      playa: [300, 50, 130, 190],
      // soft ground. Stamps with `s0` are laid along the course (see terrain.js); the dune field
      // lies in world space, its wind blowing towards +x, the way the course crosses it.
      stamps: [
        { type: 'sandpit', s0: 596, len: 100, w: 40, natural: true, seed: 2 },
        { type: 'dunes', x0: -200, x1: 120, z: 280, w: 180, h: 3.5, wl: 40, soft: 0.4, seed: 5, edge: 26, worn: 0.3 },
        { type: 'ford', s0: 1512, len: 86, w: 70, natural: true, shallow: 0.3, deep: 0.55, seed: 4 },
        { type: 'mudbog', s0: 1640, len: 60, w: 44, natural: true, seed: 9 },
      ],
    },
  },
  {
    id: 'proving',
    name: 'Proving Ground',
    blurb: 'Bumps, jumps, climbs and a skid pad to test the suspension',
    playground: true,
    spawn: [-205, 30, 90],
    // a perimeter road round the lake (the autopilot laps it in the menu); the obstacles are inside
    points: [
      [-60, 170], [60, 170], [190, 170], [360, 170], [409.5, 149.5], [430, 100], [430, 0], [430, -75],
      [430, -150], [409.5, -199.5], [360, -220], [190, -220], [60, -220], [-60, -220], [-190, -220],
      [-239.5, -199.5], [-260, -150], [-260, -75], [-260, 0], [-260, 100], [-239.5, 149.5], [-190, 170],
    ],
    features: [],
    autopilot: { aLat: 7.5, vMax: 34 },
    terrain: {
      seed: 20271127,
      hillAmp: 22, hillScale: 330, midAmp: 4, midScale: 90, badlands: 8,
      profileWindow: 22, trackRough: 0.6,
      mesas: [
        [-470, -120, 70, 110, 10, 58, 0.5], [-430, 250, 90, 70, -20, 52, 0.4], [-120, 420, 130, 60, 5, 50, 0.5],
        [250, 400, 100, 70, 20, 56, 0.3], [620, 110, 70, 120, -10, 62, 0.6], [600, -300, 90, 80, 30, 54, 0.4],
        [120, -430, 140, 60, -5, 58, 0.5], [-250, -420, 100, 70, 15, 50, 0.3], [640, -480, 110, 90, 0, 66, 0.4],
        [-640, 460, 100, 100, 25, 64, 0.5], [-650, -420, 90, 110, -15, 60, 0.3], [620, 500, 100, 90, 10, 60, 0.4],
      ],
      playa: [85, -25, 470, 300],
      freeRoam: true,
      stamps: [
        // a lane of its own north of the whoops: crawled, not raced, so it needs no run-up.
        // `gap` is the truck's wheelbase, which puts diagonally opposite wheels over holes together
        { type: 'articulation', label: 'ARTICULATION', x0: -60, n: 8, gap: 3.2, hole: 3, lead: 2, depth: 1, z: 134, w: 7 },
        { type: 'whoops', label: 'WHOOPS', x0: -170, x1: -62, z: 100, w: 12, h: 0.7, wl: 9 },
        { type: 'whoops', label: 'BIG WHOOPS', x0: -20, x1: 120, z: 100, w: 12, h: 1.1, wl: 14 },
        { type: 'whoops', label: 'OFFSET BUMPS', stagger: true, x0: -170, x1: -74, z: 70, w: 10, h: 0.55, wl: 8 },
        { type: 'whoops', label: 'WASHBOARD', x0: -40, x1: 41, z: 70, w: 10, h: 0.12, wl: 3 },
        { type: 'humps', label: 'SPEED BUMPS', x0: 75, n: 6, gap: 14, len: 3.2, z: 70, w: 10, h: 0.35 },
        { type: 'kicker', label: 'JUMP 1.0 m', x0: -150, len: 12, z: 30, w: 14, h: 1.0 },
        { type: 'kicker', label: 'JUMP 1.7 m', x0: -80, len: 16, z: 30, w: 14, h: 1.7 },
        { type: 'table', label: 'TABLETOP 2.6 m', x0: 10, up: 22, top: 16, down: 26, z: 30, w: 16, h: 2.6 },
        { type: 'steps', label: 'STEPS 0.8 m', x0: -170, ramp: 46, flat: 12, n: 3, drop: 0.8, tread: 12, z: -10, w: 12 },
        { type: 'ditches', label: 'DITCHES', x0: -50, x1: 60, z: -10, w: 12, depth: 0.6, width: 5, gap: 13, skew: 0.7 },
        { type: 'camber', label: 'SIDE SLOPE 20°', x0: -170, x1: -60, z: -48, w: 13, angle: 20, back: 8 },
        { type: 'camber', label: 'SIDE SLOPE 30°', x0: -20, x1: 100, z: -48, w: 12, angle: 30, back: 9 },
        { type: 'hill', label: 'CLIMB 25%', x0: -170, up: 32, top: 10, down: 20, z: -100, w: 14, h: 8 },
        { type: 'hill', label: 'CLIMB 40%', x0: -85, up: 20, top: 10, down: 20, z: -100, w: 14, h: 8 },
        { type: 'hill', label: 'CLIMB 70%', x0: -10, up: 11.5, top: 10, down: 22, z: -100, w: 14, h: 8 },
        {
          // in a lane of its own, so the hill climbs keep a clear run-up from both ends
          type: 'rockclimb', label: 'ROCK CLIMB', x0: -60, up: 84, top: 12, down: 26, z: -160, w: 18, h: 12, seed: 7,
          // boulders to thread between: [metres up the lane, metres across from its centre line, size]
          boulders: [
            [10, -6.5, 1.3], [10, 6.8, 1.2], [19, 1.5, 1.4], [27, -5.0, 1.5], [29, 7.2, 1.1], [36, 3.5, 1.3], [37, -8, 1.0],
            [45, -2.0, 1.6], [52, 6.0, 1.4], [54, -7.2, 1.2], [61, 0.8, 1.2], [68, -5.5, 1.5], [70, 6.5, 1.3],
            [78, 2.5, 1.4], [80, -7.5, 1.1], [88, -1.0, 1.2], [90, 7.5, 1.3],
          ],
        },
        { type: 'sandpit', label: 'SOFT SAND', x0: -198, x1: -98, z: -160, w: 14 },
        { type: 'mudbog', label: 'MUD BOG', x0: 82, x1: 138, z: -160, w: 13 },
        { type: 'ford', label: 'WATER SPLASH', x0: 152, x1: 214, z: -160, w: 13, ramp: 11, shallow: 0.35, deep: 0.8 },
        // east end: a dune field, firmer than the sand pit (`soft`), the wind blowing towards +x
        { type: 'dunes', label: 'DUNES', x0: 236, x1: 394, z: -25, w: 290, h: 7.5, wl: 40, soft: 0.65, seed: 11, sign: [229, 52] },
        { type: 'ring', label: 'SKID PAD', cx: 165, cz: 0, r: 38, t: 1.6 },
        { type: 'ring', cx: 165, cz: 0, r: 15, t: 1.6 },
      ],
    },
  },
];

export function trackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class Track {
  constructor(def = TRACKS[0]) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.halfWidth = TRACK_HALF_WIDTH;
    this._build();
  }

  _build() {
    const cps = this.def.points, n = cps.length;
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
    for (const f of this.def.features) {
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
