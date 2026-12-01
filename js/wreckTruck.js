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

// A tube through rings of points (all the same length). `caps` closes its ends ([start, end]);
// `open(i, j)` leaves out the quad between rings i and i + 1 and points j and j + 1 (a window).
// Its faces are turned to look outward, away from its middle: the material darkens the backs
// of faces, so what is seen through an opening is the dark inside.
function loft(rings, { caps = [true, true], open = null } = {}) {
  const M = rings[0].length, pos = [], idx = [];
  rings.forEach((r) => r.forEach((p) => pos.push(p[0], p[1], p[2])));
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < M; j++) {
    if (open && open(i, j)) continue;
    const a = i * M + j, b = i * M + ((j + 1) % M);
    idx.push(a, b, a + M, b, b + M, a + M);
  }
  [[rings[0], true, caps[0]], [rings[rings.length - 1], false, caps[1]]].forEach(([ring, flip, on]) => {
    if (!on) return;
    const base = pos.length / 3, c = [0, 0, 0];
    ring.forEach((p) => { pos.push(p[0], p[1], p[2]); for (let k = 0; k < 3; k++) c[k] += p[k] / M; });
    pos.push(c[0], c[1], c[2]);
    for (let j = 0; j < M; j++) { const a = base + j, b = base + ((j + 1) % M); if (flip) idx.push(base + M, b, a); else idx.push(base + M, a, b); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return outward(g);
}
// turn a closed-ish shape's faces outward (they face away from its centroid, on the whole)
function outward(g) {
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, c = [0, 0, 0];
  for (let i = 0; i < p.count; i++) { c[0] += p.getX(i) / p.count; c[1] += p.getY(i) / p.count; c[2] += p.getZ(i) / p.count; }
  let s = 0;
  for (let i = 0; i < p.count; i++) s += (p.getX(i) - c[0]) * n.getX(i) + (p.getY(i) - c[1]) * n.getY(i) + (p.getZ(i) - c[2]) * n.getZ(i);
  if (s < 0) {
    const ix = g.index.array;
    for (let t = 0; t < ix.length; t += 3) { const k = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = k; }
    g.computeVertexNormals();
  }
  return g;
}

// A section across the body: a superellipse, wider at its foot than at its top (hwBot, hwTop) and
// rounder above than below (nTop, nBot), through the points at angles `angles` (or M even ones).
function point(f, { hwBot, hwTop, yBot, yTop, nTop = 3.5, nBot = 9 }, z) {
  const ym = (yBot + yTop) / 2, hh = (yTop - yBot) / 2, c = Math.cos(f), s = Math.sin(f), n = s > 0 ? nTop : nBot;
  const y = ym + hh * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
  const hw = lerp(hwBot, hwTop, (y - yBot) / (yTop - yBot));
  return [hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), y, z];
}
const section = (z, P, M = 32) => Array.from({ length: M }, (_, j) => point((j / M) * Math.PI * 2, P, z));
// the angle at which the right side of a section reaches height y
function angleAt(y, { yBot, yTop, nTop = 3.5, nBot = 9 }) {
  const t = Math.max(-1, Math.min(1, (y - (yBot + yTop) / 2) / ((yTop - yBot) / 2)));
  return Math.asin(Math.sign(t) * Math.pow(Math.abs(t), (t > 0 ? nTop : nBot) / 2));
}
// x of a ring's right side at height y
function ringX(ring, y) {
  const r = ring.filter((p) => p[0] >= 0);
  for (let k = 0; k < r.length - 1; k++) {
    const p = r[k], q = r[k + 1];
    if ((p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1]) return lerp(p[0], q[0], (y - p[1]) / (q[1] - p[1]));
  }
  return 0;
}

// The cab: its sections, back to front (z, half width at the sill and at the roof, roof height),
// with sections where the windows begin and end so that their edges run along the loft.
const CAB = [[-0.47, 0.74, 0.6, 1.66], [-0.44, 0.79, 0.67, 1.8], [-0.38, 0.81, 0.7, 1.85], [0.38, 0.81, 0.7, 1.86],
  [0.46, 0.81, 0.69, 1.82], [0.56, 0.81, 0.68, 1.7], [0.66, 0.81, 0.67, 1.57], [0.8, 0.81, 0.66, 1.42]];
const cabAt = (z) => {
  let i = 0;
  while (i < CAB.length - 2 && z > CAB[i + 1][0]) i++;
  const a = CAB[i], b = CAB[i + 1], t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0])));
  return { hwBot: lerp(a[1], b[1], t), hwTop: lerp(a[2], b[2], t), yBot: 0.7, yTop: lerp(a[3], b[3], t) };
};
const CAB_Z = [-0.47, -0.44, -0.38, -0.26, 0.33, 0.38, 0.46, 0.48, 0.56, 0.66, 0.76, 0.8];
const DOOR = [-0.26, 0.33], SHIELD = [0.48, 0.76], SIDE_Y = [0.74, 0.9, 1.06, 1.2, 1.27, 1.42, 1.56, 1.7];   // door glass 1.27 to 1.7
function cab() {
  // the same angles round every section: up the right side through SIDE_Y, over the roof, down the left, across the floor
  const P0 = cabAt(0), fR = SIDE_Y.map((y) => angleAt(y, P0));
  const fTop = Array.from({ length: 12 }, (_, k) => lerp(fR[7], Math.PI - fR[7], (k + 1) / 13));
  const fL = fR.map((f) => Math.PI - f).reverse();
  const fBot = Array.from({ length: 6 }, (_, k) => lerp(Math.PI - fR[0], 2 * Math.PI + fR[0], (k + 1) / 7));
  const angles = [...fR, ...fTop, ...fL, ...fBot];
  const rings = CAB_Z.map((z) => angles.map((f) => point(f, cabAt(z), z)));
  // the windscreen: the roof's quads within 0.58 m of the middle, on the sloping sections
  const mid = rings[CAB_Z.indexOf(0.56)], shield = new Set();
  for (let j = 8; j < 19; j++) if (Math.abs(mid[j][0]) <= 0.6 && Math.abs(mid[j + 1][0]) <= 0.6) shield.add(j);
  const open = (i, j) => (CAB_Z[i] >= DOOR[0] && CAB_Z[i + 1] <= DOOR[1] && ((j >= 4 && j <= 6) || (j >= 20 && j <= 22)))
    || (CAB_Z[i] >= SHIELD[0] && CAB_Z[i + 1] <= SHIELD[1] && shield.has(j));
  const shell = loft(rings, { caps: [false, true], open });
  // the back wall, with the rear window cut out of it
  const shape = new THREE.Shape(rings[0].map((p) => new THREE.Vector2(p[0], p[1])));
  shape.holes.push(new THREE.Path([new THREE.Vector2(-0.36, 1.3), new THREE.Vector2(0.36, 1.3), new THREE.Vector2(0.36, 1.58), new THREE.Vector2(-0.36, 1.58)]));
  const back = new THREE.ShapeGeometry(shape).rotateY(Math.PI).translate(0, 0, CAB_Z[0]);
  return [shell, back];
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
  // cab, its windows open
  metal.push(...cab());
  // hood: narrowing towards the front and coming down there to make the nose, open at the front
  const HOOD = [[0.78, 0.46, 0.4, 0.8, 1.4], [1.2, 0.45, 0.39, 0.78, 1.38], [1.6, 0.44, 0.37, 0.7, 1.35],
    [1.9, 0.42, 0.35, 0.62, 1.31], [2.08, 0.4, 0.33, 0.57, 1.28], [2.16, 0.38, 0.3, 0.56, 1.25]];
  const hood = HOOD.map(([z, hb, ht, yb, yt]) => section(z, { hwBot: hb, hwTop: ht, yBot: yb, yTop: yt, nTop: 2.4, nBot: 9 }, 28));
  metal.push(loft(hood, { caps: [true, false] }));
  // the grille fills the nose: horizontal bars cut to its outline and a strip down the middle,
  // over a dark backing of the same shape
  const [gz, ghb, ght, gyb, gyt] = HOOD[HOOD.length - 1];
  const nose = section(gz, { hwBot: ghb, hwTop: ght, yBot: gyb, yTop: gyt, nTop: 2.4, nBot: 9 }, 64);
  dark.push(new THREE.ShapeGeometry(new THREE.Shape(nose.map((p) => new THREE.Vector2(p[0] * 0.98, lerp(0.9, p[1], 0.98))))).translate(0, 0, gz - 0.05));
  for (let y = gyb + 0.07; y < gyt - 0.06; y += 0.058) {
    const hw = ringX(nose, y) - 0.025;
    if (hw > 0.05) metal.push(box(2 * hw, 0.024, 0.03, 0, y, gz - 0.015));
  }
  metal.push(box(0.035, gyt - gyb - 0.08, 0.035, 0, (gyb + gyt) / 2, gz - 0.01));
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
  // the windscreen's centre bar (the cab is empty: whatever was in it is long gone)
  metal.push(box(0.035, 0.035, 0.44, 0, 1.635, 0.62, 0.88));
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

// The inside of the shell (the backs of its faces, all turned outward) in shadow: seen through the
// windows and the grille, not lit as if it were outside.
function darkInside(m) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb *= 0.4;');
  };
  m.customProgramCacheKey = () => key + '|inside';
  return m;
}

// The pickup: one geometry, and a pair of materials per finish (`lambert` makes the scenery's
// materials). Finishes: rusted all over, and faded paint gone to rust in patches.
export function createWreckTruck(lambert) {
  const geometry = buildGeometry();
  const darkMat = lambert({ color: 0x17120e, side: THREE.DoubleSide });
  const finishes = [
    { paint: [88, 70, 58], coverage: 0.9, seed: 1941 },
    { paint: [92, 98, 80], coverage: 0.5, seed: 1946 },
  ].map((f) => [darkInside(lambert({ map: rustTexture(f.paint, f.coverage, f.seed), vertexColors: true, side: THREE.DoubleSide }, { detail: true })), darkMat]);
  return { geometry, finishes };
}
