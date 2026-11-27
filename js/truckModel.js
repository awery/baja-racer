// Procedural trophy truck: lofted body shell with a painted livery, glass, cage, spares,
// knobby wheels and fully articulated long-travel suspension.
//
// Body frame matches the physics: +x = left, +y = up, +z = forward, origin at the CG
// (ground is at y = -SPEC.cgHeight when the truck sits at ride height).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPEC } from './vehicle.js';
import { addSunVisibility, detailNoise } from './lighting.js';

const Z_MIN = -2.7, Z_MAX = 2.7, Y_MIN = -0.45, Y_MAX = 1.11, X_MAX = 1.1;
const NUMBER = '27';

// ---------------------------------------------------------------------------------------
// Livery textures
// ---------------------------------------------------------------------------------------
const PAINT = '#0e5fc4', PAINT_DARK = '#0a3f86', ACCENT = '#ff7a1a', WHITE = '#f4f2ec', BLACK = '#111214';

function drawSide(ctx, W, H, y0, mirrored) {
  const X = (z) => (mirrored ? 1 - (z - Z_MIN) / (Z_MAX - Z_MIN) : (z - Z_MIN) / (Z_MAX - Z_MIN)) * W;
  const Y = (y) => y0 + (1 - (y - Y_MIN) / (Y_MAX - Y_MIN)) * H;
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  };
  const text = (str, z, y, size, fill, opts = {}) => {
    ctx.save();
    ctx.translate(X(z), Y(y));
    if (opts.skew) ctx.transform(1, 0, -0.22, 1, 0, 0);
    ctx.font = `${opts.weight || 900} ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (opts.stroke) { ctx.lineWidth = size * 0.14; ctx.strokeStyle = opts.stroke; ctx.lineJoin = 'round'; ctx.strokeText(str, 0, 0); }
    ctx.fillStyle = fill; ctx.fillText(str, 0, 0);
    ctx.restore();
  };
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y0, W, H); ctx.clip();
  // base
  const g = ctx.createLinearGradient(0, y0, 0, y0 + H);
  g.addColorStop(0, PAINT); g.addColorStop(1, PAINT_DARK);
  ctx.fillStyle = g; ctx.fillRect(0, y0, W, H);
  // sweeping graphics
  poly([[2.7, -0.5], [2.7, -0.02], [1.2, -0.1], [0.2, -0.2], [-2.7, -0.06], [-2.7, -0.5]], BLACK);
  poly([[2.7, 0.02], [2.7, 0.1], [1.2, -0.02], [0.2, -0.13], [-2.7, 0.02], [-2.7, -0.06], [0.2, -0.2], [1.2, -0.1], [2.7, -0.02]], ACCENT);
  poly([[-0.75, 0.52], [-1.25, 0.52], [-2.0, -0.02], [-1.5, -0.04]], WHITE);
  poly([[-1.36, 0.6], [-1.6, 0.6], [-2.4, 0.0], [-2.14, -0.01]], ACCENT);
  poly([[-1.72, 0.64], [-1.84, 0.64], [-2.62, 0.05], [-2.5, 0.04]], WHITE);
  poly([[1.35, 0.5], [1.05, 0.5], [1.5, 0.04], [1.85, 0.07]], WHITE);
  // roof pillar area accent
  poly([[0.9, 0.5], [-0.8, 0.5], [-0.8, 0.56], [0.9, 0.56]], BLACK);
  // door number plate
  const px = X(mirrored ? 0.42 : -0.42), py = Y(0.4), pw = Math.abs(X(0.42) - X(-0.42)), ph = Y(-0.08) - Y(0.4);
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 14); ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = BLACK; ctx.stroke();
  text(NUMBER, 0, 0.15, ph * 0.86, BLACK, { skew: true });
  // made-up sponsors
  text('DUSTLINE', -1.52, 0.33, 46, BLACK, { skew: true });
  text('RACING', -1.6, 0.2, 26, ACCENT, { skew: true, stroke: BLACK });
  text('RATTLER', 1.95, 0.26, 30, WHITE, { skew: true, stroke: BLACK });
  text('SHOCKS', 1.95, 0.17, 17, WHITE, { weight: 700 });
  text('MESA TIRE CO.', 0.0, -0.21, 22, WHITE, { weight: 700 });
  text('CANYON FUEL', -1.0, -0.22, 20, ACCENT, { weight: 700 });
  text('ARROYO OFF-ROAD', 1.1, -0.2, 18, WHITE, { weight: 700 });
  // panel gaps
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(Math.min(X(-0.62), X(0.92)), Y(0.5), Math.abs(X(0.92) - X(-0.62)), Y(-0.3) - Y(0.5), 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(1.02), Y(0.5)); ctx.lineTo(X(1.0), Y(-0.3)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(-0.78), Y(0.52)); ctx.lineTo(X(-0.78), Y(-0.3)); ctx.stroke();
  // fuel filler
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(X(-0.98), Y(0.36), 15, 0, 7); ctx.fill();
  ctx.fillStyle = '#9a9a9a'; ctx.beginPath(); ctx.arc(X(-0.98), Y(0.36), 10, 0, 7); ctx.fill();
  // desert dust: heavier low down and behind the wheels
  const dg = ctx.createLinearGradient(0, Y(0.35), 0, Y(-0.45));
  dg.addColorStop(0, 'rgba(196,164,122,0)'); dg.addColorStop(0.55, 'rgba(196,164,122,0.34)'); dg.addColorStop(1, 'rgba(190,156,112,0.8)');
  ctx.fillStyle = dg; ctx.fillRect(0, y0, W, H);
  for (const [zc, r] of [[0.75, 0.9], [-2.45, 0.75]]) {
    const rg = ctx.createRadialGradient(X(zc), Y(-0.2), 10, X(zc), Y(-0.2), (r / (Z_MAX - Z_MIN)) * W);
    rg.addColorStop(0, 'rgba(188,154,110,0.62)'); rg.addColorStop(1, 'rgba(188,154,110,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, y0, W, H);
  }
  // speckle
  let seed = mirrored ? 7 : 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    const yy = Math.pow(rnd(), 2.2);
    ctx.fillStyle = `rgba(170,140,100,${0.12 + 0.3 * rnd()})`;
    ctx.fillRect(rnd() * W, y0 + H - yy * H * 0.55, 1 + rnd() * 3, 1 + rnd() * 2);
  }
  ctx.restore();
}

function makeSideTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 1024;
  const ctx = c.getContext('2d');
  drawSide(ctx, c.width, c.height / 2, 0, false);              // right side view (v 0.5..1)
  drawSide(ctx, c.width, c.height / 2, c.height / 2, true);    // left side view (v 0..0.5)
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function makeTopTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 832;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const X = (z) => ((z - Z_MIN) / (Z_MAX - Z_MIN)) * W;
  const Y = (x) => (1 - (x + X_MAX) / (2 * X_MAX)) * H;
  ctx.fillStyle = PAINT; ctx.fillRect(0, 0, W, H);
  // stripes running the length of the truck
  ctx.fillStyle = WHITE; ctx.fillRect(0, Y(0.3), W, Y(0.05) - Y(0.3));
  ctx.fillStyle = ACCENT; ctx.fillRect(0, Y(0.0), W, Y(-0.1) - Y(0.0));
  ctx.fillStyle = BLACK; ctx.fillRect(0, Y(0.36), W, Y(0.32) - Y(0.36));
  // hood vents
  ctx.fillStyle = BLACK;
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) {
    ctx.beginPath(); ctx.roundRect(X(1.42 + i * 0.1), Y(sx * 0.62 + 0.13), X(0.05) - X(0), Y(-0.13) - Y(0.13), 5); ctx.fill();
  }
  // hood pins
  for (const sx of [-1, 1]) {
    ctx.fillStyle = '#c9c9c9'; ctx.beginPath(); ctx.arc(X(2.2), Y(sx * 0.5), 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(X(2.2), Y(sx * 0.5), 4, 0, 7); ctx.fill();
  }
  // roof number, readable from behind
  ctx.save();
  ctx.translate(X(-0.07), Y(0)); ctx.rotate(Math.PI / 2);
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.roundRect(-200, -170, 400, 340, 18); ctx.fill();
  ctx.font = '900 280px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = BLACK; ctx.fillText(NUMBER, 0, 12);
  ctx.restore();
  // bed deck (dark, ribbed)
  ctx.fillStyle = '#1b1c1e'; ctx.fillRect(X(-2.56), Y(0.8), X(-0.86) - X(-2.56), Y(-0.8) - Y(0.8));
  ctx.strokeStyle = '#2c2d30'; ctx.lineWidth = 4;
  for (let z = -2.5; z < -0.9; z += 0.09) { ctx.beginPath(); ctx.moveTo(X(z), Y(0.78)); ctx.lineTo(X(z), Y(-0.78)); ctx.stroke(); }
  // dust film
  ctx.fillStyle = 'rgba(196,164,122,0.16)'; ctx.fillRect(0, 0, W, H);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(180,150,108,${0.08 + 0.2 * rnd()})`; ctx.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 5, 1 + rnd() * 3); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Tailgate, seen from behind: canvas left = the truck's left (+x)
