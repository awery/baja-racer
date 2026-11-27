// Shared outdoor lighting hooks.
//
// Terrain and scenery use cheap Lambert shading plus two things injected here:
//   - a sky/ground hemisphere ambient term (instead of image-based lighting), and
//   - the baked light map: terrain sun-shadows (mesas, ridges) and ambient occlusion.
// The truck keeps full PBR; it just gets its direct sunlight dimmed when it drives into a baked
// terrain shadow (uSunVis, sampled on the CPU at the truck's position).
import * as THREE from 'three';
import { HALF } from './terrain.js';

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
  return local + '\nlocalDiffuse = reflectedLight.directDiffuse; localSpecular = reflectedLight.directSpecular;\n' + src.slice(i);
}
const LOOPS_WRAPPED = lightLoops(0.6), LOOPS_PLAIN = lightLoops(0);
const splitLights = (fs, loops) => (loops
  ? fs.replace('#include <lights_fragment_begin>', 'vec3 localDiffuse = vec3( 0.0 ), localSpecular = vec3( 0.0 );\n' + loops)
  : fs.replace('#include <lights_fragment_begin>', 'vec3 localDiffuse = vec3( 0.0 ), localSpecular = vec3( 0.0 );\n#include <lights_fragment_begin>'));

// opts.upNormal   light as if facing the sky (foliage cards)
// opts.noLightMap skip the baked light map (geometry outside the height map)
export function addSkyAmbient(material, opts = {}) {
  const prev = material.onBeforeCompile;
  const key = (material.customProgramCacheKey ? material.customProgramCacheKey() : '') + '|sky' + (opts.upNormal ? 'U' : '') + (opts.noLightMap ? 'N' : '');
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    Object.assign(shader.uniforms, lightUniforms);
    if (!opts.noLightMap) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLightUv;')
        .replace('#include <project_vertex>', /* glsl */`
          {
            vec4 lwp = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              lwp = instanceMatrix * lwp;
            #endif
            lwp = modelMatrix * lwp;
            vLightUv = (lwp.xz + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)};
          }
          #include <project_vertex>`);
    }
    let fs = shader.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      uniform vec3 uSkyAmb; uniform vec3 uGroundAmb; uniform sampler2D uLightTex;
      varying vec2 vLightUv;`);
    if (opts.upNormal) {
      fs = fs.replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
    }
    fs = fs.replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
      {
        ${opts.noLightMap ? 'vec2 baked = vec2(1.0);' : 'vec2 baked = texture2D(uLightTex, vLightUv).rg;'}
        reflectedLight.directDiffuse = localDiffuse + ( reflectedLight.directDiffuse - localDiffuse ) * baked.r;
        float hemi = 0.5 + 0.5 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        reflectedLight.indirectDiffuse += mix(uGroundAmb, uSkyAmb, hemi) * baked.g * BRDF_Lambert(diffuseColor.rgb);
      }`);
    shader.fragmentShader = splitLights(fs, LOOPS_WRAPPED);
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
