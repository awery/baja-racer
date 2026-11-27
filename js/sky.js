// Sky, sun and atmosphere. The sky is a CC0 photographic HDRI (Poly Haven): a low-res HDR drives
// image-based lighting, a tone-mapped 4k JPG is the visible backdrop, and a directional light
// aligned with the sun in the photo casts the shadows.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

// Direction towards the sun, measured from the HDRI
export const SUN_DIR = new THREE.Vector3(0.536, 0.74, 0.407).normalize();
export const HAZE_COLOR = new THREE.Color(0xa9bdd6);

export async function setupSky(scene, renderer) {
  const [hdr, bg] = await Promise.all([
    new HDRLoader().loadAsync('assets/sky/sky_1k.hdr'),
    new THREE.TextureLoader().loadAsync('assets/sky/sky_4k.jpg'),
  ]);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  bg.mapping = THREE.EquirectangularReflectionMapping;
  bg.colorSpace = THREE.SRGBColorSpace;
  bg.anisotropy = 4;
  scene.environment = hdr;
  scene.environmentIntensity = 0.8;
  scene.background = bg;
  scene.fog = new THREE.FogExp2(HAZE_COLOR, 0.00021);

  const sun = new THREE.DirectionalLight(0xfff1dc, 3.3);
  sun.castShadow = true;
  const MAP = 2048;
  sun.shadow.mapSize.set(MAP, MAP);
  const R = 46;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 700 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  const texel = (2 * R) / MAP;
  const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3();
  _m.lookAt(SUN_DIR, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  _inv.copy(_m).invert();

  // Keep the shadow frustum centred on `focus`, snapped to shadow texels to avoid shimmering
  function update(focus) {
    _v.copy(focus).applyMatrix4(_inv);
    _v.x = Math.round(_v.x / texel) * texel;
    _v.y = Math.round(_v.y / texel) * texel;
    _v.applyMatrix4(_m);
    sun.target.position.copy(_v);
    sun.position.copy(_v).addScaledVector(SUN_DIR, 350);
    sun.target.updateMatrixWorld();
  }
  update(new THREE.Vector3());
  return { sun, update };
}
