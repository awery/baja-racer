// Terrain rendering.
//  - Near field: a camera-centred geometry clipmap (nested grids of doubling cell size) displaced on
//    the GPU from the height texture, shaded per pixel from the normal/info texture.
//  - Far field: a static low-resolution mesh of the surrounding mountains.
import * as THREE from 'three';
import { N, LAT_RANGE, LN, SN, WATER_MAX, world } from './terrain.js';
import { TRACK_HALF_WIDTH, PAVED_HALF_WIDTH } from './track.js';
import { addSkyAmbient, lightUniforms, detailNoise } from './lighting.js';

// The far field: a static mesh of the landscape's formula (Terrain.farHeight) on a grid of FAR_CELL
// metres out to FAR_HALF. farSurface() is that mesh's height anywhere, for things set on it.
export const FAR_CELL = 96, FAR_HALF = 7200;
const FN = Math.round((2 * FAR_HALF) / FAR_CELL) + 1;
// the far grid's heights, worked out once per course
function farGrid(terrain) {
  if (terrain._farGrid) return terrain._farGrid;
  const g = new Float32Array(FN * FN);
  for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) g[j * FN + i] = terrain.farHeight(-FAR_HALF + i * FAR_CELL, -FAR_HALF + j * FAR_CELL);
  return (terrain._farGrid = g);
}
export function farSurface(terrain) {
  const g = farGrid(terrain), at = (i, j) => g[Math.min(FN - 1, Math.max(0, j)) * FN + Math.min(FN - 1, Math.max(0, i))];
  return (x, z) => {
    const fx = (x + FAR_HALF) / FAR_CELL, fz = (z + FAR_HALF) / FAR_CELL, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    // the two triangles of each cell, split as the mesh is (corners a = (i, j), b = (i+1, j), c = (i, j+1), d)
    if (u + v <= 1) { const a = at(i, j); return a + (at(i + 1, j) - a) * u + (at(i, j + 1) - a) * v; }
    const d = at(i + 1, j + 1); return d + (at(i, j + 1) - d) * (1 - u) + (at(i + 1, j) - d) * (1 - v);
  };
}

// How much sand lies on the tarmac at a point `lat` metres from the centreline (GLSL, 0..1): along
// the edges, and in thin drifts across the road here and there. nz1 and nz3 are the noise texture
// read at p / 330 and p / 19 + 0.11. The road markings use the same formula (scenery.js), so the
// sand that hides the asphalt hides its paint too.
export const tarmacSand = (lat) => `min(1.0, smoothstep(${(PAVED_HALF_WIDTH - 1.9).toFixed(2)}, ${(PAVED_HALF_WIDTH + 0.1).toFixed(2)}, ${lat} + (nz3.a - 0.5) * 2.2) * 0.75 + smoothstep(0.62, 0.8, nz1.g * 0.5 + nz3.a * 0.5) * 0.5)`;

const GRID = 128;      // cells per side in each clipmap level
const LEVELS = 6;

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
  float tWet;                 // how wet and shiny this point is (mud)
  #ifdef SURFACES
    uniform sampler2D uSurfTex;
  #endif
