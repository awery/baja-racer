// Paste as the "<js>" argument of tools/dev/shot.mjs to measure what a frame costs the GPU:
//   node tools/dev/shot.mjs "nomenu&freeze&s=640" /tmp/x.png 1200 1280 720 "$(cat tools/dev/frametime.js)"
// It renders the current view 15 x 8 times, forcing the GPU to finish each batch, and reports
// milliseconds per frame (min / quartiles / median) with draw calls and triangles.
// Readings drift by about 1 ms between runs on this machine: compare two versions alternately,
// several times (see the verify-game skill), never two browsers at once.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = game; await wait(1500);
  const gl = g.renderer.getContext(), ts = [], px = new Uint8Array(4);
  for (let k = 0; k < 15; k++) {
    const t0 = performance.now();
    for (let i = 0; i < 8; i++) g.renderer.render(g.scene, g.camera);
    gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    ts.push((performance.now() - t0) / 8);
  }
  ts.sort((a, b) => a - b);
  const i = g.renderer.info.render;
  return { min: +ts[0].toFixed(1), q1: +ts[3].toFixed(1), med: +ts[7].toFixed(1), q3: +ts[11].toFixed(1), calls: i.calls, tris: i.triangles };
})()
