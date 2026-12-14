// Shared outdoor lighting hooks.
//
// Terrain and scenery use cheap Lambert shading plus two things injected here:
//   - a sky/ground hemisphere ambient term (instead of image-based lighting), and
//   - the baked light map: terrain sun-shadows (mesas, ridges) and ambient occlusion.
// The truck keeps full PBR; it just gets its direct sunlight dimmed when it drives into a baked
// terrain shadow (uSunVis, sampled on the CPU at the truck's position).
import * as THREE from 'three';
import { world } from './terrain.js';
import { Noise2D } from './noise.js';

// A small tiling texture of four different noises (one per channel), with mipmaps. Sampled at
// world scale it gives the ground its colour variation, boulders and the truck's dust their
// close-up grain; because it is mipmapped the detail simply averages away with distance.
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

let _noise = null;
export function detailNoise() { return _noise || (_noise = makeNoiseTexture()); }

export const lightUniforms = {
  uSkyAmb: { value: new THREE.Vector3(0.74, 0.88, 1.12) },
  uGroundAmb: { value: new THREE.Vector3(0.66, 0.53, 0.4) },
  uLightTex: { value: null },
  uSunVis: { value: 1 },
};

// three.js's light loops, split so that local lights (headlights, the start-line floodlight) can
// be told apart from the sun / moon: baked terrain shadows only block the latter. `wrap` also lets
// the local lights reach surfaces they graze - a lamp two metres up would otherwise leave flat
// ground and upright foliage almost unlit a few truck lengths away.
function lightLoops(wrap) {
  const src = THREE.ShaderChunk.lights_fragment_begin;
  let i = src.indexOf('#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )');
  if (i < 0) i = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  if (i < 0) return null;                              // unknown three.js layout: leave the shader alone
  let local = src.slice(0, i);
  if (wrap) local = local.replaceAll('RE_Direct( directLight, geometryPosition, geometryNormal,', `RE_Direct( directLight, geometryPosition, normalize( geometryNormal + directLight.direction * ${wrap.toFixed(2)} ),`);
  // Retroreflective sheeting (RETRO defined) sends a local light's light back towards the light:
  // it is seen where the eye is close to the line from the surface to the lamp, which from
  // behind the truck it is for everything its headlights reach. The lobe is wide (full within
  // about 8 degrees, gone by 20) because the camera rides several metres behind the lamps.
  local = local.replace(/RE_Direct\( directLight,[^;]*;/g, (call) => `${call}
    #ifdef RETRO
      retroLight += directLight.color * saturate( dot( geometryNormal, directLight.direction ) ) * smoothstep( 0.94, 0.9994, dot( geometryViewDir, directLight.direction ) );
    #endif`);
  return local + '\nlocalDiffuse = reflectedLight.directDiffuse; localSpecular = reflectedLight.directSpecular;\n' + src.slice(i);
}
const LOOPS_WRAPPED = lightLoops(0.6), LOOPS_PLAIN = lightLoops(0);
// The sun's shadow without the bias that keeps a surface from shading itself (see addSkyAmbient's
// `ground`). Says so if a newer three.js has renamed the bias: nothing else would, the truck would
// just float again.
const unbiased = (src, bias) => {
  if (!src.includes(bias)) console.warn(`lighting.js: no "${bias}" in three.js's shaders, shadows on the ground keep their bias`);
  return src.replaceAll(bias, '0.0');
};
const LOOPS_GROUND = unbiased(LOOPS_WRAPPED || THREE.ShaderChunk.lights_fragment_begin, 'directionalLightShadow.shadowBias');
const SHADOW_VERTEX_GROUND = unbiased(THREE.ShaderChunk.shadowmap_vertex, 'directionalLightShadows[ i ].shadowNormalBias');
const LOCAL_DECL = 'vec3 localDiffuse = vec3( 0.0 ), localSpecular = vec3( 0.0 ), retroLight = vec3( 0.0 );\n';
const splitLights = (fs, loops) => (loops
  ? fs.replace('#include <lights_fragment_begin>', LOCAL_DECL + loops)
  : fs.replace('#include <lights_fragment_begin>', LOCAL_DECL + '#include <lights_fragment_begin>'));

// opts.detail     fine world-space grain on top of the colour map (scanned boulders seen close up)
// opts.upNormal   light as if facing the sky (foliage cards)
// opts.noLightMap skip the baked light map (geometry outside the height map)
// opts.ground     receives shadows but never casts any, so it needs no shadow bias. The bias moves a
//                 shadow half a metre or more away from what casts it when the sun is low, and
//                 the truck then seems to float above the road.
// opts.retro      retroreflective (signs, reflector bands): how much more of the headlights it sends
//                 back towards them than a matt surface of its colour would scatter that way
export function addSkyAmbient(material, opts = {}) {
  const prev = material.onBeforeCompile;
  const key = (material.customProgramCacheKey ? material.customProgramCacheKey() : '') + '|sky' + (opts.upNormal ? 'U' : '') + (opts.noLightMap ? 'N' : '') + (opts.detail ? 'D' : '') + (opts.ground ? 'G' : '') + (opts.retro ? 'R' + opts.retro : '');
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    Object.assign(shader.uniforms, lightUniforms);
    if (opts.detail) shader.uniforms.uDetailTex = { value: detailNoise() };
    if (opts.ground) shader.vertexShader = shader.vertexShader.replace('#include <shadowmap_vertex>', SHADOW_VERTEX_GROUND);
    if (!opts.noLightMap) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLightUv; varying vec3 vDetailPos;')
        .replace('#include <project_vertex>', /* glsl */`
          {
            vec4 lwp = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              lwp = instanceMatrix * lwp;
            #endif
            lwp = modelMatrix * lwp;
            vLightUv = (lwp.xz + ${world.half.toFixed(1)}) / ${(2 * world.half).toFixed(1)};
            vDetailPos = lwp.xyz;
          }
          #include <project_vertex>`);
    }
    let fs = shader.fragmentShader.replace('#include <common>', /* glsl */`#include <common>${opts.retro ? `
      #define RETRO ${(opts.retro / Math.PI).toFixed(3)}` : ''}
      uniform vec3 uSkyAmb; uniform vec3 uGroundAmb; uniform sampler2D uLightTex;
      varying vec2 vLightUv; varying vec3 vDetailPos; uniform sampler2D uDetailTex;`);
    if (opts.detail) {
      fs = fs.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          vec2 duv = vDetailPos.xz + vDetailPos.y * vec2(0.37, 0.61);
          float d1 = texture2D(uDetailTex, duv / 2.3).g, d2 = texture2D(uDetailTex, duv / 0.47 + 0.3).b;
          diffuseColor.rgb *= 0.58 + 0.44 * d1 + 0.4 * d2;
        }`);
    }
    if (opts.upNormal) {
      fs = fs.replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
    }
    // (bakedLight, r = sun and g = sky, stays in scope for what a material adds after this: the terrain's glint)
    fs = fs.replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
      vec2 bakedLight = ${opts.noLightMap ? 'vec2(1.0)' : 'texture2D(uLightTex, vLightUv).rg'};
      {
        reflectedLight.directDiffuse = localDiffuse + ( reflectedLight.directDiffuse - localDiffuse ) * bakedLight.r;
        float hemi = 0.5 + 0.5 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        reflectedLight.indirectDiffuse += mix(uGroundAmb, uSkyAmb, hemi) * bakedLight.g * BRDF_Lambert(diffuseColor.rgb);
        #ifdef RETRO
          // The light crosses the sheeting's coloured layer twice, in and out, so it comes back in
          // the colour squared: deeper, and it keeps its hue through the tone mapping, which
          // bleaches bright orange to yellow. It saturates at 1.6 times that: sheeting looks as
          // bright near as far, until the beam runs out.
          reflectedLight.directDiffuse += diffuseColor.rgb * diffuseColor.rgb * 1.6 * ( 1.0 - exp( - retroLight * ( RETRO / 1.6 ) ) );
        #endif
      }`);
    shader.fragmentShader = splitLights(fs, opts.ground ? LOOPS_GROUND : LOOPS_WRAPPED);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// For PBR materials on the truck: scale direct sun / moon light by the baked visibility at the truck
export function addSunVisibility(material) {
  const prev = material.onBeforeCompile;
  const key = (material.customProgramCacheKey ? material.customProgramCacheKey() : '') + '|sunvis';
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uSunVis = lightUniforms.uSunVis;
    shader.fragmentShader = splitLights(shader.fragmentShader, LOOPS_PLAIN)
      .replace('#include <common>', '#include <common>\nuniform float uSunVis;')
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        reflectedLight.directDiffuse = localDiffuse + ( reflectedLight.directDiffuse - localDiffuse ) * uSunVis;
        reflectedLight.directSpecular = localSpecular + ( reflectedLight.directSpecular - localSpecular ) * uSunVis;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= uSunVis;
        #endif`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// Filmic tone curve + a light colour grade, applied to everything that is tone mapped.
// Must run before any material is compiled.
export function installGrading(renderer, grade, exposure) {
  const v3 = (a) => `vec3(${a.map((x) => x.toFixed(3)).join(', ')})`;
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    /* glsl */`vec3 CustomToneMapping( vec3 color ) {
      color = ACESFilmicToneMapping( color );
      float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
      color = mix( vec3( l ), color, ${grade.saturation.toFixed(3)} );
      color = mix( color, color * color * ( 3.0 - 2.0 * color ), ${grade.contrast.toFixed(3)} );
      color *= mix( ${v3(grade.shadows)}, ${v3(grade.highlights)}, smoothstep( 0.05, 0.75, l ) );
      return clamp( color, 0.0, 1.0 );
    }`);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = exposure;
}
