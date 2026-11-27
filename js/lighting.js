// Cheap outdoor ambient for Lambert materials: a sky/ground hemisphere term injected into the
// shader. Used for the terrain and scenery so they avoid the cost of image-based lighting; only the
// truck uses full PBR with the HDR environment.
const SKY = 'vec3(0.74, 0.88, 1.12)';
const GROUND = 'vec3(0.66, 0.53, 0.4)';

export function addSkyAmbient(material, opts = {}) {
  const prev = material.onBeforeCompile;
  const key = (material.customProgramCacheKey ? material.customProgramCacheKey() : '') + '|skyamb' + (opts.upNormal ? 'U' : '');
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    let fs = shader.fragmentShader;
    if (opts.upNormal) {
      // foliage cards: light them as if they faced the sky, on both sides
      fs = fs.replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
    }
    fs = fs.replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
      {
        float hemi = 0.5 + 0.5 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        reflectedLight.indirectDiffuse += mix(${GROUND}, ${SKY}, hemi) * BRDF_Lambert(diffuseColor.rgb);
      }`);
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => key;
  return material;
}
