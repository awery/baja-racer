// Desert dressing: rocks, cacti, scrub, trees, grass, plus the course furniture (start gantry,
// stakes, corner boards, checkpoint flags, paddock clutter). Boulders, shrubs, trees and the
// paddock clutter are scanned props (see props.js); cacti, grass and the furniture are
// procedural. Everything is instanced in spatial tiles so the renderer can cull what is out of
// view.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { world } from './terrain.js';
import { Noise2D, mulberry32, smoothstep } from './noise.js';
import { ColliderGrid } from './vehicle.js';
import { addSkyAmbient } from './lighting.js';
import { stampBounds } from './stamps.js';

const lambert = (o, ambientOpts) => addSkyAmbient(new THREE.MeshLambertMaterial(o), ambientOpts);

const TILE = 256;

// ---------------------------------------------------------------------------------------
// geometry builders
// ---------------------------------------------------------------------------------------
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
  // At night the course furniture shows a little of its own light (reflective tape, lit banners),
  // so the course can be read beyond the headlights. No-ops by day.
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
  const bare = (sf) => (freeRoam && sf.lat < 23) || sf.water > 0.01 || sf.mud > 0.15 || sf.sand > 0.15;

  // ---- rocks: scanned boulders and stones. Model footprints are normalised to a radius of
  // about 1 with the base at y = 0, so `size` below is roughly the rock's radius in metres.
  const bigRocks = ['a', 'b', 'c', 'd', 'e'].map((k) => {
    const name = 'boulder_' + k;
    const mat = addSkyAmbient(new THREE.MeshLambertMaterial({ map: props.tex[name], normalMap: props.tex[name + '_nor'], normalScale: new THREE.Vector2(0.8, -0.8) }), { detail: true });
    return { m: props.models[name], set: new TiledInstances(group, props.geo[name], mat, { far: 1000, lod: { geometry: props.geo[name + '_lo'], list: lods } }) };
  });
  const smallRocks = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => (
    { m: props.models['rock_' + k], set: new TiledInstances(group, props.geo['rock_' + k], lambert({ map: props.tex['rock_' + k] }, { detail: true }), { castShadow: false, far: 350 }) }));
  const tintC = new THREE.Color();
  let placed = 0;
  for (let i = 0; i < 26000 * AREA && placed < 2100 * AREA; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 12), z = (rnd() * 2 - 1) * (HALF - 12);
    const td = terrain.trackDistance(x, z);
    terrain.surfaceAt(x, z, surf);
    if (bare(surf)) continue;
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
  const cactusMat = lambert({ color: 0x6f8a4a, vertexColors: true });
  const sagGeos = [0, 1, 2, 3, 5, 6].map((s) => saguaroGeometry(300 + s));
  const sags = sagGeos.map((g) => new TiledInstances(group, g, cactusMat, { far: 1300 }));
  placed = 0;
  for (let i = 0; i < 9000 * AREA && placed < 300 * AREA; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 20), z = (rnd() * 2 - 1) * (HALF - 20);
    const td = terrain.trackDistance(x, z);
    if (td < edge + 6.5) continue;
    terrain.surfaceAt(x, z, surf);
    if (bare(surf)) continue;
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
    if (bare(surf)) continue;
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
    if (bare(surf)) continue;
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
    if (bare(surf)) continue;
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
  const stakeMat = lambert({ color: 0xffffff, ...lit(0.22) });
  const stakes = new TiledInstances(group, stakeGeo, stakeMat, { castShadow: true, far: 500 });
  const ribbonGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.22, 6).translate(0, 1.1, 0);
  const ribbons = new TiledInstances(group, ribbonGeo, lambert({ color: 0xffffff }), { castShadow: false, far: 400 });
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
  const boardMat = lambert({ map: chevTex, side: THREE.DoubleSide, ...lit(0.3, chevTex) });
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
  const flagMat = lambert({ color: 0xff6a12, side: THREE.DoubleSide, ...(night ? { emissive: new THREE.Color(0.3, 0.1, 0.02) } : {}) }, { upNormal: true });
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

  // proving ground: a name board at the entry of each obstacle (lanes run towards +x)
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
    const signMat = lambert({ map: tex2, ...lit(0.35, tex2) });
    const postMat = lambert({ color: 0x6b5a45 });
    const BW = 3.6, BH = BW * (ROW / W), postGeo2 = new THREE.BoxGeometry(0.07, 2.1, 0.07);
    stamps.forEach((st, i) => {
      const b = stampBounds(st);
      const x = st.sign ? st.sign[0] : st.type === 'ring' ? st.cx - st.r - 6 : b.x0 - 5;
      const z = st.sign ? st.sign[1] : st.type === 'ring' ? st.cz : st.z - st.w / 2 - 4.5;
      const y = terrain.heightAt(x, z);
      const geo = new THREE.PlaneGeometry(BW, BH);
      const uv = geo.attributes.uv, v0 = 1 - (i + 1) / stamps.length, v1 = 1 - i / stamps.length;
      for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) > 0.5 ? v1 : v0);
      for (const [ry, dx] of [[-Math.PI / 2, -0.04], [Math.PI / 2, 0.04]]) {       // readable from both directions
        const m = new THREE.Mesh(geo, signMat);
        m.position.set(x + dx, y + 1.75, z); m.rotation.y = ry; m.castShadow = true;
        group.add(m);
      }
      for (const dz of [-BW / 2 + 0.2, BW / 2 - 0.2]) {
        const p = new THREE.Mesh(postGeo2, postMat);
        p.position.set(x, y + 1.0, z + dz); p.castShadow = true;
        group.add(p);
        colliders.add({ x, z: z + dz, r: 0.16, top: y + 2.1 });
      }
    });
  }

  // windsock: a striped sleeve on a pole, streaming with the wind that also carries the dust
  // (WIND, the same direction as the drift in particles.js and as the dunes' wind). The sleeve is
  // animated in its vertex shader: it fills and sags with slow gusts and a wave runs down it.
  const WIND = new THREE.Vector2(0.5, 0.2).normalize(), windTime = { value: 0 };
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

    // sponsor boards along the start straight
    const sponsorTex = sponsorTexture();
    const sponsorMat = lambert({ map: sponsorTex, ...lit(0.12, sponsorTex) });
    const boardGeo = new THREE.PlaneGeometry(22, 1.1);
    for (const side of [1, -1]) for (const s0 of [-70, -42, 18, 46]) for (const flip of [0, Math.PI]) {
      const board = new THREE.Mesh(boardGeo, sponsorMat);
      sidePoint(S0 + s0 + 11, side * (edge + 4.2), P);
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
          const l = 0.85 + rf() * 0.2;
          barriers2.add(P.x, P.y - 0.03, P.z, q, 1.15, 1.15, 1.15, new THREE.Color(l, l, l));
          colliders.add({ x: P.x, z: P.z, r: 0.92, top: P.y + 0.95 });
        }
      }
      barriers2.build();
      for (const side of [1, -1]) for (const s0 of [-52, 22]) for (const flip of [0, Math.PI]) {
        const board = new THREE.Mesh(boardGeo, sponsorMat);
        sidePoint(F + s0 + 11, side * (edge + 4.2), P);
        board.position.copy(P); board.position.y += 0.62;
        headingQuat(q);
        board.quaternion.copy(q); board.rotateY(Math.PI / 2 + flip);
        board.castShadow = flip === 0;
        group.add(board);
      }
      sidePoint(F + 6, -(edge + 13.5), P);
      windsock(P.x, P.z);
    }
  }

  if (sky) {
    if (terrain.scale > 1) buildFakeShadowTiles(casters, terrain, sky, group);
    else group.add(buildFakeShadows(casters, terrain, sky));
  }
  const culled = farTiles.slice();

  // far tiles show the low-detail boulders
  const LOD_NEAR = 100;
  const update = (camPos, dt = 0) => {
    windTime.value += dt;
    for (const t of lods) {
      const d = t.box.distanceToPoint(camPos), near = d < LOD_NEAR, shown = d < t.far;
      t.hi.visible = near && shown; t.lo.visible = !near && shown;
    }
    for (const t of culled) t.mesh.visible = t.box.distanceToPoint(camPos) < t.far;
  };

  return { group, colliders, update, landmarks };
}
