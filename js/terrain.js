// Procedural desert heightfield with the track carved into it. DOM-free.
//
// Data produced:
//   height : Float32Array(N*N)  metres, sample (ix, iz) at world (-HALF + ix*CELL, -HALF + iz*CELL)
//   info   : Uint8Array(N*N*4)  r,g = surface normal x,z (packed), b = lateral distance to the
//            track centreline (0..LAT_RANGE m), a = dry-lake (playa) mask
import { Noise2D, clamp, lerp, smoothstep } from './noise.js';

export const N = 2048;
export const CELL = 0.75;
export const HALF = (N * CELL) / 2;       // 768 m
export const LAT_RANGE = 24;              // metres encoded in info.b

const COARSE = 8;                          // coarse grid = every 8 fine cells (6 m)
const DF_CELL = 3;                         // distance-field cell (m)
const DF_N = Math.ceil((2 * HALF) / DF_CELL) + 1;
const DF_R = 120;                          // distance-field radius (m)

// Mesas / buttes: [x, z, rx, rz, rotation (deg), height, upper tier (0..1)]
const MESAS = [
  [150, -30, 52, 78, 35, 36, 0.5], [128, -268, 44, 60, -20, 30, 0], [-140, 185, 70, 44, 15, 34, 0.6],
  [-200, -170, 120, 78, -35, 62, 0.7], [470, -60, 70, 120, 10, 56, 0.4], [78, 196, 30, 36, 0, 20, 0],
  [-545, 60, 100, 150, 20, 76, 0.6], [490, 400, 130, 90, -25, 48, 0.3], [-90, 540, 170, 80, 8, 64, 0.5],
  [330, -600, 150, 85, 15, 70, 0.6], [-500, -530, 150, 120, 40, 86, 0.7], [575, -330, 80, 110, -15, 60, 0.2],
  [-610, 420, 90, 130, -30, 70, 0.5], [215, 520, 60, 48, 50, 30, 0], [-338, 418, 34, 40, 0, 26, 0.8],
  [20, -640, 110, 60, -10, 52, 0.4], [660, 130, 70, 100, 25, 66, 0.5], [-660, -190, 80, 120, 5, 64, 0.3],
  [36, 20, 16, 20, 0, 15, 0], [410, 250, 26, 22, 30, 17, 0], [-455, -330, 30, 40, 60, 24, 0.7],
];
for (const m of MESAS) { const a = (m[4] * Math.PI) / 180; m[7] = Math.cos(a); m[8] = Math.sin(a); m[9] = Math.max(m[2], m[3]) * 1.75 + 10; }

// Dry lake bed the track crosses: [x, z, rx, rz]
const PLAYA = [-70, -352, 255, 92];

export class Terrain {
  constructor(track, seed = 20261127) {
    this.track = track;
    this.nA = new Noise2D(seed);
    this.nB = new Noise2D(seed + 101);
    this.nC = new Noise2D(seed + 202);
    this.height = new Float32Array(N * N);
    this.info = new Uint8Array(N * N * 4);
    this.minH = 0; this.maxH = 0;
    this.playaLevel = 0;
  }

  // ---- large-scale analytic shape (no track influence) -----------------------------
  _hills(x, z) {
    const bad = smoothstep(0.05, 0.5, this.nC.get(x / 520 + 1.3, z / 520 + 8.1));
    return 24 * this.nA.fbm(x / 360, z / 360, 4) + 4.5 * this.nB.fbm(x / 95, z / 95, 3)
      + bad * 9 * this.nB.ridged(x / 170 - 4.4, z / 170 + 2.2, 3);
  }

  _rim(x, z) {
    // mountains surrounding the playable basin
    const r = Math.hypot(x, z);
    const m = smoothstep(640, 1700, r);
    if (m <= 0) return 0;
    const ridge = this.nC.ridged(x / 1300 + 3.1, z / 1300 - 1.7, 5);
    const far = smoothstep(1500, 4200, r);
    return m * (40 + 330 * ridge * (0.55 + 0.8 * far) + 30 * this.nA.fbm(x / 260, z / 260, 3));
  }