const TG_X = 0.9, TG_Y0 = -0.2, TG_Y1 = 0.55;
function makeTailgateTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const X = (x) => ((TG_X - x) / (2 * TG_X)) * W, Y = (y) => ((TG_Y1 - y) / (TG_Y1 - TG_Y0)) * H;
  const rr = (x0, y1, x1, y0, r) => { ctx.beginPath(); ctx.roundRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), r); };
  // paint: the same top-to-bottom blend and lower bands as the sides, so the corners line up
  const g = ctx.createLinearGradient(0, Y(Y_MAX), 0, Y(Y_MIN));
  g.addColorStop(0, PAINT); g.addColorStop(1, PAINT_DARK);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = ACCENT; ctx.fillRect(0, Y(0.02), W, Y(-0.06) - Y(0.02));
  ctx.fillStyle = BLACK; ctx.fillRect(0, Y(-0.06), W, H);
  // pressed-in centre panel: dark line on the upper/left edge, light line on the lower/right
  rr(0.54, 0.455, -0.54, 0.075, 16); ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke();
  ctx.save(); ctx.translate(2.5, 3); rr(0.54, 0.455, -0.54, 0.075, 16); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(190,220,255,0.3)'; ctx.stroke(); ctx.restore();
  // race number plate
  rr(0.2, 0.41, -0.2, 0.12, 12); ctx.fillStyle = WHITE; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = BLACK; ctx.stroke();
  ctx.fillStyle = BLACK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save(); ctx.translate(X(0), Y(0.262)); ctx.transform(1, 0, -0.18, 1, 0, 0);
  ctx.font = '900 168px "Arial Black", "Helvetica Neue", Arial, sans-serif'; ctx.fillText(NUMBER, 0, 4); ctx.restore();
  // stickers either side of it
  const label = (str, x, y, size, fill, stroke) => {
    ctx.save(); ctx.translate(X(x), Y(y)); ctx.transform(1, 0, -0.2, 1, 0, 0);
    ctx.font = `900 ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    if (stroke) { ctx.lineWidth = size * 0.16; ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.strokeText(str, 0, 0); }
    ctx.fillStyle = fill; ctx.fillText(str, 0, 0); ctx.restore();
  };
  label('DUSTLINE', 0.375, 0.31, 34, WHITE, BLACK); label('RACING', 0.375, 0.24, 22, ACCENT, BLACK);
  label('RATTLER', -0.375, 0.31, 34, WHITE, BLACK); label('SHOCKS', -0.375, 0.24, 22, WHITE);
  label('MESA TIRE CO.', 0.375, 0.15, 15, WHITE); label('CANYON FUEL', -0.375, 0.15, 15, ACCENT);
  // latch handle
  rr(0.09, 0.447, -0.09, 0.425, 6); ctx.fillStyle = '#0d0e10'; ctx.fill();
  rr(0.075, 0.442, -0.075, 0.431, 4); ctx.fillStyle = '#2b2d31'; ctx.fill();
  // tow points low down
  for (const sx of [-1, 1]) { ctx.fillStyle = '#c9c9c9'; ctx.beginPath(); ctx.arc(X(sx * 0.3), Y(-0.1), 12, 0, 7); ctx.fill(); ctx.fillStyle = '#16171a'; ctx.beginPath(); ctx.arc(X(sx * 0.3), Y(-0.1), 6, 0, 7); ctx.fill(); }
  // the back of a truck collects the most dust: heavy low down, streaked upwards behind each wheel
  const dg = ctx.createLinearGradient(0, Y(0.5), 0, Y(-0.2));
  dg.addColorStop(0, 'rgba(196,164,122,0.1)'); dg.addColorStop(0.5, 'rgba(196,164,122,0.3)'); dg.addColorStop(1, 'rgba(190,156,112,0.82)');
  ctx.fillStyle = dg; ctx.fillRect(0, 0, W, H);
  for (const sx of [-1, 1]) {
    const rg = ctx.createRadialGradient(X(sx * 0.72), Y(-0.15), 8, X(sx * 0.72), Y(-0.05), 190);
    rg.addColorStop(0, 'rgba(188,154,110,0.6)'); rg.addColorStop(1, 'rgba(188,154,110,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  }
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1100; i++) {
    const yy = Math.pow(rnd(), 1.8);
    ctx.fillStyle = `rgba(172,142,102,${0.1 + 0.3 * rnd()})`;
    ctx.fillRect(rnd() * W, H - yy * H * 0.85, 1 + rnd() * 3, 1 + rnd() * 2.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// One cell of a lamp: an LED behind a faceted lens. `map` shades the lens, `glow` is where it
// lights up. Tiled across the tail lamps (one cell per LED), used whole on the round lamps.
function makeLensTextures() {
  const mk = (draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  };
  const map = mk((ctx) => {
    ctx.fillStyle = '#8f8f8f'; ctx.fillRect(0, 0, 128, 128);
    // prism ribs
    for (let i = 0; i < 128; i += 8) { ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(i, 0, 3, 128); ctx.fillStyle = 'rgba(0,0,0,0.14)'; ctx.fillRect(i + 5, 0, 2, 128); }
    // reflector bowl around the LED
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.16, 'rgba(255,255,255,0.9)'); g.addColorStop(0.3, 'rgba(70,70,70,0.6)');
    g.addColorStop(0.62, 'rgba(215,215,215,0.5)'); g.addColorStop(1, 'rgba(40,40,40,0.75)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 5; ctx.strokeRect(0, 0, 128, 128);
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const glow = mk((ctx) => {
    ctx.fillStyle = '#242424'; ctx.fillRect(0, 0, 128, 128);
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.2, '#f4f4f4'); g.addColorStop(0.5, '#8a8a8a'); g.addColorStop(1, '#2a2a2a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#101010'; ctx.lineWidth = 5; ctx.strokeRect(0, 0, 128, 128);
  });
  glow.colorSpace = THREE.SRGBColorSpace;
  return { map, glow };
}

// Exhaust tip: colour along the pipe (v = 0 at the lip). Stainless that has been run hot goes
// straw, then purple, then blue a hand's width back from the end; further forward it is dull.
// Kept faint: a tint on the steel, not a rainbow.
function makeExhaustTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 256, 0, 0);          // canvas bottom = lip
  for (const [t, col] of [[0, '#4a443d'], [0.012, '#b3a182'], [0.045, '#b9a684'], [0.075, '#9c8f9d'], [0.11, '#8494ad'], [0.16, '#a3adb7'], [0.22, '#b9bcc0'], [0.44, '#a7a9ad'], [0.52, '#6f6f72'], [1, '#4c4a48']]) g.addColorStop(t, col);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 256);
  // brushed finish: faint streaks along the pipe
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) { ctx.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + 0.06 * rnd()})`; ctx.fillRect(rnd() * 64, 0, 1, 256); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.55)'); g.addColorStop(0.5, 'rgba(255,255,255,0.13)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTireTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#262524'; ctx.fillRect(0, 0, c.width, c.height);
  // sidewall lettering sits in two bands (v ~0.12-0.3 and mirrored)
  ctx.fillStyle = '#d8d4c8';
  ctx.font = '900 34px "Arial Black", Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  for (const y of [52, 204]) for (const x of [256, 768]) ctx.fillText('MESA  T/R', x, y);
  ctx.font = '700 15px Arial, sans-serif'; ctx.fillStyle = '#8f8b80';
  for (const y of [52, 204]) for (const x of [0, 512, 1024]) ctx.fillText('39x13.50 R17', x, y);
  // dust
  ctx.fillStyle = 'rgba(170,142,104,0.36)'; ctx.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------
function spline(keys, field, z) {
  // Catmull-Rom through keys (sorted by descending z)
  const n = keys.length;
  if (z >= keys[0].z) return keys[0][field];
  if (z <= keys[n - 1].z) return keys[n - 1][field];
  let i = 0;
  while (i < n - 2 && z < keys[i + 1].z) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const t = (z - k1.z) / (k2.z - k1.z);
  // tangents scaled for non-uniform spacing
  const m1 = ((k2[field] - k0[field]) / (k2.z - k0.z || 1)) * (k2.z - k1.z);
  const m2 = ((k3[field] - k1[field]) / (k3.z - k1.z || 1)) * (k2.z - k1.z);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * k1[field] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * k2[field] + (t3 - t2) * m2;
}

