// Test obstacles for the proving ground: shapes pressed into the terrain after it is generated.
// DOM-free. Every obstacle is a lane running along +x, centred on z = st.z and st.w metres wide
// (except the painted rings). `stampAt` returns the height to add at a point and sets out.w to how
// much of the point belongs to the obstacle (1 inside, fading to 0 over its shoulder).
import { smoothstep } from './noise.js';

const TAU = Math.PI * 2;
const roller = (t) => 0.5 - 0.5 * Math.cos(TAU * t);          // one bump per unit of t, starting in a trough
const launch = (t) => t * t * (3 - 2 * t) * (0.55 + 0.45 * t); // ramp that steepens towards the lip

// sides of a lane: 1 on it, falling to 0 over `edge` metres beyond
const shoulder = (st, z, edge) => 1 - smoothstep(st.w / 2, st.w / 2 + edge, Math.abs(z - st.z));
// fade in and out along the lane
const ends = (st, x, d) => smoothstep(st.x0, st.x0 + d, x) * (1 - smoothstep(st.x1 - d, st.x1, x));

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

export function stampAt(st, x, z, out) {
  out.w = 0;
  if (st.type !== 'ring') {
    const u = x - st.x0;
    if (u < 0 || u > TYPES[st.type].len(st)) return 0;
  }
  return TYPES[st.type].at(st, x, z, out);
}
