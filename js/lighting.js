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
        reflectedLight.directDiffuse *= baked.r;
        float hemi = 0.5 + 0.5 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        reflectedLight.indirectDiffuse += mix(uGroundAmb, uSkyAmb, hemi) * baked.g * BRDF_Lambert(diffuseColor.rgb);
      }`);
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// For PBR materials on the truck: scale direct sunlight by the baked visibility at the truck
export function addSunVisibility(material) {
  const prev = material.onBeforeCompile;
  const key = (material.customProgramCacheKey ? material.customProgramCacheKey() : '') + '|sunvis';
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uSunVis = lightUniforms.uSunVis;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSunVis;')
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        reflectedLight.directDiffuse *= uSunVis;
        reflectedLight.directSpecular *= uSunVis;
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