// Build a grid surface from rings (arrays of [x,y,z], all the same length); smooth normals.
function loft(rings) {
  const S = rings.length, M = rings[0].length;
  const pos = new Float32Array(S * M * 3), nor = new Float32Array(S * M * 3);
  for (let s = 0; s < S; s++) for (let j = 0; j < M; j++) {
    const o = (s * M + j) * 3, p = rings[s][j];
    pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = p[2];
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const get = (v, s, j) => v.fromArray(pos, (s * M + j) * 3);
  for (let s = 0; s < S - 1; s++) for (let j = 0; j < M - 1; j++) {
    get(a, s, j); get(b, s + 1, j); get(c, s, j + 1); get(d, s + 1, j + 1);
    n.crossVectors(e1.subVectors(d, a), e2.subVectors(c, b));
    for (const [ss, jj] of [[s, j], [s + 1, j], [s, j + 1], [s + 1, j + 1]]) {
      const o = (ss * M + jj) * 3;
      nor[o] += n.x; nor[o + 1] += n.y; nor[o + 2] += n.z;
    }
  }
  for (let i = 0; i < S * M; i++) {
    const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1;
    nor[i * 3] /= l; nor[i * 3 + 1] /= l; nor[i * 3 + 2] /= l;
  }
  // orient outwards: the vertex with the highest y should have an upward normal
  let top = 0;
  for (let i = 1; i < S * M; i++) if (pos[i * 3 + 1] > pos[top * 3 + 1]) top = i;
  const flip = nor[top * 3 + 1] < 0;
  if (flip) for (let i = 0; i < nor.length; i++) nor[i] = -nor[i];
  return { pos, nor, S, M, flip };
}

// Extract the quads accepted by `filter(s, j)` into a geometry with UVs from uvFn(x, y, z, nx)
function loftPart(grid, filter, uvFn) {
  const { pos, nor, S, M, flip } = grid;
  const map = new Map();
  const P = [], Nn = [], U = [], I = [];
  const vert = (s, j) => {
    const key = s * M + j;
    let i = map.get(key);
    if (i === undefined) {
      i = P.length / 3; map.set(key, i);
      const o = key * 3;
      P.push(pos[o], pos[o + 1], pos[o + 2]); Nn.push(nor[o], nor[o + 1], nor[o + 2]);
      const uv = uvFn(pos[o], pos[o + 1], pos[o + 2], j);
      U.push(uv[0], uv[1]);
    }
    return i;
  };
  for (let s = 0; s < S - 1; s++) for (let j = 0; j < M - 1; j++) {
    if (!filter(s, j)) continue;
    const a = vert(s, j), b = vert(s + 1, j), c = vert(s, j + 1), d = vert(s + 1, j + 1);
    if (flip) I.push(a, c, b, b, c, d); else I.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
function tubeGeo(a, b, r, seg = 10) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, _dir.subVectors(b, a).normalize());
  g.applyQuaternion(q);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function boxGeo(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}

function quadGeo(p0, p1, p2, p3) {
  // p0..p3 counter-clockwise seen from outside
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...p0, ...p1, ...p2, ...p3], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

function roundedRect(w, h, r) {
  const sh = new THREE.Shape(), x = -w / 2, y = -h / 2;
  sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r);
  sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r);
  sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
  return sh;
}
// Rear-facing rounded slab: centre (cx, cy), outer face at z = zFace, `depth` thick (into the truck)
function rearSlab(w, h, r, depth, cx, cy, zFace) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w, h, r), { depth, bevelEnabled: false, curveSegments: 4 });
  g.translate(cx, cy, zFace);
  return g;
}
// Rear-facing lens: a rounded plate whose texture repeats once every `cell` metres (one LED each)
function rearLens(w, h, r, cell, cx, cy, z) {
  const g = new THREE.ShapeGeometry(roundedRect(w, h, r), 4);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / cell, (p.getY(i) + h / 2) / cell);
  g.rotateY(Math.PI);                 // face backwards
  g.translate(cx, cy, z);
  return g;
}

// ---------------------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------------------
const BODY_KEYS = [
  { z: 2.62, w: 0.6, yS: 0.1, yC: 0.13, yB: -0.1, r: 0.07 },
  { z: 2.46, w: 0.79, yS: 0.25, yC: 0.25, yB: -0.2, r: 0.1 },
  { z: 2.1, w: 0.97, yS: 0.43, yC: 0.36, yB: -0.28, r: 0.12 },
  { z: 1.62, w: 1.0, yS: 0.5, yC: 0.41, yB: -0.3, r: 0.12 },
  { z: 1.05, w: 0.93, yS: 0.5, yC: 0.47, yB: -0.32, r: 0.1 },
  { z: 0.2, w: 0.9, yS: 0.5, yC: 0.5, yB: -0.32, r: 0.08 },
  { z: -0.78, w: 0.9, yS: 0.52, yC: 0.5, yB: -0.32, r: 0.08 },
  { z: -1.58, w: 1.02, yS: 0.63, yC: 0.5, yB: -0.3, r: 0.1 },
  { z: -2.3, w: 0.95, yS: 0.58, yC: 0.5, yB: -0.22, r: 0.09 },
  { z: -2.62, w: 0.84, yS: 0.5, yC: 0.47, yB: -0.12, r: 0.07 },
];
const ARCHES = [{ z: SPEC.front.z, r: 0.8 }, { z: SPEC.rear.z, r: 0.86 }];
const WHEEL_Y = SPEC.wheelRadius - SPEC.cgHeight;     // wheel centre at ride height

function bodyRingAt(z) {
  const w = spline(BODY_KEYS, 'w', z), yS = spline(BODY_KEYS, 'yS', z), yC = spline(BODY_KEYS, 'yC', z);
  const r = spline(BODY_KEYS, 'r', z);
  let yB = spline(BODY_KEYS, 'yB', z), flare = 0;
  for (const a of ARCHES) {
    const dz = z - a.z;
    if (Math.abs(dz) < a.r) {
      const ya = WHEEL_Y + Math.sqrt(a.r * a.r - dz * dz);
      if (ya > yB) yB = ya;
    }
    flare = Math.max(flare, 1 - Math.min(1, Math.abs(Math.abs(dz) - a.r * 0.6) / (a.r * 0.75)));
  }
  const yTopSide = yS - r;
  if (yB > yTopSide - 0.03) yB = yTopSide - 0.03;
  const half = [];
  const wB = w - 0.04 + 0.03 * flare;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    half.push([wB + (w - wB) * Math.sin((t * Math.PI) / 2), yB + (yTopSide - yB) * t]);
  }
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    half.push([w - r + r * Math.cos(a), yS - r + r * Math.sin(a)]);
  }
  const x0 = w - r;
  for (let i = 1; i <= 5; i++) {
    const t = i / 5, x = x0 * (1 - t);
    half.push([x, yC + (yS - yC) * Math.pow(x / x0, 2.4)]);
  }
  const ring = half.map((p) => [p[0], p[1], z]);
  for (let i = half.length - 2; i >= 0; i--) ring.push([-half[i][0], half[i][1], z]);
  return ring;
}
const BODY_HALF = 14;             // points in a half ring (index 13 = centre)
const BODY_SPLIT = 7;             // ring index where "side" becomes "top"

// Cab / greenhouse
const CAB_FRONT = 0.98, CAB_REAR = -0.9, ROOF_F = 0.48, ROOF_R = -0.62, ROOF_Y = 1.04, CAB_H = ROOF_Y + 0.02 - 0.46;
function cabRoofY(z) {
  if (z > ROOF_F) return 0.5 + ((CAB_FRONT - z) / (CAB_FRONT - ROOF_F)) * (ROOF_Y - 0.5);
  if (z > ROOF_R) return ROOF_Y + ((ROOF_F - z) / (ROOF_F - ROOF_R)) * 0.02;
  return ROOF_Y + 0.02 - ((ROOF_R - z) / (ROOF_R - CAB_REAR)) * (ROOF_Y - 0.5);
}
const cabHalfW = (y) => 0.895 - 0.2 * Math.max(0, (y - 0.46) / CAB_H);
function cabRingAt(z) {
  const yR = cabRoofY(z);
  const wBelt = 0.895, yBelt = 0.46;
  const hFrac = Math.max(0, (yR - yBelt) / CAB_H);
  const wRoof = cabHalfW(yR);
  const r = Math.min(0.07, Math.max(0.005, (yR - yBelt) * 0.4));
  const half = [];
  for (let i = 0; i <= 3; i++) {
    const t = i / 3;
    half.push([wBelt + (wRoof - wBelt) * t * (1 - r / Math.max(0.05, yR - yBelt)), yBelt + (yR - r - yBelt) * t]);
  }
  for (let i = 1; i <= 3; i++) {
    const a = (i / 3) * (Math.PI / 2);
    half.push([wRoof - r + r * Math.cos(a), yR - r + r * Math.sin(a)]);
  }
  const x0 = wRoof - r;
  for (let i = 1; i <= 4; i++) half.push([x0 * (1 - i / 4), yR + 0.012 * hFrac * (1 - Math.pow(1 - i / 4, 2))]);
  const ring = half.map((p) => [p[0], p[1], z]);
  for (let i = half.length - 2; i >= 0; i--) ring.push([-half[i][0], half[i][1], z]);
  return ring;
}
const CAB_HALF = 11, CAB_SPLIT = 5;

const sideUV = (x, y, z) => {
  const u = (z - Z_MIN) / (Z_MAX - Z_MIN), v = (y - Y_MIN) / (Y_MAX - Y_MIN);
  return x >= 0 ? [1 - u, 0.5 * v] : [u, 0.5 + 0.5 * v];
};
const topUV = (x, y, z) => [(z - Z_MIN) / (Z_MAX - Z_MIN), (x + X_MAX) / (2 * X_MAX)];

