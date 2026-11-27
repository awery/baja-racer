// Desert dressing: rocks, cacti, scrub, grass, plus the course furniture (start gantry, stakes,
// corner boards, checkpoint flags). Everything is procedural and instanced in spatial tiles so the
// renderer can cull what is out of view.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF } from './terrain.js';
import { Noise2D, mulberry32, smoothstep } from './noise.js';
import { ColliderGrid } from './vehicle.js';
import { addSkyAmbient } from './lighting.js';

const lambert = (o, ambientOpts) => addSkyAmbient(new THREE.MeshLambertMaterial(o), ambientOpts);

const TILE = 256;
const TILES = Math.ceil((2 * HALF) / TILE);

// ---------------------------------------------------------------------------------------
// geometry builders
// ---------------------------------------------------------------------------------------
function rockGeometry(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const n = new Noise2D(seed);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = 1 + 0.32 * n.get(v.x * 1.3 + v.z * 0.7, v.y * 1.3 - v.z * 0.4) + 0.14 * n.get(v.x * 3.1 + 5, v.y * 3.1 + v.z * 2.7);
    v.multiplyScalar(d);
    v.y *= 0.72;
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.3;     // flat-ish base
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // icosahedron vertices are unshared: weld by position to get smooth normals
  const merged = weld(g);
  merged.computeVertexNormals();
  return merged;
}

function weld(g) {
  const p = g.attributes.position, uv = g.attributes.uv;
  const map = new Map(), P = [], U = [], I = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
    let k = map.get(key);
    if (k === undefined) {
      k = P.length / 3; map.set(key, k);
      P.push(p.getX(i), p.getY(i), p.getZ(i));
      // tri-planar-ish UVs are good enough for rocks
      U.push(p.getX(i) * 0.5 + p.getY(i) * 0.3, p.getZ(i) * 0.5 + p.getY(i) * 0.3);
    }
    I.push(k);
  }
  void uv;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  out.setIndex(I);
  return out;
}

// ribbed column with a rounded top, built along +Y from the origin
function cactusColumn(height, radius, ribs = 9, taper = 0.85) {
  const prof = [];
  const N = 4;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    prof.push([radius * (1 - (1 - taper) * t) * (t < 0.06 ? 0.86 + t * 2.3 : 1), t * (height - radius)]);
  }
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    prof.push([radius * taper * Math.cos(a), height - radius + radius * taper * Math.sin(a) * 0.9]);
  }
  const seg = ribs * 2;
  const P = [], C = [], I = [];
  for (let i = 0; i < prof.length; i++) {
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const rib = j % 2 === 0 ? 1 : 0.86;
      const r = prof[i][0] * rib;
      P.push(Math.cos(a) * r, prof[i][1], Math.sin(a) * r);
      const shade = j % 2 === 0 ? 1 : 0.62;
      C.push(shade, shade, shade);
    }
  }
  const W = seg + 1;
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
    I.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

function saguaroGeometry(seed) {
  const rnd = mulberry32(seed);
  const h = 4.2 + rnd() * 3.2, r = 0.24 + rnd() * 0.08;
  const parts = [cactusColumn(h, r)];
  const arms = seed % 4 === 0 ? 0 : 1 + ((rnd() * 2.6) | 0);
  for (let i = 0; i < arms; i++) {
    const ang = rnd() * Math.PI * 2, y0 = h * (0.3 + rnd() * 0.25), reach = 0.55 + rnd() * 0.35, up = 1.1 + rnd() * 2.0, ar = r * 0.7;
    // elbow: short horizontal stub + vertical column
    const stub = cactusColumn(reach + ar, ar, 6, 1);
    stub.rotateZ(-Math.PI / 2);
    stub.translate(0, y0, 0);
    const col = cactusColumn(up, ar, 6, 0.88);
    col.translate(reach, y0 - ar * 0.5, 0);
    const ball = new THREE.SphereGeometry(ar * 1.02, 8, 6);
    ball.translate(reach, y0, 0);
    const bc = new Float32Array(ball.attributes.position.count * 3).fill(0.85);
    ball.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    ball.deleteAttribute('uv');
    for (const g of [stub, col, ball]) { g.rotateY(ang); parts.push(g); }
  }
  const g = mergeGeometries(parts);
  g.userData = { height: h, radius: r };
  return g;
}

