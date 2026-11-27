// Terrain rendering.
//  - Near field: a camera-centred geometry clipmap (nested grids of doubling cell size) displaced on
//    the GPU from the height texture, shaded per pixel from the normal/info texture.
//  - Far field: a static low-resolution mesh of the surrounding mountains.
import * as THREE from 'three';
import { N, CELL, HALF, LAT_RANGE, LN } from './terrain.js';
import { TRACK_HALF_WIDTH } from './track.js';
import { Noise2D } from './noise.js';
import { addSkyAmbient, lightUniforms } from './lighting.js';

const GRID = 128;      // cells per side in each clipmap level
const LEVELS = 6;

function makeNoiseTexture() {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const n = [new Noise2D(11), new Noise2D(23), new Noise2D(37), new Noise2D(53)];
  // tileable noise by blending four offset samples
  const tile = (noise, x, y, f, oct) => {
    const u = x / S, v = y / S;
    const a = noise.fbm(u * f, v * f, oct), b = noise.fbm((u - 1) * f, v * f, oct);
    const c = noise.fbm(u * f, (v - 1) * f, oct), d = noise.fbm((u - 1) * f, (v - 1) * f, oct);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    data[o] = Math.max(0, Math.min(255, 128 + 190 * tile(n[0], x, y, 5, 4)));
    data[o + 1] = Math.max(0, Math.min(255, 128 + 190 * tile(n[1], x, y, 7, 4)));
    data[o + 2] = Math.max(0, Math.min(255, 128 + 200 * tile(n[2], x, y, 13, 3)));
    data[o + 3] = Math.max(0, Math.min(255, 128 + 200 * tile(n[3], x, y, 3, 5)));
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const COMMON_FRAG_PARS = /* glsl */`
  uniform sampler2D uInfoTex;
  uniform sampler2D uNoiseTex;
  uniform sampler2D uSandDiff; uniform sampler2D uSandNor;
  uniform sampler2D uTrackDiff; uniform sampler2D uTrackNor;
  uniform sampler2D uRockDiff;
  uniform sampler2D uPlayaDiff; uniform sampler2D uPlayaNor;
  varying vec3 vWPos;
  varying vec3 vFarNormal;
  vec3 tNormalW;
`;

const COLOR_FRAG = /* glsl */`
  {
    vec2 p = vWPos.xz;
    float dist = length(vWPos - cameraPosition);
    #ifdef TERRAIN_FAR
      vec3 nW = normalize(vFarNormal);
      float lat = ${LAT_RANGE.toFixed(1)};
      float playa = 0.0;
    #else
      vec4 info = texture2D(uInfoTex, (p + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)} + ${(0.5 / N).toFixed(8)});
      vec3 nW = vec3(info.r * 2.0 - 1.0, 0.0, info.g * 2.0 - 1.0);
      nW.y = sqrt(max(0.0, 1.0 - dot(nW.xz, nW.xz)));
      float lat = info.b * ${LAT_RANGE.toFixed(1)};
      float playa = info.a;
    #endif

    vec4 nz1 = texture2D(uNoiseTex, p / 330.0);
    vec4 nz3 = texture2D(uNoiseTex, p / 19.0 + 0.11);
    float farMix = smoothstep(18.0, 120.0, dist);

    // --- sand: fine tiling up close, a large rotated tiling in the distance
    vec2 pr = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8);
    vec3 sandB = texture2D(uSandDiff, pr / 37.0).rgb;
    #ifdef TERRAIN_FAR
      vec3 sand = sandB;
      vec2 dN = vec2(0.0);
    #else
      vec3 sand = mix(texture2D(uSandDiff, p / 4.6).rgb, sandB, farMix);
      vec2 dN = (texture2D(uSandNor, p / 4.6).xy - 0.5) * (1.0 - farMix);
    #endif
    vec3 tintPale = vec3(1.38, 1.35, 1.27), tintRed = vec3(1.34, 1.14, 0.95);
    sand *= mix(tintPale, tintRed, smoothstep(0.3, 0.75, nz1.r * 0.65 + nz3.a * 0.35));
    sand *= 0.78 + 0.44 * nz1.a;
    vec3 col = sand;

    #ifndef TERRAIN_FAR
    // --- dry lake bed
    if (playa > 0.003) {
      float pw = smoothstep(0.25, 0.8, playa + (nz3.b - 0.5) * 0.35);
      vec3 pl = texture2D(uPlayaDiff, p / 7.5).rgb * vec3(1.12, 1.1, 1.06) * (0.9 + 0.2 * nz1.g);
      col = mix(col, pl, pw);
      dN = mix(dN, (texture2D(uPlayaNor, p / 7.5).xy - 0.5) * (1.0 - farMix), pw);
    }
    #endif

    // --- rock on steep ground, with sedimentary banding
    float slope = 1.0 - nW.y;
    float rockW = smoothstep(0.16, 0.36, slope + (nz3.b - 0.5) * 0.12);
    if (rockW > 0.003) {
      vec2 suv = abs(nW.x) > abs(nW.z) ? vWPos.zy : vWPos.xy;
      vec3 rock = mix(texture2D(uRockDiff, p / 9.0).rgb, texture2D(uRockDiff, suv / 11.0).rgb, smoothstep(0.3, 0.6, slope));
      vec4 band = texture2D(uNoiseTex, vec2(0.37, (vWPos.y + 5.0 * nz1.g + 1.5 * nz3.r) / 46.0));
      vec3 strata = mix(vec3(1.12, 0.8, 0.6), vec3(1.25, 1.1, 0.92), smoothstep(0.35, 0.65, band.r));
      strata *= 0.8 + 0.4 * band.a;
      col = mix(col, rock * strata * 1.08, rockW);
      dN *= 1.0 + rockW;
    }

    #ifndef TERRAIN_FAR
    // --- the racing surface: packed dirt, wheel ruts, loose silt at the edges
    float latN = lat + (nz3.r - 0.5) * 3.0 + (nz3.g - 0.5) * 1.5;
    float trackW = 1.0 - smoothstep(${(TRACK_HALF_WIDTH - 1.6).toFixed(2)}, ${(TRACK_HALF_WIDTH + 1.2).toFixed(2)}, latN);
    if (trackW > 0.003) {
      vec3 tr = texture2D(uTrackDiff, p / 5.2).rgb;
      tr *= vec3(1.06, 0.93, 0.8) * (0.84 + 0.28 * nz1.b);
      float rut = exp(-(lat - 1.05) * (lat - 1.05) / 0.22) * (0.5 + 0.7 * nz3.g);
      float rut2 = exp(-(lat - 3.4) * (lat - 3.4) / 1.6) * nz3.b * 0.7;
      float crown = exp(-lat * lat / 0.12) * 0.5;
      tr *= 1.0 - 0.36 * clamp(rut + rut2, 0.0, 1.0) + 0.1 * crown;
      tr = mix(tr, sand * 1.12, smoothstep(${(TRACK_HALF_WIDTH - 3.2).toFixed(2)}, ${(TRACK_HALF_WIDTH + 0.5).toFixed(2)}, latN) * 0.75);
      float tw = trackW * mix(0.92, 0.55, playa);
      col = mix(col, tr, tw);
      dN = mix(dN, (texture2D(uTrackNor, p / 5.2).xy - 0.5) * (1.0 - farMix), tw);
    }
    #endif

    col *= 0.93 + 0.14 * nz3.a;
    tNormalW = normalize(nW + vec3(dN.x, 0.0, dN.y) * 1.5);
    diffuseColor.rgb = col;
  }
`;

function terrainMaterial(uniforms, far) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.defines = far ? { TERRAIN_FAR: 1 } : {};
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float aLevel;
        uniform vec2 uOrigins[${LEVELS}];
        uniform highp sampler2D uHeightTex;
        varying vec3 vWPos;
        varying vec3 vFarNormal;`)
      .replace('#include <begin_vertex>', far
        ? /* glsl */`vec3 transformed = vec3(position); vWPos = position; vFarNormal = normal;`
        : /* glsl */`
        int lvI = int(aLevel + 0.5);
        float cs = ${CELL.toFixed(4)} * exp2(aLevel);
        vec2 wxz = uOrigins[lvI] + position.xz * cs;
        ivec2 tc = clamp(ivec2(floor((wxz + ${HALF.toFixed(1)}) / ${CELL.toFixed(4)} + 0.5)), ivec2(0), ivec2(${N - 1}));
        float hgt = texelFetch(uHeightTex, tc, 0).r;
        // Sink what a finer level already covers (keeping a one-cell overlap) and anything outside
        // the height map: those triangles end up hidden below the surface, so no discard is needed.
        if (lvI > 0) {
          vec2 dd = abs(wxz - uOrigins[lvI - 1]);
          if (max(dd.x, dd.y) < ${(GRID / 4 - 1.5).toFixed(1)} * cs) hgt -= 600.0;
        }
        if (max(abs(wxz.x), abs(wxz.y)) > ${(HALF - 2 * CELL).toFixed(2)}) hgt -= 600.0;
        vec3 transformed = vec3(wxz.x, hgt, wxz.y);
        vWPos = transformed; vFarNormal = vec3(0.0, 1.0, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON_FRAG_PARS)
      .replace('#include <map_fragment>', COLOR_FRAG)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => (far ? 'terrain-far' : 'terrain-near');
  return addSkyAmbient(mat, { noLightMap: far });
}

export function createTerrainMesh(terrain, tex, renderer) {
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const heightTex = new THREE.DataTexture(terrain.height, N, N, THREE.RedFormat, THREE.FloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.NearestFilter;
  heightTex.needsUpdate = true;

  const infoTex = new THREE.DataTexture(terrain.info, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  infoTex.minFilter = THREE.LinearMipmapLinearFilter;
  infoTex.magFilter = THREE.LinearFilter;
  infoTex.generateMipmaps = true;
  infoTex.anisotropy = maxAniso;
  infoTex.needsUpdate = true;

  // baked sun visibility + ambient occlusion (see Terrain.bakeLight)
  const lightTex = new THREE.DataTexture(terrain.light, LN, LN, THREE.RGFormat, THREE.UnsignedByteType);
  lightTex.minFilter = THREE.LinearMipmapLinearFilter;
  lightTex.magFilter = THREE.LinearFilter;
  lightTex.generateMipmaps = true;
  lightTex.needsUpdate = true;
  lightUniforms.uLightTex.value = lightTex;

  const origins = [];
  for (let i = 0; i < LEVELS; i++) origins.push(new THREE.Vector2());

  const uniforms = {
    uHeightTex: { value: heightTex },
    uInfoTex: { value: infoTex },
    uNoiseTex: { value: makeNoiseTexture() },
    uSandDiff: { value: tex.sandDiff }, uSandNor: { value: tex.sandNor },
    uTrackDiff: { value: tex.trackDiff }, uTrackNor: { value: tex.trackNor },
    uRockDiff: { value: tex.rockDiff },
    uPlayaDiff: { value: tex.playaDiff }, uPlayaNor: { value: tex.playaNor },
    uOrigins: { value: origins },
  };

  // ---- clipmap geometry: LEVELS stacked grids, level index as an attribute
  const V = GRID + 1;
  const vertsPer = V * V;
  const pos = new Float32Array(vertsPer * LEVELS * 3);
  const nor = new Float32Array(vertsPer * LEVELS * 3);
  const lev = new Float32Array(vertsPer * LEVELS);
  const idx = new Uint32Array(GRID * GRID * 6 * LEVELS);
  let pi = 0, ii = 0;
  for (let l = 0; l < LEVELS; l++) {
    const base = l * vertsPer;
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      pos[pi * 3] = i - GRID / 2; pos[pi * 3 + 1] = 0; pos[pi * 3 + 2] = j - GRID / 2;
      nor[pi * 3 + 1] = 1;
      lev[pi] = l;
      pi++;
    }
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = base + j * V + i, b = a + 1, c = a + V, d = c + 1;
      idx[ii++] = a; idx[ii++] = c; idx[ii++] = b;
      idx[ii++] = b; idx[ii++] = c; idx[ii++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('aLevel', new THREE.BufferAttribute(lev, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  const mesh = new THREE.Mesh(geo, terrainMaterial(uniforms, false));
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;          // after the opaque props, so they occlude it

  // ---- far field
  const FAR_CELL = 96, FAR_HALF = 7200;
  const FN = Math.round((2 * FAR_HALF) / FAR_CELL) + 1;
  const fpos = new Float32Array(FN * FN * 3);
  const inner = HALF - 96;
  for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
    const x = -FAR_HALF + i * FAR_CELL, z = -FAR_HALF + j * FAR_CELL;
    let h = terrain.farHeight(x, z);
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m < HALF) h -= 3.5;
    const o = (j * FN + i) * 3;
    fpos[o] = x; fpos[o + 1] = h; fpos[o + 2] = z;
  }
  const fidx = [];
  for (let j = 0; j < FN - 1; j++) for (let i = 0; i < FN - 1; i++) {
    const x = -FAR_HALF + (i + 0.5) * FAR_CELL, z = -FAR_HALF + (j + 0.5) * FAR_CELL;
    if (Math.max(Math.abs(x), Math.abs(z)) < inner) continue;
    const a = j * FN + i, b = a + 1, c = a + FN, d = c + 1;
    fidx.push(a, c, b, b, c, d);
  }
  const fgeo = new THREE.BufferGeometry();
  fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  fgeo.setIndex(fidx);
  fgeo.computeVertexNormals();
  const farMesh = new THREE.Mesh(fgeo, terrainMaterial(uniforms, true));
  farMesh.frustumCulled = false;
  farMesh.receiveShadow = false;
  farMesh.renderOrder = 3;

  function update(camPos) {
    for (let l = 0; l < LEVELS; l++) {
      const snap = CELL * Math.pow(2, l) * 2;
      origins[l].set(Math.round(camPos.x / snap) * snap, Math.round(camPos.z / snap) * snap);
    }
  }

  return { mesh, farMesh, update, uniforms };
}