function buildBody(mats) {
  const group = new THREE.Group();

  // --- main shell
  const zs = [];
  for (let z = 2.62; z > -2.6201; z -= 0.045) zs.push(Math.max(z, -2.62));
  const grid = loft(zs.map(bodyRingAt));
  const M = grid.M;
  const isSide = (j) => j < BODY_SPLIT || j >= M - 1 - BODY_SPLIT;
  group.add(new THREE.Mesh(loftPart(grid, (s, j) => isSide(j), sideUV), mats.paintSide));
  group.add(new THREE.Mesh(loftPart(grid, (s, j) => !isSide(j), topUV), mats.paintTop));

  // nose and tail caps
  for (const [zi, sign] of [[0, 1], [zs.length - 1, -1]]) {
    const ring = bodyRingAt(zs[zi]);
    const P = [], U = [], I = [];
    let cy = 0; ring.forEach((p) => (cy += p[1])); cy /= ring.length;
    const zc = zs[zi] + (sign > 0 ? 0.03 : -0.012);
    // the nose takes its colour from the side art; the tail is its own panel (tailgate texture)
    const capUV = sign > 0 ? (x, y, z) => sideUV(-1, y, z) : (x, y) => [(TG_X - x) / (2 * TG_X), (y - TG_Y0) / (TG_Y1 - TG_Y0)];
    P.push(0, cy, zc); U.push(...capUV(0, cy, zc));
    ring.forEach((p) => { P.push(p[0], p[1], p[2]); U.push(...capUV(p[0], p[1], p[2])); });
    for (let j = 1; j < ring.length; j++) (sign > 0 ? I.push(0, j + 1, j) : I.push(0, j, j + 1));
    // close the bottom edge
    (sign > 0 ? I.push(0, 1, ring.length) : I.push(0, ring.length, 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I); g.computeVertexNormals();
    if (g.attributes.normal.getZ(0) * sign < 0) {          // facing inwards: reverse the winding
      for (let k = 0; k < I.length; k += 3) { const t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; }
      g.setIndex(I); g.computeVertexNormals();
    }
    group.add(new THREE.Mesh(g, sign > 0 ? mats.paintSide : mats.tailgate));
  }

  // --- cab
  const cz = [];
  for (let z = CAB_FRONT; z > CAB_REAR - 1e-4; z -= 0.05) cz.push(Math.max(z, CAB_REAR));
  const cgrid = loft(cz.map(cabRingAt));
  const cM = cgrid.M;
  const cSide = (j) => j < CAB_SPLIT || j >= cM - 1 - CAB_SPLIT;
  group.add(new THREE.Mesh(loftPart(cgrid, (s, j) => cSide(j), sideUV), mats.paintSide));
  group.add(new THREE.Mesh(loftPart(cgrid, (s, j) => !cSide(j), topUV), mats.paintTop));

  // --- glass (flat panels floating a few mm off the cab)
  const glass = [];
  const sp = (z, y, s) => [s * (cabHalfW(y) + 0.007), y, z];
  for (const s of [1, -1]) {
    // side window: trapezoid following the A-pillar rake
    const yTop = ROOF_Y - 0.1, yBot = 0.6;
    const zA = (y) => CAB_FRONT - ((y - 0.5) / (ROOF_Y - 0.5)) * (CAB_FRONT - ROOF_F) - 0.16;
    glass.push(quadGeo(sp(-0.52, yBot, s), sp(zA(yBot), yBot, s), sp(zA(yTop), yTop, s), sp(-0.52, yTop, s)));
  }
  {
    // windscreen
    const zf = CAB_FRONT - 0.08, zr = ROOF_F + 0.05;
    const yf = cabRoofY(zf) + 0.008, yr = cabRoofY(zr) + 0.008;
    const wf = cabHalfW(yf) - 0.1, wr = cabHalfW(yr) - 0.09;
    glass.push(quadGeo([-wf, yf, zf], [wf, yf, zf], [wr, yr, zr], [-wr, yr, zr]));
    // rear window
    const z1 = ROOF_R - 0.05, z2 = CAB_REAR + 0.06;
    const y1 = cabRoofY(z1) + 0.008, y2 = cabRoofY(z2) + 0.008;
    glass.push(quadGeo([-0.5, y1, z1], [0.5, y1, z1], [0.6, y2, z2], [-0.6, y2, z2]));
  }
  group.add(new THREE.Mesh(mergeGeometries(glass), mats.glass));

  // --- dark parts: chassis tub, inner fenders, bed cage, bumpers
  const dark = [];
  dark.push(boxGeo(0.86, 0.6, 4.7, 0, -0.12, -0.05));              // central tub
  dark.push(boxGeo(1.7, 0.1, 2.0, 0, -0.36, 0.05));                // floor between the axles
  dark.push(boxGeo(1.72, 0.5, 0.06, 0, 0.14, 0.72));               // firewall / arch liners
  dark.push(boxGeo(1.46, 0.34, 0.06, 0, 0.02, 2.36));
  dark.push(boxGeo(1.76, 0.6, 0.06, 0, 0.2, -0.76));
  dark.push(boxGeo(1.7, 0.46, 0.06, 0, 0.2, -2.42));
  group.add(new THREE.Mesh(mergeGeometries(dark), mats.chassis));

  const cage = [];
  const R = 0.028;
  for (const s of [1, -1]) {
    cage.push(tubeGeo(V(s * 0.66, ROOF_Y + 0.03, ROOF_R), V(s * 0.74, 0.6, -2.5), R));         // bed bars
    cage.push(tubeGeo(V(s * 0.72, 0.5, -1.45), V(s * 0.7, 0.8, -1.45), R));
    cage.push(tubeGeo(V(s * 0.66, ROOF_Y + 0.03, ROOF_R), V(s * 0.72, 0.5, -0.96), R));
    cage.push(tubeGeo(V(s * 0.74, 0.6, -2.5), V(s * 0.74, 0.45, -2.5), R));
    cage.push(tubeGeo(V(s * 0.6, 0.5, -0.95), V(s * 0.62, 0.5, -2.45), 0.022));
    // A-pillar / roof rail tubes (outside the skin, reads as an exo cage)
    cage.push(tubeGeo(V(s * 0.9, 0.5, CAB_FRONT), V(s * 0.705, ROOF_Y + 0.01, ROOF_F), 0.024));
    cage.push(tubeGeo(V(s * 0.705, ROOF_Y + 0.01, ROOF_F), V(s * 0.7, ROOF_Y + 0.03, ROOF_R), 0.024));
    // front bumper stays
    cage.push(tubeGeo(V(s * 0.45, -0.02, 2.74), V(s * 0.5, -0.05, 2.4), R));
    cage.push(tubeGeo(V(s * 0.45, 0.2, 2.72), V(s * 0.5, 0.16, 2.45), 0.02));
    cage.push(tubeGeo(V(s * 0.45, -0.02, 2.74), V(s * 0.45, 0.2, 2.72), 0.02));
    // rear bumper stays
    cage.push(tubeGeo(V(s * 0.5, 0.0, -2.74), V(s * 0.5, 0.0, -2.5), R));
  }
  cage.push(tubeGeo(V(-0.7, 0.8, -1.45), V(0.7, 0.8, -1.45), R));
  cage.push(tubeGeo(V(-0.74, 0.6, -2.5), V(0.74, 0.6, -2.5), R));
  cage.push(tubeGeo(V(-0.7, 0.8, -1.45), V(0.74, 0.6, -2.5), 0.02));
  cage.push(tubeGeo(V(0.7, 0.8, -1.45), V(-0.74, 0.6, -2.5), 0.02));
  cage.push(tubeGeo(V(-0.66, ROOF_Y + 0.03, ROOF_R), V(0.66, ROOF_Y + 0.03, ROOF_R), R));
  cage.push(tubeGeo(V(-0.705, ROOF_Y + 0.01, ROOF_F), V(0.705, ROOF_Y + 0.01, ROOF_F), 0.024));
  cage.push(tubeGeo(V(-0.62, -0.02, 2.74), V(0.62, -0.02, 2.74), 0.036));          // front bumper
  cage.push(tubeGeo(V(-0.45, 0.2, 2.72), V(0.45, 0.2, 2.72), 0.022));
  cage.push(tubeGeo(V(-0.66, 0.0, -2.74), V(0.66, 0.0, -2.74), 0.034));            // rear bumper
  // spring base of the whip antenna (the whip itself bends, so it is built in createTruck)
  cage.push(tubeGeo(V(WHIP[0], ROOF_Y - 0.01, WHIP[2]), V(WHIP[0], ROOF_Y + 0.07, WHIP[2] - 0.006), 0.016, 8));
  group.add(new THREE.Mesh(mergeGeometries(cage), mats.steel));

  // --- aluminium: skid plate, grille surround, fuel cell, radiator
  const alu = [];
  alu.push(boxGeo(1.25, 0.02, 0.86, 0, -0.26, 2.3, -0.42));        // front skid
  alu.push(boxGeo(0.9, 0.36, 0.52, 0, 0.7, -1.02));                // fuel cell
  alu.push(boxGeo(1.1, 0.02, 0.6, 0, -0.14, -2.38, 0.35));         // rear skid
  group.add(new THREE.Mesh(mergeGeometries(alu), mats.alu));

  // --- grille / lights
  const blackParts = [];
  blackParts.push(boxGeo(1.02, 0.17, 0.03, 0, 0.03, 2.655));        // grille opening
  blackParts.push(boxGeo(1.14, 0.075, 0.09, 0, ROOF_Y + 0.075, ROOF_F - 0.04));        // roof light bar housing
  for (const s of [1, -1]) blackParts.push(boxGeo(0.04, 0.05, 0.08, s * 0.45, ROOF_Y + 0.03, ROOF_F - 0.04));
  for (const s of [1, -1]) blackParts.push(boxGeo(0.02, 0.36, 0.3, s * 0.93, -0.12, -2.25));     // mud flaps
  group.add(new THREE.Mesh(mergeGeometries(blackParts), mats.black));

  const barLamps = [];
  for (let i = 0; i < 8; i++) barLamps.push(boxGeo(0.118, 0.05, 0.012, -0.47 + i * 0.134, ROOF_Y + 0.075, ROOF_F + 0.008));   // roof LEDs
  group.add(new THREE.Mesh(mergeGeometries(barLamps), mats.lampBar));
  const lamps = [];
  for (const x of [-0.36, -0.12, 0.12, 0.36]) {
    const c = new THREE.CylinderGeometry(0.075, 0.075, 0.03, 16); c.rotateX(Math.PI / 2); c.translate(x, 0.09, 2.735);
    lamps.push(c);
  }
  for (const s of [1, -1]) lamps.push(boxGeo(0.2, 0.07, 0.012, s * 0.34, 0.04, 2.672));
  group.add(new THREE.Mesh(mergeGeometries(lamps), mats.lamp));

  // --- rear lights. Each corner: a black housing in a bright bezel holding three lenses
  // (stop/tail, indicator, reverse), one LED per texture cell. A high stop-lamp bar hangs under
  // the rear cage bar, with the amber and blue dust lights desert racers carry on top of it.
  const ZT = -2.628;                                   // tailgate surface
  const CELL = 0.0228, LW = 4 * CELL, GAP = 0.0105;
  const segs = [['red', 7], ['amber', 2], ['white', 2]];
  const lensH = segs.reduce((a, [, n]) => a + n * CELL, 0) + GAP * (segs.length - 1);
  const HW_ = LW + 0.026, HH = lensH + 0.026, LY = 0.305;
  const housings = [], bezels = [], lens = { red: [], amber: [], white: [] };
  for (const s of [1, -1]) {
    const cx = s * 0.69;
    bezels.push(rearSlab(HW_ + 0.018, HH + 0.018, 0.024, 0.03, cx, LY, ZT - 0.012));
    housings.push(rearSlab(HW_, HH, 0.017, 0.03, cx, LY, ZT - 0.02));
    let top = LY + lensH / 2;
    for (const [kind, n] of segs) {
      const h = n * CELL;
      lens[kind].push(rearLens(LW, h, 0.006, CELL, cx, top - h / 2, ZT - 0.0215));
      top -= h + GAP;
    }
  }
  // high stop lamp
  const BAR_Y = 0.6, BAR_Z = -2.5;
  housings.push(boxGeo(0.44, 0.05, 0.04, 0, BAR_Y - 0.052, BAR_Z - 0.012));
  lens.red.push(rearLens(16 * 0.0255, 0.0255, 0.004, 0.0255, 0, BAR_Y - 0.052, BAR_Z - 0.0335));
  // dust lights
  const pods = { amber: [], blue: [] };
  const POD_Y = ROOF_Y + 0.105, POD_Z = ROOF_R - 0.03;
  for (const [kind, x] of [['amber', 0.3], ['blue', -0.3]]) {
    const pod = new THREE.CylinderGeometry(0.058, 0.05, 0.075, 18); pod.rotateX(Math.PI / 2); pod.translate(x, POD_Y, POD_Z);
    housings.push(pod, boxGeo(0.03, 0.04, 0.03, x, POD_Y - 0.06, POD_Z + 0.02));
    const disc = new THREE.CircleGeometry(0.049, 22); disc.rotateY(Math.PI); disc.translate(x, POD_Y, POD_Z - 0.039);
    pods[kind].push(disc);
  }
  group.add(new THREE.Mesh(mergeGeometries(bezels), mats.alu));
  group.add(new THREE.Mesh(mergeGeometries(housings.map((g) => (g.index ? g.toNonIndexed() : g))), mats.black));
  group.add(new THREE.Mesh(mergeGeometries(lens.red), mats.lensRed));
  group.add(new THREE.Mesh(mergeGeometries(lens.amber), mats.lensAmber));
  group.add(new THREE.Mesh(mergeGeometries(lens.white), mats.lensWhite));
  group.add(new THREE.Mesh(pods.amber[0], mats.dustAmber));
  group.add(new THREE.Mesh(pods.blue[0], mats.dustBlue));
  group.userData.rearLights = { lampX: 0.69, lampY: LY + 0.035, lampZ: ZT - 0.07, barY: BAR_Y - 0.052, barZ: BAR_Z - 0.07, podX: 0.3, podY: POD_Y, podZ: POD_Z - 0.09 };

  // --- exhausts: two megaphone tips under the rear bumper. Each is a turned profile (rolled lip,
  // wide tip, step down to the pipe that runs forward under the bed), slash-cut at the end, with
  // a sooty bore, a clamp and a hanger. The heat colours come from the tip texture.
  {
    const TIP_R = 0.074, PIPE_R = 0.046, LEN = 0.66, LIP_Z = -2.8, Y = -0.17;
    // radius against distance from the lip, outside surface first, then back down the bore
    const prof = [[0.064, 0], [0.071, 0.004], [TIP_R, 0.014], [TIP_R, 0.3], [0.066, 0.335], [PIPE_R, 0.37], [PIPE_R, LEN]];
    const outer = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p[0], p[1])), 28);
    const bore = new THREE.LatheGeometry([[0.064, 0], [0.059, 0.006], [0.058, 0.3], [0.0, 0.3]].map((p) => new THREE.Vector2(p[0], p[1])), 28);
    for (const g of [outer, bore]) {
      // texture runs along the pipe: v = distance from the lip
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setY(i, p.getY(i) / LEN);
      g.rotateX(Math.PI / 2);                         // lathe axis (y) -> truck's z, lip at z = 0, pipe towards +z
      // slash cut: the top of the lip reaches further back than the bottom
      for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z < 0.12) p.setZ(i, z - (p.getY(i) / TIP_R) * 0.03 * (1 - z / 0.12)); }
      g.computeVertexNormals();
    }
    const tips = [], bores = [], bits = [], hang = [];
    for (const s of [1, -1]) {
      const x = s * 0.3;
      tips.push(outer.clone().translate(x, Y, LIP_Z));
      bores.push(bore.clone().translate(x, Y, LIP_Z));
      const clamp = new THREE.TorusGeometry(TIP_R + 0.004, 0.006, 6, 24); clamp.translate(x, Y, LIP_Z + 0.24);
      bits.push(clamp.toNonIndexed(), boxGeo(0.03, 0.022, 0.026, x, Y + TIP_R + 0.012, LIP_Z + 0.24).toNonIndexed());
      hang.push(tubeGeo(V(x, Y + PIPE_R, LIP_Z + 0.5), V(x, 0.02, LIP_Z + 0.52), 0.009, 6));
    }
    group.add(new THREE.Mesh(mergeGeometries(tips), mats.exhaust));
    group.add(new THREE.Mesh(mergeGeometries(bores), mats.soot));
    group.add(new THREE.Mesh(mergeGeometries(bits), mats.alu));
    group.add(new THREE.Mesh(mergeGeometries(hang), mats.black));
  }

  return group;
}