`;

// (a function: the map's size is only known once the course's Terrain exists)
const colorFrag = (HALF) => /* glsl */`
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

    // --- how much of this point is dry lake bed (decided first: where it is all lake bed, the
    // sand textures are not needed and are not read)
    float pw = 0.0;
    #ifndef TERRAIN_FAR
      if (playa > 0.003) pw = smoothstep(0.25, 0.8, playa + (nz3.b - 0.5) * 0.35);
    #endif

    // --- sand: fine tiling up close, a large rotated tiling in the distance
    vec3 sandB = vec3(0.56, 0.44, 0.31), sand = vec3(0.72, 0.58, 0.42);
    vec2 dN = vec2(0.0);
    if (pw < 0.995) {
      vec2 pr = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8);
      sandB = texture2D(uSandDiff, pr / 37.0).rgb;
      #ifdef TERRAIN_FAR
        sand = sandB;
      #else
        sand = mix(texture2D(uSandDiff, p / 4.6).rgb, sandB, farMix);
        dN = (texture2D(uSandNor, p / 4.6).xy - 0.5) * (1.0 - farMix);
      #endif
      vec3 tintPale = vec3(1.38, 1.35, 1.27), tintRed = vec3(1.34, 1.14, 0.95);
      sand *= mix(tintPale, tintRed, smoothstep(0.3, 0.75, nz1.r * 0.65 + nz3.a * 0.35));
      sand *= 0.78 + 0.44 * nz1.a;
    }
    vec3 col = sand;

    #ifndef TERRAIN_FAR
    // --- dry lake bed
    if (pw > 0.0) {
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

    tWet = 0.0;
    #ifdef SURFACES
    {
      // soft sand, mud and water (terrain.surf): r = sand, g = mud, b = water depth
      vec4 sf = texture2D(uSurfTex, (p + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)});
      #ifdef PAVED
      // tarmac (sf.a: the paved stretches; its width comes from the distance to the centreline):
      // old, sun-bleached asphalt. Its grain is one more read of the noise, close up; darker
      // where the wheels run, cracks sealed with tar, sand blown over its edges and in drifts, a
      // broken edge and a ragged end. Drawn before the soft sand, which lies on top of it.
      if (sf.a > 0.003) {
        float along = smoothstep(0.3, 0.7, sf.a + (nz3.r - 0.5) * 0.45);
        float aw = along * (1.0 - smoothstep(-0.1, 0.1, lat + (nz3.g - 0.5) * 0.7 + (nz3.b - 0.5) * 0.3 - ${PAVED_HALF_WIDTH.toFixed(2)}));
        if (aw > 0.003) {
          vec4 gr = texture2D(uNoiseTex, p / 0.83 + 0.37);
          float nearA = 1.0 - smoothstep(25.0, 70.0, dist);
          vec3 asph = vec3(0.172, 0.165, 0.155) * (0.84 + 0.3 * nz1.b) * (0.86 + 0.28 * mix(0.5, gr.b, nearA));
          // each lane's two wheel paths, polished darker, and the oil down its middle
          float lane = abs(lat - ${(PAVED_HALF_WIDTH * 0.37).toFixed(2)});
          asph *= 1.0 - 0.1 * exp(-(lane - 0.9) * (lane - 0.9) / 0.1) - 0.06 * exp(-lane * lane / 0.05);
          // tar in the cracks: a contour line of the noise, which meanders, in the stretches that have cracked
          float cw = 0.0035 + 0.0005 * dist;
          float crack = (1.0 - smoothstep(0.0, cw, abs(nz3.b - 0.5 + (gr.a - 0.5) * 0.015))) * smoothstep(0.42, 0.6, nz1.r);
          asph *= 1.0 - 0.36 * crack * nearA;
          float drift = ${tarmacSand('lat')};
          asph = mix(asph, sand * 0.9, drift * 0.85);
          col = mix(col, asph, aw);
          dN = mix(dN, (gr.xy - 0.5) * 0.22 * nearA, aw);
          tWet = aw * 0.05 * (1.0 - drift);
        }
      }
      #endif
      float sandW = smoothstep(0.15, 0.5, sf.r + (nz3.r - 0.5) * 0.3);
      if (sandW > 0.003) {
        // blown sand: one fine, even colour (no stones, no ruts) with wind ripples a hand's width
        // apart, which fade out before they would shimmer in the distance
        float ph = (p.x * 0.94 + p.y * 0.34) * 23.0 + nz3.r * 9.0 + nz1.g * 28.0;
        float near = 1.0 - smoothstep(9.0, 32.0, dist);
        vec3 dune = vec3(0.5, 0.355, 0.195) * (0.9 + 0.2 * nz1.a) * (0.95 + 0.1 * nz3.a) * (1.0 + 0.05 * sin(ph) * near);
        col = mix(col, dune, sandW);
        dN = mix(dN, vec2(0.94, 0.34) * cos(ph) * 0.07 * near, sandW);
      }
      float mudW = smoothstep(0.25, 0.7, sf.g + (nz3.g - 0.5) * 0.6);
      if (mudW > 0.003) {
        vec3 mud = texture2D(uTrackDiff, p / 3.1).rgb * vec3(0.4, 0.29, 0.2) * (0.7 + 0.6 * nz3.b);
        col = mix(col, mud, mudW);
        tWet = max(tWet, mudW * (0.5 + 0.5 * nz3.a));
      }
      // the bed of a pool: darker the deeper it lies
      float depth = sf.b * ${WATER_MAX.toFixed(2)};
      col *= mix(1.0, 0.5, smoothstep(0.0, 0.35, depth)) * mix(1.0, 0.82, smoothstep(0.0, 0.02, depth));
    }
    #endif
    col *= 0.93 + 0.14 * nz3.a;
    tNormalW = normalize(nW + vec3(dN.x, 0.0, dN.y) * 1.5);
    diffuseColor.rgb = col;
  }
