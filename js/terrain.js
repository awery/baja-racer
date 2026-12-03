// Procedural desert heightfield with the track carved into it. DOM-free.
//
// Data produced:
//   height : Float32Array(N*N)  metres, sample (ix, iz) at world (-HALF + ix*CELL, -HALF + iz*CELL)
//   info   : Uint8Array(N*N*4)  r,g = surface normal x,z (packed), b = lateral distance to the
//            track centreline (0..LAT_RANGE m), a = dry-lake (playa) mask
import { Noise2D, clamp, lerp, smoothstep } from './noise.js';
import { stampAt, stampBounds, stampSurface, stampLength, stampReach } from './stamps.js';
import { PAVED_HALF_WIDTH } from './track.js';

export const N = 2048;
export const CELL = 0.75;                 // the usual cell; a course can ask for a larger one (terrain.cell)
export const HALF = (N * CELL) / 2;       // 768 m
export const LAT_RANGE = 24;              // metres encoded in info.b
export const LN = 1024;                   // baked light map resolution (sun visibility + ambient occlusion)
export const SN = 1024;                   // surface map resolution (soft sand, mud, water depth, tarmac)
export const WATER_MAX = 1.5;             // metres of water that surface-map value 255 stands for

// The map being played: the same N x N samples whatever its size, so a course with a larger
// cell gets a larger map (a long stage: 1.5 m cells, 3 km square) for the same memory and load
// time, at a coarser grain. Set when a Terrain is made; the drawing code builds its shaders from it.
export const world = { cell: CELL, half: HALF };

const COARSE = 8;                          // coarse grid = every 8 fine cells (6 m)
const DF_CELL = 3;                         // distance-field cell (m)
const DF_R = 120;                          // distance-field radius (m)

export class Terrain {
  constructor(track) {
    const P = (this.p = track.def.terrain);
    const seed = P.seed;
    this.cell = P.cell || CELL;
    this.half = (N * this.cell) / 2;
    this.scale = this.cell / CELL;               // map size relative to the usual one
    this.lcell = (N * this.cell) / LN;
    this.dfN = Math.ceil((2 * this.half) / DF_CELL) + 1;
    // per-mesa rotation and bounding radius, precomputed
    this.mesas = P.mesas.map((m) => {
      const a = (m[4] * Math.PI) / 180;
      return [m[0], m[1], m[2], m[3], m[4], m[5], m[6], Math.cos(a), Math.sin(a), Math.max(m[2], m[3]) * 1.75 + 10];
    });
    this.playa = P.playa;
    this.track = track;
    this.nA = new Noise2D(seed);
    this.nB = new Noise2D(seed + 101);
    this.nC = new Noise2D(seed + 202);
    // The maps themselves are made by generate(): a Terrain that is only asked for roadProfile()
    // (the menu's previews of the courses not being played) costs next to nothing.
    this.height = null; this.info = null; this.light = null; this.surf = null;
    this.minH = 0; this.maxH = 0;
    this.playaLevel = 0;
    this.waters = [];                    // pools: { x0, x1, z0, z1, level }
  }

