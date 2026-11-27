// Sky, sun and atmosphere for a lighting preset (see presets.js). The sky is a CC0 photographic
// HDRI (Poly Haven): a low-res HDR drives the truck's image-based lighting, a tone-mapped 4k JPG is
// the visible backdrop, and a directional light aligned with the sun casts the real-time shadows.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { lightUniforms } from './lighting.js';

function glareTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.04, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.3)'); g.addColorStop(0.35, 'rgba(255,255,255,0.09)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.02)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  // faint horizontal streak
  const s = ctx.createLinearGradient(0, 0, 256, 0);
  s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(0.5, 'rgba(255,255,255,0.22)'); s.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = s; ctx.fillRect(0, 125, 256, 6);
  return new THREE.CanvasTexture(c);
}

export async function setupSky(scene, renderer, preset) {
  const SUN_DIR = new THREE.Vector3().fromArray(preset.sunDir).normalize();
  const [hdr, bg] = await Promise.all([
    new HDRLoader().loadAsync(preset.hdr),
    new THREE.TextureLoader().loadAsync(preset.sky),
  ]);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  bg.mapping = THREE.EquirectangularReflectionMapping;
  bg.colorSpace = THREE.SRGBColorSpace;
  bg.anisotropy = 4;
  scene.environment = hdr;
  scene.environmentIntensity = preset.envIntensity;
  scene.background = bg;
  scene.fog = new THREE.FogExp2(new THREE.Color().fromArray(preset.fogColor), preset.fogDensity);
  lightUniforms.uSkyAmb.value.fromArray(preset.ambientSky);
  lightUniforms.uGroundAmb.value.fromArray(preset.ambientGround);

  const sun = new THREE.DirectionalLight(new THREE.Color().fromArray(preset.sunColor), preset.sunIntensity);
  sun.castShadow = true;
  const MAP = 2048;
  sun.shadow.mapSize.set(MAP, MAP);
  const R = preset.shadowRange;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  // sun glare: a big soft additive sprite far away in the sun's direction (hidden by terrain like the sun is)
  const glare = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glareTexture(), color: new THREE.Color().fromArray(preset.glare.color).multiplyScalar(preset.glare.strength),
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, transparent: true,
  }));
  const GLARE_DIST = 9000;
  glare.scale.setScalar(GLARE_DIST * preset.glare.size);
  glare.renderOrder = 20;
  scene.add(glare);

  const texel = (2 * R) / MAP;
  const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3();
  _m.lookAt(SUN_DIR, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  _inv.copy(_m).invert();
  // Description of the real-time shadow area, for the stand-in shadows that take over outside it
  const shadowArea = {
    right: new THREE.Vector3().setFromMatrixColumn(_m, 0),
    up: new THREE.Vector3().setFromMatrixColumn(_m, 1),
    center: new THREE.Vector2(),
    range: R,
  };

  // Keep the shadow frustum centred on `focus`, snapped to shadow texels to avoid shimmering
  function update(focus, camera) {
    _v.copy(focus).applyMatrix4(_inv);
    _v.x = Math.round(_v.x / texel) * texel;
    _v.y = Math.round(_v.y / texel) * texel;
    shadowArea.center.set(_v.x, _v.y);
    _v.applyMatrix4(_m);
    sun.target.position.copy(_v);
    sun.position.copy(_v).addScaledVector(SUN_DIR, 420);
    sun.target.updateMatrixWorld();
    if (camera) glare.position.copy(camera.position).addScaledVector(SUN_DIR, GLARE_DIST);
  }
  update(new THREE.Vector3());
  return { sun, update, sunDir: SUN_DIR, shadowArea, preset };
}