  // Height of mesas / buttes at a point (0 when away from all of them)
  _mesas(x, z) {
    let h = 0, warp = 0, fine = 0, has = false;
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
    const track = this.track;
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
    let pl = 0, pc = 0;
    for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) {
      pl += this._hills(PLAYA[0] + a * PLAYA[2] * 0.6, PLAYA[1] + b * PLAYA[3] * 0.6); pc++;
    }
    this.playaLevel = pl / pc - 1.5;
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
      const pass = (src, dst, W) => {
        let acc = 0;
        for (let j = -W; j <= W; j++) acc += src[(j + cnt) % cnt];
        for (let i = 0; i < cnt; i++) {
          dst[i] = acc / (2 * W + 1);
          acc += src[(i + W + 1) % cnt] - src[(i - W + cnt) % cnt];
        }
      };
      const t1 = new Float32Array(cnt);
      pass(rawY, t1, 22);
      pass(t1, profile, 22);
    }
    this._profile = profile;

    // 5. per-cell detail + carving
    const nA = this.nA, nB = this.nB, nC = this.nC;
    const halfW = track.halfWidth;
    const info = this.info;
    const lat = new Float32Array(N * N).fill(LAT_RANGE);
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
          for (let j = -10; j <= 10; j++) {
            const i = (cidx + j + cnt) % cnt;
            const ddx = x - track.px[i], ddz = z - track.pz[i];
            const d2 = ddx * ddx + ddz * ddz;
            if (d2 < bd) { bd = d2; best = i; }
          }
          const ddx = x - track.px[best], ddz = z - track.pz[best];
          const along = ddx * track.tx[best] + ddz * track.tz[best];
          const side = ddx * track.tz[best] - ddz * track.tx[best];
          const d = Math.abs(side);
          const sf = best + along / track.step;
          const i0 = ((Math.floor(sf) % cnt) + cnt) % cnt, i1 = (i0 + 1) % cnt, ft = sf - Math.floor(sf);
          const py = lerp(profile[i0], profile[i1], ft);
          const feat = lerp(track.feat[i0], track.feat[i1], ft);
          const curv = lerp(track.curv[i0], track.curv[i1], ft);

          lat[o] = Math.min(LAT_RANGE, d);
          // banking: inside of the turn is lower
          const bank = clamp(curv * 6.5, -0.11, 0.11) * clamp(side, -halfW - 3, halfW + 3);
          // surface roughness of the racing line + shallow ruts
          const rough = 0.05 * nC.get(x / 3.1 + 70, z / 3.1) + 0.02 * nA.get(x / 1.3, z / 1.3 + 30);
          const rut = -0.035 * Math.exp(-((d - 1.05) * (d - 1.05)) / 0.18);
          // pushed-out berm at the edges
          const berm = 0.26 * Math.exp(-((d - halfW - 1.6) * (d - halfW - 1.6)) / 2.6) * (0.6 + 0.5 * nB.get(x / 9, z / 9));
          const featW = 1 - smoothstep(halfW + 2.5, halfW + 13, d);
          const target = py - bank + rough + rut + feat * featW;
          const w = 1 - smoothstep(halfW + 1, halfW + 30, d);
          h = lerp(h, target, w) + berm + feat * featW * (1 - w);
        }
        H[o] = h;
      }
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

  // ---- queries ---------------------------------------------------------------------
  heightAt(x, z) {
    let fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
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
    const e = CELL;
    const sx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const sz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    const il = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
    out.x = -sx * il; out.y = il; out.z = -sz * il;
    return out;
  }

  // 0 on the racing surface .. 1 fully off-track, plus playa mask
  surfaceAt(x, z, out) {
    let fx = Math.round((x + HALF) / CELL), fz = Math.round((z + HALF) / CELL);
    fx = clamp(fx, 0, N - 1); fz = clamp(fz, 0, N - 1);
    const o = (fz * N + fx) * 4;
    const d = (this.info[o + 2] / 255) * LAT_RANGE;
    out.lat = d;
    out.off = smoothstep(this.track.halfWidth - 0.5, this.track.halfWidth + 3.5, d);
    out.playa = this.info[o + 3] / 255;
    return out;
  }

  trackDistance(x, z) {
    const fx = clamp((x + HALF) / DF_CELL, 0, DF_N - 1.001), fz = clamp((z + HALF) / DF_CELL, 0, DF_N - 1.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const k = iz * DF_N + ix, D = this._dfD;
    return lerp(lerp(D[k], D[k + 1], tx), lerp(D[k + DF_N], D[k + DF_N + 1], tx), tz);
  }

  inBounds(x, z, margin = 0) {
    return Math.abs(x) < HALF - margin && Math.abs(z) < HALF - margin;
  }
}
