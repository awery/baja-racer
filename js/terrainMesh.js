// Terrain rendering.
//  - Near field: a camera-centred geometry clipmap (nested grids of doubling cell size) displaced on
//    the GPU from the height texture, shaded per pixel from the normal/info texture.
//  - Far field: a static low-resolution mesh of the surrounding mountains.
import * as THREE from 'three';
import { N, CELL, HALF, LAT_RANGE } from './terrain.js';
import { TRACK_HALF_WIDTH } from './track.js';
import { Noise2D } from './noise.js';

const GRID = 256;      // cells per side in each clipmap level
const LEVELS = 5;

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
  uniform sampler2D uRockDiff; uniform sampler2D uRockNor;
  uniform sampler2D uPlayaDiff; uniform sampler2D uPlayaNor;
  uniform vec2 uOrigins[${LEVELS}];
  varying vec3 vWPos;
  varying float vLevel;
  varying vec3 vFarNormal;
  vec3 tNormalW;
  float tRough;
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
      // drop parts covered by a finer level / outside the height map
      if (abs(p.x) > ${(HALF - CELL).toFixed(2)} || abs(p.y) > ${(HALF - CELL).toFixed(2)}) discard;
      int lv = int(vLevel + 0.5);
      if (lv > 0) {
        float halfFine = ${(GRID / 2 - 2).toFixed(1)} * ${CELL.toFixed(4)} * exp2(float(lv - 1));
        vec2 dd = abs(p - uOrigins[lv - 1]);
        if (dd.x < halfFine && dd.y < halfFine) discard;
      }
      vec4 info = texture2D(uInfoTex, (p + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)} + ${(0.5 / N).toFixed(8)});
      vec3 nW = vec3(info.r * 2.0 - 1.0, 0.0, info.g * 2.0 - 1.0);
      nW.y = sqrt(max(0.0, 1.0 - dot(nW.xz, nW.xz)));
      float lat = info.b * ${LAT_RANGE.toFixed(1)};
      float playa = info.a;
    #endif

    vec4 nz1 = texture2D(uNoiseTex, p / 330.0);
    vec4 nz2 = texture2D(uNoiseTex, p / 71.0 + 0.37);
    vec4 nz3 = texture2D(uNoiseTex, p / 13.0 + 0.11);
    float farMix = smoothstep(18.0, 120.0, dist);

    // --- sand
    vec3 sandA = texture2D(uSandDiff, p / 4.6).rgb;
    vec3 sandB = texture2D(uSandDiff, p * mat2(0.8, 0.6, -0.6, 0.8) / 37.0).rgb;
    vec3 sand = mix(sandA, sandB, farMix);
    vec3 tintPale = vec3(1.38, 1.35, 1.27), tintRed = vec3(1.34, 1.14, 0.95);
    sand *= mix(tintPale, tintRed, smoothstep(0.3, 0.75, nz1.r * 0.6 + nz2.g * 0.4));
    sand *= 0.78 + 0.44 * nz1.a;
    vec2 dN = (texture2D(uSandNor, p / 4.6).xy - 0.5) * (1.0 - farMix) + (texture2D(uSandNor, p * mat2(0.8, 0.6, -0.6, 0.8) / 37.0).xy - 0.5) * farMix;
    vec3 col = sand;
    float rough = 0.94;

    // --- dry lake bed
    if (playa > 0.003) {
      float pw = smoothstep(0.25, 0.8, playa + (nz2.b - 0.5) * 0.35);
      vec3 pl = mix(texture2D(uPlayaDiff, p / 6.5).rgb, texture2D(uPlayaDiff, p / 41.0).rgb, farMix) * vec3(1.12, 1.1, 1.06) * (0.9 + 0.2 * nz1.g);
      vec2 pN = (texture2D(uPlayaNor, p / 6.5).xy - 0.5) * (1.0 - farMix);
      col = mix(col, pl, pw);
      dN = mix(dN, pN, pw);
      rough = mix(rough, 0.86, pw);
    }

    // --- rock on steep ground, with sedimentary banding
    float slope = 1.0 - nW.y;
    float rockW = smoothstep(0.16, 0.36, slope + (nz3.b - 0.5) * 0.12);
    if (rockW > 0.003) {
      vec3 ax = abs(nW);
      float bx = ax.x / (ax.x + ax.z + 1e-4);
      vec3 rSide = mix(texture2D(uRockDiff, vWPos.xy / 11.0).rgb, texture2D(uRockDiff, vWPos.zy / 11.0).rgb, bx);
      vec3 rTop = texture2D(uRockDiff, p / 9.0).rgb;
      vec3 rock = mix(rTop, rSide, smoothstep(0.3, 0.6, slope));
      float band = texture2D(uNoiseTex, vec2(0.37, (vWPos.y + 5.0 * nz1.g + 1.5 * nz3.r) / 46.0)).r;
      float band2 = texture2D(uNoiseTex, vec2(0.71, (vWPos.y + 3.0 * nz2.r) / 9.0)).g;
      vec3 strata = mix(vec3(1.12, 0.8, 0.6), vec3(1.25, 1.1, 0.92), smoothstep(0.35, 0.65, band));
      strata *= 0.82 + 0.36 * band2;
      rock *= strata * 1.08;
      col = mix(col, rock, rockW);
      dN = mix(dN, (texture2D(uRockNor, p / 9.0).xy - 0.5) * 1.6, rockW);
      rough = mix(rough, 0.9, rockW);
    }

    // --- the racing surface: packed dirt, wheel ruts, scuffed edges
    float latN = lat + (nz3.r - 0.5) * 3.0 + (nz2.r - 0.5) * 1.5;
    float trackW = 1.0 - smoothstep(${(TRACK_HALF_WIDTH - 1.6).toFixed(2)}, ${(TRACK_HALF_WIDTH + 1.2).toFixed(2)}, latN);
    if (trackW > 0.003) {
      vec3 tr = mix(texture2D(uTrackDiff, p / 5.2).rgb, texture2D(uTrackDiff, p / 31.0).rgb, farMix * 0.85);
      tr *= vec3(1.22, 1.14, 1.04) * (0.86 + 0.26 * nz2.a);
      float rut = exp(-(lat - 1.05) * (lat - 1.05) / 0.2) * (0.55 + 0.6 * nz3.g);
      float rut2 = exp(-(lat - 3.3) * (lat - 3.3) / 1.4) * nz2.b * 0.6;
      tr *= 1.0 - 0.3 * clamp(rut + rut2, 0.0, 1.0);
      float tw = trackW * mix(0.92, 0.55, playa);
      col = mix(col, tr, tw);
      dN = mix(dN, (texture2D(uTrackNor, p / 5.2).xy - 0.5) * (1.0 - farMix), tw);
      rough = mix(rough, 0.88, tw);
    }

    // cheap cavity darkening from the macro noise
    col *= 0.93 + 0.14 * nz3.a;

    tNormalW = normalize(nW + vec3(dN.x, 0.0, dN.y) * 1.5);
    tRough = rough;
    diffuseColor.rgb = col;
  }
