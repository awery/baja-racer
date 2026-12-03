// Test obstacles for the proving ground: shapes pressed into the terrain after it is generated.
// DOM-free. Every obstacle is a lane running along +x, centred on z = st.z and st.w metres wide
// (except the painted rings). `stampAt` returns the height to add at a point and sets out.w to how
// much of the point belongs to the obstacle (1 inside, fading to 0 over its shoulder).
// A type with `surface` ('sand', 'mud' or 'water') also changes what the ground is made of there;
// water fills its basin up to the level of the ground just outside it.
import { smoothstep } from './noise.js';

const TAU = Math.PI * 2;
const roller = (t) => 0.5 - 0.5 * Math.cos(TAU * t);          // one bump per unit of t, starting in a trough
const launch = (t) => t * t * (3 - 2 * t) * (0.55 + 0.45 * t); // ramp that steepens towards the lip

// sides of a lane: 1 on it, falling to 0 over `edge` metres beyond
const shoulder = (st, z, edge) => 1 - smoothstep(st.w / 2, st.w / 2 + edge, Math.abs(z - st.z));
// fade in and out along the lane
const ends = (st, x, d) => smoothstep(st.x0, st.x0 + d, x) * (1 - smoothstep(st.x1 - d, st.x1, x));

// repeatable pseudo-random number in 0..1 for a grid cell
function cellRand(i, j, s) {
  let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
// rock garden: rounded lumps 0.2 - 0.55 m high and 2.5 - 4.5 m across, scattered one per 3.6 m cell at most
function lumps(u, v, seed) {
  const C = 3.6, cu = Math.floor(u / C), cv = Math.floor(v / C);
  let h = 0;
  for (let i = cu - 1; i <= cu + 1; i++) for (let j = cv - 1; j <= cv + 1; j++) {
    const r = cellRand(i, j, seed);
    if (r > 0.6) continue;
    const lu = (i + 0.2 + 0.6 * cellRand(i, j, seed + 1)) * C, lv = (j + 0.2 + 0.6 * cellRand(i, j, seed + 2)) * C;
    const d = Math.hypot(u - lu, v - lv) / (1.25 + cellRand(i, j, seed + 3));
    if (d < 1) h = Math.max(h, (0.2 + 0.58 * r) * Math.pow(0.5 + 0.5 * Math.cos(Math.PI * d), 0.8));
  }
  return h;
}

// smooth repeatable noise, 0..1, one feature per unit
function vnoise(x, z, seed) {
  const i = Math.floor(x), j = Math.floor(z);
  let fx = x - i, fz = z - j;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = cellRand(i, j, seed), b = cellRand(i + 1, j, seed), c = cellRand(i, j + 1, seed), d = cellRand(i + 1, j + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
// one dune across the wind: a long gentle windward slope, then the slip face, which is nearly
// straight (sand lies at its angle of repose) with only its top and foot rounded
function duneProfile(t) {
  t -= Math.floor(t);
  if (t < 0.68) return 0.5 - 0.5 * Math.cos((Math.PI * t) / 0.68);
  const f = (t - 0.68) / 0.32;
  return 1 - (0.62 * f + 0.38 * f * f * (3 - 2 * f));
}

// Coverage (0..1) of a patch with a natural outline instead of a lane's straight sides: a
// rounded shape filling the stamp's length and width, its edge wandering by about a fifth.
// Used by soft-ground stamps that set `natural` (pools, mud and sand on a race course).
function patch(st, x, z, L, soft) {
  const a = (2 * (x - st.x0)) / L - 1, b = (z - st.z) / (st.w / 2);
  const r = Math.pow(Math.pow(Math.abs(a), 3) + Math.pow(Math.abs(b), 3), 1 / 3);          // squarer than an ellipse
  const n = vnoise((x - st.x0) / 11 + 3.7, (z - st.z) / 11, (st.seed || 0) + 40) - 0.5;
  return 1 - smoothstep(1 - soft, 1, r + 0.42 * n * smoothstep(0.3, 0.9, r));
}

// a banked turn's cross-section: slope of its face, height of its crest, and how far out from the
// centreline the flat top ends and the slope behind it reaches the ground
const BANK_EASE = 5, ROAD_LEAN = 0.093;
function bankShape(st) {
  const slope = Math.tan((st.angle * Math.PI) / 180) - ROAD_LEAN, h = slope * (st.w + 1.5 - BANK_EASE / 2), top = st.w / 2 + 5;
  return { slope, h, top, foot: top + 2.6 * h };
}

const TYPES = {
  // rollers; with `stagger` the left and right halves are half a wavelength apart
  whoops: {
    len: (st) => st.x1 - st.x0,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.5);
      const t = (x - st.x0) / st.wl;
      let r = roller(t);
      if (st.stagger) r += (roller(t + 0.5) - r) * smoothstep(-0.7, 0.7, z - st.z);
      return st.h * r * ends(st, x, Math.min(st.wl, 6)) * out.w;
    },
  },
  // separate rounded humps, `gap` metres apart
  humps: {
    len: (st) => (st.n - 1) * st.gap + st.len,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.2);
      const u = x - st.x0, k = Math.round((u - st.len / 2) / st.gap);
      if (k < 0 || k >= st.n) return 0;
      const d = (u - st.len / 2 - k * st.gap) / st.len;
      return Math.abs(d) < 0.5 ? st.h * (0.5 + 0.5 * Math.cos(TAU * d)) * out.w : 0;
    },
  },
  // launch ramp with a short drop behind the lip
  kicker: {
    len: (st) => st.len * 1.3,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.2 + st.h);
      const u = x - st.x0, back = st.len * 0.3;
      if (u <= st.len) return st.h * launch(u / st.len) * out.w;
      return st.h * (1 - smoothstep(0, 1, (u - st.len) / back)) * out.w;
    },
  },
  // launch ramp, flat top, landing ramp
  table: {
    len: (st) => st.up + st.top + st.down,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.2 + st.h);
      const u = x - st.x0;
      const f = u < st.up ? launch(u / st.up) : u < st.up + st.top ? 1 : 1 - smoothstep(0, 1, (u - st.up - st.top) / st.down);
      return st.h * f * out.w;
    },
  },
  // long approach ramp to a platform, then `n` ledges of `drop` metres back down to the ground
  steps: {
    len: (st) => st.ramp + st.flat + st.n * st.tread,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.2 + st.n * st.drop * 0.8);
      const u = x - st.x0, H = st.n * st.drop;
      if (u < st.ramp) return H * smoothstep(0, 1, u / st.ramp) * out.w;
      const v = u - st.ramp - st.flat;
      if (v < 0) return H * out.w;
      const k = Math.floor(v / st.tread);
      if (k >= st.n) return 0;
      // each ledge falls away over the first 0.9 m of its tread
      return (H - (k + smoothstep(0, 0.9, v - k * st.tread)) * st.drop) * out.w;
    },
  },
  // trenches cut diagonally across the lane, so the wheels drop into them one at a time
  ditches: {
    len: (st) => st.x1 - st.x0,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.5);
      const s = x - st.x0 + (z - st.z) * st.skew;
      const m = ((s % st.gap) + st.gap) % st.gap;
      if (m > st.width) return 0;
      return -st.depth * roller(m / st.width) * ends(st, x, 8) * out.w;
    },
  },
  // articulation: `n` deep holes, alternately under the left and the right wheels and one
  // wheelbase (`gap`) apart, so two diagonally opposite wheels are over holes at the same time.
  // The truck rocks onto three wheels and the fourth hangs clear: what the differentials do with
  // a wheel that has nothing under it decides whether it drives on.
  articulation: {
    len: (st) => (st.n - 1) * st.gap + st.hole + 2 * st.lead,
    at(st, x, z, out) {
      out.w = shoulder(st, z, 1.5);
      const v = z - st.z, a = st.hole / 2;
      const k = Math.round((x - st.x0 - st.lead - a) / st.gap);
      let h = 0;
      // the holes nearest to this point: they do not overlap, so the deepest one is the ground
      for (let i = Math.max(0, k - 1); i <= Math.min(st.n - 1, k + 1); i++) {
        const side = i % 2 ? -1 : 1, du = Math.abs(x - st.x0 - st.lead - a - i * st.gap) / a;
        if (du >= 1 || v * side <= 0) continue;
        const across = smoothstep(0.05, 0.75, v * side) * (1 - smoothstep(st.w / 2 - 0.9, st.w / 2, v * side));
        h = Math.min(h, -st.depth * (1 - smoothstep(0.3, 1, du)) * across);
      }
      return h;
    },
  },
  // side slope: rises across the lane at `angle` degrees to a crest, then falls away over `back` metres
  camber: {
    len: (st) => st.x1 - st.x0,
    z0: (st) => st.z - st.w / 2 - 0.5, z1: (st) => st.z + st.w / 2 + st.back + 0.5,
    at(st, x, z, out) {
      const v = z - (st.z - st.w / 2), crest = st.w * Math.tan((st.angle * Math.PI) / 180);
      out.w = v > -0.5 && v < st.w + st.back + 0.5 ? 1 : 0;
      const f = v <= 0 ? 0 : v < st.w ? v / st.w : 1 - smoothstep(0, 1, (v - st.w) / st.back);
      return crest * f * ends(st, x, 16);
    },
  },
  // banked turn, laid along the course (`s0`, `len`) round a left-hand bend: the road tilts up from
  // its inside edge, easing into `angle` degrees over the first few metres (a fast truck rides high,
  // where it is steepest), to a flat crest, and a slope leads back down behind it. It grows and
  // fades over `ease` metres at either end. The road's own lean in a bend (5 degrees at a radius of
  // 70 m, see terrain.js) is part of the angle.
  bank: {
    len: (st) => st.x1 - st.x0,
    reach: (st) => bankShape(st).foot + 4,
    at(st, x, z, out) {
      const b = bankShape(st), o = st.z - z;                   // metres out from the centreline
      const a = ends(st, x, st.ease);
      if (a <= 0) return 0;
      // the slope behind is as steep at the ends as in the middle, so its foot comes in as the crest
      // comes down, and the built-up earth narrows to the road
      const foot = b.top + (b.foot - b.top) * a, edge = st.w / 2 + (foot - st.w / 2) * smoothstep(0, 0.3, a);
      // (never quite 0 where there is height to add: a cell without coverage is skipped)
      out.w = Math.max(o < foot ? 1e-4 : 0, smoothstep(0, 0.12, a) * smoothstep(-st.w / 2 - 1, -st.w / 2 + 2, o) * (1 - smoothstep(edge, edge + 4, o)));
      const t = o + st.w / 2 - 0.5;                            // and out from the inside edge
      if (t <= 0) return 0;
      const rise = b.slope * (t < BANK_EASE ? (t * t) / (2 * BANK_EASE) : t - BANK_EASE / 2);
      // (the two meet in a rounded shoulder, 2 m across)
      const k = Math.max(0, 1 - Math.abs(rise - b.h) / (b.slope * 2));
      const up = Math.min(rise, b.h) - b.slope * 0.5 * k * k;
      return a * up * (1 - smoothstep(b.top, foot, o));
    },
  },
  // climb at a steady grade to a flat top, then a slope back down
  hill: {
    len: (st) => st.up + st.top + st.down,
    at(st, x, z, out) {
      out.w = shoulder(st, z, st.h * 1.2);
      const u = x - st.x0;
      const f = u < st.up ? u / st.up : u < st.up + st.top ? 1 : 1 - (u - st.up - st.top) / st.down;
      return st.h * Math.max(0, f) * out.w;
    },
  },
  // technical climb: the grade comes in benches (easy, then steep), the lane tilts one way and then
  // the other, two washouts cut across it and the surface is a rock garden. The big boulders that
  // stand on it (st.boulders) are scenery with collision, placed by scenery.js.
  rockclimb: {
    len: (st) => st.up + st.top + st.down,
    at(st, x, z, out) {
      out.w = shoulder(st, z, st.h * 0.9);
      const u = x - st.x0, v = Math.max(-st.w / 2, Math.min(st.w / 2, z - st.z));
      let f;
      if (u < st.up) {
        const t = u / st.up, k = Math.floor(t * 4), bench = (k + smoothstep(0.5, 1, t * 4 - k)) / 4;
        f = t + (bench - t) * 0.65;
      } else if (u < st.up + st.top) f = 1;
      else f = 1 - smoothstep(0, 1, (u - st.up - st.top) / st.down);
      const rough = smoothstep(0, 6, u) * (1 - smoothstep(st.up + st.top - 2, st.up + st.top + 6, u));
      let h = st.h * f;
      h += rough * (Math.sin((u / 46) * TAU) * 0.11 * v + lumps(u, z - st.z, st.seed));
      for (const c of [st.up * 0.36, st.up * 0.74]) {
        const d = (u - c + v * 0.6) / 2.2;
        if (Math.abs(d) < 1) h -= rough * 0.45 * (0.5 + 0.5 * Math.cos(Math.PI * d));
      }
      return h * out.w;
    },
  },
  // dune field: rows of dunes across the wind (which blows towards +x), their crests wandering
  // and their height varying from place to place, smaller dunes riding on them at an angle.
  // Driving with the wind you climb the long slopes and drop off the slip faces; against it,
  // each slip face is a 30-degree wall of soft sand.
  dunes: {
    surface: 'sand',
    len: (st) => st.x1 - st.x0,
    z0: (st) => st.z - st.w / 2 - 1, z1: (st) => st.z + st.w / 2 + 1,
    at(st, x, z, out) {
      const e = st.edge || 22;                       // the field fades into the flat over this distance
      // distance in from the field's edge, less a wandering amount, so the outline is not a rectangle
      const s = st.seed || 0, L = st.wl;
      const d = Math.min(x - st.x0, st.x1 - x, z - (st.z - st.w / 2), st.z + st.w / 2 - z);
      out.w = smoothstep(0, e, d - 1.3 * e * vnoise(x / 47 + 9.2, z / 47, s + 7));
      if (out.w <= 0) return 0;
      const wander = 0.42 * Math.sin(z / 31 + 1.7 * vnoise(z / 60, 0.5, s)) + 0.5 * (vnoise(x / 70, z / 45, s + 1) - 0.5);
      const amp = st.h * (0.35 + 0.65 * vnoise(x / 95 + 3.1, z / 70, s + 2));
      let h = amp * duneProfile(x / L + wander);
      h += 0.16 * amp * duneProfile((x * 0.82 + z * 0.57) / (L * 0.36) + 2.0 * vnoise(x / 40, z / 40, s + 3));
      return h * out.w;
    },
  },
  // soft sand: a shallow pit that undulates gently. (Loose sand does not hold tall, firm ripples:
  // at twice this height the pit drove like a field of small whoops.)
  sandpit: {
    surface: 'sand',
    len: (st) => st.x1 - st.x0,
    at(st, x, z, out) {
      out.w = st.natural ? patch(st, x, z, st.x1 - st.x0, 0.3) : shoulder(st, z, 2.5) * ends(st, x, 10);
      const u = x - st.x0, v = z - st.z;
      return out.w * (-0.06 + 0.07 * roller(u / 5.5 + 0.35 * Math.sin(v / 3.1)) + 0.025 * roller(u / 2.3 + v / 7));
    },
  },
  // mud bog: a churned hollow with two deep wheel ruts wandering along it
  mudbog: {
    surface: 'mud',
    len: (st) => st.x1 - st.x0,
    at(st, x, z, out) {
      out.w = st.natural ? patch(st, x, z, st.x1 - st.x0, 0.25) : shoulder(st, z, 2) * ends(st, x, 6);
      const u = x - st.x0, v = z - st.z + 0.9 * Math.sin(u / 9);
      const rut = Math.exp(-((Math.abs(v) - 1.05) ** 2) / 0.22);
      return out.w * (-0.36 - 0.14 * rut + 0.42 * lumps(u * 1.3, (z - st.z) * 1.3, 31) + 0.05 * roller(u / 2.1 - v / 3.3));
    },
  },
  // water splash: a basin that slopes in, a shallow stretch, then a deeper one, and out again
  ford: {
    surface: 'water',
    len: (st) => st.x1 - st.x0,
    at(st, x, z, out) {
      const u = x - st.x0, L = st.x1 - st.x0;
      const depth = st.shallow + (st.deep - st.shallow) * smoothstep(L * 0.42, L * 0.56, u);
      if (st.natural) {
        // a pond: the bed shelves down from a wandering shore
        const f = patch(st, x, z, L, 0.4);
        out.w = f > 0 ? 1 : 0;
        return -depth * f;
      }
      out.w = shoulder(st, z, 3.5) * ends(st, x, 3);
      const f = smoothstep(0, st.ramp, u) * (1 - smoothstep(L - st.ramp, L, u));
      return -depth * f * shoulder(st, z, 3.5);
    },
  },
  // a circle marked on the ground (no height change)
  ring: {
    at(st, x, z, out) {
      out.w = 1 - smoothstep(st.t / 2, st.t / 2 + 0.8, Math.abs(Math.hypot(x - st.cx, z - st.cz) - st.r));
      return 0;
    },
  },
};

// World-space bounds of a stamp: { x0, x1, z0, z1 }
export function stampBounds(st) {
  if (st.type === 'ring') { const R = st.r + st.t + 1; return { x0: st.cx - R, x1: st.cx + R, z0: st.cz - R, z1: st.cz + R }; }
  const T = TYPES[st.type], m = 14;
  return {
    x0: st.x0, x1: st.x0 + T.len(st),
    z0: T.z0 ? T.z0(st) : st.z - st.w / 2 - m, z1: T.z1 ? T.z1(st) : st.z + st.w / 2 + m,
  };
}

// length along the lane (or along the course)
export const stampLength = (st) => TYPES[st.type].len(st);

// how far to either side of the course's centreline a stamp laid along it can reach
export const stampReach = (st) => (TYPES[st.type].reach ? TYPES[st.type].reach(st) : st.w / 2 + 12);

// 'sand', 'mud', 'water' or undefined
export const stampSurface = (st) => TYPES[st.type].surface;

export function stampAt(st, x, z, out) {
  out.w = 0;
  if (st.type !== 'ring') {
    const u = x - st.x0;
    if (u < 0 || u > TYPES[st.type].len(st)) return 0;
  }
  return TYPES[st.type].at(st, x, z, out);
}
