// Blowing dust in a dust storm: big soft sheets of dust streaming past downwind, low over the
// ground, all round the camera. One instanced draw of camera-facing quads; each sheet's place is
// worked out in the vertex shader, carried by the wind and wrapped round a box that follows the
// camera, so there is nothing to update but the clock. Sheets fade out near the box's edge (where
// they wrap) and close to the camera (where one would fill the screen and cost the most).
// `blowing` in the lighting preset: { count, alpha }; nothing at all without it.
import * as THREE from 'three';
import { puffTexture } from './particles.js';

const WIND = new THREE.Vector2(0.5, 0.2).normalize();
const R = 200;                 // half the box round the camera (m)

export function createBlowingDust(lightDef) {
  const group = new THREE.Group();
  const cfg = lightDef.blowing;
  if (!cfg) return { group, update() {} };
  const N = cfg.count;
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('uv', quad.attributes.uv);
  const a = new Float32Array(N * 4), b = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    a.set([(Math.random() * 2 - 1) * R, Math.random() * 16, (Math.random() * 2 - 1) * R, 14 + Math.random() * 22], i * 4);
    b.set([0.8 + Math.random() * 0.5, Math.random() * 6.28, 0.5 + Math.random() * 0.5, Math.random()], i * 4);
  }
  g.setAttribute('aSheet', new THREE.InstancedBufferAttribute(a, 4));     // x, height, z, size
  g.setAttribute('aVar', new THREE.InstancedBufferAttribute(b, 4));       // speed factor, rotation, alpha, tint
  g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uMap: { value: puffTexture() }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
      uWind: { value: WIND.clone().multiplyScalar(13) }, uAlpha: { value: cfg.alpha },
      uLit: { value: new THREE.Color().fromArray(lightDef.dustLit) }, uShade: { value: new THREE.Color().fromArray(lightDef.dustShade) },
    }]),
    vertexShader: /* glsl */`
      attribute vec4 aSheet; attribute vec4 aVar;
      uniform float uTime; uniform vec3 uCam; uniform vec2 uWind;
      varying vec2 vUv; varying float vAlpha; varying float vTint;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv; vTint = aVar.w;
        vec2 p = aSheet.xz + uWind * aVar.x * uTime;
        p = mod(p - uCam.xz + ${R.toFixed(1)}, ${(2 * R).toFixed(1)}) - ${R.toFixed(1)};      // round the camera
        float edge = 1.0 - smoothstep(${(0.7 * R).toFixed(1)}, ${R.toFixed(1)}, max(abs(p.x), abs(p.y)));
        float near = smoothstep(14.0, 40.0, length(p));
        vAlpha = aVar.z * edge * near;
        // low over the ground, where they cross it (above the horizon they would match the haze)
        vec3 w = vec3(p.x + uCam.x, uCam.y - 3.5 + aSheet.y * 0.35 + aSheet.w * 0.18, p.y + uCam.z);
        float c = cos(0.25 * sin(aVar.y + uTime * 0.05)), s = sin(0.25 * sin(aVar.y + uTime * 0.05));   // a little tilt
        vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aSheet.w * vec2(2.4, 0.8);         // drawn out along the wind
        vec4 mvPosition = viewMatrix * vec4(w, 1.0);
        mvPosition.xy += corner;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap; uniform float uAlpha; uniform vec3 uLit; uniform vec3 uShade;
      varying vec2 vUv; varying float vAlpha; varying float vTint;
      #include <fog_pars_fragment>
      void main() {
        float a = texture2D(uMap, vUv).a * vAlpha * uAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(uShade, uLit, 0.55 + 0.3 * vTint + 0.15 * vUv.y), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 11;
  group.add(mesh);
  const update = (dt, camera) => {
    mat.uniforms.uTime.value += dt;
    mat.uniforms.uCam.value.copy(camera.position);
  };
  return { group, update };
}
