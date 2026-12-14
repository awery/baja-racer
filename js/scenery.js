// Desert dressing: rocks, cacti, scrub, trees, grass, plus the course furniture (start gantry,
// stakes, corner boards, checkpoint flags, paddock clutter). Boulders, shrubs, trees and the
// paddock clutter are scanned props (see props.js); cacti, grass and the furniture are
// procedural. Everything is instanced in spatial tiles so the renderer can cull what is out of
// view.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { world } from './terrain.js';
import { tarmacSand } from './terrainMesh.js';
import { PAVED_HALF_WIDTH } from './track.js';
import { Noise2D, mulberry32, smoothstep, lerp } from './noise.js';
import { ColliderGrid } from './vehicle.js';
import { addSkyAmbient, detailNoise } from './lighting.js';
import { stampBounds } from './stamps.js';
import { createWreckTruck, WHEELS, AXLE_Y } from './wreckTruck.js';

const lambert = (o, ambientOpts) => addSkyAmbient(new THREE.MeshLambertMaterial(o), ambientOpts);
// Retroreflection of the signs, and of the stakes and their tape: how many times brighter than
// matt paint of the same colour they look when the headlights are behind the eye (see addSkyAmbient)
const RETRO_SIGN = 12, RETRO_TAPE = 20;

const TILE = 256;

// ---------------------------------------------------------------------------------------
// geometry builders
// ---------------------------------------------------------------------------------------
// ---- saguaros ------------------------------------------------------------------------
// A saguaro is a pleated column: 12 to 18 ribs with pale lines of spines along their crests,
// swelling a little above the base and tapering to a rounded top where the ribs meet. Its arms
// leave the trunk sideways and turn upwards in a curve. Here each limb is a tube with a
// star-shaped section swept along a path, coloured by a small tiling texture (one rib wide)
// and by vertex colours (shade in the valleys, a corky brown base, paler new growth on top).