// ---------------------------------------------------------------------------------------
// Wheels
// ---------------------------------------------------------------------------------------
function buildWheelGeometries() {
  const R = SPEC.wheelRadius, HW = SPEC.wheelWidth / 2;
  // tyre carcass: lathe around Y, then turned so the axle is X
  const prof = [
    [0.222, -HW * 0.8], [0.26, -HW * 0.93], [0.34, -HW * 1.02], [0.42, -HW * 0.99], [0.468, -HW * 0.9], [0.487, -HW * 0.72],
    [0.49, -HW * 0.4], [0.492, 0], [0.49, HW * 0.4], [0.487, HW * 0.72], [0.468, HW * 0.9], [0.42, HW * 0.99],
    [0.34, HW * 1.02], [0.26, HW * 0.93], [0.222, HW * 0.8],
  ].map((p) => new THREE.Vector2(p[0] * (R / 0.5), p[1]));
  const carcass = new THREE.LatheGeometry(prof, 48);
  const parts = [carcass];
  // tread blocks and shoulder lugs. Their texture coordinates all point at the plain rubber in
  // the middle of the tyre texture, away from the sidewall lettering.
  const plain = (g) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.37, 0.5); return g; };
  const NB = 28;
  for (let row = -1; row <= 1; row++) {
    for (let i = 0; i < NB; i++) {
      const a = ((i + (row === 0 ? 0.5 : 0)) / NB) * Math.PI * 2;
      const b = plain(new THREE.BoxGeometry(0.03, row === 0 ? 0.08 : 0.092, 0.066));
      b.rotateY(row * 0.25);
      b.translate(R - 0.004, row * HW * 0.62, 0);
      b.rotateY(a);
      parts.push(b);
    }
  }
  for (const side of [-1, 1]) for (let i = 0; i < NB; i++) {
    const a = ((i + 0.25) / NB) * Math.PI * 2;
    const b = plain(new THREE.BoxGeometry(0.044, 0.035, 0.05));
    b.rotateZ(side * -0.7);
    b.translate(R - 0.03, side * HW * 0.93, 0);
    b.rotateY(a);
    parts.push(b);
  }
  // normalise attributes so the parts can be merged
  const tyre = mergeGeometries(parts.map((g) => { const n = g.index ? g.toNonIndexed() : g; return n; }));
  tyre.rotateZ(-Math.PI / 2);      // lathe axis Y -> X (outer face at +x)

  // rim: dished face on the outside (+x), plain barrel inside
  const rp = [
    [0.0, HW * 0.28], [0.07, HW * 0.3], [0.1, HW * 0.2], [0.17, HW * 0.3], [0.2, HW * 0.62], [0.228, HW * 0.84],
    [0.236, HW * 0.86], [0.236, -HW * 0.8], [0.21, -HW * 0.8],
  ].map((p) => new THREE.Vector2(p[0] * (R / 0.5), p[1]));
  const rimParts = [new THREE.LatheGeometry(rp, 32).toNonIndexed()];
  const ring = new THREE.TorusGeometry(0.228 * (R / 0.5), 0.016, 8, 32); ring.rotateX(Math.PI / 2); ring.translate(0, HW * 0.87, 0);
  rimParts.push(ring.toNonIndexed());
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const c = new THREE.CylinderGeometry(0.011, 0.011, 0.018, 6); c.translate(0.228 * (R / 0.5), HW * 0.87 + 0.014, 0); c.rotateY(a);
    rimParts.push(c.toNonIndexed());
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const c = new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6); c.translate(0.05, HW * 0.31, 0); c.rotateY(a);
    rimParts.push(c.toNonIndexed());
  }
  const rim = mergeGeometries(rimParts);
  rim.rotateZ(-Math.PI / 2);

  // dark window cut-outs in the wheel face
  const holes = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = new THREE.CylinderGeometry(0.034, 0.034, 0.012, 12); c.translate(0.14, HW * 0.262, 0); c.rotateY(a);
    holes.push(c.toNonIndexed());
  }
  const hole = mergeGeometries(holes); hole.rotateZ(-Math.PI / 2);

  // brake disc on the inside
  const disc = new THREE.CylinderGeometry(0.19, 0.19, 0.024, 28); disc.rotateZ(-Math.PI / 2); disc.translate(-HW * 0.55, 0, 0);
  return { tyre, rim, hole, disc };
}

