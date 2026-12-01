// A 1940s step-side pickup left to rust in the desert. No CC0 scan of one exists, so it is built
// here from lofted and swept shapes, like the race truck: a rounded cab, a narrow hood with a tall
// grille, bulbous fenders swept round the wheels, running boards and a bed with its tailgate
// hanging open. One geometry with two material groups: the rusted metal (a tileable canvas texture
// laid on by box mapping) and the dark of the empty windows and the grille's backing.
//
// Body frame as the race truck's: +x left, +y up, +z forward; the ground is at y = 0 when the
// wheels stand on tyres (axles AXLE_Y up). The wheels are not part of it: the scenery puts the
// scanned rusted rims at WHEELS (or leaves one off), and lowers and tilts the body to suit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const AXLE_Y = 0.36;
export const WHEELS = [[0.74, 1.45], [-0.74, 1.45], [0.74, -1.5], [-0.74, -1.5]];     // x, z of each wheel centre
export const LENGTH = 4.85, WIDTH = 2.06, HEIGHT = 1.86;

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };

// a closed tube through rings of points (all the same length), with flat caps at both ends
function loft(rings, caps = true) {
  const M = rings[0].length, pos = [], idx = [];
  rings.forEach((r) => r.forEach((p) => pos.push(p[0], p[1], p[2])));
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + ((j + 1) % M);
    idx.push(a, b, a + M, b, b + M, a + M);
  }
  if (caps) for (const [ring, flip] of [[rings[0], true], [rings[rings.length - 1], false]]) {
    const base = pos.length / 3, c = [0, 0, 0];
    ring.forEach((p) => { pos.push(p[0], p[1], p[2]); for (let k = 0; k < 3; k++) c[k] += p[k] / M; });
    pos.push(c[0], c[1], c[2]);
    for (let j = 0; j < M; j++) { const a = base + j, b = base + ((j + 1) % M); if (flip) idx.push(base + M, b, a); else idx.push(base + M, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

// A section across the body at z: a superellipse, wider at its foot than at its top (hwBot, hwTop)
// and rounder above than below (nTop, nBot).
function section(z, { hwBot, hwTop, yBot, yTop, nTop = 3.5, nBot = 9 }, M = 32) {
  const ring = [], ym = (yBot + yTop) / 2, hh = (yTop - yBot) / 2;
  for (let j = 0; j < M; j++) {
    const f = (j / M) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f), n = s > 0 ? nTop : nBot;
    const y = ym + hh * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
    const hw = lerp(hwBot, hwTop, (y - yBot) / (yTop - yBot));
    ring.push([hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), y, z]);
  }
  return ring;
}

// the cab's sections, back to front: z, half width at the sill and at the roof, roof height
const CAB = [[-0.47, 0.74, 0.6, 1.66], [-0.44, 0.79, 0.67, 1.8], [-0.38, 0.81, 0.7, 1.85], [0.38, 0.81, 0.7, 1.86],
  [0.46, 0.81, 0.69, 1.82], [0.56, 0.81, 0.68, 1.7], [0.66, 0.81, 0.67, 1.57], [0.8, 0.81, 0.66, 1.42]];
const cabAt = (z) => {
  let i = 0;
  while (i < CAB.length - 2 && z > CAB[i + 1][0]) i++;
  const a = CAB[i], b = CAB[i + 1], t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0])));
  return { hwBot: lerp(a[1], b[1], t), hwTop: lerp(a[2], b[2], t), yBot: 0.7, yTop: lerp(a[3], b[3], t) };
};
// where the cab's skin is: its side at height y, its top at lateral x (for laying the windows on it)
function cabSide(z, y) {
  const r = section(z, cabAt(z), 96).filter((p) => p[0] > 0);
  for (let k = 0; k < r.length - 1; k++) {
    const p = r[k], q = r[k + 1];
    if ((p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1]) return lerp(p[0], q[0], (y - p[1]) / (q[1] - p[1]));
  }
  return r[0][0];
}
function cabTop(z, x) {
  const r = section(z, cabAt(z), 96).filter((p) => p[1] > 1.2);
  for (let k = 0; k < r.length - 1; k++) {
    const p = r[k], q = r[k + 1];
    if ((p[0] - x) * (q[0] - x) <= 0 && p[0] !== q[0]) return lerp(p[1], q[1], (x - p[0]) / (q[0] - p[0]));
  }
  return cabAt(z).yTop;
}
// a panel on the cab's skin, a hair proud of it: corners from f(i, j) for i, j in 0..1
function skinPanel(f, nu = 6, nv = 4) {
  const pos = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(...f(i / nu, j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

// A fender swept round a wheel: its cross-section is a bulging arch with short skirts, carried
// along an arc round the wheel centre (angles in degrees, 0 = forward, 90 = up) and, for the front
// ones, on down into the running board. Both ends are rounded off unless they run into something.
function fender(xc, zc, R, th0, th1, { a, b, skirt, tail = null, taper0 = true, taper1 = true }) {
  const path = [];
  const N = 18;
  for (let i = 0; i <= N; i++) { const th = lerp(th0, th1, i / N) * Math.PI / 180; path.push([zc + R * Math.cos(th), AXLE_Y + R * Math.sin(th)]); }
  if (tail) { const l = path[path.length - 1]; for (let k = 1; k <= 4; k++) path.push([lerp(l[0], tail[0], k / 4), lerp(l[1], tail[1], k / 4)]); }
  const K = 10, rings = [];
  path.forEach((p, i) => {
    const q = path[Math.min(i + 1, path.length - 1)], o = path[Math.max(i - 1, 0)];
    let tz = q[0] - o[0], ty = q[1] - o[1]; const tl = Math.hypot(tz, ty); tz /= tl; ty /= tl;
    let vz = -ty, vy = tz;                                                     // across the path, away from the wheel
    if (vz * (p[0] - zc) + vy * (p[1] - AXLE_Y) < 0) { vz = -vz; vy = -vy; }
    const end = Math.min(taper0 ? i : 99, taper1 ? path.length - 1 - i : 99);
    const s = 0.3 + 0.7 * smooth(0, 3, end);
    const prof = [[-a, -skirt]];
    for (let k = 0; k <= K; k++) { const f = -Math.PI / 2 + Math.PI * k / K; prof.push([a * Math.sin(f), b * Math.pow(Math.cos(f), 0.45)]); }
    prof.push([a, -skirt]);
    rings.push(prof.map(([u, w]) => [xc + u * s, p[1] + w * s * vy, p[0] + w * s * vz]));
  });
  return loft(rings);
}

const box = (w, h, d, x, y, z, rx = 0, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
};

// Texture coordinates by box mapping (from the axis the surface faces most), and a little
// darkening low down and underneath, where the light does not reach.
function finish(g, scale = 0.4) {
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
    // dark low down and underneath; the tops (roof, hood, fenders) bleached by the sun
    const ao = (0.5 + 0.5 * smooth(0.3, 0.95, y)) * (0.84 + 0.16 * smooth(0.55, 0.95, ay) * smooth(0.7, 1.2, y));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Dents and waves in the sheet metal: each point moved along its normal by a smooth function of
// where it is (so the panels stay in one piece across the seams), up to about 2 cm.
function dent(g) {
  const p = g.attributes.position, n = g.attributes.normal;
  const f = (x, y, z) => Math.sin(x * 3.1 + Math.sin(z * 2.3)) * Math.sin(z * 2.7 + 1.3) * Math.cos(y * 3.7 - x * 1.9) + 0.5 * Math.sin(x * 7.3 + z * 6.1 + y * 5.2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = 0.014 * f(x, y, z);
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  g.computeVertexNormals();
}

function buildGeometry() {
  const metal = [], dark = [];
  const sides = [1, -1];
  // cab
  const cabRings = [];
  for (const row of CAB) cabRings.push(section(row[0], cabAt(row[0])));
  metal.push(loft(cabRings));
  // hood, narrowing and dropping a little towards the grille, its top well rounded
  const HOOD = [[0.78, 0.46, 0.4, 1.4], [1.2, 0.45, 0.39, 1.38], [1.7, 0.44, 0.37, 1.34], [2.04, 0.42, 0.35, 1.3], [2.13, 0.4, 0.32, 1.27], [2.18, 0.36, 0.27, 1.22]];
  metal.push(loft(HOOD.map(([z, hb, ht, yt]) => section(z, { hwBot: hb, hwTop: ht, yBot: 0.8, yTop: yt, nTop: 2.4, nBot: 9 }, 28))));
  // grille: vertical bars proud of a dark backing; an apron below it down to the bumper
  dark.push(box(0.6, 0.5, 0.03, 0, 0.95, 2.18));
  for (let k = -4; k <= 4; k++) metal.push(box(0.025, 0.46, 0.035, k * 0.066, 0.95, 2.2));
  metal.push(box(0.84, 0.34, 0.06, 0, 0.62, 2.1));
  // front bumper, a little bent
  metal.push(box(1.78, 0.14, 0.08, 0, 0.47, 2.4, 0, 0.05));
  // chassis rails under everything
  for (const s of sides) metal.push(box(0.07, 0.16, 4.3, s * 0.44, 0.55, -0.05));
  // fenders: bulbous fronts running into the running boards, smaller rears on the bed
  for (const s of sides) {
    metal.push(fender(s * 0.78, 1.45, 0.5, 4, 150, { a: 0.25, b: 0.1, skirt: 0.14, tail: [0.55, 0.53], taper1: false }));
    metal.push(fender(s * 0.81, -1.5, 0.47, 22, 166, { a: 0.18, b: 0.08, skirt: 0.1 }));
    metal.push(box(0.26, 0.035, 1.63, s * 0.92, 0.5, -0.25));                         // running board
    // headlamp on the fender beside the hood, its lens gone dark
    metal.push(new THREE.SphereGeometry(0.115, 12, 8).scale(1, 1, 1.25).translate(s * 0.6, 0.94, 1.78));
    dark.push(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 12).rotateX(Math.PI / 2).translate(s * 0.6, 0.94, 1.92));
  }
  // bed: floor, sides, front, and the tailgate hanging open from its hinge
  metal.push(box(1.32, 0.04, 1.73, 0, 0.82, -1.415));
  for (const s of sides) metal.push(box(0.035, 0.52, 1.73, s * 0.645, 1.08, -1.415));
  metal.push(box(1.32, 0.5, 0.035, 0, 1.08, -0.55));
  metal.push(new THREE.BoxGeometry(1.29, 0.48, 0.035).translate(0, 0.24, 0).rotateX(-1.85).translate(0, 0.82, -2.28));
  // windows: the glass long gone, the cab dark inside: panels laid on the skin
  const proud = 0.012;
  for (const s of sides) {
    dark.push(skinPanel((u, v) => { const z = lerp(-0.26, 0.33, u), y = lerp(1.27, 1.7, v); return [s * (cabSide(z, y) + proud), y, z]; }));
  }
  dark.push(skinPanel((u, v) => {
    const x = lerp(-0.58, 0.58, u), z = lerp(0.76, 0.48, v);
    return [x, cabTop(z, Math.abs(x)) + proud, z + proud * 0.6];
  }, 8, 4));
  metal.push(box(0.04, 0.04, 0.4, 0, 1.63, 0.62, 0.84));                                // the windshield's centre bar
  dark.push(box(0.72, 0.3, 0.01, 0, 1.44, -0.478));                                     // rear window
  const all = mergeGeometries([mergeGeometries(metal.map((g) => finish(g))), mergeGeometries(dark.map((g) => finish(g)))], true);
  dent(all);
  return all;
}

// --- rust: a tileable canvas texture ---------------------------------------------------------
function rustTexture(paint, coverage, seed) {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S), d = img.data;
  let st = seed >>> 0;
  const rnd = () => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // value noise on lattices that wrap round the tile, so the texture repeats without a seam
  const lattice = (P) => { const v = new Float32Array(P * P); for (let i = 0; i < v.length; i++) v[i] = rnd(); return { P, v }; };
  const sample = ({ P, v }, x, y) => {
    const fx = (x / S) * P, fy = (y / S) * P, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = v[(iy % P) * P + (ix % P)], b = v[(iy % P) * P + ((ix + 1) % P)], cc = v[((iy + 1) % P) * P + (ix % P)], e = v[((iy + 1) % P) * P + ((ix + 1) % P)];
    return lerp(lerp(a, b, sx), lerp(cc, e, sx), sy);
  };
  const fbm = (oct, x, y) => { let s = 0, w = 0, amp = 1; for (const l of oct) { s += amp * sample(l, x, y); w += amp; amp *= 0.55; } return s / w; };
  const mask = [4, 8, 16, 32, 64].map(lattice), tone = [4, 8, 16, 32].map(lattice), pits = [64, 128].map(lattice), streak = lattice(16);
  const dark = [40, 27, 21], mid = [96, 56, 36], light = [150, 98, 62];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const m = fbm(mask, x, y), t = smooth(0.25, 0.75, fbm(tone, x, y)), p = fbm(pits, x, y);
    // rust where the mask is above the line `coverage` draws; pitting and blisters at its edges
    let r = smooth(1 - coverage - 0.06, 1 - coverage + 0.06, m + 0.12 * (p - 0.5));
    if (p > 0.72) r = Math.max(r, 0.8 * smooth(0.72, 0.8, p));
    const rc = t < 0.5 ? dark.map((v, k) => lerp(v, mid[k], t * 2)) : mid.map((v, k) => lerp(v, light[k], (t - 0.5) * 2));
    // the paint is chalky and faded, darker where it runs down from the rust
    const fade = 0.82 + 0.3 * t - 0.12 * sample(streak, x * 0.25, y * 4);
    const pc = paint.map((v) => lerp(v * fade, 180, 0.12));
    const o = (y * S + x) * 4;
    for (let k = 0; k < 3; k++) d[o + k] = Math.round(lerp(pc[k], rc[k] * (0.85 + 0.3 * p), r));
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
  return tex;
}

// The pickup: one geometry, and a pair of materials per finish (`lambert` makes the scenery's
// materials). Finishes: rusted all over, and faded paint gone to rust in patches.
export function createWreckTruck(lambert) {
  const geometry = buildGeometry();
  const darkMat = lambert({ color: 0x17120e, side: THREE.DoubleSide });
  const finishes = [
    { paint: [88, 70, 58], coverage: 0.9, seed: 1941 },
    { paint: [92, 98, 80], coverage: 0.5, seed: 1946 },
  ].map((f) => [lambert({ map: rustTexture(f.paint, f.coverage, f.seed), vertexColors: true, side: THREE.DoubleSide }, { detail: true }), darkMat]);
  return { geometry, finishes };
}
