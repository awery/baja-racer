// Draws everything there is once, while the loading screen is still up. A browser builds a shader
// and hands a texture or a model to the GPU when it is first drawn, so whatever first came into
// view during a race (the water, the ghost, the far side of the course) stopped the game for 40 to
// 110 ms, always on the first lap.
const PATIENCE = 8000;                      // ms to wait for the shaders to be built in the background

export async function warmUp(renderer, scene, camera) {
  // In the background first: several at a time, where the browser can. If it does not say when it
  // is done, drawing waits for them anyway.
  await Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, PATIENCE))]);

  // Everything, also what is hidden, out of view or has no copies yet. (Not the lights: how many
  // there are is part of every shader.)
  const undo = [];
  const set = (o, key, value) => { const old = o[key]; if (old !== value) { o[key] = value; undo.push(() => { o[key] = old; }); } };
  scene.traverse((o) => {
    if (o.isLight) return;
    set(o, 'visible', true); set(o, 'frustumCulled', false);
    if (o.isInstancedMesh && o.count === 0) set(o, 'count', 1);
    if (o.geometry?.isInstancedBufferGeometry && o.geometry.instanceCount === 0) set(o.geometry, 'instanceCount', 1);
  });
  // into a single pixel of the canvas: it is the building and the handing over that is wanted, not
  // a picture of it all on top of itself
  renderer.setScissorTest(true);
  renderer.setScissor(0, 0, 1, 1);
  try {
    renderer.render(scene, camera);
    shadowVariants(renderer, scene, camera);
  } finally {
    renderer.setScissorTest(false);
    for (const f of undo.reverse()) f();
  }
  // wait for the GPU to have done it, here rather than in the first frames of the game
  const gl = renderer.getContext();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}

// All shadows but those of cut-outs are drawn with one material of three.js's own, whose shader
// comes in variants: for single objects and for instanced ones, with a texture or without, and so
// on. Three.js looks for the right one only where an instanced object follows a single one or the
// other way round, so which of them get built depends on what happens to be in view. Here one
// object of every kind is drawn by itself, the two sorts in turn.
const ALONE = 31;                           // a layer nothing else uses
function shadowVariants(renderer, scene, camera) {
  const single = new Map(), instanced = new Map(), lights = [];
  scene.traverse((o) => {
    if (o.isLight) lights.push(o);
    if (!o.isMesh || !o.castShadow || o.customDepthMaterial) return;
    const m = [].concat(o.material)[0];
    if (m.alphaTest > 0) return;
    (o.isInstancedMesh ? instanced : single).set([!!o.instanceColor, !!m.map, !!m.alphaMap, m.side, m.shadowSide].join(), o);
  });
  const a = [...single.values()], b = [...instanced.values()];
  if (!a.length || !b.length) return;
  const mask = camera.layers.mask;
  camera.layers.set(ALONE);
  for (const l of lights) l.layers.enable(ALONE);
  try {
    for (let i = 0; i <= Math.max(a.length, b.length); i++) for (const o of [a[i % a.length], b[i % b.length]]) {
      o.layers.enable(ALONE);
      renderer.render(scene, camera);
      o.layers.disable(ALONE);
    }
  } finally {
    camera.layers.mask = mask;
    for (const l of lights) l.layers.disable(ALONE);
  }
}