function buildWheel(geos, mats) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geos.tyre, mats.tyre));
  g.add(new THREE.Mesh(geos.rim, mats.rim));
  g.add(new THREE.Mesh(geos.hole, mats.black));
  g.add(new THREE.Mesh(geos.disc, mats.disc));
  return g;
}

// ---------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------
const TAIL_GLOW = 0.75, BRAKE_GLOW = 4.2;        // stop-lamp emissive by day: running / braking (stronger at night)

// Whip antenna with a safety pennant, on the roof behind the driver. A thin fibreglass rod: it
// is drawn bent by `uBend` (how far the tip is pushed sideways / back, metres), which createTruck
// drives from the truck's accelerations and the wind, so it lags, whips and settles.
const WHIP = [-0.6, ROOF_Y + 0.06, -0.5], WHIP_LEN = 1.15;
function buildWhip() {
  const rod = new THREE.CylinderGeometry(0.0035, 0.0075, WHIP_LEN, 5, 12).translate(0, WHIP_LEN / 2, 0).toNonIndexed();
  const n = rod.attributes.position.count;
  rod.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.03), 3));
  rod.attributes.uv.array.fill(0);                              // uv.x = distance from the rod (flutter)
  // pennant near the tip, streaming backwards
  const y1 = WHIP_LEN - 0.03, y0 = WHIP_LEN - 0.17, ym = (y0 + y1) / 2, FL = 0.27;
  const flag = new THREE.BufferGeometry();
  flag.setAttribute('position', new THREE.Float32BufferAttribute([0, y1, 0, 0, y0, 0, 0, ym + 0.02, -FL * 0.5, 0, y0, 0, 0, ym - 0.02, -FL * 0.5, 0, ym + 0.02, -FL * 0.5, 0, ym + 0.02, -FL * 0.5, 0, ym - 0.02, -FL * 0.5, 0, ym, -FL], 3));
  flag.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(27).map((v, i) => (i % 3 === 0 ? 1 : 0)), 3));
  flag.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, FL * 0.5, 0, 0, 0, FL * 0.5, 0, FL * 0.5, 0, FL * 0.5, 0, FL * 0.5, 0, FL, 0], 2));
  flag.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(27).map((v, i) => [0.85, 0.1, 0.02][i % 3]), 3));
  const geo = mergeGeometries([rod, flag]);
  const uniforms = { uBend: { value: new THREE.Vector2() }, uTime: { value: 0 }, uFlutter: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uBend; uniform float uTime, uFlutter;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        {
          float b = clamp(position.y / ${WHIP_LEN.toFixed(2)}, 0.0, 1.0); b *= b;      // bends more towards the tip
          transformed.xz += uBend * b;
          transformed.y -= dot(uBend, uBend) * b * 0.4;                    // and so reaches less high
          transformed.x += sin(uTime * 23.0 + uv.x * 30.0) * uv.x * 0.3 * uFlutter;   // pennant
        }`);
  };
  mat.customProgramCacheKey = () => 'whip';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(WHIP[0], WHIP[1], WHIP[2]);
  mesh.rotation.x = -0.07;                                       // raked back a little
  return { mesh, uniforms, material: mat };
}

// A film of dust (and, from the mud bog, spattered mud: uMud) over the paint, on top of the dust
// drawn into the livery: thicker low down and
// towards the tail, broken up by noise in the body's own space (so it stays put on the panels).
// uDust is how much has settled, 0..1; the game raises it as the truck covers ground.
const dustUniform = { value: 0.2 }, mudUniform = { value: 0 };
function addDustFilm(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDust = dustUniform; shader.uniforms.uMud = mudUniform;
    shader.uniforms.uDetailTex = { value: detailNoise() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos; uniform float uDust, uMud; uniform sampler2D uDetailTex; float dustAmt;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          vec2 q = vec2(vObjPos.z + vObjPos.x * 0.31, vObjPos.y + vObjPos.x * 0.53);
          float n1 = texture2D(uDetailTex, q / 1.9).a, n2 = texture2D(uDetailTex, q / 0.33 + 0.4).b;
          float low = smoothstep(0.75, -0.4, vObjPos.y), rear = smoothstep(-0.5, -2.6, vObjPos.z);
          dustAmt = clamp(uDust * (0.07 + 0.62 * low * low + 0.28 * rear) * (0.25 + 1.5 * n1) * (0.7 + 0.6 * n2), 0.0, 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.38, 0.25), dustAmt);
          // mud: darker, spattered rather than filmed, thrown up from the wheels
          float mudAmt = clamp(uMud * (0.1 + 1.0 * low + 0.3 * rear) * smoothstep(0.32, 0.62, n2 * 0.6 + n1 * 0.5 + 0.25 * uMud), 0.0, 0.94);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.08, 0.052), mudAmt);
          dustAmt = max(dustAmt, mudAmt);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, dustAmt);')
      .replace('#include <lights_physical_fragment>', /* glsl */`#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - dustAmt;
        #endif`);
  };
  material.customProgramCacheKey = () => 'dustfilm';
  return material;
}

