// Scanned scenery props (Poly Haven, CC0), reduced to game size offline:
//   - assets/props/props.glb     geometry only, one named mesh per prop (wreck.glb: the wreck sites' rims
//                                and cans, built on their own so props.glb stayed as it was)
//   - assets/props/*_diff.jpg    colour with the scan's occlusion baked in, *_nor.jpg for boulders
//                                (rocks are re-baked onto the reduced meshes' own UV layout)
//   - assets/props/scrub_*       a 4x4 atlas of shrub billboards rendered from the scanned plants
//   - assets/props/props.json    sizes of each model and the layout of the shrub atlas
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DIR = 'assets/props/';
const COLOUR = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d', 'boulder_e', 'rock_a', 'rock_b', 'rock_c', 'rock_d', 'rock_e', 'rock_f',
  'tyre', 'barrel', 'barrier', 'car', 'quiver_a_trunk', 'quiver_a_leaf', 'quiver_b', 'trunk',
  'rim_a', 'rim_b', 'jerrycan_a', 'jerrycan_b', 'oiltin'];
const NORMAL = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d', 'boulder_e'];

function pixels(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

export async function loadProps(renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const tl = new THREE.TextureLoader(), il = new THREE.ImageLoader();
  const tex = {};
  const load = async (key, file, srgb) => {
    const t = await tl.loadAsync(DIR + file);
    t.flipY = false;                                   // glTF texture coordinates
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(srgb ? 4 : 2, maxAniso);
    tex[key] = t;
  };
  const [gltf, wreck, info, colImg, alphaImg] = await Promise.all([
    new GLTFLoader().loadAsync(DIR + 'props.glb'),
    new GLTFLoader().loadAsync(DIR + 'wreck.glb'),
    fetch(DIR + 'props.json').then((r) => { if (!r.ok) throw new Error('props.json: ' + r.status); return r.json(); }),
    il.loadAsync(DIR + 'scrub_diff.jpg'), il.loadAsync(DIR + 'scrub_alpha.png'),
    ...COLOUR.map((n) => load(n, n + '_diff.jpg', true)),
    ...NORMAL.map((n) => load(n + '_nor', n + '_nor.jpg', false)),
  ]);

  const geo = {};
  for (const scene of [gltf.scene, wreck.scene]) {
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry;
      g.applyMatrix4(o.matrixWorld);
      g.computeBoundingSphere();
      geo[o.name] = g;
    });
  }

  // Shrub atlas: colour and cut-out arrive as two small files and are joined here into one RGBA
  // texture. (Going through a canvas would premultiply and lose the colour under the cut-out,
  // which then shows up as dark fringes in the mipmaps.)
  const rgba = new Uint8Array(pixels(colImg).buffer), a = pixels(alphaImg);
  for (let i = 0; i < rgba.length; i += 4) rgba[i + 3] = a[i];
  const scrub = new THREE.DataTexture(rgba, colImg.width, colImg.height, THREE.RGBAFormat);
  scrub.colorSpace = THREE.SRGBColorSpace;
  scrub.generateMipmaps = true;
  scrub.minFilter = THREE.LinearMipmapLinearFilter; scrub.magFilter = THREE.LinearFilter;
  scrub.anisotropy = Math.min(4, maxAniso);
  scrub.needsUpdate = true;
  tex.scrub = scrub;

  // each atlas entry: where it sits in the texture (rows counted from the top, as the data is
  // stored) and how big the plant is in metres
  const N = info.scrubGrid;
  const scrubs = info.scrub.map((s) => {
    const w = Math.min(1, s.w + 0.05), h = Math.min(1, s.h + 0.04);
    return {
      kind: s.kind, width: s.size * w, height: s.size * h,
      // uv = quadUv * xy + zw, quad v = 0 at the base of the plant
      atlas: [w / N, -h / N, (s.cx + 0.5 - 0.5 * w) / N, (s.cy + 1) / N],
    };
  });
  return { geo, tex, models: info.models, scrubs };
}