`;

function terrainMaterial(uniforms, far, surfaces, paved) {
  const { cell: CELL, half: HALF } = world;
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.defines = far ? { TERRAIN_FAR: 1 } : surfaces ? (paved ? { SURFACES: 1, PAVED: 1 } : { SURFACES: 1 }) : {};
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
      .replace('#include <map_fragment>', colorFrag(HALF))
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);')
      // wet ground shines: a sun glint and a sheen of sky towards grazing angles. No glint in
      // the shade: three.js's light loop leaves the sun's colour in directLight, already dimmed by
      // the shadow map (the sun is the last light it goes through); the baked shade is added here
      // (bakedLight: addSkyAmbient has read it just before).
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        #if defined( SURFACES ) && NUM_DIR_LIGHTS > 0
        if (tWet > 0.01) {
          vec3 hv = normalize(directionalLights[0].direction + geometryViewDir);
          float glint = pow(max(dot(normal, hv), 0.0), 220.0) * 1.1;
          float sheen = pow(1.0 - max(dot(normal, geometryViewDir), 0.0), 4.0);
          reflectedLight.indirectDiffuse += tWet * (directLight.color * bakedLight.r * glint + uSkyAmb * (0.04 + 0.32 * sheen));
        }
        #endif`);
  };
  mat.customProgramCacheKey = () => (far ? 'terrain-far' : surfaces ? (paved ? 'terrain-near-paved' : 'terrain-near-surf') : 'terrain-near');
  return addSkyAmbient(mat, { noLightMap: far, ground: true });
}

export function createTerrainMesh(terrain, tex, renderer) {
  const CELL = terrain.cell, HALF = terrain.half;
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
    uNoiseTex: { value: detailNoise() },
    uSandDiff: { value: tex.sandDiff }, uSandNor: { value: tex.sandNor },
    uTrackDiff: { value: tex.trackDiff }, uTrackNor: { value: tex.trackNor },
    uRockDiff: { value: tex.rockDiff },
    uPlayaDiff: { value: tex.playaDiff }, uPlayaNor: { value: tex.playaNor },
    uOrigins: { value: origins },
  };
  // soft sand / mud / water depth, where the course has any
  let surfTex = null;
  if (terrain.surf) {
    surfTex = new THREE.DataTexture(terrain.surf, SN, SN, THREE.RGBAFormat, THREE.UnsignedByteType);
    surfTex.minFilter = THREE.LinearMipmapLinearFilter; surfTex.magFilter = THREE.LinearFilter;
    surfTex.generateMipmaps = true; surfTex.needsUpdate = true;
    uniforms.uSurfTex = { value: surfTex };
  }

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

  const mesh = new THREE.Mesh(geo, terrainMaterial(uniforms, false, !!surfTex, !!terrain.track.paved));
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;          // after the opaque props, so they occlude it

  // ---- far field
  const fpos = new Float32Array(FN * FN * 3), grid = farGrid(terrain);
  const inner = HALF - 96;
  for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
    const x = -FAR_HALF + i * FAR_CELL, z = -FAR_HALF + j * FAR_CELL;
    let h = grid[j * FN + i];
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

  return { mesh, farMesh, update, uniforms, surfTex };
}