  // The lake bed's level: the average height of the hills it replaces, a little lower
  _lakeLevel() {
    const PLAYA = this.playa;
    let pl = 0, pc = 0;
    for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) {
      pl += this._hills(PLAYA[0] + a * PLAYA[2] * 0.6, PLAYA[1] + b * PLAYA[3] * 0.6); pc++;
    }
    return pl / pc - 1.5;
  }

  // The road's height at every sample of the centreline, without building the height map: the
  // landscape's formula along the route, smoothed and with the authored jumps, whoops, crests and
  // dips added, the way generate() grades the road (less the fine detail and what stamps do).
  // Good to a metre or so: enough to say where a course is steep.
  roadProfile() {
    const tr = this.track, n = tr.count, W = this.p.profileWindow;
    const level = this.playa ? this._lakeLevel() : 0;
    const raw = new Float32Array(n), tmp = new Float32Array(n), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = tr.px[i], z = tr.pz[i];
      raw[i] = lerp(this._hills(x, z) + this._rim(x, z), level, this._playaMask(x, z));
    }
    const at = tr.open ? (i) => (i < 0 ? 0 : i >= n ? n - 1 : i) : (i) => (((i % n) + n) % n);
    const pass = (src, dst) => {
      let acc = 0;
      for (let j = -W; j <= W; j++) acc += src[at(j)];
      for (let i = 0; i < n; i++) { dst[i] = acc / (2 * W + 1); acc += src[at(i + W + 1)] - src[at(i - W)]; }
    };
    pass(raw, tmp); pass(tmp, out);
    for (let i = 0; i < n; i++) out[i] += tr.feat[i];
    return out;
  }

  // ---- large-scale analytic shape (no track influence) -----------------------------
  _hills(x, z) {
    const bad = smoothstep(0.05, 0.5, this.nC.get(x / 520 + 1.3, z / 520 + 8.1));
    const P = this.p;
    const h = P.hillAmp * this.nA.fbm(x / P.hillScale, z / P.hillScale, 4) + P.midAmp * this.nB.fbm(x / P.midScale, z / P.midScale, 3)
      + bad * P.badlands * this.nB.ridged(x / 170 - 4.4, z / 170 + 2.2, 3);
    return P.ranges ? h + this._ranges(x, z) : h;
  }

  // Ranges of hills (terrain.ranges: [x0, z0, x1, z1, half width, height, furrows]): a long rounded
  // ridge between two points, its crest rising and falling and its flanks furrowed (by 0.22 of
  // their height unless given: less for a smooth mountainside). A course that crosses one climbs
  // a pass; one that ends on top of it is a hill climb.
  _ranges(x, z) {
    let h = 0;
    for (const r of this.p.ranges) {
      const ax = r[2] - r[0], az = r[3] - r[1], l2 = ax * ax + az * az;
      const t = l2 > 0 ? clamp(((x - r[0]) * ax + (z - r[1]) * az) / l2, 0, 1) : 0;      // (both ends at one point: a single peak)
      const cx = r[0] + ax * t, cz = r[1] + az * t;
      // the foot wanders in and out, so the range does not end on a straight line
      const d = Math.hypot(x - cx, z - cz) / (r[4] * (1 + 0.3 * this.nB.fbm(x / 260 + 5.1, z / 260 - 8.3, 3)));
      if (d >= 1) continue;
      const crest = 0.78 + 0.44 * this.nC.fbm(cx / 310 + 2.7, cz / 310 + 6.1, 2);
      h += r[5] * crest * (0.5 + 0.5 * Math.cos(Math.PI * d)) * (1 + (r[6] ?? 0.22) * this.nA.fbm(x / 75 - 3, z / 75 + 11, 3));
    }
    return h;
  }

  _rim(x, z) {
    // mountains surrounding the playable basin (which grows with the map)
    const r = Math.hypot(x, z) / this.scale;
    const m = smoothstep(640, 1700, r);
    if (m <= 0) return 0;
    const ridge = this.nC.ridged(x / 1300 + 3.1, z / 1300 - 1.7, 5);
    const far = smoothstep(1500, 4200, r);
    return m * (40 + 330 * ridge * (0.55 + 0.8 * far) + 30 * this.nA.fbm(x / 260, z / 260, 3));
  }

  // Height of mesas / buttes at a point (0 when away from all of them)
  _mesas(x, z) {
    let h = 0, warp = 0, fine = 0, has = false;
    const MESAS = this.mesas;
    for (let i = 0; i < MESAS.length; i++) {
      const m = MESAS[i];
      const dx = x - m[0], dz = z - m[1];
      const B = m[9];
      if (dx > B || dx < -B || dz > B || dz < -B) continue;
      if (!has) {
        has = true;
        warp = this.nB.fbm(x / 120 + 9.7, z / 120 + 4.2, 3);
        fine = this.nC.fbm(x / 17, z / 17, 2);
      }
      const lx = (dx * m[7] + dz * m[8]) / m[2], lz = (-dx * m[8] + dz * m[7]) / m[3];
      const q = Math.sqrt(lx * lx + lz * lz) + 0.3 * warp + 0.035 * fine;
      if (q > 1.6) continue;
      const apron = smoothstep(1.6, 0.93, q);
      const cliff = smoothstep(0.93, 0.8, q + 0.02 * Math.sin(fine * 9));
      let v = 0.3 * apron * apron + 0.7 * cliff;
      if (m[6] > 0) v += 0.45 * m[6] * smoothstep(0.52, 0.4, q + 0.1 * warp);
      v = m[5] * v + cliff * (1.6 * fine + 3 * warp);
      if (v > h) h = v;
    }
    return h;
  }

  _playaMask(x, z) {
    const PLAYA = this.playa;
    if (!PLAYA) return 0;
    const dx = (x - PLAYA[0]) / PLAYA[2], dz = (z - PLAYA[1]) / PLAYA[3];
    const w = 0.16 * this.nB.fbm(x / 85 - 3.3, z / 85 + 7.7, 3);
    const d = Math.sqrt(dx * dx + dz * dz) + w;
    return 1 - smoothstep(0.72, 1.0, d);
  }

  // Analytic far-field height (used outside the heightmap by the distant mesh)
  farHeight(x, z) {
    return lerp(this._hills(x, z) + this._rim(x, z), this.playaLevel, this._playaMask(x, z)) + this._mesas(x, z);
  }

  // ---- generation ------------------------------------------------------------------
  async generate(onProgress = async () => {}) {
    const track = this.track, open = track.open;
    const CELL = this.cell, HALF = this.half, DF_N = this.dfN;
    world.cell = this.cell; world.half = this.half;         // this is now the map being played
    this.height = new Float32Array(N * N);
    this.info = new Uint8Array(N * N * 4);
    this.light = new Uint8Array(LN * LN * 2).fill(255);     // r = sun visibility, g = ambient occlusion
    // r = soft sand, g = mud, b = water depth (0..WATER_MAX), a = tarmac (which stretches of the
    // road are paved; how wide the pavement is comes from the distance to the centreline); only
    // for courses that have such ground
    const paved = track.paved;
    this.surf = paved || (this.p.stamps || []).some((st) => stampSurface(st)) ? new Uint8Array(SN * SN * 4) : null;
    await onProgress(0.02, 'Surveying the course');

    // 1. coarse distance field to the centreline (distance + nearest sample index)
    const dfD = new Float32Array(DF_N * DF_N).fill(1e9);
    const dfI = new Int32Array(DF_N * DF_N).fill(-1);
    const rc = Math.ceil(DF_R / DF_CELL);
    for (let i = 0; i < track.count; i += 2) {
      const px = track.px[i], pz = track.pz[i];
      const cx = Math.round((px + HALF) / DF_CELL), cz = Math.round((pz + HALF) / DF_CELL);
      const z0 = Math.max(0, cz - rc), z1 = Math.min(DF_N - 1, cz + rc);
      const x0 = Math.max(0, cx - rc), x1 = Math.min(DF_N - 1, cx + rc);
      for (let iz = z0; iz <= z1; iz++) {
        const wz = -HALF + iz * DF_CELL - pz;
        for (let ix = x0; ix <= x1; ix++) {
          const wx = -HALF + ix * DF_CELL - px;
          const d2 = wx * wx + wz * wz;
          const k = iz * DF_N + ix;
          if (d2 < dfD[k]) { dfD[k] = d2; dfI[k] = i; }
        }
      }
    }
    for (let k = 0; k < dfD.length; k++) dfD[k] = dfD[k] > 1e8 ? DF_R : Math.min(DF_R, Math.sqrt(dfD[k]));
    this._dfD = dfD; this._dfI = dfI;
    const dfDist = (x, z) => {
      const fx = clamp((x + HALF) / DF_CELL, 0, DF_N - 1.001), fz = clamp((z + HALF) / DF_CELL, 0, DF_N - 1.001);
      const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
      const k = iz * DF_N + ix;
      return lerp(lerp(dfD[k], dfD[k + 1], tx), lerp(dfD[k + DF_N], dfD[k + DF_N + 1], tx), tz);
    };
    await onProgress(0.08, 'Raising mesas');

    // 2. large-scale shape on the coarse grid (with a 1-cell border on each side)
    const CN = N / COARSE + 3;
    const cstep = COARSE * CELL;
    const coarse = new Float32Array(CN * CN);
    // playa level: average hills height over the lake bed
    const PLAYA = this.playa, P = this.p;
    if (PLAYA) this.playaLevel = this._lakeLevel();
    const cPlaya = new Float32Array(CN * CN), cDune = new Float32Array(CN * CN);
    for (let j = 0; j < CN; j++) {
      const z = -HALF + (j - 1) * cstep;
      for (let i = 0; i < CN; i++) {
        const x = -HALF + (i - 1) * cstep;
        const pm = this._playaMask(x, z);
        cPlaya[j * CN + i] = pm;
        cDune[j * CN + i] = smoothstep(-0.25, 0.45, this.nA.get(x / 210 + 5.5, z / 210 - 2.5));
        coarse[j * CN + i] = lerp(this._hills(x, z) + this._rim(x, z), this.playaLevel, pm);
      }
    }
    await onProgress(0.16, 'Shaping dunes');

    // 3. bicubic (Catmull-Rom) upsample, separable
    const H = this.height;
    const tmp = new Float32Array(CN * N);       // rows: coarse j, cols: fine ix
    const w0 = new Float32Array(COARSE), w1 = new Float32Array(COARSE), w2 = new Float32Array(COARSE), w3 = new Float32Array(COARSE);
    for (let k = 0; k < COARSE; k++) {
      const t = k / COARSE, t2 = t * t, t3 = t2 * t;
      w0[k] = 0.5 * (-t + 2 * t2 - t3);
      w1[k] = 0.5 * (2 - 5 * t2 + 3 * t3);
      w2[k] = 0.5 * (t + 4 * t2 - 3 * t3);
      w3[k] = 0.5 * (-t2 + t3);
    }
    for (let j = 0; j < CN; j++) {
      const row = j * CN;
      for (let ix = 0; ix < N; ix++) {
        const c = (ix / COARSE) | 0, k = ix % COARSE;   // coarse index c+1 is the left sample
        tmp[j * N + ix] = coarse[row + c] * w0[k] + coarse[row + c + 1] * w1[k] + coarse[row + c + 2] * w2[k] + coarse[row + c + 3] * w3[k];
      }
    }
    for (let iz = 0; iz < N; iz++) {
      const c = (iz / COARSE) | 0, k = iz % COARSE;
      const a = c * N, b = (c + 1) * N, d = (c + 2) * N, e = (c + 3) * N;
      const o = iz * N;
      const q0 = w0[k], q1 = w1[k], q2 = w2[k], q3 = w3[k];
      for (let ix = 0; ix < N; ix++) H[o + ix] = tmp[a + ix] * q0 + tmp[b + ix] * q1 + tmp[d + ix] * q2 + tmp[e + ix] * q3;
    }
    await onProgress(0.3, 'Grading the track');

    // 4. track vertical profile: smoothed large-scale height along the centreline + features
    const cnt = track.count;
    const rawY = new Float32Array(cnt);
    for (let i = 0; i < cnt; i++) rawY[i] = this.heightAt(track.px[i], track.pz[i]);
    const profile = new Float32Array(cnt);
    {
      // two passes of a +-28 m box filter ~ smooth bell
      // (an open course does not wrap: past its ends the end value repeats)
      const at = open ? (i) => (i < 0 ? 0 : i >= cnt ? cnt - 1 : i) : (i) => (i + cnt) % cnt;
      const pass = (src, dst, W) => {
        let acc = 0;
        for (let j = -W; j <= W; j++) acc += src[at(j)];
        for (let i = 0; i < cnt; i++) {
          dst[i] = acc / (2 * W + 1);
          acc += src[at(i + W + 1)] - src[at(i - W)];
        }
      };
      const t1 = new Float32Array(cnt);
      pass(rawY, t1, P.profileWindow);
      pass(t1, profile, P.profileWindow);
    }
    this._profile = profile;

    // 5. per-cell detail + carving
    const nA = this.nA, nB = this.nB, nC = this.nC;
    const halfW = track.halfWidth;
    const info = this.info;
    const lat = new Float32Array(N * N).fill(LAT_RANGE);
    // Off the road the ground is graded towards a blend of every stretch of road in reach, not
    // only towards the nearest point. Where the two legs of a hairpin, or both sides of a tight
    // bend, pull on the same hillside, the nearest point jumps from one to the other halfway
    // between them, and on a climb the ground would jump with it (cliffs of several metres).
    // The blend weighs road samples by w(d) / d², which shares the ground between two legs about
    // in proportion to how close each is; the road and its edge keep the nearest point's height,
    // and the features (jumps, whoops: short, and kept off tight bends) the nearest point's shape.
    // Samples (every SSTEP-th) are listed per block of SB x SB cells, all those in reach of it.
    const REACH = halfW + 30, REACH2 = REACH * REACH, SB = 16, SBN = N / SB, SSTEP = 4;
    const sbSize = SB * CELL, sbR = REACH + sbSize * 0.75;      // (0.75 > half the block's diagonal)
    const sbStart = new Int32Array(SBN * SBN + 1);
    let sbList = null;
    for (let fill = 0; fill < 2; fill++) {
      const at = fill ? sbStart.slice() : sbStart;
      if (fill) sbList = new Int32Array(sbStart[SBN * SBN]);
      // (an open road's last sample too, so that its end is where it is)
      for (let i = 0; i < cnt; i = i < cnt - 1 && i + SSTEP >= cnt && open ? cnt - 1 : i + SSTEP) {
        const px = track.px[i], pz = track.pz[i];
        const bx0 = Math.max(0, Math.floor((px - sbR + HALF) / sbSize)), bx1 = Math.min(SBN - 1, Math.floor((px + sbR + HALF) / sbSize));
        const bz0 = Math.max(0, Math.floor((pz - sbR + HALF) / sbSize)), bz1 = Math.min(SBN - 1, Math.floor((pz + sbR + HALF) / sbSize));
        for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
          const cx = -HALF + (bx * SB + (SB - 1) / 2) * CELL - px, cz = -HALF + (bz * SB + (SB - 1) / 2) * CELL - pz;
          if (cx * cx + cz * cz >= sbR * sbR) continue;
          if (fill) sbList[at[bz * SBN + bx]++] = i; else at[bz * SBN + bx + 1]++;
        }
      }
      if (!fill) for (let b = 0; b < SBN * SBN; b++) sbStart[b + 1] += sbStart[b];
    }
    let nextYield = 0;
    for (let iz = 0; iz < N; iz++) {
      const z = -HALF + iz * CELL;
      if (iz >= nextYield) { nextYield += 128; await onProgress(0.3 + 0.5 * (iz / N), 'Grading the track'); }
      const fz = (z + HALF) / DF_CELL, dz0 = Math.min(fz | 0, DF_N - 2), tzf = fz - dz0;
      for (let ix = 0; ix < N; ix++) {
        const x = -HALF + ix * CELL;
        const o = iz * N + ix;
        // coarse track distance
        const fx = (x + HALF) / DF_CELL, dx0 = Math.min(fx | 0, DF_N - 2), txf = fx - dx0;
        const dk = dz0 * DF_N + dx0;
        const td = lerp(lerp(dfD[dk], dfD[dk + 1], txf), lerp(dfD[dk + DF_N], dfD[dk + DF_N + 1], txf), tzf);
        // low-frequency masks from the coarse grid
        const cfx = ix / COARSE + 1, cfz = iz / COARSE + 1;
        const ci = cfx | 0, cj = cfz | 0, cu = cfx - ci, cv = cfz - cj, ck = cj * CN + ci;
        const pm = lerp(lerp(cPlaya[ck], cPlaya[ck + 1], cu), lerp(cPlaya[ck + CN], cPlaya[ck + CN + 1], cu), cv);
        const duneAmt = lerp(lerp(cDune[ck], cDune[ck + 1], cu), lerp(cDune[ck + CN], cDune[ck + CN + 1], cu), cv);
        info[o * 4 + 3] = (pm * 255) | 0;

        // natural detail: small dunes + bumps, calmer on the lake bed
        const rx = x * 0.82 + z * 0.57, rz = -x * 0.57 + z * 0.82;
        let detail = duneAmt * 0.55 * (1 - Math.abs(nB.get(rx / 34, rz / 19))) - duneAmt * 0.3;
        detail += 0.13 * nC.get(x / 6.3, z / 6.3) + 0.045 * nA.get(x / 2.1 + 40, z / 2.1);
        detail *= 1 - 0.93 * pm;
        let h = H[o] + detail;
        if (td > 34 && pm < 0.99) {
          const mh = this._mesas(x, z);
          if (mh > 0) h += mh * smoothstep(34, 95, td) * (1 - pm);
        }

        if (td < 46) {
          // exact nearest point on the centreline polyline
          const cidx = dfI[(Math.round(fz) < DF_N ? Math.round(fz) : DF_N - 1) * DF_N + (Math.round(fx) < DF_N ? Math.round(fx) : DF_N - 1)];
          let best = cidx, bd = 1e18;
          for (let q = -1; q < 4; q++) {
            // around the nearest grid point's sample; and, where the corners of the distance
            // field's cell name another stretch of road (near the line halfway between two legs,
            // where the nearest corner can belong to the farther one), around theirs too
            let c0 = cidx;
            if (q >= 0) {
              c0 = dfI[dk + (q & 1) + (q >> 1) * DF_N];
              let gap = Math.abs(c0 - cidx);
              if (!open) gap = Math.min(gap, cnt - gap);
              if (c0 < 0 || gap <= 20) continue;
            }
            for (let j = -10; j <= 10; j++) {
              let i = c0 + j;
              if (open) { if (i < 0 || i >= cnt) continue; } else i = (i + cnt) % cnt;
              const ddx = x - track.px[i], ddz = z - track.pz[i];
              const d2 = ddx * ddx + ddz * ddz;
              if (d2 < bd) { bd = d2; best = i; }
            }
          }
          const ddx = x - track.px[best], ddz = z - track.pz[best];
          const along = ddx * track.tx[best] + ddz * track.tz[best];
          const side = ddx * track.tz[best] - ddz * track.tx[best];
          let d = Math.abs(side);
          let sf = best + along / track.step;
          let i0, i1, ft;
          if (open) {
            // the road stops at its ends: beyond them the distance is to the end point (a rounded end)
            if (sf < 0 || sf > cnt - 1) { d = Math.sqrt(bd); sf = sf < 0 ? 0 : cnt - 1; }
            i0 = Math.min(cnt - 2, Math.floor(sf)); i1 = i0 + 1; ft = sf - i0;
          } else { i0 = ((Math.floor(sf) % cnt) + cnt) % cnt; i1 = (i0 + 1) % cnt; ft = sf - Math.floor(sf); }
          const py = lerp(profile[i0], profile[i1], ft);
          const feat = lerp(track.feat[i0], track.feat[i1], ft);
          const curv = lerp(track.curv[i0], track.curv[i1], ft);

          lat[o] = Math.min(LAT_RANGE, d);
          // banking: inside of the turn is lower
          const bank = clamp(curv * 6.5, -0.11, 0.11) * clamp(side, -halfW - 3, halfW + 3);
          // surface roughness of the racing line + shallow ruts
          let rough = P.trackRough * (0.05 * nC.get(x / 3.1 + 70, z / 3.1) + 0.02 * nA.get(x / 1.3, z / 1.3 + 30));
          let rut = -0.035 * Math.exp(-((d - 1.05) * (d - 1.05)) / 0.18);
          // pushed-out berm at the edges
          let berm = 0.26 * Math.exp(-((d - halfW - 1.6) * (d - halfW - 1.6)) / 2.6) * (0.6 + 0.5 * nB.get(x / 9, z / 9));
          if (paved) {
            // tarmac: a smooth road with graded shoulders (no ruts, no berm), a little lumpy with
            // age, and marked in the surface map from edge to edge of the course
            const pv = lerp(paved[i0], paved[i1], ft);
            if (pv > 0) {
              rough *= 1 - 0.85 * pv; rut *= 1 - pv; berm *= 1 - pv;
              if (d < halfW + 4) { const k = (((iz * SN) / N) | 0) * SN + (((ix * SN) / N) | 0); this.surf[k * 4 + 3] = Math.max(this.surf[k * 4 + 3], Math.round(255 * pv)); }
            }
          }
          const featW = 1 - smoothstep(halfW + 2.5, halfW + 13, d);
          const w = 1 - smoothstep(halfW + 1, halfW + 30, d);
          let road = py - bank;
          const fh = feat * featW;
          if (d > halfW + 1 && w > 0) {
            // the blend of the road in reach (see above), taking over within 6 m of the edge
            let sk = 0, sRoad = 0;
            const sb = ((iz / SB) | 0) * SBN + ((ix / SB) | 0);
            for (let c = sbStart[sb], ce = sbStart[sb + 1]; c < ce; c++) {
              const i = sbList[c], ex = x - track.px[i], ez = z - track.pz[i], e2 = ex * ex + ez * ez;
              if (e2 >= REACH2) continue;
              const k = (1 - smoothstep(halfW + 1, REACH, Math.sqrt(e2))) / e2;
              const sd = ex * track.tz[i] - ez * track.tx[i];
              sRoad += k * (profile[i] - clamp(track.curv[i] * 6.5, -0.11, 0.11) * clamp(sd, -halfW - 3, halfW + 3));
              sk += k;
            }
            if (sk > 0) road = lerp(road, sRoad / sk, smoothstep(halfW + 1, halfW + 7, d));
          }
          const target = road + rough + rut + fh;
          h = lerp(h, target, w) + berm + fh * (1 - w);
        }
        H[o] = h;
      }
    }
    // 5a. spurs: road that carries straight on where the course turns off it. Graded along its
    // own smoothed profile, as the course's road is; marked as road in `lat` (so it is drawn
    // and driven as one) and, for its paved length, as tarmac in the surface map. Where the
    // course's own road is, that keeps its shape.
    for (const sp of track.spurs) {
      const n = Math.ceil(sp.len) + 1, raw = new Float32Array(n), t1 = new Float32Array(n), hc = new Float32Array(n), W = 14;
      for (let i = 0; i < n; i++) raw[i] = this.heightAt(sp.x + sp.tx * i, sp.z + sp.tz * i);
      const at = (i) => (i < 0 ? 0 : i >= n ? n - 1 : i);
      for (const [src, dst] of [[raw, t1], [t1, hc]]) for (let i = 0; i < n; i++) { let a = 0; for (let j = -W; j <= W; j++) a += src[at(i + j)]; dst[i] = a / (2 * W + 1); }
      const pad = halfW + 34, ex = sp.x + sp.tx * sp.len, ez = sp.z + sp.tz * sp.len;
      const ix0 = Math.max(0, Math.floor((Math.min(sp.x, ex) - pad + HALF) / CELL)), ix1 = Math.min(N - 1, Math.ceil((Math.max(sp.x, ex) + pad + HALF) / CELL));
      const iz0 = Math.max(0, Math.floor((Math.min(sp.z, ez) - pad + HALF) / CELL)), iz1 = Math.min(N - 1, Math.ceil((Math.max(sp.z, ez) + pad + HALF) / CELL));
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const x = -HALF + ix * CELL, z = -HALF + iz * CELL, dx = x - sp.x, dz = z - sp.z;
        const u = dx * sp.tx + dz * sp.tz, v = dx * sp.tz - dz * sp.tx;
        if (u < -6 || u > sp.len + 32) continue;
        const d = u > sp.len ? Math.hypot(v, u - sp.len) : Math.abs(v);       // (a rounded end)
        const o = iz * N + ix;
        const w = (1 - smoothstep(halfW + 1, halfW + 16, d)) * smoothstep(-6, 6, u) * smoothstep(3, halfW + 7, lat[o]);
        const pv = 1 - smoothstep(sp.paved - 3, sp.paved + 3, u);
        if (w > 0) {
          const f = Math.min(n - 1.001, Math.max(0, u)), i = f | 0;
          const rough = P.trackRough * (0.05 * nC.get(x / 3.1 + 70, z / 3.1) + 0.02 * nA.get(x / 1.3, z / 1.3 + 30)) * (1 - 0.85 * pv);
          H[o] = lerp(H[o], lerp(hc[i], hc[i + 1], f - i) + rough, w);
        }
        if (u > 0 && d < lat[o]) lat[o] = d;
        if (pv > 0 && this.surf && u > -2 && Math.abs(v) < PAVED_HALF_WIDTH + 1.5) { const k = (((iz * SN) / N) | 0) * SN + (((ix * SN) / N) | 0); this.surf[k * 4 + 3] = Math.max(this.surf[k * 4 + 3], Math.round(255 * pv)); }
      }
    }
    // 5b. stamps (obstacles, soft ground): pressed in on top, and marked as driving surface
    // A stamp with `worn` is cut down where the course runs through it, to that fraction of its
    // height, rising to full height over the 24 m either side that `lat` covers (a line driven
    // through a dune field, its crests knocked down). Distances are taken before stamps mark `lat`.
    // A banked turn is the road itself, tilted: that keeps its ruts and its middle, and the earth
    // behind it is marked like the road's edge.
    const lat0 = (P.stamps || []).some((st) => st.worn !== undefined) ? lat.slice() : null;
    for (const st of P.stamps || []) {
      const kind = stampSurface(st), latMin = st.type === 'bank' ? 5.5 : 0;
      this._eachStampCell(st, (ix, iz, dh, w) => {
        const o = iz * N + ix;
        if (st.worn !== undefined) dh *= lerp(st.worn, 1, smoothstep(halfW + 1, LAT_RANGE, lat0[o]));
        H[o] += dh;
        lat[o] = Math.min(lat[o], latMin + LAT_RANGE * (1 - w));
        if (kind === 'sand' || kind === 'mud') {
          const k = ((iz * SN / N) | 0) * SN + ((ix * SN / N) | 0), c = kind === 'sand' ? 0 : 1;
          this.surf[k * 4 + c] = Math.max(this.surf[k * 4 + c], Math.round(255 * w * (st.soft ?? 1)));
        }
        // built-up earth, not lake bed: it is drawn (and behaves) as graded dirt
        if (st.type !== 'ring') info[o * 4 + 3] = Math.min(info[o * 4 + 3], Math.round(255 * (1 - w)));
      });
    }
    // 5c. pools: water stands level with the ground just before the basin, and only inside it
    for (const st of P.stamps || []) {
      if (stampSurface(st) !== 'water') continue;
      let level;
      if (st.s0 === undefined) level = this.heightAt(st.x0 - 4, st.z) - 0.03;
      else { const sm = track.sample(st.s0 - 4); level = this.heightAt(sm.x, sm.z) - 0.03; }
      const box = this._eachStampCell(st, (ix, iz) => {
        const d = level - H[iz * N + ix];
        if (d <= 0) return;
        const k = (((iz * SN / N) | 0) * SN + ((ix * SN / N) | 0)) * 4 + 2;
        this.surf[k] = Math.max(this.surf[k], Math.min(255, Math.round((d / WATER_MAX) * 255)));
      });
      this.waters.push({ x0: box.x0 - 2, x1: box.x1 + 2, z0: box.z0 - 2, z1: box.z1 + 2, level });
    }
    await onProgress(0.82, 'Laying out the desert');

    // 6. normals + info
    let minH = Infinity, maxH = -Infinity;
    const inv = 1 / (2 * CELL);
    for (let iz = 0; iz < N; iz++) {
      const zm = iz > 0 ? iz - 1 : iz, zp = iz < N - 1 ? iz + 1 : iz;
      for (let ix = 0; ix < N; ix++) {
        const xm = ix > 0 ? ix - 1 : ix, xp = ix < N - 1 ? ix + 1 : ix;
        const o = iz * N + ix;
        const h = H[o];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
        const sx = (H[iz * N + xp] - H[iz * N + xm]) * inv;
        const sz = (H[zp * N + ix] - H[zm * N + ix]) * inv;
        const il = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
        info[o * 4] = clamp(Math.round((-sx * il * 0.5 + 0.5) * 255), 0, 255);
        info[o * 4 + 1] = clamp(Math.round((-sz * il * 0.5 + 0.5) * 255), 0, 255);
        info[o * 4 + 2] = Math.round((lat[o] / LAT_RANGE) * 255);
      }
    }
    this.minH = minH; this.maxH = maxH;

    // 7. final centreline heights
    for (let i = 0; i < cnt; i++) track.py[i] = this.heightAt(track.px[i], track.pz[i]);
    await onProgress(0.9, 'Planting cacti');
  }

  // Calls fn(ix, iz, addedHeight, coverage) for every height cell a stamp covers, and returns the
  // world box it looked at. A lane stamp lies along +x in world space (x0, z). A stamp with `s0`
  // is laid along the course instead: `len` metres from lap distance s0, `w` wide, following the
  // bends (keep it off tight corners and away from the start line).
  _eachStampCell(st, fn) {
    const so = {}, CELL = this.cell, HALF = this.half;
    let box, local = st, map = null;
    if (st.s0 === undefined) {
      const b = stampBounds(st);
      box = { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 };
    } else {
      const tr = this.track;
      local = { ...st, x0: 0, x1: st.len, z: 0 };
      const i0 = Math.max(0, Math.floor(st.s0 / tr.step) - 6), i1 = Math.min(tr.count - 1, Math.ceil((st.s0 + stampLength(local)) / tr.step) + 6);
      const pad = stampReach(st);
      box = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      for (let i = i0; i <= i1; i++) {
        box.x0 = Math.min(box.x0, tr.px[i] - pad); box.x1 = Math.max(box.x1, tr.px[i] + pad);
        box.z0 = Math.min(box.z0, tr.pz[i] - pad); box.z1 = Math.max(box.z1, tr.pz[i] + pad);
      }
      // world point -> [metres along the stamp, metres left of the centreline]
      map = (x, z) => {
        let best = i0, bd = 1e18;
        for (let i = i0; i <= i1; i++) { const dx = x - tr.px[i], dz = z - tr.pz[i], d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; best = i; } }
        const dx = x - tr.px[best], dz = z - tr.pz[best];
        so.u = best * tr.step + dx * tr.tx[best] + dz * tr.tz[best] - st.s0;
        so.v = dx * tr.tz[best] - dz * tr.tx[best];
      };
    }
    const ix0 = Math.max(0, Math.floor((box.x0 + HALF) / CELL)), ix1 = Math.min(N - 1, Math.ceil((box.x1 + HALF) / CELL));
    const iz0 = Math.max(0, Math.floor((box.z0 + HALF) / CELL)), iz1 = Math.min(N - 1, Math.ceil((box.z1 + HALF) / CELL));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      let x = -HALF + ix * CELL, z = -HALF + iz * CELL;
      if (map) { map(x, z); x = so.u; z = so.v; }
      const dh = stampAt(local, x, z, so);
      if (so.w > 0) fn(ix, iz, dh, so.w);
    }
    return box;
  }

  // ---- baked lighting ---------------------------------------------------------------
  // Sun visibility (terrain shadowing itself: mesas, ridges) and a broad ambient-occlusion term,
  // computed once per course and time of day. sunDir = [x, y, z] pointing towards the sun.
  async bakeLight(sunDir, onProgress = async () => {}) {
    const H = this.height, L = this.light, CELL = this.cell, HALF = this.half, LCELL = this.lcell;
    const hl = Math.hypot(sunDir[0], sunDir[2]) || 1;
    const sx = sunDir[0] / hl, sz = sunDir[2] / hl, slope = sunDir[1] / hl;
    const maxH = this.maxH, PEN = 0.014;
    const inv = 1 / CELL, lim = N - 1;
    const R = [2.2, 5.5, 12, 26];
    const dirs = [];
    for (let k = 0; k < 8; k++) dirs.push([Math.cos((k / 8) * Math.PI * 2 + 0.2), Math.sin((k / 8) * Math.PI * 2 + 0.2)]);
    let nextYield = 0;
    for (let j = 0; j < LN; j++) {
      if (j >= nextYield) { nextYield += 128; await onProgress(j / LN); }
      const z = -HALF + (j + 0.5) * LCELL, fz = (z + HALF) * inv;
      for (let i = 0; i < LN; i++) {
        const x = -HALF + (i + 0.5) * LCELL, fx = (x + HALF) * inv;
        const h0 = H[Math.min(lim, fz | 0) * N + Math.min(lim, fx | 0)];
        // --- march towards the sun
        let minMargin = 1, t = 2.4;
        const hr = h0 + 0.35;
        for (;;) {
          const rh = hr + slope * t;
          if (rh > maxH) break;
          const px = fx + sx * t * inv, pz = fz + sz * t * inv;
          if (px < 0 || pz < 0 || px > lim || pz > lim) break;
          const m = (rh - H[(pz | 0) * N + (px | 0)]) / t;
          if (m < minMargin) { minMargin = m; if (m < -PEN) break; }
          t += t < 30 ? 2.2 : t * 0.07;
        }
        const vis = smoothstep(-PEN, PEN, minMargin);
        // --- ambient occlusion: how much higher ground rises around this point
        let occ = 0;
        for (let k = 0; k < 8; k++) {
          const dx = dirs[k][0], dz = dirs[k][1];
          let best = 0;
          for (let r = 0; r < 4; r++) {
            const px = fx + dx * R[r] * inv, pz = fz + dz * R[r] * inv;
            if (px < 0 || pz < 0 || px > lim || pz > lim) continue;
            const s = (H[(pz | 0) * N + (px | 0)] - h0) / R[r];
            if (s > best) best = s;
          }
          occ += best / Math.sqrt(1 + best * best);
        }
        const ao = 1 - Math.min(0.75, (occ / 8) * 1.15);
        const o = (j * LN + i) * 2;
        L[o] = Math.round(vis * 255); L[o + 1] = Math.round(ao * 255);
      }
    }
  }

  // Baked sun visibility at a point (0 = in terrain shadow, 1 = sunlit)
  sunVisAt(x, z) {
    let fx = (x + this.half) / this.lcell - 0.5, fz = (z + this.half) / this.lcell - 0.5;
    if (fx < 0) fx = 0; else if (fx > LN - 1.001) fx = LN - 1.001;
    if (fz < 0) fz = 0; else if (fz > LN - 1.001) fz = LN - 1.001;
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const L = this.light, o = (iz * LN + ix) * 2;
    const a = L[o], b = L[o + 2], c = L[o + LN * 2], d = L[o + LN * 2 + 2];
    return (a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz) / 255;
  }

  // ---- queries ---------------------------------------------------------------------
  heightAt(x, z) {
    let fx = (x + this.half) / this.cell, fz = (z + this.half) / this.cell;
    if (fx < 0) fx = 0; else if (fx > N - 1.001) fx = N - 1.001;
    if (fz < 0) fz = 0; else if (fz > N - 1.001) fz = N - 1.001;
    const ix = fx | 0, iz = fz | 0;
    const tx = fx - ix, tz = fz - iz;
    const H = this.height, o = iz * N + ix;
    const a = H[o], b = H[o + 1], c = H[o + N], d = H[o + N + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  // Smooth surface normal (central differences over ~1 cell). Writes {x,y,z} to out.
  normalAt(x, z, out) {
    const e = this.cell;
    const sx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const sz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    const il = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
    out.x = -sx * il; out.y = il; out.z = -sz * il;
    return out;
  }

  // 0 on the racing surface .. 1 fully off-track, plus playa mask
  surfaceAt(x, z, out) {
    const HALF = this.half;
    let fx = Math.round((x + HALF) / this.cell), fz = Math.round((z + HALF) / this.cell);
    fx = clamp(fx, 0, N - 1); fz = clamp(fz, 0, N - 1);
    const o = (fz * N + fx) * 4;
    const d = (this.info[o + 2] / 255) * LAT_RANGE;
    out.lat = d;
    out.off = smoothstep(this.track.halfWidth - 0.5, this.track.halfWidth + 3.5, d);
    out.playa = this.info[o + 3] / 255;
    if (this.p.freeRoam) out.off *= 1 - out.playa;       // the whole lake bed is fair game
    out.sand = 0; out.mud = 0; out.water = 0; out.paved = 0;
    if (this.surf) {
      // bilinear, so the wheels do not feel the map's 1.5 m steps
      let sx = ((x + HALF) / (2 * HALF)) * SN - 0.5, sz = ((z + HALF) / (2 * HALF)) * SN - 0.5;
      if (sx < 0) sx = 0; else if (sx > SN - 1.001) sx = SN - 1.001;
      if (sz < 0) sz = 0; else if (sz > SN - 1.001) sz = SN - 1.001;
      const ix = sx | 0, iz = sz | 0, tx = sx - ix, tz = sz - iz, S = this.surf, k = (iz * SN + ix) * 4;
      const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
      const at = (c) => (S[k + c] * w00 + S[k + 4 + c] * w10 + S[k + SN * 4 + c] * w01 + S[k + SN * 4 + 4 + c] * w11) / 255;
      out.sand = at(0); out.mud = at(1); out.water = at(2) * WATER_MAX;
      // tarmac: the paved stretches' strip down the middle of the road, where no sand has drifted over it
      if (this.track.paved) out.paved = at(3) * (1 - smoothstep(PAVED_HALF_WIDTH - 0.5, PAVED_HALF_WIDTH + 0.1, d)) * (1 - smoothstep(0.15, 0.45, out.sand));
    }
    return out;
  }

  // on a spur's road (a road the course does not use), or within `margin` metres of it
  onSpur(x, z, margin = 0) {
    for (const sp of this.track.spurs) {
      const dx = x - sp.x, dz = z - sp.z, u = dx * sp.tx + dz * sp.tz;
      if (u > -margin && u < sp.len + margin && Math.abs(dx * sp.tz - dz * sp.tx) < this.track.halfWidth + margin) return true;
    }
    return false;
  }

  trackDistance(x, z) {
    const HALF = this.half, DF_N = this.dfN;
    const fx = clamp((x + HALF) / DF_CELL, 0, DF_N - 1.001), fz = clamp((z + HALF) / DF_CELL, 0, DF_N - 1.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const k = iz * DF_N + ix, D = this._dfD;
    return lerp(lerp(D[k], D[k + 1], tx), lerp(D[k + DF_N], D[k + DF_N + 1], tx), tz);
  }

  inBounds(x, z, margin = 0) {
    return Math.abs(x) < this.half - margin && Math.abs(z) < this.half - margin;
  }
}
