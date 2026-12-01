// Draw a course's map to a PNG (no browser): shaded relief, lake bed, soft ground, the centreline
// with a tick every kilometre, start and finish. For laying out or checking a course.
//
//   node tools/dev/map.mjs <course id> out.png [pixels=1024] [contour interval in metres=0 (none)]
//
// Also prints the course's length, steepest grades, tightest bends and how close it comes to itself,
// and with contours a profile: height and grade every 100 m.
import fs from 'fs';
import zlib from 'zlib';
import { Track, trackById } from '../../js/track.js';
import { Terrain, N } from '../../js/terrain.js';

const [id = 'mesa', out = 'map.png', size = '1024', contour = '0'] = process.argv.slice(2);
const CONTOUR = Number(contour);
const S = Number(size), def = trackById(id), track = new Track(def), terrain = new Terrain(track);
await terrain.generate();
const HALF = terrain.half, px = (2 * HALF) / S;
const img = Buffer.alloc(S * S * 3);
const sf = {};
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
  const x = -HALF + (i + 0.5) * px, z = -HALF + (j + 0.5) * px;
  const h = terrain.heightAt(x, z), e = px;
  // lit from the north-west, with a height tint
  const sx = (terrain.heightAt(x + e, z) - terrain.heightAt(x - e, z)) / (2 * e), sz = (terrain.heightAt(x, z + e) - terrain.heightAt(x, z - e)) / (2 * e);
  const shade = Math.max(0.25, Math.min(1.5, 1 - 1.6 * (sx + sz) * 0.7));
  const t = Math.max(0, Math.min(1, (h - terrain.minH) / Math.max(1, Math.min(140, terrain.maxH - terrain.minH))));
  let r = 150 + 80 * t, g = 125 + 70 * t, b = 95 + 60 * t;
  terrain.surfaceAt(x, z, sf);
  if (sf.playa > 0.3) { r = 225; g = 215; b = 195; }
  if (sf.sand > 0.2) { r = 240; g = 200; b = 90; }
  if (sf.mud > 0.2) { r = 110; g = 70; b = 40; }
  if (sf.water > 0.02) { r = 60; g = 150; b = 255; }
  if (sf.lat < track.halfWidth) { r = 250; g = 250; b = 250; }
  if (sf.paved > 0.5) { r = 70; g = 75; b = 85; }
  else if (CONTOUR && (Math.floor(h / CONTOUR) !== Math.floor(terrain.heightAt(x + px, z) / CONTOUR) || Math.floor(h / CONTOUR) !== Math.floor(terrain.heightAt(x, z + px) / CONTOUR))) { r *= 0.45; g *= 0.4; b *= 0.35; }
  const o = (j * S + i) * 3;
  img[o] = Math.min(255, r * shade); img[o + 1] = Math.min(255, g * shade); img[o + 2] = Math.min(255, b * shade);
}
const dot = (x, z, rad, col) => {
  const ci = (x + HALF) / px, cj = (z + HALF) / px;
  for (let j = Math.floor(cj - rad); j <= cj + rad; j++) for (let i = Math.floor(ci - rad); i <= ci + rad; i++) {
    if (i < 0 || j < 0 || i >= S || j >= S || (i - ci) ** 2 + (j - cj) ** 2 > rad * rad) continue;
    img.set(col, (j * S + i) * 3);
  }
};
const smp = {};
for (let s = 0; s < track.length; s += px * 0.5) { track.sample(s, smp); dot(smp.x, smp.z, 1.2, [200, 30, 30]); }
for (let km = 1; km * 1000 < track.raceLength; km++) { track.sample(track.startS + km * 1000, smp); dot(smp.x, smp.z, 5, [20, 20, 20]); dot(smp.x, smp.z, 2 + (km % 5 === 0 ? 2 : 0), [255, 255, 255]); }
track.sample(track.startS, smp); dot(smp.x, smp.z, 7, [30, 200, 60]);
if (track.open) { track.sample(track.finishS, smp); dot(smp.x, smp.z, 7, [20, 20, 20]); dot(smp.x, smp.z, 4, [255, 255, 255]); }

// PNG: 8-bit RGB, one filter byte per row
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (buf) => { let c = -1; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc(S * (S * 3 + 1));
for (let j = 0; j < S; j++) img.copy(raw, j * (S * 3 + 1) + 1, j * S * 3, (j + 1) * S * 3);
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));

// figures
let up = 0, down = 0, upS = 0, downS = 0, tight = 0, tightS = 0;
for (let i = 0; i + 20 < track.count; i++) {
  const g = (track.py[i + 20] - track.py[i]) / (20 * track.step);
  if (g > up) { up = g; upS = i * track.step; } if (g < down) { down = g; downS = i * track.step; }
  if (Math.abs(track.curv[i]) > tight) { tight = Math.abs(track.curv[i]); tightS = i * track.step; }
}
let near = 1e9, nearAt = '';
for (let i = 0; i < track.count; i += 5) for (let j = i + 150; j < track.count; j += 5) {
  if (!track.open && track.count - j + i < 150) continue;
  const d = Math.hypot(track.px[i] - track.px[j], track.pz[i] - track.pz[j]);
  if (d < near) { near = d; nearAt = `s = ${Math.round(i * track.step)} and ${Math.round(j * track.step)}`; }
}
let far = 0; for (let i = 0; i < track.count; i++) far = Math.max(far, Math.hypot(track.px[i], track.pz[i]));
let lo = 1e9, hi = -1e9; for (let i = 0; i < track.count; i++) { lo = Math.min(lo, track.py[i]); hi = Math.max(hi, track.py[i]); }
console.log(`${def.name}: ${(track.raceLength / 1000).toFixed(2)} km raced (${Math.round(track.length)} m of centreline), map ${Math.round(2 * HALF)} m square, ${N} cells of ${terrain.cell} m`);
console.log(`heights ${lo.toFixed(0)} to ${hi.toFixed(0)} m; steepest climb ${(up * 100).toFixed(0)}% at s = ${Math.round(upS)}, descent ${(down * 100).toFixed(0)}% at s = ${Math.round(downS)}`);
console.log(`tightest bend ${(1 / tight).toFixed(0)} m radius at s = ${Math.round(tightS)}; closest to itself ${near.toFixed(0)} m (${nearAt}); farthest from the centre ${far.toFixed(0)} m`);
if (CONTOUR) {
  const rows = [];
  for (let s = 0; s + 100 <= track.length; s += 100) {
    const i = Math.round(s / track.step), j = Math.round((s + 100) / track.step);
    let steep = 0; for (let k = i; k + 20 <= j; k += 5) steep = Math.max(steep, Math.abs(track.py[k + 20] - track.py[k]) / (20 * track.step));
    let tight = 0; for (let k = i; k <= j; k++) tight = Math.max(tight, Math.abs(track.curv[k]));
    rows.push(`${String(s).padStart(5)} m  ${track.py[i].toFixed(0).padStart(4)} m  ${(((track.py[j] - track.py[i]) / 100) * 100).toFixed(0).padStart(4)}%  steepest ${(steep * 100).toFixed(0).padStart(3)}%  tightest ${tight > 1 / 400 ? (1 / tight).toFixed(0).padStart(4) + ' m' : '   --'}`);
  }
  console.log(rows.join('\n'));
}
console.log('wrote', out);