export function createMaterials() {
  const side = makeSideTexture(), top = makeTopTexture();
  const paint = { roughness: 0.42, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1.0 };
  const lensTex = makeLensTextures();
  const lensLook = { map: lensTex.map, emissiveMap: lensTex.glow, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3 };
  const mats = {
    paintSide: new THREE.MeshPhysicalMaterial({ map: side, ...paint, side: THREE.DoubleSide }),
    paintTop: new THREE.MeshPhysicalMaterial({ map: top, ...paint }),
    glass: new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, color: 0x0b0f14, roughness: 0.06, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }),
    chassis: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.8, metalness: 0.2 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.45, metalness: 0.75 }),
    alu: new THREE.MeshStandardMaterial({ color: 0xb9bbbd, roughness: 0.38, metalness: 0.9 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.7, metalness: 0.1 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfafcff, emissive: 0xffffff, emissiveIntensity: 2.2, roughness: 0.2, map: lensTex.map, emissiveMap: lensTex.glow }),
    lampBar: new THREE.MeshStandardMaterial({ color: 0xfafcff, emissive: 0xffffff, emissiveIntensity: 0.03, roughness: 0.2, map: lensTex.map, emissiveMap: lensTex.glow }),
    tailgate: new THREE.MeshPhysicalMaterial({ map: makeTailgateTexture(), ...paint }),
    // lenses: clear-coated plastic over an LED pattern; update() drives the intensities
    lensRed: new THREE.MeshPhysicalMaterial({ color: 0xc41a16, emissive: 0xff1608, emissiveIntensity: TAIL_GLOW, ...lensLook }),
    lensAmber: new THREE.MeshPhysicalMaterial({ color: 0xd9861a, emissive: 0xff8a00, emissiveIntensity: 0.1, ...lensLook }),
    lensWhite: new THREE.MeshPhysicalMaterial({ color: 0xe9e9e6, emissive: 0xffffff, emissiveIntensity: 0.05, ...lensLook }),
    dustAmber: new THREE.MeshPhysicalMaterial({ color: 0xe09018, emissive: 0xff9a10, emissiveIntensity: 3.0, ...lensLook }),
    dustBlue: new THREE.MeshPhysicalMaterial({ color: 0x3a6ee0, emissive: 0x2a66ff, emissiveIntensity: 3.6, ...lensLook }),
    chrome: new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.25, metalness: 1, side: THREE.DoubleSide }),
    tyre: new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeTireTexture(), roughness: 0.93, metalness: 0 }),
    rim: new THREE.MeshStandardMaterial({ color: 0x8d9094, roughness: 0.32, metalness: 0.9 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x8a8c8e, roughness: 0.4, metalness: 0.9 }),
    arm: new THREE.MeshStandardMaterial({ color: 0xc9cbce, roughness: 0.35, metalness: 0.85 }),
    shock: new THREE.MeshStandardMaterial({ color: 0xd9dbdd, roughness: 0.2, metalness: 1 }),
    shockBody: new THREE.MeshStandardMaterial({ color: 0x1e4fae, roughness: 0.3, metalness: 0.8 }),
    spring: new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.45, metalness: 0.3 }),
    strap: new THREE.MeshStandardMaterial({ color: 0xe0a614, roughness: 0.85, metalness: 0 }),
    exhaust: new THREE.MeshStandardMaterial({ map: makeExhaustTexture(), roughness: 0.3, metalness: 1, envMapIntensity: 1.2 }),
    soot: new THREE.MeshStandardMaterial({ color: 0x070707, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }),
  };
  for (const m of [mats.paintSide, mats.paintTop, mats.tailgate]) addDustFilm(m);
  for (const m of Object.values(mats)) addSunVisibility(m);
  return mats;
}

function springGeo(turns = 9, radius = 0.062, wire = 0.011) {
  // unit-length helix along +Y (0..1), scaled at runtime
  const pts = [];
  const N = turns * 14;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t, Math.sin(a) * radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N, wire, 5, false);
}

