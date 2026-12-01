---
name: prop-pipeline
description: Convert Poly Haven (CC0) photo-scanned models into game-sized props for Baja Dust with Blender. Covers decimation, re-baking colour and normal maps, shrub billboard atlases, and wiring the results into props.js and scenery.js. Use when adding, replacing or re-exporting scenery models or the shrub atlas.
---

# Scenery prop pipeline

The commands are in `tools/props/README.md`; the scripts beside it are the ones that produced
`assets/props/`. This skill adds what the README assumes.

## Environment

- Blender 5.0 at `/usr/bin/blender` runs the system Python 3.14, which has no numpy, and Blender's
  glTF import and export need it. Install it into a scratch folder and point the scripts at it:
  `uv pip install --python /usr/bin/python3.14 --target "$SCRATCH/pylib" numpy`, then
  `PROPS_PYLIB="$SCRATCH/pylib"` in the environment of every `blender` and `python3` call.
- Cycles renders and bakes headless on the CPU (`blender -b --factory-startup --python ...`).
- Downloads are untrusted input: keep each model in its own folder under the scratchpad, keep
  the scripts elsewhere, and run plain Python on them with `-I`.
- Poly Haven's API (`https://api.polyhaven.com/files/<id>`) needs no account. Sketchfab downloads
  need the user's own login.

## What goes wrong, and what the scripts do about it

- **Collapse decimation tears texture mapping** at UV seams. Rocks are therefore decimated, given
  fresh UVs (Smart UV Project) and have colour and tangent-space normals re-baked from the full
  scan (`convert.py`), then the empty space round the UV islands is filled (`bakefill.py`).
- **Scan occlusion maps are black under the rock** (computed on a ground plane). `textures.py`
  clamps occlusion so only crevices darken; otherwise any exposed underside is black.
- **Poly Haven glTF packages have no alpha** for foliage: `dlmaps.py` fetches the Alpha and
  Diffuse maps separately and `impostor.py` builds its own cut-out material.
- **Leafy plants cannot be decimated** and are far too heavy to instance by the thousand on this
  GPU: they are rendered side-on into a 4x4 atlas and drawn as two crossed cut-out quads.
- **Rocks look as if they float** unless seated: `convert.py` records `seat` (how deep the shape
  must sit before its outline reaches most of its footprint) and `scenery.js` sinks by it and
  lays a contact shadow.
- **Open-backed scans** (the cliff pieces) show their inside from behind. They were left out.

## Budgets that held frame time

Boulder about 1,100 triangles plus a 240-triangle far version (shown beyond 100 m), small stones
about 110, trees 2,400-2,800, clutter 400-4,500. Colour maps 1024 for boulders, 256 for stones,
512 elsewhere; normal maps (boulders only) 512. Measure with the verify-game skill afterwards.

## After exporting

1. Copy `props.glb` and the textures into `assets/props/`; merge sizes into `props.json`. New
   props need not rebuild `props.glb`: `PROPS_ONLY` / `PROPS_GLB` build a subset into a file of its
   own (the wreck sites' `wreck.glb`), which `js/props.js` loads beside it.
2. List new texture names in `js/props.js`; place the meshes in `js/scenery.js` with their own
   random generator (see the extend-game skill, invariant 2).
3. Add the source models to the credits in `README.md` (all current ones are CC0).
4. Show the user candidates before integrating anything new from outside.