// One limb. path: [{ p: Vector3, r: radius }], from its foot to where the dome begins.
// ribs: how many; per: vertices per rib round the section (2 = crest and valley only).
function ribbedLimb(path, ribs, per, trunk) {
  const segs = ribs * per, W = segs + 1, DEPTH = 0.17, DOME = per > 2 ? 4 : 2;
  const P = [], C = [], U = [], I = [];
  const t = new THREE.Vector3(), nrm = new THREE.Vector3(), bin = new THREE.Vector3(), prev = new THREE.Vector3(), v = new THREE.Vector3();
  // the dome: the path carries on along its last direction while the radius closes
  const last = path[path.length - 1], dir = last.p.clone().sub(path[path.length - 2].p).normalize();
  const rings = path.map((q) => ({ p: q.p, r: q.r, tip: 0 }));
  for (let k = 1; k <= DOME; k++) { const a = (k / DOME) * (Math.PI / 2); rings.push({ p: last.p.clone().addScaledVector(dir, last.r * 0.95 * Math.sin(a)), r: Math.max(0.015, last.r * Math.cos(a)), tip: k / DOME }); }
  let len = 0;
  for (let i = 0; i < rings.length; i++) {
    const a = rings[Math.max(0, i - 1)].p, b = rings[Math.min(rings.length - 1, i + 1)].p;
    t.copy(b).sub(a).normalize();
    // carry the frame along the path without twisting it, so the ribs run straight up the limb
    if (i === 0) { nrm.set(1, 0, 0); if (Math.abs(t.x) > 0.9) nrm.set(0, 0, 1); }
    else nrm.copy(prev);
    nrm.addScaledVector(t, -nrm.dot(t)).normalize(); bin.crossVectors(t, nrm); prev.copy(nrm);
    if (i) len += rings[i].p.distanceTo(rings[i - 1].p);
    const R = rings[i].r, y = rings[i].p.y;
    for (let j = 0; j <= segs; j++) {
      const ang = (j / segs) * Math.PI * 2, crest = 0.5 + 0.5 * Math.cos((j / per) * Math.PI * 2);
      // broad rounded crests, narrow valleys; the pleats flatten out on the dome
      const rr = R * (1 - DEPTH * (1 - rings[i].tip * 0.7) * Math.pow(1 - crest, 1.5));
      v.copy(rings[i].p).addScaledVector(nrm, Math.cos(ang) * rr).addScaledVector(bin, Math.sin(ang) * rr);
      P.push(v.x, v.y, v.z);
      U.push(j / per + 0.5, len / 0.6);
      let shade = 0.74 + 0.26 * crest, cr = 1, cg = 1, cb = 1;
      if (trunk) { const base = 1 - smoothstep(0.0, 0.9, y); cr = 1 + 0.16 * base; cg = 1 - 0.1 * base; cb = 1 - 0.3 * base; shade *= 1 - 0.14 * base; }
      const young = rings[i].tip + 0.5 * smoothstep(0.6, 0.0, (rings.length - 1 - i) / 6);
      cr += 0.07 * young; cg += 0.08 * young; cb -= 0.04 * young;
      C.push(shade * cr, shade * cg, shade * cb);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < segs; j++) {
    const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
    I.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  // the first and last vertex of a ring are the same point: give them one normal (no seam)
  const N = g.attributes.normal;
  for (let i = 0; i < rings.length; i++) {
    const a = i * W, b = a + segs;
    v.set(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize();
    N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

// A whole cactus, seen close (`hi`: rounded ribs) and from afar (`lo`: eight sides, the ribs left
// to the texture). arms: how many; young: a short spear without arms.
function saguaroGeometry(seed, arms, young) {
  const rnd = mulberry32(seed);
  const h = young ? 2.3 + rnd() * 1.2 : 4.4 + rnd() * 3.0, r = young ? 0.17 + rnd() * 0.04 : 0.22 + rnd() * 0.09;
  const ribs = Math.round(11 + r * 22);
  const leanA = rnd() * Math.PI * 2, lean = (0.01 + rnd() * 0.035) * h, sway = (rnd() - 0.5) * 0.05 * h, swayP = rnd() * 6;
  // the trunk's axis: nearly straight, with a slight lean and a slighter S
  const axis = (y) => { const k = y / h, o = lean * k * k + sway * Math.sin(k * 4.2 + swayP) * k; return new THREE.Vector3(Math.cos(leanA) * o, y, Math.sin(leanA) * o); };
  const girth = (k) => 0.86 + 0.19 * Math.sin(Math.PI * Math.pow(k, 0.72));         // narrower at the foot and under the top
  const limbs = [];
  const top = h - r;
  { const path = []; for (let i = 0; i <= 9; i++) { const y = -0.3 + (top + 0.3) * (i / 9); path.push({ p: axis(y), r: r * girth(Math.max(0, y) / top) }); } limbs.push({ path, ribs, trunk: true }); }
  let at = rnd() * Math.PI * 2;
  for (let i = 0; i < arms; i++) {
    at += Math.PI * (0.55 + rnd() * 0.9);                       // round the trunk, never two arms on one side
    const dx = Math.cos(at), dz = Math.sin(at), ar = r * (0.6 + rnd() * 0.16);
    const y0 = h * (0.3 + rnd() * 0.24), bend = 0.4 + rnd() * 0.3, rise = Math.min(h * (0.9 + rnd() * 0.12) - y0 - bend, 1.0 + rnd() * 2.6);
    if (rise < 0.5) continue;
    const root = axis(y0), out = r * girth(y0 / top), tilt = (rnd() - 0.4) * 0.16, path = [];
    const add = (o, y, k) => path.push({ p: new THREE.Vector3(root.x + dx * o, y, root.z + dz * o), r: ar * k });
    add(out * 0.3, y0, 0.82); add(out + 0.1, y0, 0.84);
    // a quarter turn from sideways to upwards
    for (let a = 1; a <= 5; a++) { const q = (a / 5) * (Math.PI / 2); add(out + 0.1 + Math.sin(q) * bend, y0 + (1 - Math.cos(q)) * bend, 0.86 + 0.14 * (a / 5)); }
    for (let a = 1; a <= 4; a++) { const k = a / 4; add(out + 0.1 + bend + tilt * rise * k, y0 + bend + (rise - ar) * k, 1 + 0.06 * Math.sin(Math.PI * k) - 0.08 * k); }
    limbs.push({ path, ribs: Math.max(9, Math.round(ribs * (ar / r) + 1)), trunk: false });
  }
  const hi = mergeGeometries(limbs.map((l) => ribbedLimb(l.path, l.ribs, 3, l.trunk)));
  // far version: every other ring, four "ribs" of two sides each; the texture still repeats per real rib
  const lo = mergeGeometries(limbs.map((l) => {
    const g = ribbedLimb(l.path.filter((_, i) => i % 2 === 0 || i === l.path.length - 1), 4, 2, l.trunk);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) - 0.5) * (l.ribs / 4) + 0.5);
    return g;
  }));
  return { hi, lo, height: h, radius: r };
}

// The saguaro's skin, one rib wide (crest in the middle) and 0.6 m tall, tiling both ways:
// grey-green, darker towards the valleys, with an areole of pale spines every few centimetres
// along the crest. From a distance the spines average out to the pale lines a saguaro shows.
function cactusTexture() {
  const W = 64, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d'), img = ctx.createImageData(W, H), rnd = mulberry32(7117);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const crest = Math.pow(0.5 + 0.5 * Math.cos(((x + 0.5) / W - 0.5) * Math.PI * 2), 1.2);
    // (the blotches use sines of whole periods, so the picture tiles)
    const mott = 0.5 + 0.25 * Math.sin((y / H) * Math.PI * 2 * 3 + 2 * Math.sin((x / W) * Math.PI * 2)) + 0.25 * Math.sin((y / H) * Math.PI * 2 * 7 + 1.3 + 1.5 * Math.cos((x / W) * Math.PI * 2));
    const g = 0.92 + 0.16 * mott + (rnd() - 0.5) * 0.07, o = (y * W + x) * 4;
    img.data[o] = (98 + 46 * crest) * g; img.data[o + 1] = (108 + 44 * crest) * g; img.data[o + 2] = (78 + 34 * crest) * g; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.lineCap = 'round';
  for (let k = 0; k < 16; k++) {
    const cx = W / 2 + (rnd() - 0.5) * 2, cy = (k + 0.5) * (H / 16);
    for (const wrap of [-H, 0, H]) {
      // spines: a few long ones fanning sideways and down, short ones all round
      for (let sp = 0; sp < 11; sp++) {
        const a = (sp / 11) * Math.PI * 2 + rnd(), long = sp % 3 === 0, l = (long ? 9 + rnd() * 6 : 4 + rnd() * 3);
        ctx.strokeStyle = `rgba(${long ? '226,216,190' : '205,198,172'},${long ? 0.75 : 0.5})`; ctx.lineWidth = long ? 1 : 0.8;
        ctx.beginPath(); ctx.moveTo(cx, cy + wrap); ctx.lineTo(cx + Math.cos(a) * l, cy + wrap + Math.sin(a) * l * 0.8 + (long ? 2 : 0)); ctx.stroke();
      }
      const grad = ctx.createRadialGradient(cx, cy + wrap, 0, cx, cy + wrap, 3.4);
      grad.addColorStop(0, 'rgba(236,228,204,0.95)'); grad.addColorStop(0.5, 'rgba(214,204,176,0.7)'); grad.addColorStop(1, 'rgba(200,190,160,0)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(cx, cy + wrap, 3.4, 0, 7); ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// Turn a transparent canvas into an opaque colour map + a separate alpha map, so mipmaps do not
// bleed black into the edges of alpha-tested foliage.
function splitAlpha(src, bg) {
  const mk = () => { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; return c; };
  const col = mk(), a = mk(), sil = mk();
  let ctx = col.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, col.width, col.height); ctx.drawImage(src, 0, 0);
  ctx = sil.getContext('2d');
  ctx.drawImage(src, 0, 0); ctx.globalCompositeOperation = 'source-in'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sil.width, sil.height);
  ctx = a.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, a.width, a.height);
  // thicken slightly so thin twigs survive minification
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) ctx.drawImage(sil, dx, dy);
  const map = new THREE.CanvasTexture(col), alphaMap = new THREE.CanvasTexture(a);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return { map, alphaMap };
}

// crossed upright quads, base at y = 0, normals pointing up so the lighting stays soft
function crossQuads(planes, w, h) {
  const P = [], U = [], Nn = [], I = [];
  for (let k = 0; k < planes; k++) {
    const a = (k / planes) * Math.PI, cx = Math.cos(a) * w * 0.5, cz = Math.sin(a) * w * 0.5, b = P.length / 3;
    P.push(-cx, 0, -cz, cx, 0, cz, cx, h, cz, -cx, h, -cz);
    U.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let i = 0; i < 4; i++) Nn.push(0, 1, 0);
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setIndex(I);
  return g;
}

// ---------------------------------------------------------------------------------------
// instancing in tiles
// ---------------------------------------------------------------------------------------
// opts.castShadow / receiveShadow
// opts.attr           name of a vec4 per-instance attribute, filled from the `extra` passed to add()
// opts.depthMaterial  shadow-pass material (needed when the cut-out depends on that attribute)
// opts.lod            { geometry, list }: a low-detail geometry shown when the tile is far away
// opts.far            on a map larger than the usual one, tiles farther than this many metres are
//                     not drawn (there are four times as many of them; the usual map draws all)
const farTiles = [];                                 // { mesh, box, far } of the scenery being built
class TiledInstances {
  constructor(group, geometry, material, opts = {}) {
    this.group = group; this.geometry = geometry; this.material = material; this.opts = opts;
    this.buckets = new Map();
  }
  add(x, y, z, quat, sx, sy, sz, color, extra) {
    const k = Math.floor((x + world.half) / TILE) * 1024 + Math.floor((z + world.half) / TILE);
    let b = this.buckets.get(k);
    if (!b) this.buckets.set(k, (b = []));
    b.push({ x, y, z, quat: quat.clone(), sx, sy, sz, color, extra });
  }
  build() {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    if (!this.geometry.boundingSphere) this.geometry.computeBoundingSphere();
    const gr = this.geometry.boundingSphere.radius + this.geometry.boundingSphere.center.length();
    const { attr, lod } = this.opts;
    for (const list of this.buckets.values()) {
      let geo = this.geometry;
      if (attr) {
        geo = this.geometry.clone();
        const arr = new Float32Array(list.length * 4);
        list.forEach((it, i) => arr.set(it.extra, i * 4));
        geo.setAttribute(attr, new THREE.InstancedBufferAttribute(arr, 4));
      }
      const mesh = new THREE.InstancedMesh(geo, this.material, list.length);
      const box = new THREE.Box3();
      list.forEach((it, i) => {
        p.set(it.x, it.y, it.z); s.set(it.sx, it.sy, it.sz);
        m.compose(p, it.quat, s);
        mesh.setMatrixAt(i, m);
        if (it.color !== undefined) mesh.setColorAt(i, it.color.isColor ? it.color : col.set(it.color));
        const r = gr * Math.max(it.sx, it.sy, it.sz);
        box.expandByPoint(p.clone().addScalar(r)); box.expandByPoint(p.clone().addScalar(-r));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const meshes = [mesh];
      if (lod) {
        // same instances, lighter geometry
        const lo = new THREE.InstancedMesh(lod.geometry, this.material, list.length);
        lo.instanceMatrix = mesh.instanceMatrix; lo.instanceColor = mesh.instanceColor;
        lo.visible = false;
        meshes.push(lo);
        lod.list.push({ hi: mesh, lo, box, far: world.half > 768 && this.opts.far ? this.opts.far : Infinity });
      } else if (world.half > 768 && this.opts.far) farTiles.push({ mesh, box, far: this.opts.far });
      for (const im of meshes) {
        im.boundingBox = box;
        im.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        im.castShadow = this.opts.castShadow ?? true;
        im.receiveShadow = this.opts.receiveShadow ?? true;
        if (this.opts.depthMaterial) im.customDepthMaterial = this.opts.depthMaterial;
        this.group.add(im);
      }
    }
  }
}

// Billboards that pick their picture from an atlas: uv = uv * aAtlas.xy + aAtlas.zw per instance
function useAtlas(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aAtlas;')
      .replace('#include <uv_vertex>', /* glsl */`#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = uv * aAtlas.xy + aAtlas.zw;
        #endif`);
    // Cut-outs thin out in the distance, because the smaller mip levels average the cut-out away.
    // Raise the opacity with the mip level in use, so a far shrub keeps its bulk.
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
      #ifdef USE_MAP
      {
        vec2 tx = vMapUv * vec2(textureSize(map, 0));
        vec2 dx = dFdx(tx), dy = dFdy(tx);
        float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        diffuseColor.a *= 1.0 + 0.3 * lod;
      }
      #endif`);
  };
  material.customProgramCacheKey = () => 'atlas';
  return material;
}

// ---------------------------------------------------------------------------------------
// course furniture textures
// ---------------------------------------------------------------------------------------
function lampGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.1, 'rgba(255,255,255,0.7)'); g.addColorStop(0.35, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bannerTexture(text) {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#111214'; ctx.fillRect(0, 0, c.width, c.height);
  const sq = 32;
  for (let y = 0; y < 256; y += sq) for (let x = 0; x < 320; x += sq) {
    if (((x / sq) + (y / sq)) % 2 === 0) { ctx.fillStyle = '#f4f2ec'; ctx.fillRect(x, y, sq, sq); ctx.fillRect(c.width - 320 + x, y, sq, sq); }
  }
  ctx.fillStyle = '#ff7a1a'; ctx.fillRect(320, 0, c.width - 640, 18); ctx.fillRect(320, 238, c.width - 640, 18);
  ctx.font = 'italic 900 112px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f2ec'; ctx.fillText(text, c.width / 2, 132, c.width - 720);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function chevronTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ff7a1a'; ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#111214';
  for (let i = 0; i < 4; i++) {
    const x = 34 + i * 122;
    ctx.beginPath(); ctx.moveTo(x, 14); ctx.lineTo(x + 46, 14); ctx.lineTo(x + 92, 64); ctx.lineTo(x + 46, 114); ctx.lineTo(x, 114); ctx.lineTo(x + 46, 64); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#111214'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 504, 120);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function sponsorTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 128;
  const ctx = c.getContext('2d');
  const names = [['DUSTLINE RACING', '#0e5fc4', '#f4f2ec'], ['MESA TIRE CO.', '#f4f2ec', '#111214'], ['CANYON FUEL', '#ff7a1a', '#111214'], ['RATTLER SHOCKS', '#111214', '#ff7a1a']];
  names.forEach((n, i) => {
    ctx.fillStyle = n[1]; ctx.fillRect(i * 512, 0, 512, 128);
    ctx.fillStyle = n[2]; ctx.font = 'italic 900 52px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(n[0], i * 512 + 256, 68);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Road signs for a course with tarmac, old and shot at: six faces in a row (PAVEMENT ENDS, a
// speed limit, bends ahead, the route's number, and the roadworks' two: ROAD CLOSED AHEAD and
// DETOUR to the left) and, below each, the bare metal of its back.
const SIGNS = 6;
function roadSignTexture() {
  const c = document.createElement('canvas');
  c.width = SIGNS * 256; c.height = 512;
  const ctx = c.getContext('2d'), INK = '#141516';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const text = (t, y, px) => { ctx.fillStyle = INK; ctx.font = `900 ${px}px "Arial Narrow", Arial, sans-serif`; ctx.fillText(t, 0, y, 150); };
  const plate = (diamond, fill) => {
    ctx.beginPath();
    if (diamond) { ctx.save(); ctx.rotate(Math.PI / 4); ctx.roundRect(-84, -84, 168, 168, 14); ctx.restore(); } else ctx.roundRect(-78, -100, 156, 200, 12);
    ctx.fillStyle = fill; ctx.fill();
  };
  const border = (diamond) => {
    ctx.beginPath(); ctx.strokeStyle = INK; ctx.lineWidth = 5;
    if (diamond) { ctx.save(); ctx.rotate(Math.PI / 4); ctx.roundRect(-74, -74, 148, 148, 9); ctx.restore(); } else ctx.roundRect(-69, -91, 138, 182, 8);
    ctx.stroke();
  };
  const faces = [
    [true, '#e9b21c', () => { text('PAVEMENT', -16, 34); text('ENDS', 24, 40); }],
    [false, '#e8e6df', () => { text('SPEED', -62, 36); text('LIMIT', -26, 36); text('55', 40, 96); }],
    [true, '#e9b21c', () => {
      // bends ahead: an arrow that winds its way up
      ctx.strokeStyle = INK; ctx.lineWidth = 15; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-8, 78); ctx.lineTo(-8, 52); ctx.bezierCurveTo(-8, 18, 34, 22, 30, -10); ctx.bezierCurveTo(26, -38, -12, -28, -8, -52); ctx.stroke();
      ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(-34, -46); ctx.lineTo(-4, -92); ctx.lineTo(18, -44); ctx.closePath(); ctx.fill();
    }],
    [false, '#e8e6df', () => { text('ROUTE', -62, 34); ctx.beginPath(); ctx.arc(0, 22, 58, 0, 7); ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.stroke(); text('9', 28, 92); }],
    [true, '#ee7a1c', () => { text('ROAD', -40, 36); text('CLOSED', -4, 36); text('AHEAD', 34, 32); }],
    [false, '#ee7a1c', () => {
      text('DETOUR', -52, 42);
      ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(-56, 30); ctx.lineTo(-14, -6); ctx.lineTo(-14, 16); ctx.lineTo(56, 16); ctx.lineTo(56, 44); ctx.lineTo(-14, 44); ctx.lineTo(-14, 66); ctx.closePath(); ctx.fill();
    }],
  ];
  let seed = 77;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  faces.forEach(([diamond, fill, draw], i) => {
    for (const back of [0, 1]) {
      ctx.save(); ctx.translate(i * 256 + 128, back * 256 + 128);
      plate(diamond, back ? '#8b8f94' : fill);
      // everything after this stays on the plate
      ctx.globalCompositeOperation = 'source-atop';
      if (!back) { border(diamond); draw(); }
      // sun-bleached, rust weeping from the bolts and from the holes, and the holes themselves
      ctx.fillStyle = back ? 'rgba(60,50,40,0.15)' : 'rgba(235,228,210,0.22)'; ctx.fillRect(-128, -128, 256, 256);
      for (let k = 0; k < 7; k++) {
        const x = (rnd() - 0.5) * 150, y = (rnd() - 0.5) * 150, g = ctx.createLinearGradient(0, y, 0, y + 50 + rnd() * 60);
        g.addColorStop(0, 'rgba(120,62,24,0.5)'); g.addColorStop(1, 'rgba(120,62,24,0)');
        ctx.fillStyle = g; ctx.fillRect(x - 3 - rnd() * 4, y, 6 + rnd() * 8, 120);
        if (k < 4) {
          ctx.fillStyle = 'rgba(200,205,210,0.9)'; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
          ctx.fillStyle = '#16120e'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill();
        }
      }
      ctx.restore();
    }
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// the boards of a road-closed barricade: orange and white stripes
function barricadeTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e9e6de'; ctx.fillRect(0, 0, 256, 32);
  ctx.fillStyle = '#e8641a';
  for (let x = -32; x < 256; x += 64) { ctx.beginPath(); ctx.moveTo(x, 32); ctx.lineTo(x + 32, 0); ctx.lineTo(x + 64, 0); ctx.lineTo(x + 32, 32); ctx.closePath(); ctx.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// a traffic drum's bands, bottom to top: orange and reflective white
function drumTexture() {
  const c = document.createElement('canvas');
  c.width = 8; c.height = 64;
  const ctx = c.getContext('2d');
  // (each band painted from its top edge down, the tallest first)
  [[64, '#e8641a'], [48, '#ecebe6'], [38, '#e8641a'], [24, '#ecebe6'], [14, '#e8641a']].forEach(([top, col]) => { ctx.fillStyle = col; ctx.fillRect(0, 64 - top, 8, top); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// the lamps of an arrow panel, lit: an arrow of amber dots pointing left
function arrowLampTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  const dots = [[40, 64], [68, 40], [68, 88], [96, 16], [96, 112]];
  for (let x = 68; x <= 216; x += 29.6) dots.push([x, 64]);
  for (const [x, y] of dots) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, 15);
    g.addColorStop(0, 'rgba(255,225,150,1)'); g.addColorStop(0.45, 'rgba(255,150,30,0.95)'); g.addColorStop(1, 'rgba(255,120,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 15, y - 15, 30, 30);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// the plate on the barricade that shuts a road
function roadClosedTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ecebe6'; ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#141516'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#141516'; ctx.font = '900 84px "Arial Narrow", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('ROAD CLOSED', 256, 68, 460);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// a billboard nobody has repainted in thirty years
function billboardTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 448;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d9cfb4'; ctx.fillRect(0, 0, 1024, 448);
  ctx.fillStyle = '#b5482a'; ctx.fillRect(0, 0, 1024, 150);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#efe6cc'; ctx.font = 'italic 900 112px "Arial Black", Arial, sans-serif'; ctx.fillText('CANYON FUEL', 512, 80, 940);
  ctx.fillStyle = '#2b2a28'; ctx.font = '900 104px "Arial Narrow", Arial, sans-serif'; ctx.fillText('LAST GAS 68 MILES', 512, 246, 940);
  ctx.font = 'italic 700 58px Arial, sans-serif'; ctx.fillStyle = '#1f5a8a'; ctx.fillText('ice  ·  tires  ·  cold drinks', 512, 368, 900);
  // faded, and the paper has come off in sheets
  let seed = 4321;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = 'rgba(226,214,188,0.42)'; ctx.fillRect(0, 0, 1024, 448);
  for (let k = 0; k < 26; k++) {
    const x = rnd() * 1024, y = rnd() * 448, w = 30 + rnd() * 150, h = 20 + rnd() * 110;
    ctx.fillStyle = rnd() < 0.5 ? '#8c7a5e' : '#a3906f';
    ctx.beginPath(); ctx.ellipse(x, y, w / 2, h / 2, rnd() * 3, 0, 7); ctx.fill();
  }
  for (let x = 128; x < 1024; x += 128) { ctx.fillStyle = 'rgba(40,30,20,0.35)'; ctx.fillRect(x - 1, 0, 2, 448); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------------------------------
// Road markings on a course's paved stretches: white edge lines, and down the middle a broken
// yellow line where the road is straight and a double one where it bends. Thin strips laid on
// the tarmac, all one mesh. The paint is old: chipped everywhere, worn away in places, and
// hidden wherever sand lies on the road (the terrain shader's own formula for that). It is a
// little reflective, as road paint is: at night the lines stand out in the headlights.
// ---------------------------------------------------------------------------------------
function buildRoadMarkings(terrain, track) {
  const P = [], C = [], R = [], I = [], smp = {}, sf = {};
  const WHITE = [0.8, 0.8, 0.76], YELLOW = [0.78, 0.55, 0.1];
  // the road being painted: the course's, by lap distance, or a spur's, by distance along it
  const course = { at: (s) => track.sample(s, smp), shown: (s) => track.pavedAt(s) };
  let road = course;
  // one cross-section of a stripe `w` wide whose middle is `lat` metres left of the centreline
  const section = (s, lat, w, col) => {
    road.at(s);
    const shown = road.shown(s);
    for (const e of [lat - w / 2, lat + w / 2]) {
      const x = smp.x + smp.tz * e, z = smp.z - smp.tx * e;
      terrain.surfaceAt(x, z, sf);
      P.push(x, terrain.heightAt(x, z) + 0.02, z); C.push(...col); R.push(e, shown * (1 - smoothstep(0.1, 0.3, sf.sand)));
    }
    return P.length / 3 - 2;
  };
  const strip = (s0, s1, lat, w, col) => {
    const n = Math.max(1, Math.ceil((s1 - s0) / 1.5));
    let a = section(s0, lat, w, col);
    for (let k = 1; k <= n; k++) { const b = section(s0 + ((s1 - s0) * k) / n, lat, w, col); I.push(a, b, a + 1, a + 1, b, b + 1); a = b; }
  };
  const EDGE = PAVED_HALF_WIDTH - 0.5;
  for (const [a, b] of track.def.paved) {
    for (const side of [1, -1]) strip(a - 4, b + 4, side * EDGE, 0.12, WHITE);
    // the middle, in 12 m pieces: 3 m of line and a gap on a straight, two solid lines elsewhere
    for (let s = Math.ceil((a - 4) / 12) * 12; s < b + 4; s += 12) {
      let bend = 0;
      for (let d = -48; d <= 60; d += 6) bend = Math.max(bend, Math.abs(track.sample(s + d, smp).curv));
      if (bend < 1 / 320) strip(s, s + 3, 0, 0.12, YELLOW);
      else for (const side of [1, -1]) strip(s, Math.min(s + 12, b + 4), side * 0.11, 0.1, YELLOW);
    }
  }
  // a spur's paint carries on from the course's: edge lines and a double line down the middle
  for (const sp of track.spurs) {
    road = {
      at: (u) => { smp.x = sp.x + sp.tx * u; smp.z = sp.z + sp.tz * u; smp.tx = sp.tx; smp.tz = sp.tz; return smp; },
      shown: (u) => 1 - smoothstep(sp.paved - 8, sp.paved - 2, u),
    };
    for (const side of [1, -1]) { strip(6, sp.paved, side * EDGE, 0.12, WHITE); strip(6, sp.paved, side * 0.11, 0.1, YELLOW); }
  }
  road = course;
  // the start / finish line, where it is painted on tarmac
  if (track.pavedAt(track.startS) > 0.5) strip(track.startS - 0.2, track.startS + 0.2, 0, 2 * EDGE, WHITE);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(R, 2));
  g.setIndex(I); g.computeVertexNormals();
  const mat = lambert({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }, { retro: 5, ground: true });
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uDetailTex = { value: detailNoise() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRoad; varying vec2 vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoad;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vDetailPos.xz;
          vec4 nz1 = texture2D(uDetailTex, p / 330.0), nz3 = texture2D(uDetailTex, p / 19.0 + 0.11), gr = texture2D(uDetailTex, p / 0.83 + 0.37);
          // chipped (more where the wheels have worn it, less elsewhere), and gone under the sand
          float worn = smoothstep(0.3, 0.75, nz3.r * 0.6 + nz1.a * 0.4);
          diffuseColor.a *= smoothstep(0.1 + 0.19 * worn, 0.3 + 0.19 * worn, gr.b * 0.7 + gr.g * 0.3) * (1.0 - 0.15 * worn);
          diffuseColor.a *= 1.0 - smoothstep(0.25, 0.7, ${tarmacSand('abs(vRoad.x)')});
          diffuseColor.a *= smoothstep(0.5, 1.0, vRoad.y) * (1.0 - smoothstep(300.0, 430.0, length(vViewPosition)));
          if (diffuseColor.a < 0.01) discard;
        }`);
  };
  mat.customProgramCacheKey = () => key + '|roadpaint';
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 2.5; mesh.name = 'road markings';
  return mesh;
}

// ---------------------------------------------------------------------------------------
// Glints: the soft glow a reflector seems to have around it when headlights catch it, which the
// tone-mapped sign itself cannot show (it is already as bright as its colour goes). One additive
// camera-facing quad per reflector, all in one draw call; each works out in its vertex shader how
// much of the truck's beam it sends back to the eye, the way the sheeting's shading does (see
// addSkyAmbient's `retro`), and collapses to nothing when that is nothing (beam off, out of the
// cone, out of range, or seen from far off the beam's line): unlit glints cost no pixels.
// list: { x, y, z, nx, ny, nz (facing; 0, 0, 0 for a round post), color: [r, g, b] (display), w, h }
function buildGlints(list) {
  const n = list.length, geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const at = (size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
  const aPos = at(3), aNrm = at(3), aCol = at(3), aSize = at(2);
  list.forEach((g, i) => {
    aPos.setXYZ(i, g.x, g.y, g.z); aNrm.setXYZ(i, g.nx, g.ny, g.nz);
    aCol.setXYZ(i, g.color[0], g.color[1], g.color[2]); aSize.setXY(i, g.w / 2, g.h / 2);
  });
  Object.entries({ aPos, aNrm, aCol, aSize }).forEach(([k, a]) => geo.setAttribute(k, a));
  geo.instanceCount = n;
  const uniforms = {
    uLampPos: { value: new THREE.Vector3() }, uLampDir: { value: new THREE.Vector3(0, 0, 1) },
    uLampCos: { value: 1 }, uLampPen: { value: 1 }, uLampI: { value: 0 }, uLampRange: { value: 1 }, uLampDecay: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */`
      attribute vec3 aPos, aNrm, aCol; attribute vec2 aSize;
      uniform vec3 uLampPos, uLampDir; uniform float uLampCos, uLampPen, uLampI, uLampRange, uLampDecay;
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        vec3 L = uLampPos - aPos; float d = length(L); L /= d;
        // the light arriving (three.js's spot cone and distance falloff), times the return lobe
        float spot = smoothstep(uLampCos, uLampPen, dot(-L, uLampDir));
        float fall = pow(d, -uLampDecay) * pow(clamp(1.0 - pow(d / uLampRange, 4.0), 0.0, 1.0), 2.0);
        float facing = dot(aNrm, aNrm) > 0.5 ? abs(dot(aNrm, L)) : 1.0;
        float lobe = smoothstep(0.94, 0.9994, dot(normalize(cameraPosition - aPos), L));
        float glow = 1.0 - exp(-uLampI * spot * fall * facing * lobe * 2.5);
        vCol = aCol * glow; vUv = position.xy;
        vec4 mv = viewMatrix * vec4(aPos, 1.0);
        mv.xyz += normalize(-mv.xyz) * 0.5;                     // in front of the sign it stands for
        mv.xy += position.xy * aSize * step(0.01, glow);        // (a dark glint is a point: no pixels)
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        float r2 = dot(vUv, vUv);
        gl_FragColor = vec4(vCol * max(0.0, 0.75 * exp(-9.0 * r2) + 0.25 * exp(-3.0 * r2) - 0.05), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.name = 'glints';
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  // follow the truck's beam (a SpotLight); its intensity is 0 with the headlights off
  mesh.follow = (beam) => {
    beam.updateWorldMatrix(true, false); beam.target.updateWorldMatrix(true, false);
    beam.getWorldPosition(p); beam.target.getWorldPosition(t);
    uniforms.uLampPos.value.copy(p); uniforms.uLampDir.value.subVectors(t, p).normalize();
    uniforms.uLampCos.value = Math.cos(beam.angle); uniforms.uLampPen.value = Math.cos(beam.angle * (1 - beam.penumbra));
    uniforms.uLampI.value = beam.intensity; uniforms.uLampRange.value = beam.distance || 1e9; uniforms.uLampDecay.value = beam.decay;
  };
  return mesh;
}

// ---------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------
// Stand-in shadows. Real shadow mapping only covers the area around the truck; beyond it every
// cactus, boulder and bush gets a soft dark strip laid on the ground along the sun direction.
// The strips fade out inside the real-time shadow area so the two never double up.
// casters: { x, z, h (height), w (half width), pole (true for tall thin things),
//            contact (optional radius of a soft dark patch under the object, always shown) }
// ---------------------------------------------------------------------------------------
function buildFakeShadows(casters, terrain, sky, mat = null) {
  const sd = sky.sunDir, hl = Math.hypot(sd.x, sd.z) || 1;
  const dx = -sd.x / hl, dz = -sd.z / hl, cot = hl / Math.max(0.12, sd.y);
  const px = -dz, pz = dx;
  const P = [], U = [], A = [], I = [];
  for (const c of casters) {
    if (c.contact) {
      // a 3x3 patch draped on the ground: grounds the object where no real shadow reaches
      const base = P.length / 3, R = c.contact;
      for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
        const vx = c.x + (i - 1) * R, vz = c.z + (j - 1) * R;
        P.push(vx, terrain.heightAt(vx, vz) + 0.05, vz); U.push(i / 2, j / 2); A.push(1, 2);
      }
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const a = base + j * 3 + i; I.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    }
    const len = Math.min(70, c.h * cot);
    const start = c.pole ? 0 : -c.w;
    const segs = Math.max(2, Math.min(12, Math.ceil((len - start) / 2.6)));
    const base = P.length / 3;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, d = start + (len - start) * t;
      const cx = c.x + dx * d, cz = c.z + dz * d;
      const hw = c.w * (1 + 0.3 * t) + 0.012 * d;            // the penumbra widens with distance
      const vis = terrain.sunVisAt(cx, cz);
      for (const side of [-1, 1]) {
        const vx = cx + px * hw * side, vz = cz + pz * hw * side;
        P.push(vx, terrain.heightAt(vx, vz) + 0.07, vz);
        U.push(side < 0 ? 0 : 1, t);
        A.push(vis, c.pole ? 0 : 1);
      }
      if (k < segs) { const a = base + k * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(A, 2));
  g.setIndex(I);
  const area = sky.shadowArea;
  mat = mat || new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uStrength: { value: sky.preset.fakeShadow }, uRange: { value: area.range } }]),
    vertexShader: /* glsl */`
      attribute vec2 aInfo;
      uniform vec3 uRight; uniform vec3 uUp; uniform vec2 uCenter;
      varying vec2 vUv; varying vec2 vInfo; varying vec2 vArea;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv; vInfo = aInfo;
        vArea = vec2(dot(position, uRight), dot(position, uUp)) - uCenter;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uStrength; uniform float uRange;
      varying vec2 vUv; varying vec2 vInfo; varying vec2 vArea;
      #include <fog_pars_fragment>
      void main() {
        float across = smoothstep(1.0, 0.4, abs(vUv.x * 2.0 - 1.0));
        float pole = (1.0 - 0.5 * vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float blob = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
        float a = across * mix(pole, blob, min(vInfo.y, 1.0)) * vInfo.x * uStrength;
        // hand over to the real shadow map inside its area
        a *= smoothstep(uRange * 0.9, uRange, max(abs(vArea.x), abs(vArea.y)));
        // contact patches (vInfo.y = 2) are occlusion, not sun shadow: always on
        float contact = smoothstep(1.0, 0.3, length(vUv * 2.0 - 1.0)) * 0.5;
        a = mix(a, contact, step(1.5, vInfo.y));
        a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth * 6.0);
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.02, 0.03, 0.06, a);
      }`,
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // live references: sky.update() keeps these current
  mat.uniforms.uRight = { value: area.right };
  mat.uniforms.uUp = { value: area.up };
  mat.uniforms.uCenter = { value: area.center };
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

// The same on a map larger than the usual one, where one mesh of every shadow would be four times
// the size and drawn whole each frame: one mesh per tile, culled by view and by distance.
function buildFakeShadowTiles(casters, terrain, sky, group) {
  const buckets = new Map();
  for (const c of casters) {
    const k = Math.floor((c.x + world.half) / TILE) * 1024 + Math.floor((c.z + world.half) / TILE);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(c);
  }
  let mat = null;
  for (const list of buckets.values()) {
    const mesh = buildFakeShadows(list, terrain, sky, mat);
    mat = mesh.material;
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    mesh.frustumCulled = true;
    farTiles.push({ mesh, box: mesh.geometry.boundingBox, far: 600 });
    group.add(mesh);
  }
}

// sky: the object returned by setupSky (sun direction, shadow area, preset)
// props: the scanned models and textures from loadProps()
export function createScenery(terrain, track, tex, checkpoints, sky, props) {
  farTiles.length = 0;
  const casters = [];
  const lods = [];                                   // tiles that swap to a lighter mesh far away
  const landmarks = [];                              // trees, for the debug camera
  let nightLamp = null;                              // set at night: adds a lamp glow at a point
  const upAxis = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3(), qn = new THREE.Quaternion(), ax = new THREE.Vector3();
  // rotation that stands an object on the ground at (x, z); `follow` 0..1 = how much it leans with the slope
  const groundQuat = (x, z, follow, out) => {
    const n = terrain.normalAt(x, z, nrm);
    nv.set(n.x * follow, 1 - (1 - n.y) * follow, n.z * follow).normalize();
    return out.setFromUnitVectors(upAxis, nv);
  };
  const scan = (name, o = {}) => lambert({ map: props.tex[name], ...o });
  // At night the course furniture shows a little of its own light (lit banners; and the signs and
  // stakes, which are reflective and light up in the headlights, a faint glow), so the course can
  // be read beyond the headlights. No-ops by day.
  const night = !!(sky && sky.preset.night);
  const lit = (k, map) => (night ? { emissive: new THREE.Color(k, k, k), ...(map ? { emissiveMap: map } : {}) } : {});
  const group = new THREE.Group();
  group.name = 'scenery';
  const colliders = new ColliderGrid(10);
  const rnd = mulberry32(4242);
  const dens = new Noise2D(808);
  const nrm = { x: 0, y: 1, z: 0 }, surf = {};
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const edge = track.halfWidth;
  const freeRoam = !!track.def.terrain.freeRoam;
  // A larger map is dressed as densely as the usual one, so it takes more of everything in
  // proportion to its area (exactly 1 on the usual map, so nothing moves there).
  const HALF = terrain.half, AREA = terrain.scale * terrain.scale;
  // nothing grows or lies on test obstacles, in water, in mud or on blown sand
  // (nor on a road the course does not use: a spur)
  const spurs = track.spurs.length > 0;
  const bare = (sf, x, z) => (freeRoam && sf.lat < 23) || sf.water > 0.01 || sf.mud > 0.15 || sf.sand > 0.15 || (spurs && terrain.onSpur(x, z, 2));
  const flashers = [];                               // blinking amber lamps: { m: material, phase, on: lit share of each second or so }

  // ---- rocks: scanned boulders and stones. Model footprints are normalised to a radius of
  // about 1 with the base at y = 0, so `size` below is roughly the rock's radius in metres.
  const bigRocks = ['a', 'b', 'c', 'd', 'e'].map((k) => {
    const name = 'boulder_' + k;
    const mat = addSkyAmbient(new THREE.MeshLambertMaterial({ map: props.tex[name], normalMap: props.tex[name + '_nor'], normalScale: new THREE.Vector2(0.8, -0.8) }), { detail: true });
    return { m: props.models[name], set: new TiledInstances(group, props.geo[name], mat, { far: 1000, lod: { geometry: props.geo[name + '_lo'], list: lods } }) };
  });
  const smallRocks = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => (
    { m: props.models['rock_' + k], set: new TiledInstances(group, props.geo['rock_' + k], lambert({ map: props.tex['rock_' + k] }, { detail: true, ground: true }), { castShadow: false, far: 350 }) }));
  const tintC = new THREE.Color();
  let placed = 0;
  for (let i = 0; i < 26000 * AREA && placed < 2100 * AREA; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 12), z = (rnd() * 2 - 1) * (HALF - 12);
    const td = terrain.trackDistance(x, z);
    terrain.surfaceAt(x, z, surf);
    if (bare(surf, x, z)) continue;
    if (surf.playa > 0.25) continue;
    const n = terrain.normalAt(x, z, nrm);
    const slope = 1 - n.y;
    const cluster = dens.fbm(x / 120, z / 120, 3) * 0.5 + 0.5;
    const likes = 0.12 + smoothstep(0.03, 0.2, slope) * 0.75 + smoothstep(0.55, 0.8, cluster) * 0.35;
    if (rnd() > likes || slope > 0.62) continue;
    const big = rnd() < 0.2;
    const size = big ? 0.9 + rnd() * rnd() * 2.4 : 0.18 + rnd() * 0.5;
    if (td < edge + (big ? 5.5 + size : 1.6)) continue;
    const y = terrain.heightAt(x, z);
    // lie on the slope, with a little extra tilt and any heading
    e.set((rnd() - 0.5) * 0.3, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.3); q.setFromEuler(e);
    q.premultiply(groundQuat(x, z, 0.85, qn));
    const sx = size * (0.8 + rnd() * 0.5), sy = size * (0.6 + rnd() * 0.6), sz = size * (0.8 + rnd() * 0.5);
    tintC.setHSL(0.07 + rnd() * 0.03, 0.1 + rnd() * 0.2, 0.74 + rnd() * 0.22);
    const pick = rnd();
    const v = big ? bigRocks[(pick * bigRocks.length) | 0] : smallRocks[(pick * smallRocks.length) | 0];
    const hgt = v.m.height * sy, sink = hgt * Math.min(0.48, v.m.seat + 0.14);     // seat: how deep this shape must sit to look planted
    v.set.add(x, y - sink, z, q, sx, sy, sz, tintC.clone());
    const ha = v.m.half[0] * sx, hb = v.m.half[1] * sz;          // half extents along the rock's own x and z
    const minor = Math.min(ha, hb), major = Math.max(ha, hb), top = y - sink + hgt * 0.9;
    if (size > 0.75) {
      colliders.add({ x, z, r: minor * 0.85, top });
      if (major > minor * 1.3) {
        // long boulders: two more circles towards the ends
        ax.set(ha > hb ? 1 : 0, 0, ha > hb ? 0 : 1).applyQuaternion(q); ax.y = 0; ax.normalize();
        const d = (major - minor) * 0.85;
        for (const sd of [-1, 1]) colliders.add({ x: x + ax.x * d * sd, z: z + ax.z * d * sd, r: minor * 0.8, top });
      }
    }
    if (big) casters.push({ x, z, h: (hgt - sink) * 0.85, w: minor * 0.95, pole: false, contact: major * 1.25 });
    placed++;
  }
  // proving ground: the boulders of the technical climbs, at authored positions, plus loose stones
  for (const st of track.def.terrain.stamps || []) {
    if (!st.boulders) continue;
    const rb = mulberry32(1000 + (st.seed || 0));
    for (const [u, v, size] of st.boulders) {
      const x = st.x0 + u, z = st.z + v, y = terrain.heightAt(x, z);
      const kind = bigRocks[(rb() * bigRocks.length) | 0];
      e.set((rb() - 0.5) * 0.2, rb() * Math.PI * 2, (rb() - 0.5) * 0.2); q.setFromEuler(e);
      q.premultiply(groundQuat(x, z, 0.85, qn));
      const sx = size * (0.9 + rb() * 0.25), sy = size * (0.8 + rb() * 0.3), sz = size * (0.9 + rb() * 0.25);
      const hgt = kind.m.height * sy, sink = hgt * Math.min(0.48, kind.m.seat + 0.16);
      tintC.setHSL(0.07 + rb() * 0.03, 0.1 + rb() * 0.2, 0.74 + rb() * 0.22);
      kind.set.add(x, y - sink, z, q, sx, sy, sz, tintC.clone());
      const ha = kind.m.half[0] * sx, hb = kind.m.half[1] * sz, minor = Math.min(ha, hb), major = Math.max(ha, hb), top = y - sink + hgt * 0.9;
      colliders.add({ x, z, r: minor * 0.85, top });
      if (major > minor * 1.3) {
        ax.set(ha > hb ? 1 : 0, 0, ha > hb ? 0 : 1).applyQuaternion(q); ax.y = 0; ax.normalize();
        const d = (major - minor) * 0.85;
        for (const sd of [-1, 1]) colliders.add({ x: x + ax.x * d * sd, z: z + ax.z * d * sd, r: minor * 0.8, top });
      }
      casters.push({ x, z, h: (hgt - sink) * 0.85, w: minor * 0.95, pole: false, contact: major * 1.25 });
    }
    // loose stones on the lane: small enough to drive over, so they are only for show
    const len = st.up + st.top;
    for (let i = 0; i < 110; i++) {
      const x = st.x0 + 4 + rb() * (len - 6), z = st.z + (rb() * 2 - 1) * (st.w / 2 + 2);
      const kind = smallRocks[(rb() * smallRocks.length) | 0], size = 0.14 + rb() * rb() * 0.34;
      e.set((rb() - 0.5) * 0.6, rb() * Math.PI * 2, (rb() - 0.5) * 0.6); q.setFromEuler(e);
      tintC.setHSL(0.07 + rb() * 0.03, 0.1 + rb() * 0.2, 0.7 + rb() * 0.25);
      kind.set.add(x, terrain.heightAt(x, z) - kind.m.height * size * 0.3, z, q, size, size * (0.7 + rb() * 0.5), size, tintC.clone());
    }
  }
  [...bigRocks, ...smallRocks].forEach((r) => r.set.build());

  // ---- saguaros
  const cactusMat = lambert({ map: cactusTexture(), vertexColors: true });
  // eight plants: [arms, a young spear?]. Close up their ribs are modelled; beyond 100 m a light version is drawn
  const sagGeos = [[0, true], [1], [2], [2], [3], [1], [4], [0]].map(([arms, young], i) => saguaroGeometry(300 + i, arms, !!young));
  const sags = sagGeos.map((g) => new TiledInstances(group, g.hi, cactusMat, { far: 1300, lod: { geometry: g.lo, list: lods } }));
  placed = 0;
  for (let i = 0; i < 9000 * AREA && placed < 300 * AREA; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 20), z = (rnd() * 2 - 1) * (HALF - 20);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 6.5) continue;
    terrain.surfaceAt(x, z, surf);
    if (bare(surf, x, z)) continue;
    if (surf.playa > 0.05) continue;
    const n = terrain.normalAt(x, z, nrm);
    if (1 - n.y > 0.1) continue;
    const like = smoothstep(0.35, 0.7, dens.fbm(x / 260 + 7, z / 260 - 3, 3) * 0.5 + 0.5) * 0.8 + 0.06 + (td < 40 ? 0.12 : 0);
    if (rnd() > like) continue;
    const k = (rnd() * sags.length) | 0, sc = 0.8 + rnd() * 0.45;
    const y = terrain.heightAt(x, z) - 0.1;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    // (a slight tint from plant to plant, yellower or greener, lighter or darker: the skin's colour is in its texture)
    sags[k].add(x, y, z, q, sc, sc, sc, new THREE.Color().setHSL(0.16 + rnd() * 0.12, 0.1 + rnd() * 0.14, 0.78 + rnd() * 0.2).getHex());
    colliders.add({ x, z, r: sagGeos[k].radius * sc + 0.1, top: y + sagGeos[k].height * sc });
    casters.push({ x, z, h: sagGeos[k].height * sc, w: 0.36 * sc, pole: true });
    placed++;
  }
  sags.forEach((s) => s.build());

  // ---- scrub: billboards cut from an atlas of scanned desert shrubs
  const scrubMat = lambert(useAtlas(new THREE.MeshLambertMaterial({ map: props.tex.scrub, alphaTest: 0.36, side: THREE.DoubleSide })), { upNormal: true });
  const scrubDepth = useAtlas(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: props.tex.scrub, alphaTest: 0.36, side: THREE.DoubleSide }));
  const scrub = new TiledInstances(group, crossQuads(2, 1, 1), scrubMat, { attr: 'aAtlas', depthMaterial: scrubDepth, far: 800 });
  const kinds = {};
  for (const sc of props.scrubs) (kinds[sc.kind] ||= []).push(sc);
  // share of each kind among ordinary bushes; the biggest ones are always the spreading "bush" kind
  const mix = [['tuft', 0.44], ['twig', 0.2], ['bush', 0.12], ['tall', 0.1], ['weed', 0.14]];
  placed = 0;
  for (let i = 0; i < 90000 * AREA && placed < 7500 * AREA; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 2.2) continue;
    terrain.surfaceAt(x, z, surf);
    if (bare(surf, x, z)) continue;
    if (surf.playa > 0.35 && (rnd() > 0.04 || freeRoam)) continue;       // free-drive lake beds stay clear
    const n = terrain.normalAt(x, z, nrm);
    if (1 - n.y > 0.22) continue;
    const like = 0.25 + 0.75 * smoothstep(0.3, 0.75, dens.fbm(x / 90 - 11, z / 90 + 2, 3) * 0.5 + 0.5);
    if (rnd() > like) continue;
    const sc = 0.7 + rnd() * rnd() * 2.0;
    q.setFromAxisAngle(upAxis, rnd() * Math.PI * 2);
    const l = 0.95 + rnd() * 0.35;
    let pick = rnd(), kind = 'bush';
    if (sc < 1.5) for (const [k, share] of mix) { if (pick < share) { kind = k; pick /= share; break; } pick -= share; }
    const list = kinds[kind], v = list[Math.min(list.length - 1, (pick * list.length) | 0)];
    const f = Math.min(1.45, 0.78 + (sc - 0.7) * 0.32) * (0.9 + rnd() * 0.25), fy = 0.9 + rnd() * 0.25;
    const w = v.width * f, h = v.height * f * fy;
    scrub.add(x, terrain.heightAt(x, z) - 0.03 * h, z, q, w, h, w, new THREE.Color(l, l, l * 0.95), v.atlas);
    if (h > 0.9) casters.push({ x, z, h: h * 0.8, w: w * 0.36, pole: false });
    placed++;
  }
  scrub.build();

  // ---- dry tufts and weeds close to the course: the smaller plants from the same atlas, straw-coloured
  const grass = new TiledInstances(group, crossQuads(2, 1, 1), scrubMat, { attr: 'aAtlas', castShadow: false, far: 300 });
  const small = [...kinds.tuft, ...kinds.tuft, ...kinds.weed];
  placed = 0;
  // (these only grow beside the course, so on a larger map their number follows its length)
  const TUFTS = AREA === 1 ? 16000 : Math.round((16000 * track.length) / 3400);
  for (let i = 0; i < 160000 * AREA && placed < TUFTS; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 0.6 || td > 115) continue;      // only where the player can see them up close
    terrain.surfaceAt(x, z, surf);
    if (bare(surf, x, z)) continue;
    if (surf.playa > 0.3) continue;
    const n = terrain.normalAt(x, z, nrm);
    if (1 - n.y > 0.25) continue;
    if (rnd() > 0.3 + 0.7 * smoothstep(0.35, 0.7, dens.fbm(x / 40 + 3, z / 40 + 9, 2) * 0.5 + 0.5)) continue;
    const sc = 0.34 + rnd() * 0.3;
    q.setFromAxisAngle(upAxis, rnd() * Math.PI * 2);
    const l = 1.7 + rnd() * 0.8;
    const v = small[(rnd() * small.length) | 0];
    const w = v.width * sc, h = v.height * sc * (v.kind === 'weed' ? 1.5 : 1);
    grass.add(x, terrain.heightAt(x, z) - 0.03 * h, z, q, w, h, w, new THREE.Color(l * 1.12, l, l * 0.7), v.atlas);
    placed++;
  }
  grass.build();

  // ---- quiver trees and dead trunks: sparse landmarks on the flatter ground between the washes.
  // (Own random sequence, so adding them leaves everything above where it was.)
  {
    const rt = mulberry32(9191);
    const trees = [
      { parts: [['quiver_a_trunk', 'quiver_a_trunk'], ['quiver_a_leaf', 'quiver_a_leaf']], m: props.models.quiver_a_trunk, scale: [1.5, 2.1], share: 0.4 },
      { parts: [['quiver_b', 'quiver_b']], m: props.models.quiver_b, scale: [1.7, 2.5], share: 0.35 },
      { parts: [['trunk', 'trunk']], m: props.models.trunk, scale: [1.1, 1.7], share: 0.25 },
    ];
    for (const t of trees) t.sets = t.parts.map(([g, tx]) => new TiledInstances(group, props.geo[g], scan(tx, { side: THREE.DoubleSide }), { far: 1300 }));
    placed = 0;
    for (let i = 0; i < 6000 * AREA && placed < 46 * AREA; i++) {
      const x = (rt() * 2 - 1) * (HALF - 30), z = (rt() * 2 - 1) * (HALF - 30);
      const td = terrain.trackDistance(x, z);
      if (td < edge + 7 || td > 170) continue;
      terrain.surfaceAt(x, z, surf);
    if (bare(surf, x, z)) continue;
      if (surf.playa > 0.05) continue;
      const n = terrain.normalAt(x, z, nrm);
      if (1 - n.y > 0.07) continue;
      if (rt() > smoothstep(0.42, 0.7, dens.fbm(x / 200 - 31, z / 200 + 17, 3) * 0.5 + 0.5) + 0.05) continue;
      let pick = rt(), t = trees[trees.length - 1];
      for (const c of trees) { if (pick < c.share) { t = c; break; } pick -= c.share; }
      const sc = t.scale[0] + rt() * (t.scale[1] - t.scale[0]);
      const y = terrain.heightAt(x, z) - 0.06 * sc;
      q.setFromAxisAngle(upAxis, rt() * Math.PI * 2);
      const l = 0.85 + rt() * 0.2;
      for (const set of t.sets) set.add(x, y, z, q, sc, sc, sc, new THREE.Color(l, l, l));
      const hgt = t.m.height * sc;
      colliders.add({ x, z, r: 0.2 * sc, top: y + hgt });
      casters.push({ x, z, h: hgt, w: 0.2 * sc, pole: true });
      landmarks.push({ x, z, kind: t.parts[0][0] });
      placed++;
    }
    for (const t of trees) t.sets.forEach((set) => set.build());
  }

  // -------------------------------------------------------------------------------------
  // course furniture
  // -------------------------------------------------------------------------------------
  const up = new THREE.Vector3(0, 1, 0);
  // the wind (x, z): one direction everywhere, as the dust drifts and the dunes lie; and its clock
  const WIND = new THREE.Vector2(0.5, 0.2).normalize(), windTime = { value: 0 };
  // how windy the day is (1 ordinary; a dust storm blows harder and never quite lets up). A
  // stronger wind lifts every gust; the shaders get the line only when it is needed.
  const WIND_K = (sky && sky.preset.wind) || 1;
  const stormGust = (v) => (WIND_K > 1 ? `${v} = min(1.15, ${v} * ${WIND_K.toFixed(3)} + ${((WIND_K - 1) * 0.25).toFixed(3)});` : '');
  const smp = {};
  const sidePoint = (s, lateral, out) => {
    track.sample(s, smp);
    out.set(smp.x + smp.tz * lateral, 0, smp.z - smp.tx * lateral);
    out.y = terrain.heightAt(out.x, out.z);
    return out;
  };
  const headingQuat = (out) => out.setFromAxisAngle(up, Math.atan2(smp.tx, smp.tz));

  // reflectors that glint in the headlights at night (see buildGlints)
  const glints = night ? [] : null;
  const TAPE_GLINT = [[1.0, 0.42, 0.12], [0.3, 0.52, 1.0]], BOARD_GLINT = [0.9, 0.36, 0.08];

  // stakes along both edges
  const stakeGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.03, 0.035, 1.25, 6).translate(0, 0.62, 0),
  ]);
  // white reflector posts: they glow only a little of their own, and light up in the headlights
  const stakeMat = lambert({ color: 0xffffff, ...lit(0.08) }, { retro: RETRO_TAPE });
  const stakes = new TiledInstances(group, stakeGeo, stakeMat, { castShadow: true, far: 500 });
  const ribbonGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.22, 6).translate(0, 1.1, 0);
  // the coloured band on each stake is reflective tape: a line of reflectors in the headlights
  const ribbons = new TiledInstances(group, ribbonGeo, lambert({ color: 0xffffff }, { retro: RETRO_TAPE }), { castShadow: false, far: 400 });
  const P = new THREE.Vector3();
  for (let s = 12; s < track.length - 6; s += 24) {
    for (const side of [1, -1]) {
      sidePoint(s, side * (edge + 1.3), P);
      q.setFromEuler(e.set((rnd() - 0.5) * 0.12, rnd() * 6, (rnd() - 0.5) * 0.12));
      stakes.add(P.x, P.y - 0.1, P.z, q, 1, 1, 1);
      ribbons.add(P.x, P.y - 0.1, P.z, q, 1, 1, 1, side > 0 ? 0xff5a14 : 0x1d6fe0);
      if (glints) glints.push({ x: P.x, y: P.y + 1.0, z: P.z, nx: 0, ny: 0, nz: 0, color: TAPE_GLINT[side > 0 ? 0 : 1], w: 0.7, h: 0.7 });
    }
  }
  stakes.build(); ribbons.build();
  // chevron boards on the outside of tight corners
  const chevTex = chevronTexture();
  const boardGeoL = new THREE.PlaneGeometry(2.2, 0.55).translate(0, 1.25, 0);
  const boardGeoR = boardGeoL.clone();
  { const uv = boardGeoR.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
  // (reflective sheeting: the orange shines back in the headlights, the black arrows do not)
  const boardMat = lambert({ map: chevTex, side: THREE.DoubleSide, ...lit(0.1, chevTex) }, { retro: RETRO_SIGN });
  const boardsL = new TiledInstances(group, boardGeoL, boardMat), boardsR = new TiledInstances(group, boardGeoR, boardMat);
  const postGeo = mergeGeometries([new THREE.BoxGeometry(0.06, 1.5, 0.06).translate(-0.9, 0.75, -0.04), new THREE.BoxGeometry(0.06, 1.5, 0.06).translate(0.9, 0.75, -0.04)]);
  const posts = new TiledInstances(group, postGeo, lambert({ color: 0x6b5a45 }));
  let lastBoard = -100;
  for (let s = 0; s < track.length; s += 4) {
    track.sample(s, smp);
    if (Math.abs(smp.curv) < 1 / 85 || s - lastBoard < 17) continue;
    lastBoard = s;
    const left = smp.curv > 0;                 // turning left -> boards on the right (outside)
    const side = left ? -1 : 1;
    sidePoint(s + 6, side * (edge + 3.4), P);
    // face the oncoming driver, angled towards the track
    const yaw = Math.atan2(smp.tx, smp.tz) + Math.PI + side * 0.5;
    q.setFromAxisAngle(up, yaw);
    // seen from the driver, a board whose local +x points to the driver's left needs flipped art for a left turn
    (left ? boardsR : boardsL).add(P.x, P.y - 0.05, P.z, q, 1, 1, 1);
    posts.add(P.x, P.y - 0.05, P.z, q, 1, 1, 1);
    if (glints) glints.push({ x: P.x, y: P.y + 1.2, z: P.z, nx: Math.sin(yaw), ny: 0, nz: Math.cos(yaw), color: BOARD_GLINT, w: 3.4, h: 1.4 });
    colliders.add({ x: P.x, z: P.z, r: 0.5, top: P.y + 1.5 });
  }
  // ---- the old highway (a course with tarmac): its paint, its signs, a guard rail on its
  // tightest bends, barricades where it ends, a line of telegraph poles along the first stretch
  // (which runs on west where the road once did) and a billboard. Own random sequence.
  if (track.paved) {
    group.add(buildRoadMarkings(terrain, track));
    const rh = mulberry32(6606), runs = track.def.paved, stand = new THREE.Object3D(), SHOULDER = PAVED_HALF_WIDTH;
    const steel = lambert({ color: 0x9a9ea4 }), wood = lambert({ color: 0x5c4a38 });
    const merged = (list, mat, shadow = true) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = shadow; m.receiveShadow = true; group.add(m); };
    // `stand` at lap distance s, `lateral` metres left of the centreline, facing oncoming drivers (turned by `yaw`)
    const standAt = (s, lateral, yaw = 0, sink = 0) => {
      sidePoint(s, lateral, P); headingQuat(q);
      stand.position.set(P.x, P.y - sink, P.z); stand.quaternion.copy(q); stand.rotateY(Math.PI + yaw);
      return stand;
    };
    const placed = (geo) => { stand.updateMatrix(); return geo.applyMatrix4(stand.matrix); };

    // signs on the driver's right: [cell of the atlas, lap distance]
    const signTex = roadSignTexture(), faces = [], signPosts = [];
    const signMat = lambert({ map: signTex, alphaTest: 0.5, ...lit(0.1, signTex) }, { retro: RETRO_SIGN });
    const sign = (cell, s) => {
      standAt(s, -(SHOULDER + 1.9), -0.12 + (rh() - 0.5) * 0.2);
      stand.rotateZ((rh() - 0.5) * 0.14); stand.rotateX((rh() - 0.5) * 0.1);
      for (const back of [0, 1]) {
        const g = new THREE.PlaneGeometry(1.05, 1.05), uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (cell + (back ? 1 - uv.getX(i) : uv.getX(i))) / SIGNS, (uv.getY(i) + 1 - back) / 2);
        if (back) g.rotateY(Math.PI);
        faces.push(placed(g.translate(0, 2.3, back ? -0.02 : 0.02)));
      }
      signPosts.push(placed(new THREE.BoxGeometry(0.07, 2.9, 0.035).translate(0, 1.45, 0)));
      colliders.add({ x: P.x, z: P.z, r: 0.12, top: P.y + 2.9 });
      const n = ax.set(0, 0, 1).applyQuaternion(stand.quaternion);
      if (glints) glints.push({ x: P.x, y: P.y + 2.3, z: P.z, nx: n.x, ny: 0, nz: n.z, color: cell > 3 ? [1.0, 0.42, 0.08] : cell % 2 ? [0.75, 0.75, 0.72] : [0.9, 0.62, 0.08], w: 1.7, h: 1.7 });
    };
    // (a stretch that ends at a spur does not end: the road is closed there, and the signs say so)
    const spurAt = (b) => track.spurs.find((sp) => Math.abs(sp.s - b) < 30);
    runs.forEach(([a, b], i) => {
      sign(3, a + 45); sign(i ? 2 : 1, a + 150); if (i) sign(1, a + 620);
      if (spurAt(b)) { sign(4, b - 210); sign(5, b - 90); } else { sign(0, b - 150); sign(0, b - 45); }
    });
    merged(faces, signMat); merged(signPosts, steel);

    // amber lamps that flash, in three groups out of step (update() blinks them): a lens and a glow
    const glowTex = lampGlowTexture(), lenses = [];
    const flashMats = [0, 0.37, 0.71].map((phase) => {
      const m = new THREE.SpriteMaterial({ map: glowTex, color: 0xff8a14, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
      flashers.push({ m, phase });
      return m;
    });
    const flasher = (x, y, z) => {
      lenses.push(new THREE.BoxGeometry(0.16, 0.2, 0.12).translate(x, y, z));
      const sp = new THREE.Sprite(flashMats[lenses.length % 3]);
      sp.position.set(x, y, z); sp.scale.setScalar(night ? 3.6 : 1.5);
      group.add(sp);
    };
    // a barricade where `stand` is (and P): three striped boards on two legs
    const stripes = barricadeTexture(), boards = [], legs = [];
    const barricade = (lamps) => {
      for (const y of [0.55, 0.95, 1.35]) boards.push(placed(new THREE.BoxGeometry(2.4, 0.22, 0.03).translate(0, y, 0)));
      for (const x of [-0.9, 0.9]) legs.push(placed(new THREE.BoxGeometry(0.06, 1.6, 0.06).translate(x, 0.8, -0.05)));
      ax.set(1, 0, 0).applyQuaternion(stand.quaternion);
      for (const d of [-0.7, 0.7]) colliders.add({ x: P.x + ax.x * d, z: P.z + ax.z * d, r: 0.5, top: P.y + 1.5 });
      if (lamps) for (const d of [-0.95, 0.95]) flasher(stand.position.x + ax.x * d, stand.position.y + 1.68, stand.position.z + ax.z * d);
      const n = nv.set(0, 0, 1).applyQuaternion(stand.quaternion);
      if (glints) glints.push({ x: P.x, y: P.y + 0.95, z: P.z, nx: n.x, ny: 0, nz: n.z, color: BOARD_GLINT, w: 3.2, h: 1.8 });
    };
    // where a stretch just ends (washed out), a barricade on each shoulder
    runs.forEach(([, b]) => {
      if (spurAt(b)) return;
      for (const side of [1, -1]) {
        standAt(b + 16 + rh() * 6, side * (SHOULDER + 1.5), side * 0.3 + (rh() - 0.5) * 0.3, 0.1 + rh() * 0.15);
        stand.rotateZ((rh() - 0.5) * 0.16);
        barricade(false);
      }
    });

    // A closed road: where a stretch carries on as a spur, the course turns off it and the road is
    // shut. Drums down the right-hand edge and then across the lanes steer the traffic off to
    // the left; behind them barricades with ROAD CLOSED, arrow boards and a wall of concrete
    // blocks from shoulder to shoulder; lamps flash on all of it. Past the wall the tarmac goes
    // on to where the works stopped: a few more blocks, heaps of gravel, then graded dirt.
    for (const sp of track.spurs) {
      const yaw = Math.atan2(sp.tx, sp.tz);
      // a point of the spur: u metres along it, v metres left of its middle
      const at = (u, v) => { P.set(sp.x + sp.tx * u + sp.tz * v, 0, sp.z + sp.tz * u - sp.tx * v); P.y = terrain.heightAt(P.x, P.z); return P; };
      const standOn = (u, v, turn) => { at(u, v); stand.position.copy(P); stand.rotation.set(0, yaw + turn, 0); return stand; };
      // the wall stands where the course has left the road with room to spare
      let U = 24;
      while (U < sp.paved - 30 && terrain.trackDistance(at(U, SHOULDER + 2.4).x, P.z) < edge + 1.6) U++;
      const blocks = new TiledInstances(group, props.geo.barrier, scan('barrier')), BL = props.models.barrier.half[0] * 2 * 1.15;
      const block = (u, v, turn) => {
        at(u, v);
        q.setFromAxisAngle(up, yaw + turn); q.premultiply(groundQuat(P.x, P.z, 1, qn));
        const l = 0.85 + rh() * 0.2;
        blocks.add(P.x, P.y - 0.03, P.z, q, 1.15, 1.15, 1.15, new THREE.Color(l, l, l));
        ax.set(1, 0, 0).applyQuaternion(q);
        for (const d of [-0.45, 0.45]) colliders.add({ x: P.x + ax.x * BL * d * 0.5, z: P.z + ax.z * BL * d * 0.5, r: 0.6, top: P.y + 0.95 });
      };
      const nb = Math.ceil((2 * (SHOULDER + 2.4)) / (BL + 0.06));
      for (let i = 0; i < nb; i++) {
        const v = (i - (nb - 1) / 2) * (BL + 0.06);
        block(U + (rh() - 0.5) * 0.25, v, (rh() - 0.5) * 0.07);
        if (i % 2 === 0) flasher(P.x, P.y + 1.12, P.z);
      }
      for (const [du, v, turn] of [[7, -3.2, 0.5], [9.5, 2.6, -0.35], [17, 0.4, 1.2], [26, -2.2, 1.5]]) block(U + du, v, turn);
      blocks.build();
      // barricades in front of the wall, the middle one with the plate; arrow boards between them
      for (const v of [-3.3, 0, 3.3]) { standOn(U - 3.4 - Math.abs(v) * 0.12, v, Math.PI + (rh() - 0.5) * 0.12); barricade(true); }
      const plate = roadClosedTexture();
      standOn(U - 3.5, 0, Math.PI);
      merged([placed(new THREE.PlaneGeometry(2.3, 0.58).translate(0, 1.86, 0.03))], lambert({ map: plate, ...lit(0.12, plate) }, { retro: RETRO_SIGN }));
      for (const [u, v] of [[U - 1.5, -5.2], [U - 1.5, -1.7], [U - 1.5, 1.7], [U - 1.5, 5.2], [U - 14, -4.2], [U - 26, -4.8]]) {
        at(u, v);
        q.setFromAxisAngle(up, yaw + Math.PI + 0.12);
        boardsR.add(P.x, P.y - 0.05, P.z, q, 1, 1, 1); posts.add(P.x, P.y - 0.05, P.z, q, 1, 1, 1);
        if (glints) glints.push({ x: P.x, y: P.y + 1.2, z: P.z, nx: -sp.tx, ny: 0, nz: -sp.tz, color: BOARD_GLINT, w: 3.4, h: 1.4 });
        colliders.add({ x: P.x, z: P.z, r: 0.5, top: P.y + 1.5 });
      }
      // behind the wall, an arrow panel on two posts: its lamps flash an arrow to the left
      {
        standOn(U + 1.5, 1.6, Math.PI + 0.06);
        merged([new THREE.BoxGeometry(2.9, 1.5, 0.1).translate(0, 3.05, 0), ...[-1.1, 1.1].map((x) => new THREE.BoxGeometry(0.09, 2.4, 0.09).translate(x, 1.2, 0))].map(placed), lambert({ color: 0x141414 }));
        const m = new THREE.MeshBasicMaterial({ map: arrowLampTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, toneMapped: false });
        flashers.push({ m, phase: 0.5, on: 0.55 });
        const lamps = new THREE.Mesh(placed(new THREE.PlaneGeometry(2.7, 1.35).translate(0, 3.05, 0.06)), m);
        lamps.renderOrder = 9;
        group.add(lamps);
        for (const x of [-1.1, 1.1]) { ax.set(x, 0, 0).applyQuaternion(stand.quaternion); colliders.add({ x: P.x + ax.x, z: P.z + ax.z, r: 0.2, top: P.y + 3.8 }); }
      }
      // drums: along the right of the course from before the turn-off, as far as they stand on the road
      const drumTex = drumTexture();
      const drums = new TiledInstances(group, mergeGeometries([new THREE.CylinderGeometry(0.22, 0.28, 0.98, 12).translate(0, 0.53, 0), new THREE.CylinderGeometry(0.37, 0.39, 0.09, 12).translate(0, 0.045, 0)]),
        lambert({ map: drumTex, ...lit(0.08, drumTex) }, { retro: 5 }));
      for (let s0 = sp.s - 48, k = 0; s0 < sp.s + 70; s0 += 6, k++) {
        sidePoint(s0, -(SHOULDER + 0.5), P);
        const dx = P.x - sp.x, dz = P.z - sp.z, u = dx * sp.tx + dz * sp.tz, v = dx * sp.tz - dz * sp.tx;
        if (u > U - 5 || Math.abs(v) > SHOULDER + 1) continue;
        q.setFromEuler(e.set((rh() - 0.5) * 0.06, rh() * 6.3, (rh() - 0.5) * 0.06));
        drums.add(P.x, P.y - 0.02, P.z, q, 1, 1, 1);
        colliders.add({ x: P.x, z: P.z, r: 0.32, top: P.y + 0.9 });
        if (k % 3 === 1) flasher(P.x, P.y + 1.14, P.z);
      }
      drums.build();
      // where the works stopped: heaps of gravel on the end of the tarmac and on the roadbed beyond
      const heaps = [];
      for (const [u, v, r, h] of [[sp.paved - 10, 2.6, 2.4, 1.5], [sp.paved + 9, -2.4, 3.2, 2.0], [sp.paved + 15, 2.2, 2.2, 1.3], [sp.len - 18, -0.8, 3.6, 2.2]]) {
        at(u, v);
        const g = new THREE.LatheGeometry([[1, 0], [0.8, 0.3], [0.52, 0.68], [0.24, 0.93], [0, 1]].map(([a, b]) => new THREE.Vector2(a * r, b * h)), 14), pos = g.attributes.position;
        // (lumpy: every ring pushed in or out a little, the same at the seam)
        for (let i = 0; i < pos.count; i++) { const k = 1 + 0.12 * Math.sin(i * 12.9898 + u) * Math.cos((i % 15) * 4.1 + v); pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k); }
        g.computeVertexNormals();
        heaps.push(g.rotateY(rh() * 6.3).translate(P.x, P.y - 0.12, P.z));
        colliders.add({ x: P.x, z: P.z, r: r * 0.7, top: P.y + h * 0.7 });
        casters.push({ x: P.x, z: P.z, h: h * 0.9, w: r * 0.8, pole: false, contact: r * 1.25 });
      }
      merged(heaps, lambert({ color: 0x86705a }, { detail: true }));
    }
    merged(boards, lambert({ map: stripes, ...lit(0.1, stripes) }, { retro: RETRO_SIGN })); merged(legs, steel);
    merged(lenses, lambert({ color: 0xff8f1f, ...(night ? { emissive: new THREE.Color(0.22, 0.08, 0.01) } : {}) }), false);

    // a guard rail round the outside of the tightest paved bends
    const rail = [], railPosts = [];
    for (let s0 = 0; s0 < track.length; s0 += 2) {
      if (track.pavedAt(s0) < 0.5) continue;
      let tight = 0;
      for (let d = -14; d <= 14; d += 2) { const c = track.sample(s0 + d, smp).curv; if (Math.abs(c) > Math.abs(tight) && track.pavedAt(s0 + d) > 0.5) tight = c; }
      if (Math.abs(tight) < 1 / 42) continue;
      const lateral = -Math.sign(tight) * (SHOULDER + 1.3), A = sidePoint(s0, lateral, new THREE.Vector3()), B = sidePoint(s0 + 2, lateral, new THREE.Vector3());
      const len = A.distanceTo(B);
      stand.position.copy(A).lerp(B, 0.5); stand.lookAt(B); stand.updateMatrix();
      rail.push(new THREE.BoxGeometry(0.05, 0.3, len + 0.02).translate(0, 0.62, 0).applyMatrix4(stand.matrix));
      railPosts.push(new THREE.BoxGeometry(0.1, 0.85, 0.12).translate(Math.sign(lateral) * 0.08, 0.38, 0).applyMatrix4(stand.matrix));
      for (const f of [0.25, 0.75]) colliders.add({ x: lerp(A.x, B.x, f), z: lerp(A.z, B.z, f), r: 0.42, top: lerp(A.y, B.y, f) + 0.95 });
    }
    merged(rail, lambert({ color: 0xb4b8bd, side: THREE.DoubleSide })); merged(railPosts, wood);

    // telegraph poles along the right of the first stretch, every 50 m: on to the west in a
    // straight line where the road used to run, for as long as the ground stays flat (not up
    // a mesa), and on along the spur if the stretch ends at one; three wires sag from pole to pole
    {
      const [a, b] = runs[0], LAT = -13.2, poleGeo = mergeGeometries([
        new THREE.CylinderGeometry(0.1, 0.15, 8.6, 7).translate(0, 4.1, 0),
        new THREE.BoxGeometry(2.3, 0.11, 0.1).translate(0, 7.7, 0.12),
        ...[-1, 0, 1].map((k) => new THREE.CylinderGeometry(0.035, 0.045, 0.16, 6).translate(k, 7.84, 0.12)),
      ]);
      const poles = new TiledInstances(group, poleGeo, wood), tops = [], wire = [];
      const pole = (x, z, yaw) => {
        const y = terrain.heightAt(x, z) - 0.4;
        stand.position.set(x, y, z); stand.rotation.set((rh() - 0.5) * 0.07, yaw, (rh() - 0.5) * 0.09); stand.updateMatrix();
        poles.add(x, y, z, stand.quaternion, 1, 1, 1);
        tops.push([-1, 0, 1].map((k) => new THREE.Vector3(k, 7.92, 0.12).applyMatrix4(stand.matrix)));
        colliders.add({ x, z, r: 0.2, top: y + 8 });
        casters.push({ x, z, h: 8, w: 0.14, pole: true });
      };
      const first = a + 55, t0 = track.sample(first, {});
      // (the western ones first, farthest first, so the wires run through in order)
      const west = [], y0 = terrain.heightAt(t0.x + t0.tz * LAT, t0.z - t0.tx * LAT);
      const flat = (x, z) => terrain.inBounds(x, z, 60) && terrain.normalAt(x, z, nrm).y > 0.985 && Math.abs(terrain.heightAt(x, z) - y0) < 3;
      for (let k = 1; k <= 5; k++) {
        const x = t0.x + t0.tz * LAT - t0.tx * 50 * k, z = t0.z - t0.tx * LAT - t0.tz * 50 * k;
        if (!flat(x, z) || !flat(x + t0.tx * 25, z + t0.tz * 25)) break;
        west.push([x, z]);
      }
      for (const [x, z] of west.reverse()) pole(x, z, Math.atan2(t0.tx, t0.tz));
      let s0 = first;
      for (; s0 < b - 30; s0 += 50) { sidePoint(s0, LAT, P); pole(P.x, P.z, Math.atan2(smp.tx, smp.tz)); }
      const sp = spurAt(b);
      if (sp) for (let u = s0 - sp.s; u < sp.paved; u += 50) pole(sp.x + sp.tx * u + sp.tz * LAT, sp.z + sp.tz * u - sp.tx * LAT, Math.atan2(sp.tx, sp.tz));
      poles.build();
      for (let i = 0; i + 1 < tops.length; i++) for (let k = 0; k < 3; k++) {
        const A = tops[i][k], B = tops[i + 1][k], N = 8;
        for (let j = 0; j < N; j++) for (const f of [j / N, (j + 1) / N]) wire.push(lerp(A.x, B.x, f), lerp(A.y, B.y, f) - 2.6 * f * (1 - f), lerp(A.z, B.z, f));
      }
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
      // A line is drawn one pixel wide however far away it is, and a wire is a centimetre thick:
      // from about 12 m on, the pixel is wider than the wire, so the wire is drawn fainter in
      // proportion, and not at all once it would be a ghost of itself.
      const wires = new THREE.LineSegments(wg, new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(night ? 0x050608 : 0x2b2622) } }]),
        vertexShader: /* glsl */`
          varying float vDist;
          #include <fog_pars_vertex>
          void main() {
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vDist = length(mvPosition.xyz);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */`
          uniform vec3 uColor; varying float vDist;
          #include <fog_pars_fragment>
          void main() {
            float a = min(0.6, 7.0 / vDist) * (1.0 - smoothstep(110.0, 190.0, vDist));
            if (a < 0.01) discard;
            gl_FragColor = vec4(uColor, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
        transparent: true, depthWrite: false, fog: true,
      }));
      wires.name = 'wires';
      group.add(wires);
    }

    // a billboard on the outside of the long bend, turned towards the cars coming round it
    {
      const tex = billboardTexture(), W = 9.5, H = 4.2, BASE = 2.7;
      standAt(runs[0][0] + 960, -31, -0.42);
      merged([placed(new THREE.PlaneGeometry(W, H).translate(0, BASE + H / 2, 0.08))], lambert({ map: tex, ...lit(0.06, tex) }));
      const frame = [new THREE.PlaneGeometry(W, H).rotateY(Math.PI).translate(0, BASE + H / 2, -0.08), new THREE.BoxGeometry(W + 0.2, 0.14, 0.2).translate(0, BASE - 0.05, 0), new THREE.BoxGeometry(W + 0.2, 0.14, 0.2).translate(0, BASE + H + 0.05, 0)];
      for (const x of [-3.6, 0, 3.6]) {
        frame.push(new THREE.BoxGeometry(0.22, BASE + H + 1, 0.22).translate(x, (BASE + H) / 2 - 0.5, -0.2), new THREE.BoxGeometry(0.14, 5.2, 0.14).rotateX(0.5).translate(x, 2.1, -1.5));
        const c = ax.set(x, 0, -0.2).applyQuaternion(stand.quaternion);
        colliders.add({ x: P.x + c.x, z: P.z + c.z, r: 0.3, top: P.y + BASE + H });
      }
      merged(frame.map(placed), wood);
      casters.push({ x: P.x, z: P.z, h: BASE + H, w: W * 0.4, pole: false });
    }
  }

  boardsL.build(); boardsR.build(); posts.build();

  // checkpoint flags: feather banners that live in the wind. In their vertex shaders the fabric
  // ripples from the pole to the free edge, faster and deeper in gusts; in a gust the banner
  // swings round its pole towards downwind (and back to face the track as it eases) and the pole
  // bends a little. Gusts run downwind across the course, so the flags take them one after another.
  // The banner is lit as if facing the sky, so its folds are shaded by hand (vFold). The shadow
  // casters move the same way.
  const flagWind = (mat, { banner = false, shade = false } = {}) => {
    const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
    mat.onBeforeCompile = (shader, renderer) => {
      if (prev) prev(shader, renderer);
      shader.uniforms.uWindTime = windTime; shader.uniforms.uWind = { value: WIND };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime; uniform vec2 uWind; varying float vFold;')
        .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
          {
            vec3 foot = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float tt = uWindTime - dot(foot.xz, uWind) * 0.08;               // gusts travel at 12 m/s
            float gust = 0.55 + 0.25 * sin(tt * 0.63 + 1.3) * sin(tt * 0.29) + 0.2 * sin(tt * 1.7 + 0.4);
            ${stormGust('gust')}
            ${banner ? `
            float u = clamp(position.x / 1.2, 0.0, 1.0);                     // 0 at the pole, 1 at the free edge
            // two ripples at fixed speeds, a lazy one and the quicker one of a gust, mixed by the gust.
            // (Not one ripple whose speed follows the gust: time times a changing speed is a phase
            // that runs faster the longer the game has run, and flags buzzed after a few minutes.)
            float k = 5.5 * u + position.y * 0.7, p1 = k - tt * 4.5, p2 = 1.3 * k - tt * 7.0, g2 = gust * gust;
            transformed.z += (0.07 + 0.15 * gust) * pow(u, 1.2) * mix(sin(p1), sin(p2), g2);
            vFold = mix(cos(p1), cos(p2), g2) * pow(u, 0.7) * (0.4 + 0.6 * gust);
            // round the pole towards downwind: by the sine of the angle between the banner and the
            // wind (so not at all when it already points downwind, or straight into the wind), and
            // not far, so that it still faces the drivers
            vec3 ax = normalize((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
            float a = 0.25 * gust * (ax.z * uWind.x - ax.x * uWind.y) + 0.05 * sin(tt * 2.3 + 1.7);
            float ca = cos(a), sa = sin(a);
            transformed.xz = vec2(transformed.x * ca + transformed.z * sa, transformed.z * ca - transformed.x * sa);` : ''}
            // the pole bends downwind, more towards its top (5.2 m)
            float hb = position.y / 5.2;
            transformed.xz += (vec4(uWind.x, 0.0, uWind.y, 0.0) * modelMatrix).xz * (0.14 * gust * hb * hb);
          }`);
      if (shade) {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vFold;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 + 0.45 * vFold;');
      }
    };
    mat.customProgramCacheKey = () => key + '|flagwind' + (banner ? 'B' : '') + (shade ? 'S' : '');
    return mat;
  };
  const flagPole = new THREE.CylinderGeometry(0.03, 0.04, 5.2, 6, 8).translate(0, 2.6, 0);
  // the banner: the feather shape (straight along the pole, a curved free edge) as a grid, so it can bend
  const flagGeo = (() => {
    const NU = 6, NV = 16, pos = [], idx = [];
    // free edge: a quadratic curve from the bottom corner (0.95, 0.3) through (1.15, 2.2) to the top (0.12, 3.9)
    const edgeAt = (t) => [(1 - t) * (1 - t) * 0.95 + 2 * t * (1 - t) * 1.15 + t * t * 0.12, (1 - t) * (1 - t) * 0.3 + 2 * t * (1 - t) * 2.2 + t * t * 3.9];
    for (let j = 0; j <= NV; j++) {
      const t = j / NV, [ex, ey] = edgeAt(t), py = 3.9 * t;
      for (let i = 0; i <= NU; i++) { const u = i / NU; pos.push(0.03 + ex * u, 1.2 + py + (ey - py) * u, 0); }
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const k = j * (NU + 1) + i; idx.push(k, k + 1, k + NU + 2, k, k + NU + 2, k + NU + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })();
  const flagMat = flagWind(lambert({ color: 0xff6a12, side: THREE.DoubleSide, ...(night ? { emissive: new THREE.Color(0.3, 0.1, 0.02) } : {}) }, { upNormal: true }), { banner: true, shade: true });
  const poleMat = flagWind(lambert({ color: 0xdedede }));
  const depth = (banner) => flagWind(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), { banner });
  const flagDepth = depth(true), poleDepth = depth(false);
  for (const cp of checkpoints) {
    if (cp === 0) continue;
    for (const side of [1, -1]) {
      sidePoint(cp, side * (edge + 2.2), P);
      headingQuat(q);
      const pole = new THREE.Mesh(flagPole, poleMat), flag = new THREE.Mesh(flagGeo, flagMat);
      pole.customDepthMaterial = poleDepth; flag.customDepthMaterial = flagDepth;
      for (const m of [pole, flag]) { m.position.copy(P); m.quaternion.copy(q); m.castShadow = true; group.add(m); }
      // the banner hangs from the pole towards the track, facing oncoming traffic
      flag.rotateY(side > 0 ? Math.PI - 0.25 : 0.25);
      colliders.add({ x: P.x, z: P.z, r: 0.12, top: P.y + 5 });
    }
  }

  // proving ground: a name board at the entry of each obstacle (lanes run towards +x; a banked
  // turn's stands inside the road, square to it)
  const stamps = (track.def.terrain.stamps || []).filter((st) => st.label);
  if (stamps.length) {
    const ROW = 96, W = 512;
    const c = document.createElement('canvas');
    c.width = W; c.height = ROW * stamps.length;
    const ctx = c.getContext('2d');
    stamps.forEach((st, i) => {
      ctx.fillStyle = '#111214'; ctx.fillRect(0, i * ROW, W, ROW);
      ctx.fillStyle = '#ff7a1a'; ctx.fillRect(0, i * ROW, W, 8); ctx.fillRect(0, (i + 1) * ROW - 8, W, 8);
      ctx.fillStyle = '#f4f2ec'; ctx.font = 'italic 900 54px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(st.label, W / 2, i * ROW + ROW / 2 + 3, W - 36);
    });
    const tex2 = new THREE.CanvasTexture(c); tex2.colorSpace = THREE.SRGBColorSpace; tex2.anisotropy = 8;
    const signMat = lambert({ map: tex2, ...lit(0.12, tex2) }, { retro: RETRO_SIGN });
    const postMat = lambert({ color: 0x6b5a45 });
    const BW = 3.6, BH = BW * (ROW / W), postGeo2 = new THREE.BoxGeometry(0.07, 2.1, 0.07);
    stamps.forEach((st, i) => {
      let x, z, fx = 1, fz = 0;                  // where it stands, and the way the lane runs
      if (st.s0 !== undefined) { sidePoint(st.s0 + 5, edge + 4.5, P); x = P.x; z = P.z; fx = smp.tx; fz = smp.tz; }
      else {
        const b = stampBounds(st);
        x = st.sign ? st.sign[0] : st.type === 'ring' ? st.cx - st.r - 6 : b.x0 - 5;
        z = st.sign ? st.sign[1] : st.type === 'ring' ? st.cz : st.z - st.w / 2 - 4.5;
      }
      const y = terrain.heightAt(x, z);
      const geo = new THREE.PlaneGeometry(BW, BH);
      const uv = geo.attributes.uv, v0 = 1 - (i + 1) / stamps.length, v1 = 1 - i / stamps.length;
      for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) > 0.5 ? v1 : v0);
      const along = Math.atan2(fx, fz);
      for (const [ry, dx] of [[along + Math.PI, -0.04], [along, 0.04]]) {       // readable from both directions
        const m = new THREE.Mesh(geo, signMat);
        m.position.set(x + fx * dx, y + 1.75, z + fz * dx); m.rotation.y = ry; m.castShadow = true;
        group.add(m);
      }
      for (const dz of [-BW / 2 + 0.2, BW / 2 - 0.2]) {
        const p = new THREE.Mesh(postGeo2, postMat);
        p.position.set(x - fz * dz, y + 1.0, z + fx * dz); p.rotation.y = along; p.castShadow = true;
        group.add(p);
        colliders.add({ x: x - fz * dz, z: z + fx * dz, r: 0.16, top: y + 2.1 });
      }
    });
  }

  // windsock: a striped sleeve on a pole, streaming with the wind that also carries the dust
  // (WIND, the same direction as the drift in particles.js and as the dunes' wind). The sleeve is
  // animated in its vertex shader: it fills and sags with slow gusts and a wave runs down it.
  let sockParts = null;
  const windsock = (x, z) => {
    if (!sockParts) {
      const LEN = 2.3, c = document.createElement('canvas');
      c.width = 8; c.height = 160;
      const cx = c.getContext('2d');
      for (let i = 0; i < 5; i++) { cx.fillStyle = i % 2 ? '#f4f2ec' : '#ff5a14'; cx.fillRect(0, 160 - (i + 1) * 32, 8, 32); }     // orange at the mouth
      const stripes = new THREE.CanvasTexture(c); stripes.colorSpace = THREE.SRGBColorSpace;
      // sleeve along +x, mouth (wide end) at the origin
      const sleeve = new THREE.CylinderGeometry(0.13, 0.3, LEN, 14, 12, true).rotateZ(-Math.PI / 2).translate(LEN / 2, 0, 0);
      const base = new THREE.MeshLambertMaterial({ map: stripes, side: THREE.DoubleSide, ...lit(0.25, stripes) });
      base.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = windTime;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
          .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
            {
              float t = clamp(position.x / ${LEN.toFixed(1)}, 0.0, 1.0);
              float full = 0.78 + 0.22 * sin(uWindTime * 0.6) * sin(uWindTime * 0.23 + 1.0);     // gusts
              ${WIND_K > 1 ? `full = min(1.0, full * ${WIND_K.toFixed(3)});` : ''}
              transformed.y += -(1.0 - full) * 1.9 * t * t - 0.12 * t * t + sin(t * 7.0 - uWindTime * 8.0) * 0.07 * t;
              transformed.z += cos(t * 5.5 - uWindTime * 6.3) * 0.06 * t;
            }`);
      };
      base.customProgramCacheKey = () => 'windsock';
      sockParts = {
        sleeve, sleeveMat: addSkyAmbient(base, { upNormal: true }),
        pole: mergeGeometries([
          new THREE.CylinderGeometry(0.04, 0.06, 6.3, 8).translate(0, 3.15, 0),
          new THREE.TorusGeometry(0.3, 0.016, 6, 18).rotateY(Math.PI / 2).translate(0.06, 6.0, 0),      // hoop that holds the mouth open
        ]),
        poleMat: lambert({ color: 0xc9ccd0 }),
      };
    }
    const y = terrain.heightAt(x, z) - 0.1, yaw = Math.atan2(-WIND.y, WIND.x);
    const pole = new THREE.Mesh(sockParts.pole, sockParts.poleMat), sleeve = new THREE.Mesh(sockParts.sleeve, sockParts.sleeveMat);
    pole.position.set(x, y, z); pole.rotation.y = yaw; pole.castShadow = true;
    sleeve.position.set(x + WIND.x * 0.06, y + 6.0, z + WIND.y * 0.06); sleeve.rotation.y = yaw; sleeve.castShadow = true;
    group.add(pole, sleeve);
    colliders.add({ x, z, r: 0.14, top: y + 6.3 });
    casters.push({ x, z, h: 6.3, w: 0.12, pole: true });
  };

  // start / finish gantry (a stage has two: one over each line)
  const span = edge + 2.6, GANTRY_H = 6.6;
  const gantry = (s, text) => {
    const H = GANTRY_H;
    track.sample(s, smp);
    const yawQ = headingQuat(new THREE.Quaternion());
    const A = sidePoint(s, span, new THREE.Vector3()), B = sidePoint(s, -span, new THREE.Vector3());
    const baseY = Math.min(A.y, B.y), topY = Math.max(A.y, B.y) + H;
    const mid = A.clone().add(B).multiplyScalar(0.5);
    const g = new THREE.Group();
    g.position.set(mid.x, 0, mid.z); g.quaternion.copy(yawQ);
    const trussMat = lambert({ color: 0xb8bcc2 });
    const parts = [];
    const tower = (x, y0) => {
      const h = topY - y0 + 0.4, w = 0.5;
      for (const [dx, dz] of [[-w, -w], [w, -w], [-w, w], [w, w]]) parts.push(new THREE.CylinderGeometry(0.045, 0.045, h, 6).translate(x + dx * 0.5, y0 + h / 2 - 0.4, dz * 0.5));
      for (let y = y0; y < topY; y += 0.75) {
        parts.push(new THREE.BoxGeometry(w, 0.03, 0.03).translate(x, y, -w / 2), new THREE.BoxGeometry(w, 0.03, 0.03).translate(x, y, w / 2));
        parts.push(new THREE.BoxGeometry(0.03, 0.03, w).translate(x - w / 2, y, 0), new THREE.BoxGeometry(0.03, 0.03, w).translate(x + w / 2, y, 0));
        parts.push(new THREE.BoxGeometry(0.03, 0.03, Math.hypot(w, 0.75)).rotateX(Math.atan2(0.75, w)).translate(x - w / 2, y + 0.375, 0));
        parts.push(new THREE.BoxGeometry(0.03, 0.03, Math.hypot(w, 0.75)).rotateX(-Math.atan2(0.75, w)).translate(x + w / 2, y + 0.375, 0));
      }
    };
    tower(span, A.y); tower(-span, B.y);
    for (const [dy, dz] of [[0, -0.25], [0, 0.25], [-1.25, -0.25], [-1.25, 0.25]]) {
      parts.push(new THREE.CylinderGeometry(0.045, 0.045, span * 2 + 0.6, 6).rotateZ(Math.PI / 2).translate(0, topY + dy, dz));
    }
    for (let x = -span; x <= span; x += 1.0) {
      parts.push(new THREE.BoxGeometry(0.03, 1.25, 0.03).translate(x, topY - 0.625, -0.25), new THREE.BoxGeometry(0.03, 1.25, 0.03).translate(x, topY - 0.625, 0.25));
    }
    const truss = new THREE.Mesh(mergeGeometries(parts), trussMat);
    truss.castShadow = true;
    g.add(truss);
    const bannerTex = bannerTexture(text);
    const bannerMat = lambert({ map: bannerTex, ...lit(0.7, bannerTex) });
    for (const dz of [-0.29, 0.29]) {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(span * 2 - 0.4, 1.25), bannerMat);
      banner.position.set(0, topY - 0.625, dz);
      if (dz < 0) banner.rotation.y = Math.PI;       // readable when approaching the line
      banner.castShadow = true;
      g.add(banner);
    }
    void baseY;
    group.add(g);
    return { A, B, mid, topY };
  };
  {
    const S0 = track.startS, H = GANTRY_H;
    const { A, B, mid, topY } = gantry(S0, track.open ? 'BAJA DUST  ·  START' : 'BAJA DUST  ·  START / FINISH');

    if (night) {
      // one real light over the start line, plus glows where lamps would hang
      const fl = sky.preset.floodlight;
      const flood = new THREE.PointLight(new THREE.Color().fromArray(fl.color), fl.intensity, fl.distance, fl.decay);
      flood.position.set(mid.x, topY + 2.2, mid.z);
      group.add(flood);
      const glowTex = lampGlowTexture();
      const lamp = (x, y, z, size, color, opacity) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
        sp.position.set(x, y, z); sp.scale.setScalar(size);
        group.add(sp);
      };
      for (const c of [A, B]) lamp(c.x, topY + 0.5, c.z, 4.2, 0xfff0d0, 0.9);
      nightLamp = lamp;
    }
    colliders.add({ x: A.x, z: A.z, r: 0.5, top: A.y + H }); colliders.add({ x: B.x, z: B.z, r: 0.5, top: B.y + H });

    // tyre stacks around the gantry feet (the scanned tyre stands upright: lay it flat, 1.5x)
    const TS = 1.5, TH = props.models.tyre.half[1] * 2 * TS;
    const tyre = props.geo.tyre.clone().rotateX(Math.PI / 2).translate(0, 0, -props.models.tyre.height / 2).scale(TS, TS, TS).translate(0, TH / 2, 0);
    const stackGeo = mergeGeometries([0, 1, 2, 3, 4].map((i) => tyre.clone().rotateY(i * 2.1).translate((i % 2) * 0.03 - 0.015, i * TH * 0.97, 0)));
    const stacks = new TiledInstances(group, stackGeo, scan('tyre'));
    for (const side of [1, -1]) for (const ds of [-1.6, 1.6]) for (const dl of [0, 1.0]) {
      sidePoint(S0 + ds, side * (span + 0.3 + dl), P);
      q.setFromAxisAngle(up, rnd() * 6.3);
      // a few are painted white: the tint is a multiplier, so go well above 1 on black rubber
      stacks.add(P.x, P.y - 0.04, P.z, q, 1, 1, 1, rnd() < 0.3 ? new THREE.Color(7, 6.8, 6.2) : new THREE.Color(1.5, 1.45, 1.4));
      colliders.add({ x: P.x, z: P.z, r: 0.5, top: P.y + 1.3 });
    }
    stacks.build();

    // paddock clutter: concrete barriers funnelling into the gantry, fuel drums by the tents,
    // loose tyres and a couple of cars under covers
    const rc = mulberry32(7373);
    const barriers = new TiledInstances(group, props.geo.barrier, scan('barrier'));
    const BL = props.models.barrier.half[0] * 2 * 1.15;
    for (const side of [1, -1]) for (const [s0, s1] of [[-18.5, -3.6], [3.6, 18.5]]) {
      for (let sb = s0 + BL / 2; sb < s1; sb += BL + 0.06) {
        sidePoint(S0 + sb, side * (edge + 3.7), P);
        headingQuat(q); q.multiply(qn.setFromAxisAngle(up, Math.PI / 2 + (rc() - 0.5) * 0.05));
        q.premultiply(groundQuat(P.x, P.z, 1, qn));               // lying on the slope, not level across it
        const l = 0.85 + rc() * 0.2;
        barriers.add(P.x, P.y - 0.03, P.z, q, 1.15, 1.15, 1.15, new THREE.Color(l, l, l));
        colliders.add({ x: P.x, z: P.z, r: 0.92, top: P.y + 0.95 });
      }
    }
    barriers.build();
    const barrels = new TiledInstances(group, props.geo.barrel, scan('barrel'));
    const looseTyres = new TiledInstances(group, tyre, scan('tyre'));
    for (const [s0, lat] of [[-29.5, 14.3], [-19, 14.9], [-37.5, 19.6], [30.5, -14.4], [40, -20.2]]) {
      const nb = 2 + ((rc() * 2.4) | 0);
      for (let k = 0; k < nb; k++) {
        sidePoint(S0 + s0 + (k % 2) * 0.66 + (rc() - 0.5) * 0.1, lat + ((k / 2) | 0) * 0.68 * Math.sign(lat), P);
        q.setFromAxisAngle(up, rc() * 6.3);
        barrels.add(P.x, P.y - 0.02, P.z, q, 1, 1, 1);
        colliders.add({ x: P.x, z: P.z, r: 0.32, top: P.y + 0.9 });
      }
      sidePoint(S0 + s0 + 1.9 + rc(), lat + (rc() - 0.3) * 1.2 * Math.sign(lat), P);
      looseTyres.add(P.x, P.y - 0.02, P.z, groundQuat(P.x, P.z, 1, q), 1, 1, 1, new THREE.Color(1.5, 1.45, 1.4));
    }
    barrels.build(); looseTyres.build();
    const carMat = scan('car', { side: THREE.DoubleSide });
    for (const [s0, lat, yaw] of [[-47, 21.5, 0.5], [49, -21, -0.35]]) {
      const car = new THREE.Mesh(props.geo.car, carMat);
      sidePoint(S0 + s0, lat, P);
      car.position.copy(P);
      headingQuat(q); q.multiply(qn.setFromAxisAngle(up, yaw)); q.premultiply(groundQuat(P.x, P.z, 1, qn));
      car.quaternion.copy(q);
      car.castShadow = car.receiveShadow = true;
      group.add(car);
      ax.set(0, 0, 1).applyQuaternion(q);
      for (const d of [-1.1, 1.1]) colliders.add({ x: P.x + ax.x * d, z: P.z + ax.z * d, r: 1.05, top: P.y + 1.4 });
    }

    // sponsor boards along the start straight (and before and after a stage's finish). A run is
    // 22 m of four panels, one name each. Every panel stands on the ground where it is, turned
    // with the road and tilted with the slope, so a run follows a bend or a climb instead of
    // cutting through it as one long straight board would. All of a course's panels are merged
    // into two meshes: the faces seen from one side, which cast the shadows, and their backs.
    const sponsorTex = sponsorTexture();
    const sponsorMat = lambert({ map: sponsorTex, ...lit(0.12, sponsorTex) });
    const PANEL = 5.5, panelGeo = [0, 1, 2, 3].map((k) => {
      const g = new THREE.PlaneGeometry(PANEL, 1.1), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / 4);
      return g;
    });
    const boardFaces = [[], []], stand = new THREE.Object3D(), Pa = new THREE.Vector3(), Pb = new THREE.Vector3();
    const sponsorRun = (sc, side) => {
      // (the front's lettering runs against the direction of travel, the back's with it)
      for (const [face, flip, along] of [[0, 0, -1], [1, Math.PI, 1]]) for (let k = 0; k < 4; k++) {
        const s = sc + along * (k - 1.5) * PANEL, lat = side * (edge + 4.2);
        sidePoint(s - PANEL / 2, lat, Pa); sidePoint(s + PANEL / 2, lat, Pb);
        sidePoint(s, lat, P); headingQuat(q);                    // last, so that the heading is this panel's
        stand.position.set(P.x, (Pa.y + Pb.y) / 2 + 0.62, P.z);
        stand.quaternion.copy(q); stand.rotateY(Math.PI / 2 + flip); stand.rotateZ(along * Math.atan2(Pb.y - Pa.y, PANEL));
        stand.updateMatrix();
        boardFaces[face].push(panelGeo[k].clone().applyMatrix4(stand.matrix));
      }
    };
    for (const side of [1, -1]) for (const s0 of [-70, -42, 18, 46]) sponsorRun(S0 + s0 + 11, side);

    // a few service tents beside the start
    const tentGeo = mergeGeometries([
      new THREE.ConeGeometry(2.6, 1.1, 4, 1).rotateY(Math.PI / 4).translate(0, 3.0, 0).toNonIndexed(),
      ...[[-1.75, -1.75], [1.75, -1.75], [-1.75, 1.75], [1.75, 1.75]].map(([x, z]) => new THREE.CylinderGeometry(0.04, 0.04, 2.5, 6).translate(x, 1.25, z).toNonIndexed()),
    ]);
    const tentCols = [0xf4f2ec, 0x0e5fc4, 0xff7a1a, 0xf4f2ec, 0xc22a1c];
    let ti = 0;
    for (const [s0, lat] of [[-34, 17], [-24, 18], [-14, 17.5], [24, -17], [36, -18]]) {
      const tent = new THREE.Mesh(tentGeo, lambert({ color: tentCols[ti++ % tentCols.length], side: THREE.DoubleSide }));
      sidePoint(S0 + s0, lat, P);
      tent.position.copy(P); headingQuat(q); tent.quaternion.copy(q);
      tent.castShadow = true;
      group.add(tent);
      if (nightLamp) nightLamp(P.x, P.y + 2.35, P.z, 3.0, 0xffc880, 0.75);      // a lantern under each canopy
      colliders.add({ x: P.x, z: P.z, r: 2.2, top: P.y + 3 });
    }

    // a windsock beside the start line (and by the start point of a free-drive course)
    sidePoint(S0 + 4, edge + 13.5, P);
    windsock(P.x, P.z);
    if (track.def.spawn) windsock(track.def.spawn[0] + 24, track.def.spawn[1] - 10);       // ahead and to the left of where free drive starts

    // a stage's finish line: its own gantry, the barriers funnelling into it, tyre stacks and a
    // few boards. (Own random sequence; no floodlight: one real light per course is the budget.)
    if (track.open) {
      const F = track.finishS, rf = mulberry32(5151);
      const fin = gantry(F, 'BAJA DUST  ·  FINISH');
      colliders.add({ x: fin.A.x, z: fin.A.z, r: 0.5, top: fin.A.y + H }); colliders.add({ x: fin.B.x, z: fin.B.z, r: 0.5, top: fin.B.y + H });
      if (nightLamp) for (const c of [fin.A, fin.B]) nightLamp(c.x, fin.topY + 0.5, c.z, 4.2, 0xfff0d0, 0.9);
      const stacks2 = new TiledInstances(group, stackGeo, scan('tyre'));
      for (const side of [1, -1]) for (const ds of [-1.6, 1.6]) {
        sidePoint(F + ds, side * (span + 0.3), P);
        q.setFromAxisAngle(up, rf() * 6.3);
        stacks2.add(P.x, P.y - 0.04, P.z, q, 1, 1, 1, rf() < 0.3 ? new THREE.Color(7, 6.8, 6.2) : new THREE.Color(1.5, 1.45, 1.4));
        colliders.add({ x: P.x, z: P.z, r: 0.5, top: P.y + 1.3 });
      }
      stacks2.build();
      const barriers2 = new TiledInstances(group, props.geo.barrier, scan('barrier'));
      for (const side of [1, -1]) for (const [s0, s1] of [[-18.5, -3.6], [3.6, 18.5]]) {
        for (let sb = s0 + BL / 2; sb < s1; sb += BL + 0.06) {
          sidePoint(F + sb, side * (edge + 3.7), P);
          headingQuat(q); q.multiply(qn.setFromAxisAngle(up, Math.PI / 2 + (rf() - 0.5) * 0.05));
          q.premultiply(groundQuat(P.x, P.z, 1, qn));
          const l = 0.85 + rf() * 0.2;
          barriers2.add(P.x, P.y - 0.03, P.z, q, 1.15, 1.15, 1.15, new THREE.Color(l, l, l));
          colliders.add({ x: P.x, z: P.z, r: 0.92, top: P.y + 0.95 });
        }
      }
      barriers2.build();
      for (const side of [1, -1]) for (const s0 of [-52, 22]) sponsorRun(F + s0 + 11, side);
      sidePoint(F + 6, -(edge + 13.5), P);
      windsock(P.x, P.z);
    }
    boardFaces.forEach((faces, i) => { const m = new THREE.Mesh(mergeGeometries(faces), sponsorMat); m.castShadow = i === 0; group.add(m); });
  }

  // ---- wrecks: old pickups left to rust well off the course, each with what fell off it or was
  // dumped beside it (rims, a tyre, a drum, cans). Not on the Proving Ground. Their own random
  // sequence, so nothing else moves.
  if (!freeRoam) {
    const wr = mulberry32(1941);
    const pickup = createWreckTruck(lambert), M = props.models;
    // the scans stand upright with their axle along z: centred on that axle here
    const centred = (k) => props.geo[k].clone().translate(0, -M[k].height / 2, 0);
    const rimSets = ['rim_a', 'rim_b'].map((k) => new TiledInstances(group, centred(k), scan(k), { far: 400 }));
    const tyreSet = new TiledInstances(group, centred('tyre'), scan('tyre'), { far: 400 });
    // (the paddock's drum, faded and dusty out here)
    const drumSet = new TiledInstances(group, props.geo.barrel, scan('barrel', { color: 0x7a706a }), { far: 400 });
    const canSets = ['jerrycan_a', 'jerrycan_b', 'oiltin'].map((k) => new TiledInstances(group, props.geo[k], scan(k), { castShadow: false, far: 300 }));
    const start = track.sample(track.startS, {}), finish = track.open ? track.sample(track.finishS, {}) : null;
    const nW = { x: 0, y: 1, z: 0 }, sW = {}, qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), eW = new THREE.Euler();
    const body = new THREE.Object3D(), part = new THREE.Object3D();
    const want = Math.min(8, Math.round(3 * AREA)), sites = [];
    const firm = (x, z) => {
      terrain.normalAt(x, z, nW); terrain.surfaceAt(x, z, sW);
      return nW.y > 0.96 && sW.water < 0.01 && sW.mud < 0.15 && sW.sand < 0.15;
    };
    const clear = (x, z, r) => !(colliders.query(x, z) || []).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r);
    // a prop on the ground near the wreck, at (x, z) in the wreck's frame, turned `yaw` on the
    // ground and then by `lie` (to lay it on its side), raised by `lift`
    const place = (set, site, lx, lz, yaw, lie, lift, sc = 1) => {
      const c = Math.cos(site.yaw), s = Math.sin(site.yaw), x = site.x + lx * c + lz * s, z = site.z - lx * s + lz * c;
      groundQuat(x, z, 1, qa).multiply(qb.setFromAxisAngle(up, yaw)).multiply(new THREE.Quaternion().setFromEuler(eW.set(lie[0], 0, lie[1])));
      set.add(x, terrain.heightAt(x, z) + lift * sc - 0.02, z, qa, sc, sc, sc);
    };
    for (let tries = 0; tries < 6000 && sites.length < want; tries++) {
      const x = (wr() * 2 - 1) * (HALF - 80), z = (wr() * 2 - 1) * (HALF - 80);
      const d = terrain.trackDistance(x, z);
      if (d < 35 || d > 100) continue;                    // out in the scrub, but where it is seen from the course:
      if (Math.hypot(x - start.x, z - start.z) < 200 || (finish && Math.hypot(x - finish.x, z - finish.z) < 160)) continue;
      if (sites.some((o) => Math.hypot(o.x - x, o.z - z) < 280)) continue;
      if (![[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([ox, oz]) => firm(x + ox, z + oz))) continue;
      if (![[0, 0], [2.5, 2.5], [-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5]].every(([ox, oz]) => clear(x + ox, z + oz, 3))) continue;
      // (no rise between it and the nearest point of the road, from a driver's eye to its roof)
      const n = track.nearest(x, z), rp = track.sample(n.s, {}), y0 = terrain.heightAt(rp.x, rp.z) + 2.2, y1 = terrain.heightAt(x, z) + 1.4;
      let seen = true;
      for (let k = 1; k < 24 && seen; k++) { const f = k / 24; seen = terrain.heightAt(lerp(rp.x, x, f), lerp(rp.z, z, f)) < lerp(y0, y1, f) - 0.2; }
      if (!seen) continue;
      sites.push({ x, z, yaw: wr() * Math.PI * 2 });
    }
    for (const site of sites) {
      // each wheel: a rotten tyre gone flat on its rim, the bare rim sunk in the sand, or gone
      // altogether (that corner down on its brake drum); the body leans to suit
      const kinds = WHEELS.map(() => { const r = wr(); return r < 0.3 ? 'tyre' : r < 0.85 ? 'rim' : 'gone'; });
      const hub = kinds.map((k) => (k === 'tyre' ? 0.27 : k === 'rim' ? 0.17 : 0.05));
      const pitch = Math.atan2((hub[0] + hub[1] - hub[2] - hub[3]) / 2, WHEELS[0][1] - WHEELS[2][1]);
      const roll = Math.atan2((hub[0] + hub[2] - hub[1] - hub[3]) / 2, 2 * WHEELS[0][0]);
      const lift = (hub[0] + hub[1] + hub[2] + hub[3]) / 4 - AXLE_Y;
      groundQuat(site.x, site.z, 0.8, body.quaternion).multiply(qb.setFromAxisAngle(up, site.yaw)).multiply(new THREE.Quaternion().setFromEuler(eW.set(-pitch, 0, roll)));
      body.position.set(site.x, terrain.heightAt(site.x, site.z) + lift - 0.03, site.z);
      body.updateMatrixWorld(true);
      const finishK = wr() < 0.6 ? 0 : 1;
      const mesh = new THREE.Mesh(pickup.geometry, pickup.finishes[finishK]);
      mesh.position.copy(body.position); mesh.quaternion.copy(body.quaternion);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      // wheels on the axles: the scans turned so the axle runs across the truck
      const rimK = wr() < 0.5 ? 0 : 1;
      WHEELS.forEach(([wx, wz], i) => {
        if (kinds[i] === 'gone') return;
        part.position.set(wx, AXLE_Y, wz).applyMatrix4(body.matrixWorld);
        qa.copy(body.quaternion).multiply(qb.setFromAxisAngle(up, wx > 0 ? Math.PI / 2 : -Math.PI / 2));
        rimSets[rimK].add(part.position.x, part.position.y, part.position.z, qa, 1, 1, 1);
        if (kinds[i] === 'tyre') tyreSet.add(part.position.x, part.position.y - 0.02, part.position.z, qa, 1, 0.82, 1);
      });
      // collision: three posts along the truck
      for (const lz of [1.6, 0, -1.65]) {
        part.position.set(0, 0, lz).applyMatrix4(body.matrixWorld);
        colliders.add({ x: part.position.x, z: part.position.z, r: 1.05, top: body.position.y + 1.9 });
      }
      casters.push({ x: site.x, z: site.z, h: 1.7, w: 1.0, pole: false, contact: 2.9 });
      landmarks.push({ x: site.x, z: site.z, kind: 'wreck' });
      // what lies around it, off to its sides and behind (lx across, lz along, in its frame)
      // (somewhere off its sides or behind it, and not on top of another piece)
      const taken = [];
      const spot = () => {
        let p;
        for (let k = 0; k < 8; k++) {
          const side = wr() < 0.5 ? -1 : 1;
          p = wr() < 0.7 ? [side * (1.8 + wr() * 3.5), (wr() - 0.5) * 5] : [(wr() - 0.5) * 3, -3.2 - wr() * 3];
          if (!taken.some((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) < 1.1)) break;
        }
        taken.push(p);
        return p;
      };
      for (let k = 0, n = 1 + Math.floor(wr() * 3); k < n; k++) { const [lx, lz] = spot(); place(rimSets[wr() < 0.5 ? 0 : 1], site, lx, lz, wr() * 6.3, [Math.PI / 2, 0], 0.075); }
      if (wr() < 0.6) { const [lx, lz] = spot(); place(tyreSet, site, lx, lz, wr() * 6.3, [Math.PI / 2, 0], 0.082); }
      if (wr() < 0.7) {
        const [lx, lz] = spot(), standing = wr() < 0.45;
        place(drumSet, site, lx, lz, wr() * 6.3, standing ? [0, 0] : [0, Math.PI / 2], standing ? 0 : 0.28);
        if (standing) {
          const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
          colliders.add({ x: site.x + lx * c + lz * s, z: site.z - lx * s + lz * c, r: 0.3, top: terrain.heightAt(site.x, site.z) + 0.9 });
        }
      }
      for (let k = 0, n = 1 + Math.floor(wr() * 3); k < n; k++) {
        const [lx, lz] = spot(), which = Math.floor(wr() * 3), upright = wr() < 0.5;
        place(canSets[which], site, lx, lz, wr() * 6.3, upright ? [0, 0] : [Math.PI / 2, 0], upright ? 0 : 0.09, which === 2 ? 1.75 : 1);
      }
    }
    for (const set of [...rimSets, tyreSet, drumSet, ...canSets]) set.build();
  }

  if (sky) {
    if (terrain.scale > 1) buildFakeShadowTiles(casters, terrain, sky, group);
    else group.add(buildFakeShadows(casters, terrain, sky));
  }
  const culled = farTiles.slice();
  const glintMesh = glints && glints.length ? buildGlints(glints) : null;
  if (glintMesh) group.add(glintMesh);
  let lamp = null;

  // far tiles show the low-detail boulders
  const LOD_NEAR = 100;
  const update = (camPos, dt = 0) => {
    windTime.value += dt;
    for (const f of flashers) f.m.opacity = (windTime.value * 0.9 + f.phase) % 1 < (f.on || 0.3) ? 0.95 : 0;
    for (const t of lods) {
      const d = t.box.distanceToPoint(camPos), near = d < LOD_NEAR, shown = d < t.far;
      t.hi.visible = near && shown; t.lo.visible = !near && shown;
    }
    for (const t of culled) t.mesh.visible = t.box.distanceToPoint(camPos) < t.far;
    if (glintMesh && lamp) glintMesh.follow(lamp);
  };
  // the truck's headlight beam, which the reflectors' glints answer to
  const setLamp = (beam) => { lamp = beam; };
  // how strong the gust is at (x, z) just now (0.1 to 1, more in a storm): the flags' formula,
  // for the wind heard there
  const gustAt = (x, z) => {
    const tt = windTime.value - (x * WIND.x + z * WIND.y) * 0.08;
    const g = 0.55 + 0.25 * Math.sin(tt * 0.63 + 1.3) * Math.sin(tt * 0.29) + 0.2 * Math.sin(tt * 1.7 + 0.4);
    return WIND_K > 1 ? Math.min(1.15, g * WIND_K + (WIND_K - 1) * 0.25) : g;
  };

  return { group, colliders, update, landmarks, setLamp, gustAt };
}
