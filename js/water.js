// Standing water: a flat sheet over each pool of the course (terrain.waters), drawn after the
// ground. There is no second render of the scene for reflections; the sheet reflects the sky's
// colours and the sun, shows the bed through the shallows and goes murky with depth. The depth
// comes from the terrain's surface map, so the waterline follows the ground. The sun glitters only
// where it reaches the water: not in the truck's shadow, nor in a mesa's. Wheels that drive
// through it call ripple() and rings spread from there.
import * as THREE from 'three';
import { WATER_MAX } from './terrain.js';
import { detailNoise, lightUniforms } from './lighting.js';

const RINGS = 8;

export function createWater(terrain, surfTex, preset) {
  if (!terrain.waters.length) return null;
  const sun = new THREE.Vector3().fromArray(preset.sunDir).normalize();
  const sunCol = new THREE.Vector3().fromArray(preset.sunColor).multiplyScalar(preset.sunIntensity);
  // what the water body itself sends back: silt, lit by the sky and a share of the sun
  const amb = preset.ambientSky, lit = (i) => amb[i] * 0.7 + sunCol.getComponent(i) * 0.12 * Math.max(0.2, sun.y);
  const rings = [];
  for (let i = 0; i < RINGS; i++) rings.push(new THREE.Vector4(0, 0, -100, 0));
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.lights]);
  Object.assign(uniforms, {
    uSurfTex: { value: surfTex }, uNoiseTex: { value: detailNoise() }, uLightTex: lightUniforms.uLightTex, uTime: { value: 0 },
    uSunDir: { value: sun }, uSunCol: { value: sunCol },
    uZenith: { value: new THREE.Vector3().fromArray(preset.sky.zenith) }, uHorizon: { value: new THREE.Vector3().fromArray(preset.fogColor) },
    uBody: { value: new THREE.Vector3(0.2 * lit(0), 0.16 * lit(1), 0.1 * lit(2)) },
    uFoam: { value: new THREE.Vector3(0.75 * lit(0), 0.75 * lit(1), 0.72 * lit(2)) },
    uRings: { value: rings },
  });
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, fog: true, lights: true,      // lights: for the sun's shadow map
    vertexShader: /* glsl */`
      varying vec3 vW;
      #include <fog_pars_vertex>
      #include <shadowmap_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * w;
        #endif
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uSurfTex, uNoiseTex, uLightTex; uniform float uTime;
      uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uBody, uFoam;
      uniform vec4 uRings[${RINGS}];                 // x, z, start time, strength
      varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      #include <shadowmap_pars_fragment>
      void main() {
        vec2 p = vW.xz, mapUv = (p + ${terrain.half.toFixed(1)}) / ${(2 * terrain.half).toFixed(1)};
        float sunVis = texture2D(uLightTex, mapUv).r;               // the baked shade of mesas and ridges
        float depth = texture2D(uSurfTex, mapUv).b * ${WATER_MAX.toFixed(2)};
        depth += (texture2D(uNoiseTex, p / 7.0 + uTime * vec2(0.011, 0.007)).g - 0.5) * 0.07;      // ragged, slowly lapping waterline
        if (depth <= 0.0) discard;
        // surface slope: two layers of small waves sliding over each other, plus the rings
        vec2 slope = (texture2D(uNoiseTex, p / 3.3 + uTime * vec2(0.05, 0.03)).rg - 0.5) * 0.2
                   + (texture2D(uNoiseTex, p / 1.2 - uTime * vec2(0.04, 0.07)).ba - 0.5) * 0.13;
        for (int i = 0; i < ${RINGS}; i++) {
          vec4 r = uRings[i];
          float age = uTime - r.z;
          if (r.w <= 0.0 || age > 3.5) continue;
          vec2 d = p - r.xy;
          float dist = length(d), ph = dist - age * 2.6;
          float env = r.w * exp(-age * 1.1) * smoothstep(1.8, 0.0, abs(ph)) / (1.0 + dist * 0.35);
          slope += d / (dist + 1e-3) * sin(ph * 5.0) * env;
        }
        vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        float sd = max(dot(R, uSunDir), 0.0);
        float glitter = (pow(sd, 500.0) * 6.0 + pow(sd, 30.0) * 0.12) * sunVis;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          // and the shadow map, read only where there is glitter to hide. No bias: water casts no shadow
          if (glitter > 0.001) glitter *= getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, 0.0, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
        #endif
        vec3 refl = mix(uHorizon, uZenith, pow(R.y, 0.5)) + uSunCol * glitter;
        float murk = 1.0 - exp(-depth * 3.5);                       // how much of the bed the water hides
        vec3 col = mix(uBody, refl, fres);
        float alpha = clamp(murk * 0.88 + fres, 0.0, 1.0);
        // a line of scum where it laps the bank
        float edge = smoothstep(0.045, 0.0, depth);
        col = mix(col, uFoam, edge * 0.5);
        alpha = max(alpha, edge * 0.5) * smoothstep(0.0, 0.012, depth);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const group = new THREE.Group();
  group.name = 'water';
  for (const w of terrain.waters) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0).rotateX(-Math.PI / 2), material);
    m.position.set((w.x0 + w.x1) / 2, w.level, (w.z0 + w.z1) / 2);
    m.renderOrder = 5;                               // over the ground, its shadows and tyre marks; under dust and spray
    group.add(m);
  }
  let next = 0, time = 0;
  return {
    group,
    update(dt) { time += dt; uniforms.uTime.value = time; },
    // a disturbance at (x, z): rings spread from it for a few seconds
    ripple(x, z, strength) { rings[next].set(x, z, time, strength); next = (next + 1) % RINGS; },
  };
}