function bushTexture(seed, hue) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.lineCap = 'round';
  const branch = (x, y, a, len, w, depth) => {
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    ctx.strokeStyle = `hsl(${28 + rnd() * 14}, ${22 + rnd() * 14}%, ${17 + rnd() * 12}%)`;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
    if (depth > 0) {
      const n = 2 + ((rnd() * 2) | 0);
      for (let i = 0; i < n; i++) branch(x2, y2, a + (rnd() - 0.5) * 1.1, len * (0.62 + rnd() * 0.25), w * 0.7, depth - 1);
    }
    if (depth < 3) {
      const leaves = 5 + ((rnd() * 6) | 0);
      for (let i = 0; i < leaves; i++) {
        const t = rnd(), lx = x + (x2 - x) * t + (rnd() - 0.5) * 12, ly = y + (y2 - y) * t + (rnd() - 0.5) * 12;
        ctx.fillStyle = `hsla(${hue + rnd() * 24 - 8}, ${16 + rnd() * 20}%, ${17 + rnd() * 19}%, 1)`;
        ctx.beginPath(); ctx.ellipse(lx, ly, 3 + rnd() * 4.2, 1.8 + rnd() * 2.6, rnd() * 3, 0, 7); ctx.fill();
      }
    }
  };
  for (let i = 0; i < 9; i++) branch(128 + (rnd() - 0.5) * 26, 254, -Math.PI / 2 + (i / 8 - 0.5) * 2.3 + (rnd() - 0.5) * 0.2, 46 + rnd() * 26, 4.5, 4);
  // darker towards the base and the middle, where a real bush shades itself
  ctx.globalCompositeOperation = 'source-atop';
  const g = ctx.createRadialGradient(128, 250, 10, 128, 250, 190);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'source-over';
  return splitAlpha(c, `hsl(${hue}, 22%, 24%)`);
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

function grassTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const rnd = mulberry32(99);
  ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = 64 + (rnd() - 0.5) * 34, a = -Math.PI / 2 + (rnd() - 0.5) * 1.5, len = 50 + rnd() * 70;
    ctx.strokeStyle = `hsl(${38 + rnd() * 12}, ${22 + rnd() * 18}%, ${27 + rnd() * 18}%)`;
    ctx.lineWidth = 1.2 + rnd() * 1.6;
    ctx.beginPath(); ctx.moveTo(x, 127);
    ctx.quadraticCurveTo(x + Math.cos(a) * len * 0.5, 127 + Math.sin(a) * len * 0.6, x + Math.cos(a) * len + (rnd() - 0.5) * 16, 127 + Math.sin(a) * len);
    ctx.stroke();
  }
  return splitAlpha(c, 'hsl(42, 28%, 34%)');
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
class TiledInstances {
  constructor(group, geometry, material, opts = {}) {
    this.group = group; this.geometry = geometry; this.material = material; this.opts = opts;
    this.buckets = new Map();
  }
  add(x, y, z, quat, sx, sy, sz, color) {
    const k = Math.floor((x + HALF) / TILE) * TILES + Math.floor((z + HALF) / TILE);
    let b = this.buckets.get(k);
    if (!b) this.buckets.set(k, (b = []));
    b.push({ x, y, z, quat: quat.clone(), sx, sy, sz, color });
  }
  build() {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    if (!this.geometry.boundingSphere) this.geometry.computeBoundingSphere();
    const gr = this.geometry.boundingSphere.radius;
    for (const list of this.buckets.values()) {
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, list.length);
      const box = new THREE.Box3();
      list.forEach((it, i) => {
        p.set(it.x, it.y, it.z); s.set(it.sx, it.sy, it.sz);
        m.compose(p, it.quat, s);
        mesh.setMatrixAt(i, m);
        if (it.color !== undefined) mesh.setColorAt(i, col.set(it.color));
        const r = gr * Math.max(it.sx, it.sy, it.sz);
        box.expandByPoint(p.clone().addScalar(r)); box.expandByPoint(p.clone().addScalar(-r));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.boundingBox = box;
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      mesh.castShadow = this.opts.castShadow ?? true;
      mesh.receiveShadow = this.opts.receiveShadow ?? true;
      this.group.add(mesh);
    }
  }
}

// ---------------------------------------------------------------------------------------
// course furniture textures
// ---------------------------------------------------------------------------------------
function bannerTexture() {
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
  ctx.fillStyle = '#f4f2ec'; ctx.fillText('BAJA DUST  ·  START / FINISH', c.width / 2, 132, c.width - 720);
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

// ---------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------
// Stand-in shadows. Real shadow mapping only covers the area around the truck; beyond it every
// cactus, boulder and bush gets a soft dark strip laid on the ground along the sun direction.
// The strips fade out inside the real-time shadow area so the two never double up.
// casters: { x, z, h (height), w (half width), pole (true for tall thin things) }
// ---------------------------------------------------------------------------------------
function buildFakeShadows(casters, terrain, sky) {
  const sd = sky.sunDir, hl = Math.hypot(sd.x, sd.z) || 1;
  const dx = -sd.x / hl, dz = -sd.z / hl, cot = hl / Math.max(0.12, sd.y);
  const px = -dz, pz = dx;
  const P = [], U = [], A = [], I = [];
  for (const c of casters) {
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
  const mat = new THREE.ShaderMaterial({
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
        float a = across * mix(pole, blob, vInfo.y) * vInfo.x * uStrength;
        // hand over to the real shadow map inside its area
        a *= smoothstep(uRange * 0.9, uRange, max(abs(vArea.x), abs(vArea.y)));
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

// sky: the object returned by setupSky (sun direction, shadow area, preset)
export function createScenery(terrain, track, tex, checkpoints, sky) {
  const casters = [];
  const group = new THREE.Group();
  group.name = 'scenery';
  const colliders = new ColliderGrid(10);
  const rnd = mulberry32(4242);
  const dens = new Noise2D(808);
  const nrm = { x: 0, y: 1, z: 0 }, surf = {};
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const edge = track.halfWidth;

  // ---- rocks
  const rockMat = lambert({ map: tex.rockDiff, color: 0xd9c4a6 });
  const rocksBig = [1, 2, 3].map((s) => new TiledInstances(group, rockGeometry(100 + s, 2), rockMat));
  const rocksSmall = [1, 2].map((s) => new TiledInstances(group, rockGeometry(200 + s, 1), rockMat, { castShadow: false }));
  let placed = 0;
  for (let i = 0; i < 26000 && placed < 2100; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 12), z = (rnd() * 2 - 1) * (HALF - 12);
    const td = terrain.trackDistance(x, z);
    terrain.surfaceAt(x, z, surf);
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
    e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.5); q.setFromEuler(e);
    const sx = size * (0.8 + rnd() * 0.5), sy = size * (0.6 + rnd() * 0.6), sz = size * (0.8 + rnd() * 0.5);
    const tint = new THREE.Color().setHSL(0.07 + rnd() * 0.03, 0.2 + rnd() * 0.2, 0.62 + rnd() * 0.2).getHex();
    (big ? rocksBig[(rnd() * 3) | 0] : rocksSmall[(rnd() * 2) | 0]).add(x, y - sy * 0.12, z, q, sx, sy, sz, tint);
    if (size > 0.75) colliders.add({ x, z, r: Math.min(sx, sz) * 0.82, top: y + sy * 0.6 });
    if (big) casters.push({ x, z, h: sy * 0.62, w: Math.min(sx, sz) * 0.85, pole: false });
    placed++;
  }
  [...rocksBig, ...rocksSmall].forEach((r) => r.build());

  // ---- saguaros
  const cactusMat = lambert({ color: 0x6f8a4a, vertexColors: true });
  const sagGeos = [0, 1, 2, 3, 5, 6].map((s) => saguaroGeometry(300 + s));
  const sags = sagGeos.map((g) => new TiledInstances(group, g, cactusMat));
  placed = 0;
  for (let i = 0; i < 9000 && placed < 300; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 20), z = (rnd() * 2 - 1) * (HALF - 20);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 6.5) continue;
    terrain.surfaceAt(x, z, surf);
    if (surf.playa > 0.05) continue;
    const n = terrain.normalAt(x, z, nrm);
    if (1 - n.y > 0.1) continue;
    const like = smoothstep(0.35, 0.7, dens.fbm(x / 260 + 7, z / 260 - 3, 3) * 0.5 + 0.5) * 0.8 + 0.06 + (td < 40 ? 0.12 : 0);
    if (rnd() > like) continue;
    const k = (rnd() * sags.length) | 0, sc = 0.8 + rnd() * 0.45;
    const y = terrain.heightAt(x, z) - 0.1;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    sags[k].add(x, y, z, q, sc, sc, sc, new THREE.Color().setHSL(0.23 + rnd() * 0.05, 0.3 + rnd() * 0.12, 0.42 + rnd() * 0.1).getHex());
    colliders.add({ x, z, r: sagGeos[k].userData.radius * sc + 0.1, top: y + sagGeos[k].userData.height * sc });
    casters.push({ x, z, h: sagGeos[k].userData.height * sc, w: 0.36 * sc, pole: true });
    placed++;
  }
  sags.forEach((s) => s.build());

  // ---- scrub
  const bushTints = [82, 68, 96, 56];
  const bushes = bushTints.map((hue, i) => new TiledInstances(group, crossQuads(3, 1, 0.8),
    lambert({ ...bushTexture(500 + i, hue), alphaTest: 0.4, side: THREE.DoubleSide }, { upNormal: true })));
  placed = 0;
  for (let i = 0; i < 90000 && placed < 7500; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 2.2) continue;
    terrain.surfaceAt(x, z, surf);
    if (surf.playa > 0.35 && rnd() > 0.04) continue;
    const n = terrain.normalAt(x, z, nrm);
    if (1 - n.y > 0.22) continue;
    const like = 0.25 + 0.75 * smoothstep(0.3, 0.75, dens.fbm(x / 90 - 11, z / 90 + 2, 3) * 0.5 + 0.5);
    if (rnd() > like) continue;
    const sc = 0.7 + rnd() * rnd() * 2.0;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    const l = 0.75 + rnd() * 0.35;
    bushes[(rnd() * bushes.length) | 0].add(x, terrain.heightAt(x, z) - 0.05, z, q, sc * (0.9 + rnd() * 0.5), sc, sc * (0.9 + rnd() * 0.5), new THREE.Color(l, l, l * 0.95).getHex());
    if (sc > 0.95) casters.push({ x, z, h: 0.62 * sc, w: 0.42 * sc, pole: false });
    placed++;
  }
  bushes.forEach((b) => b.build());

  // ---- dry grass tufts
  const grass = new TiledInstances(group, crossQuads(2, 0.6, 0.42),
    lambert({ ...grassTexture(), alphaTest: 0.35, side: THREE.DoubleSide }, { upNormal: true }), { castShadow: false });
  placed = 0;
  for (let i = 0; i < 160000 && placed < 16000; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 0.6 || td > 115) continue;      // only where the player can see them up close
    terrain.surfaceAt(x, z, surf);
    if (surf.playa > 0.3) continue;
    const n = terrain.normalAt(x, z, nrm);
    if (1 - n.y > 0.25) continue;
    if (rnd() > 0.3 + 0.7 * smoothstep(0.35, 0.7, dens.fbm(x / 40 + 3, z / 40 + 9, 2) * 0.5 + 0.5)) continue;
    const sc = 0.5 + rnd() * 0.85;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    const l = 0.8 + rnd() * 0.3;
    grass.add(x, terrain.heightAt(x, z) - 0.03, z, q, sc, sc * (0.7 + rnd() * 0.6), sc, new THREE.Color(l, l * 0.97, l * 0.85).getHex());
    placed++;
  }
  grass.build();