`;

function terrainMaterial(uniforms, far) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.defines = far ? { TERRAIN_FAR: 1 } : {};
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float aLevel;
        uniform vec2 uOrigins[${LEVELS}];
        uniform highp sampler2D uHeightTex;
        varying vec3 vWPos;
        varying float vLevel;
        varying vec3 vFarNormal;`)
      .replace('#include <begin_vertex>', far
        ? /* glsl */`vec3 transformed = vec3(position); vWPos = position; vLevel = 0.0; vFarNormal = normal;`
        : /* glsl */`
        int lvI = int(aLevel + 0.5);
        float cs = ${CELL.toFixed(4)} * exp2(aLevel);
        vec2 wxz = uOrigins[lvI] + position.xz * cs;
        ivec2 tc = clamp(ivec2(floor((wxz + ${HALF.toFixed(1)}) / ${CELL.toFixed(4)} + 0.5)), ivec2(0), ivec2(${N - 1}));
        float hgt = texelFetch(uHeightTex, tc, 0).r;
        vec3 transformed = vec3(wxz.x, hgt, wxz.y);
        vWPos = transformed; vLevel = aLevel; vFarNormal = vec3(0.0, 1.0, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON_FRAG_PARS)
      .replace('#include <map_fragment>', COLOR_FRAG)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => (far ? 'terrain-far' : 'terrain-near');
  return mat;
}

export function createTerrainMesh(terrain, tex, renderer) {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const heightTex = new THREE.DataTexture(terrain.height, N, N, THREE.RedFormat, THREE.FloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.NearestFilter;
  heightTex.needsUpdate = true;

  const infoTex = new THREE.DataTexture(terrain.info, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  infoTex.minFilter = THREE.LinearMipmapLinearFilter;
  infoTex.magFilter = THREE.LinearFilter;
  infoTex.generateMipmaps = true;
  infoTex.anisotropy = maxAniso;
  infoTex.needsUpdate = true;

  const origins = [];
  for (let i = 0; i < LEVELS; i++) origins.push(new THREE.Vector2());

  const uniforms = {
    uHeightTex: { value: heightTex },
    uInfoTex: { value: infoTex },
    uNoiseTex: { value: makeNoiseTexture() },
    uSandDiff: { value: tex.sandDiff }, uSandNor: { value: tex.sandNor },
    uTrackDiff: { value: tex.trackDiff }, uTrackNor: { value: tex.trackNor },
    uRockDiff: { value: tex.rockDiff }, uRockNor: { value: tex.rockNor },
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
  mesh.material.side = THREE.DoubleSide;
  mesh.material.shadowSide = THREE.FrontSide;

  // ---- far field
  const FAR_CELL = 48, FAR_HALF = 7200;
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

  function update(camPos) {
    for (let l = 0; l < LEVELS; l++) {
      const snap = CELL * Math.pow(2, l) * 2;
      origins[l].set(Math.round(camPos.x / snap) * snap, Math.round(camPos.z / snap) * snap);
    }
  }

  return { mesh, farMesh, update, uniforms };
}