export function createTruck(opts = {}) {
  const mats = opts.materials || createMaterials();
  const root = new THREE.Group();
  root.name = 'truck';
  const body = buildBody(mats);
  root.add(body);
  // soft halos around the rear lights (additive sprites; the stop-lamp ones swell under braking)
  const rl = body.userData.rearLights;
  const halos = { brake: [], reverse: [], front: [] };
  if (!opts.ghost) {
    const glowTex = makeGlowTexture();
    const halo = (x, y, z, color, size, opacity) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity, fog: false }));
      sp.position.set(x, y, z); sp.scale.setScalar(size); sp.userData.size = size; sp.userData.opacity = opacity;
      root.add(sp);
      return sp;
    };
    for (const sx of [1, -1]) {
      halos.brake.push(halo(sx * rl.lampX, rl.lampY, rl.lampZ, 0xff2408, 0.55, 0.14));
      halos.reverse.push(halo(sx * rl.lampX, rl.lampY - 0.13, rl.lampZ, 0xfff4e0, 0.4, 0));
    }
    halos.brake.push(halo(0, rl.barY, rl.barZ, 0xff2408, 0.5, 0.1));
    halo(rl.podX, rl.podY, rl.podZ, 0xff9a1a, 0.42, 0.55);
    halo(-rl.podX, rl.podY, rl.podZ, 0x3070ff, 0.46, 0.7);
    if (opts.night) {
      // lamps blazing: bumper lights and the roof bar
      for (const x of [-0.36, -0.12, 0.12, 0.36]) halos.front.push(halo(x, 0.09, 2.8, 0xfff2dc, 0.75, 0.8));
      const bar = halo(0, ROOF_Y + 0.075, ROOF_F + 0.07, 0xfff2dc, 1, 0.75);
      bar.scale.set(2.3, 0.7, 1); bar.userData.bar = true;
      halos.front.push(bar);
    }
  }
  let brakeLevel = 0, reverseLevel = 0;
  // In the dark the rear lamps have to carry on their own: brighter lenses and bigger halos
  const REAR = opts.night
    ? { tail: 2.4, brake: 8, haloBase: 0.5, haloBrake: 0.5, haloGrow: 0.9, haloSize: 1.5 }
    : { tail: TAIL_GLOW, brake: BRAKE_GLOW, haloBase: 0.14, haloBrake: 0.76, haloGrow: 0.7, haloSize: 1 };
  // whip antenna: a damped spring pushed by the truck's accelerations and by the wind
  const whip = buildWhip();
  addSunVisibility(whip.material);
  whip.mesh.castShadow = true;
  root.add(whip.mesh);
  const whipState = { x: 0, z: 0, vx: 0, vz: 0, pvx: 0, pvy: 0, pvz: 0, t: 0, fresh: true };
  function updateWhip(v, dt) {
    const s = whipState, R = v.R;
    if (s.fresh) { s.pvx = v.vel.x; s.pvy = v.vel.y; s.pvz = v.vel.z; s.fresh = false; }
    // acceleration of the roof in the truck's own axes (left, up, forward), limited so a crash does not fling it off
    const lim = (a) => Math.max(-60, Math.min(60, a));
    const ax = lim((v.vel.x - s.pvx) / dt), ay = lim((v.vel.y - s.pvy) / dt), az = lim((v.vel.z - s.pvz) / dt);
    s.pvx = v.vel.x; s.pvy = v.vel.y; s.pvz = v.vel.z;
    const aL = ax * R[0] + ay * R[3] + az * R[6], aF = ax * R[2] + ay * R[5] + az * R[8];
    const vL = v.vel.x * R[0] + v.vel.y * R[3] + v.vel.z * R[6], vF = v.vel.x * R[2] + v.vel.y * R[5] + v.vel.z * R[8];
    const sp = Math.hypot(vL, vF);
    // where the tip would rest: thrown opposite to the acceleration, blown back by the air
    const tx = -aL * 0.011 - vL * sp * 0.00018 - v.angVel.y * 0.03, tz = -aF * 0.011 - vF * sp * 0.00018;
    const W = 2 * Math.PI * 2.3, Z = 0.16;                       // natural frequency (rad/s), damping ratio
    for (let k = 0, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / Math.max(1, Math.ceil(dt / 0.008)); k < n; k++) {
      s.vx += (W * W * (tx - s.x) - 2 * Z * W * s.vx) * h; s.x += s.vx * h;
      s.vz += (W * W * (tz - s.z) - 2 * Z * W * s.vz) * h; s.z += s.vz * h;
    }
    const m = Math.hypot(s.x, s.z);
    if (m > 0.55) { s.x *= 0.55 / m; s.z *= 0.55 / m; }
    s.t += dt;
    whip.uniforms.uBend.value.set(s.x, s.z);
    whip.uniforms.uTime.value = s.t;
    whip.uniforms.uFlutter.value = Math.min(1, 0.08 + sp / 22);
  }
  // front lamps and roof bar (the light they throw on the ground is main.js's business)
  // level: 0 off, 1 low (bumper lamps, dimmed), 2 high (bumper lamps), 3 full (plus the roof bar)
  const LAMP_ON = opts.night ? 5 : 2.2;
  function setHeadlights(level) {
    mats.lamp.emissiveIntensity = level === 0 ? 0.03 : level === 1 ? LAMP_ON * 0.45 : LAMP_ON;
    mats.lampBar.emissiveIntensity = level === 3 ? LAMP_ON * 1.2 : 0.03;
    for (const h of halos.front) {
      h.visible = h.userData.bar ? level === 3 : level > 0;
      h.material.opacity = level === 1 ? 0.4 : h.userData.opacity;
    }
    if (opts.night) mats.lensRed.emissiveIntensity = REAR.tail;
  }
  if (!opts.ghost) setHeadlights(2);

  // spare tyres in the bed
  const wgeo = buildWheelGeometries();
  for (const [y, z, tilt] of [[0.74, -1.72, 1.12], [0.66, -2.2, 1.2]]) {
    const sp = buildWheel(wgeo, mats);
    sp.rotation.set(0, 0, Math.PI / 2);     // axle vertical
    const holder = new THREE.Group();
    holder.add(sp);
    {
      // two ratchet straps crossing over the tyre (which lies with its axle along the holder's y)
      const R = SPEC.wheelRadius, HW = SPEC.wheelWidth / 2, parts = [];
      for (const a of [0.5, -0.62]) {
        const st = [boxGeo(2 * R + 0.02, 0.006, 0.05, 0, HW + 0.012, 0)];
        for (const e of [-1, 1]) st.push(boxGeo(0.006, 2 * HW + 0.02, 0.05, e * (R + 0.012), 0, 0));
        st.push(boxGeo(0.09, 0.03, 0.06, R * 0.45, HW + 0.03, 0));          // ratchet
        for (const g of st) { g.rotateY(a); parts.push(g); }
      }
      holder.add(new THREE.Mesh(mergeGeometries(parts), mats.strap));
    }
    holder.rotation.x = -tilt + Math.PI / 2;
    holder.position.set(0, y, z);
    root.add(holder);
  }

  // wheels
  const wheels = [];
  for (let i = 0; i < 4; i++) {
    const cfg = i < 2 ? SPEC.front : SPEC.rear;
    const side = i % 2 === 0 ? 1 : -1;
    const pivot = new THREE.Group();          // steer
    const spin = new THREE.Group();           // roll
    const w = buildWheel(wgeo, mats);
    if (side < 0) w.rotation.y = Math.PI;
    spin.add(w); pivot.add(spin); root.add(pivot);
    wheels.push({ pivot, spin, side, front: i < 2, cfg, hx: cfg.x * side, hy: cfg.hy, hz: cfg.z, c: new THREE.Vector3() });
  }

  // ---- suspension links: unit cylinders stretched between two points every frame
  const links = [];
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);
  const spring = springGeo();
  const link = (mat, radius, fa, fb, geo = unitCyl) => {
    const m = new THREE.Mesh(geo, mat);
    root.add(m);
    links.push({ m, radius, fa, fb, a: new THREE.Vector3(), b: new THREE.Vector3(), spring: geo === spring });
    return m;
  };
  const tmp = new THREE.Vector3();
  const FZ = SPEC.front.z, RZ = SPEC.rear.z;
  for (const s of [1, -1]) {
    const wf = wheels[s > 0 ? 0 : 1], wr = wheels[s > 0 ? 2 : 3];
    // front: unequal-length A-arms
    const upOut = (o) => o.copy(wf.c).add(tmp.set(-s * 0.2, 0.17, 0));
    const loOut = (o) => o.copy(wf.c).add(tmp.set(-s * 0.18, -0.2, 0));
    link(mats.arm, 0.026, (o) => o.set(s * 0.42, 0.06, FZ + 0.27), upOut);
    link(mats.arm, 0.026, (o) => o.set(s * 0.42, 0.06, FZ - 0.31), upOut);
    link(mats.arm, 0.036, (o) => o.set(s * 0.3, -0.33, FZ + 0.31), loOut);
    link(mats.arm, 0.036, (o) => o.set(s * 0.3, -0.33, FZ - 0.37), loOut);
    link(mats.steel, 0.018, (o) => o.set(s * 0.24, -0.12, FZ - 0.34), (o) => o.copy(wf.c).add(tmp.set(-s * 0.21, -0.03, -0.17)));   // tie rod
    link(mats.steel, 0.03, (o) => o.set(s * 0.16, -0.2, FZ), (o) => o.copy(wf.c).add(tmp.set(-s * 0.12, 0, 0)));                    // half shaft
    link(mats.steel, 0.05, (o) => upOut(o), (o) => loOut(o));                                                                     // upright
    // coil-over + bypass
    const fTop = (dz) => (o) => o.set(s * 0.56, 0.45, FZ + dz);
    const fBot = (dz) => (o) => { loOut(o); o.lerp(tmp.set(s * 0.3, -0.33, FZ), 0.36); o.y += 0.04; o.z += dz; return o; };
    link(mats.shock, 0.02, fTop(0.07), fBot(0.07));
    link(mats.shockBody, 0.04, fTop(0.07), (o) => { fBot(0.07)(o); const t0 = tmp.set(s * 0.56, 0.45, FZ + 0.07); return o.lerp(t0, 0.5); });
    link(mats.spring, 1, fTop(0.07), fBot(0.07), spring);
    link(mats.shock, 0.02, fTop(-0.1), fBot(-0.1));
    link(mats.shockBody, 0.034, fTop(-0.1), (o) => { fBot(-0.1)(o); const t0 = tmp.set(s * 0.56, 0.45, FZ - 0.1); return o.lerp(t0, 0.45); });

    // rear: trailing arms on a live axle
    const axleEnd = (o) => o.copy(wr.c).add(tmp.set(-s * 0.3, -0.04, 0));
    link(mats.arm, 0.05, (o) => o.set(s * 0.5, -0.3, RZ + 1.36), axleEnd);
    link(mats.steel, 0.024, (o) => o.set(s * 0.26, 0.02, RZ + 0.95), (o) => o.copy(wheels[2].c).add(wheels[3].c).multiplyScalar(0.5).add(tmp.set(s * 0.12, 0.2, 0)));
    const rTop = (dz) => (o) => o.set(s * 0.6, 0.74, RZ + 0.3 + dz);
    const rBot = (dz) => (o) => { axleEnd(o); o.x += s * 0.03; o.y += 0.06; o.z += 0.2 + dz; return o; };
    link(mats.shock, 0.022, rTop(0), rBot(0));
    link(mats.shockBody, 0.042, rTop(0), (o) => { rBot(0)(o); const t0 = tmp.set(s * 0.6, 0.74, RZ + 0.3); return o.lerp(t0, 0.5); });
    link(mats.spring, 1, rTop(0), rBot(0), spring);
    link(mats.shock, 0.022, rTop(0.17), rBot(0.17));
    link(mats.shockBody, 0.036, rTop(0.17), (o) => { rBot(0.17)(o); const t0 = tmp.set(s * 0.6, 0.74, RZ + 0.47); return o.lerp(t0, 0.45); });
  }
  // live axle + differential
  link(mats.steel, 0.062, (o) => o.copy(wheels[2].c).add(tmp.set(-0.12, 0, 0)), (o) => o.copy(wheels[3].c).add(tmp.set(0.12, 0, 0)));
  const diff = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), mats.steel);
  diff.scale.set(1, 1, 1.15);
  root.add(diff);
  // front differential (fixed)
  const fdiff = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), mats.steel);
  fdiff.position.set(0, -0.2, FZ);
  root.add(fdiff);

  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  if (opts.ghost) {
    const gm = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.22, depthWrite: false, fog: true });
    root.traverse((o) => { if (o.isMesh) { o.material = gm; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 5; } });
  }

  const _q = new THREE.Quaternion(), _d = new THREE.Vector3();
  function placeLinks() {
    for (const l of links) {
      l.fa(l.a); l.fb(l.b);
      _d.subVectors(l.b, l.a);
      const len = _d.length() || 1e-4;
      _q.setFromUnitVectors(_up, _d.multiplyScalar(1 / len));
      l.m.quaternion.copy(_q);
      if (l.spring) { l.m.position.copy(l.a); l.m.scale.set(1, len * 0.62, 1); }
      else { l.m.position.copy(l.a).add(l.b).multiplyScalar(0.5); l.m.scale.set(l.radius, len, l.radius); }
    }
    diff.position.copy(wheels[2].c).add(wheels[3].c).multiplyScalar(0.5);
  }

  // `vehicle`: a Vehicle, or null for the rest pose; dt: seconds since the last call (for the antenna)
  function update(vehicle, dt = 1 / 60) {
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      let comp = w.cfg.droop, steer = 0, spin = 0;
      let tMax = w.hy + SPEC.cgHeight - SPEC.wheelRadius + w.cfg.droop;
      if (vehicle) {
        const pw = vehicle.wheels[i];
        comp = pw.compVis; steer = pw.steer; spin = pw.spin; tMax = pw.tMax;
      }
      w.c.set(w.hx, w.hy - (tMax - comp), w.hz);
      w.pivot.position.copy(w.c);
      w.pivot.rotation.y = steer;
      w.spin.rotation.x = spin;
    }
    // live axle: both rear wheels tilt with the axle
    const roll = Math.atan2(wheels[2].c.y - wheels[3].c.y, wheels[2].c.x - wheels[3].c.x);
    wheels[2].pivot.rotation.z = roll; wheels[3].pivot.rotation.z = roll;
    placeLinks();
    if (vehicle) {
      root.position.set(vehicle.pos.x, vehicle.pos.y, vehicle.pos.z);
      root.quaternion.set(vehicle.quat.x, vehicle.quat.y, vehicle.quat.z, vehicle.quat.w);
      if (!opts.ghost && dt > 0) updateWhip(vehicle, Math.min(dt, 0.05));
      // lamps switch at once; the halos ease in and out
      const braking = vehicle.brake > 0.05, reversing = vehicle.gear < 0;
      mats.lensRed.emissiveIntensity = braking ? REAR.brake : REAR.tail;
      mats.lensWhite.emissiveIntensity = reversing ? 3.4 : 0.05;
      brakeLevel += ((braking ? 1 : 0) - brakeLevel) * 0.4;
      reverseLevel += ((reversing ? 1 : 0) - reverseLevel) * 0.4;
      for (const h of halos.brake) { h.material.opacity = REAR.haloBase + REAR.haloBrake * brakeLevel; h.scale.setScalar(h.userData.size * REAR.haloSize * (1 + REAR.haloGrow * brakeLevel)); }
      for (const h of halos.reverse) h.material.opacity = 0.6 * reverseLevel;
    }
  }
  update(null);

  return { group: root, update, materials: mats, setHeadlights, setDust: (level, mud = 0) => { dustUniform.value = Math.min(1, Math.max(0, level)); mudUniform.value = Math.min(1, Math.max(0, mud)); } };
}