  // -------------------------------------------------------------------------------------
  // course furniture
  // -------------------------------------------------------------------------------------
  const up = new THREE.Vector3(0, 1, 0);
  const smp = {};
  const sidePoint = (s, lateral, out) => {
    track.sample(s, smp);
    out.set(smp.x + smp.tz * lateral, 0, smp.z - smp.tx * lateral);
    out.y = terrain.heightAt(out.x, out.z);
    return out;
  };
  const headingQuat = (out) => out.setFromAxisAngle(up, Math.atan2(smp.tx, smp.tz));

  // stakes along both edges
  const stakeGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.03, 0.035, 1.25, 6).translate(0, 0.62, 0),
  ]);
  const stakeMat = lambert({ color: 0xffffff });
  const stakes = new TiledInstances(group, stakeGeo, stakeMat, { castShadow: true });
  const ribbonGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.22, 6).translate(0, 1.1, 0);
  const ribbons = new TiledInstances(group, ribbonGeo, lambert({ color: 0xffffff }), { castShadow: false });
  const P = new THREE.Vector3();
  for (let s = 12; s < track.length - 6; s += 24) {
    for (const side of [1, -1]) {
      sidePoint(s, side * (edge + 1.3), P);
      q.setFromEuler(e.set((rnd() - 0.5) * 0.12, rnd() * 6, (rnd() - 0.5) * 0.12));
      stakes.add(P.x, P.y - 0.1, P.z, q, 1, 1, 1);
      ribbons.add(P.x, P.y - 0.1, P.z, q, 1, 1, 1, side > 0 ? 0xff5a14 : 0x1d6fe0);
    }
  }
  stakes.build(); ribbons.build();

  // chevron boards on the outside of tight corners
  const chevTex = chevronTexture();
  const boardGeoL = new THREE.PlaneGeometry(2.2, 0.55).translate(0, 1.25, 0);
  const boardGeoR = boardGeoL.clone();
  { const uv = boardGeoR.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
  const boardMat = lambert({ map: chevTex, side: THREE.DoubleSide });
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
    colliders.add({ x: P.x, z: P.z, r: 0.5, top: P.y + 1.5 });
  }
  boardsL.build(); boardsR.build(); posts.build();

  // checkpoint flags
  const flagPole = new THREE.CylinderGeometry(0.03, 0.04, 5.2, 6).translate(0, 2.6, 0);
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0); flagShape.lineTo(0.95, 0.3); flagShape.quadraticCurveTo(1.15, 2.2, 0.12, 3.9); flagShape.lineTo(0, 3.9); flagShape.closePath();
  const flagGeo = new THREE.ShapeGeometry(flagShape, 8).translate(0.03, 1.2, 0);
  const flagMat = lambert({ color: 0xff6a12, side: THREE.DoubleSide }, { upNormal: true });
  const poleMat = lambert({ color: 0xdedede });
  for (const cp of checkpoints) {
    if (cp === 0) continue;
    for (const side of [1, -1]) {
      sidePoint(cp, side * (edge + 2.2), P);
      headingQuat(q);
      const pole = new THREE.Mesh(flagPole, poleMat), flag = new THREE.Mesh(flagGeo, flagMat);
      for (const m of [pole, flag]) { m.position.copy(P); m.quaternion.copy(q); m.castShadow = true; group.add(m); }
      // the banner hangs from the pole towards the track, facing oncoming traffic
      flag.rotateY(side > 0 ? Math.PI - 0.25 : 0.25);
      colliders.add({ x: P.x, z: P.z, r: 0.12, top: P.y + 5 });
    }
  }

  // start / finish gantry
  {
    track.sample(0, smp);
    const yawQ = headingQuat(new THREE.Quaternion());
    const span = edge + 2.6, H = 6.6;
    const A = sidePoint(0, span, new THREE.Vector3()), B = sidePoint(0, -span, new THREE.Vector3());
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
    const bannerMat = lambert({ map: bannerTexture() });
    for (const dz of [-0.29, 0.29]) {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(span * 2 - 0.4, 1.25), bannerMat);
      banner.position.set(0, topY - 0.625, dz);
      if (dz < 0) banner.rotation.y = Math.PI;       // readable when approaching the line
      banner.castShadow = true;
      g.add(banner);
    }
    void baseY;
    group.add(g);
    colliders.add({ x: A.x, z: A.z, r: 0.5, top: A.y + H }); colliders.add({ x: B.x, z: B.z, r: 0.5, top: B.y + H });

    // tyre stacks around the gantry feet
    const tyre = new THREE.TorusGeometry(0.36, 0.17, 8, 16).rotateX(Math.PI / 2);
    const stackGeo = mergeGeometries([0, 1, 2, 3].map((i) => tyre.clone().translate(0, 0.17 + i * 0.33, 0)));
    const stacks = new TiledInstances(group, stackGeo, lambert({ color: 0x1c1b1a }));
    const ident = new THREE.Quaternion();
    for (const side of [1, -1]) for (const ds of [-1.6, 1.6]) for (const dl of [0, 1.0]) {
      sidePoint(ds, side * (span + 0.3 + dl), P);
      stacks.add(P.x, P.y - 0.04, P.z, ident, 1, 1, 1, rnd() < 0.3 ? 0xd8d4c8 : 0x2a2927);
      colliders.add({ x: P.x, z: P.z, r: 0.5, top: P.y + 1.3 });
    }
    stacks.build();

    // sponsor boards along the start straight
    const sponsorMat = lambert({ map: sponsorTexture() });
    const boardGeo = new THREE.PlaneGeometry(22, 1.1);
    for (const side of [1, -1]) for (const s0 of [-70, -42, 18, 46]) for (const flip of [0, Math.PI]) {
      const board = new THREE.Mesh(boardGeo, sponsorMat);
      sidePoint(s0 + 11, side * (edge + 4.2), P);
      board.position.copy(P); board.position.y += 0.62;
      headingQuat(q);
      board.quaternion.copy(q); board.rotateY(Math.PI / 2 + flip);
      board.castShadow = flip === 0;
      group.add(board);
    }

    // a few service tents beside the start
    const tentGeo = mergeGeometries([
      new THREE.ConeGeometry(2.6, 1.1, 4, 1).rotateY(Math.PI / 4).translate(0, 3.0, 0).toNonIndexed(),
      ...[[-1.75, -1.75], [1.75, -1.75], [-1.75, 1.75], [1.75, 1.75]].map(([x, z]) => new THREE.CylinderGeometry(0.04, 0.04, 2.5, 6).translate(x, 1.25, z).toNonIndexed()),
    ]);
    const tentCols = [0xf4f2ec, 0x0e5fc4, 0xff7a1a, 0xf4f2ec, 0xc22a1c];
    let ti = 0;
    for (const [s0, lat] of [[-34, 17], [-24, 18], [-14, 17.5], [24, -17], [36, -18]]) {
      const tent = new THREE.Mesh(tentGeo, lambert({ color: tentCols[ti++ % tentCols.length], side: THREE.DoubleSide }));
      sidePoint(s0, lat, P);
      tent.position.copy(P); headingQuat(q); tent.quaternion.copy(q);
      tent.castShadow = true;
      group.add(tent);
      colliders.add({ x: P.x, z: P.z, r: 2.2, top: P.y + 3 });
    }
  }

  if (sky) group.add(buildFakeShadows(casters, terrain, sky));

  return { group, colliders };
}
