# Prop pipeline

How the scanned props in `assets/props/` were made from the Poly Haven originals (all CC0).
Not needed to run the game; only to rebuild or extend the props.

Needs Blender (tested with 5.0), Python with Pillow, and numpy importable by both. If numpy is
not installed system-wide, install it into a folder and point `PROPS_PYLIB` at it.

```sh
W=/some/work/dir            # about 200 MB
T=tools/props

# 1. download the glTF packages (1k textures), plus 2k colour + alpha maps for the shrubs
python3 $T/dl.py $W/src 1k namaqualand_boulder_02 namaqualand_boulder_03 namaqualand_boulder_04 \
  namaqualand_boulder_05 namaqualand_boulder_06 namaqualand_boulders_01 namaqualand_rocks_01 \
  quiver_tree_01 quiver_tree_02 dead_quiver_trunk wild_rooibos_bush searsia_burchellii \
  othonna_cerarioides shrub_02 shrub_03 old_tyre Barrel_01 concrete_road_barrier covered_car
mkdir -p $W/meta && for m in wild_rooibos_bush searsia_burchellii othonna_cerarioides shrub_02 shrub_03; do
  curl -sS "https://api.polyhaven.com/files/$m" -o $W/meta/$m.json; done
python3 $T/dlmaps.py $W/meta $W/src wild_rooibos_bush searsia_burchellii othonna_cerarioides shrub_02 shrub_03

# 2. rocks: colour with crevice occlusion -> reduce in Blender, new UVs, bake colour + normals
mkdir -p $W/out/pre $W/out/tex $W/out/baked
python3 $T/textures.py $W/src $W/out/pre pre
blender -b --factory-startup --python $T/convert.py -- $W/src $W/out      # props.glb, props_meta.json, bake/*.png
python3 $T/bakefill.py $W/out/bake $W/out/baked                          # fill around the UV islands -> jpg

# 3. everything else keeps its original UVs: just resize the colour maps
python3 $T/textures.py $W/src $W/out/tex

# 4. shrubs: render each scanned plant side-on, pack a 4x4 atlas (colour jpg + alpha png)
blender -b --factory-startup --python $T/impostor.py -- $W/src $W/imp
python3 $T/atlas.py $W/imp $W/out/tex
```

Then copy `props.glb`, the `baked/*.jpg`, the `tex/*_diff.jpg` of the non-rock props and
`scrub_diff.jpg` / `scrub_alpha.png` into `assets/props/`, and merge `props_meta.json`
(`half`, `height`, `seat`, `tris`, source name) and `tex/scrub.json` into `assets/props/props.json`
(`{ models, scrub, scrubGrid: 4 }`).

Triangle budgets are the numbers in the `ITEMS` table of `convert.py`; boulders also get a
`_lo` mesh that the game shows beyond 100 m.

The wreck sites' rims and cans were added later, into a file of their own so that `props.glb`
stayed as it was. `PROPS_ONLY` builds a subset and `PROPS_GLB` names the output (its sizes go to
`<name>_meta.json`, to merge into `props.json` like the others):

```sh
python3 $T/dl.py $W/src 1k rusted_wheel_rim_01 rusted_wheel_rim_02 metal_jerrycan metal_jerrycan_green oil_tin
export PROPS_ONLY=rim_a,rim_b,jerrycan_a,jerrycan_b,oiltin PROPS_GLB=wreck.glb
blender -b --factory-startup --python $T/convert.py -- $W/src $W/out      # wreck.glb, wreck_meta.json
python3 $T/textures.py $W/src $W/out/tex
```
