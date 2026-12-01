import os, sys, json
sys.path.insert(0, os.environ.get('PROPS_PYLIB', ''))
from PIL import Image, ImageChops, ImageEnhance, ImageStat
SRC, OUT = sys.argv[1], sys.argv[2]
PRE = len(sys.argv) > 3 and sys.argv[3] == 'pre'
os.makedirs(OUT, exist_ok=True)
# out name, source dir, texture stem, diffuse size, normal size (0 = none), saturation, AO strength
T = [
  ('boulder_a', 'namaqualand_boulder_02', 'namaqualand_boulder_02', 1024, 512, 0.9, 0.75),
  ('boulder_b', 'namaqualand_boulder_03', 'namaqualand_boulder_03', 1024, 512, 0.9, 0.75),
  ('boulder_c', 'namaqualand_boulder_04', 'namaqualand_boulder_04', 1024, 512, 0.8, 0.75),
  ('boulder_d', 'namaqualand_boulder_05', 'namaqualand_boulder_05', 1024, 512, 0.9, 0.75),
  ('boulder_e', 'namaqualand_boulder_06', 'namaqualand_boulder_06', 1024, 512, 0.9, 0.75),
  ('outcrop_a', 'namaqualand_cliff_01', 'namaqualand_cliff_01', 1024, 512, 1.0, 0.75),
  ('outcrop_b', 'namaqualand_cliff_02', 'namaqualand_cliff_02', 1024, 512, 1.0, 0.75),
  ('rocks_s1', 'namaqualand_boulders_01', 'namaqualand_boulders_01', 512, 0, 0.85, 0.8),
  ('rocks_s2', 'namaqualand_rocks_01', 'namaqualand_rocks_01', 512, 0, 0.45, 0.8),
  ('tyre', 'old_tyre', 'old_tyre', 512, 0, 1, 0.8),
  ('barrel', 'Barrel_01', 'Barrel_01_explosive', 512, 0, 1, 0.6),
  ('barrier', 'concrete_road_barrier', 'concrete_road_barrier', 512, 0, 1, 0.7),
  ('car', 'covered_car', 'covered_car', 1024, 0, 1, 0.7),
  ('quiver_a_trunk', 'quiver_tree_01', 'quiver_tree_01_trunk', 512, 0, 1, 0.7),
  ('quiver_a_leaf', 'quiver_tree_01', 'quiver_tree_01_leaf', 512, 0, 1, 0.7),
  ('quiver_b', 'quiver_tree_02', 'quiver_tree_02', 1024, 0, 1, 0.7),
  ('trunk', 'dead_quiver_trunk', 'dead_quiver_trunk', 512, 0, 1, 0.7),
  ('rim_a', 'rusted_wheel_rim_01', 'rusted_wheel_rim_01', 512, 0, 1, 0.7),
  ('rim_b', 'rusted_wheel_rim_02', 'rusted_wheel_rim_02', 512, 0, 1, 0.7),
  ('jerrycan_a', 'metal_jerrycan', 'metal_jerrycan', 256, 0, 1, 0.7),
  ('jerrycan_b', 'metal_jerrycan_green', 'metal_jerrycan_green', 256, 0, 1, 0.7),
  ('oiltin', 'oil_tin', 'oil_tin', 256, 0, 1, 0.7),
]
# PROPS_ONLY: only these (comma-separated names)
ONLY = set(filter(None, os.environ.get('PROPS_ONLY', '').split(',')))
for name, d, stem, ds, ns, sat, aos in T:
    if ONLY and name not in ONLY: continue
    baked = name.startswith(('boulder', 'rocks_s'))
    if baked != PRE: continue
    tdir = os.path.join(SRC, d, 'textures')
    diff = Image.open(os.path.join(tdir, f'{stem}_diff_1k.jpg')).convert('RGB')
    armp = os.path.join(tdir, f'{stem}_arm_1k.jpg')
    info = ''
    if os.path.exists(armp):
        ao = Image.open(armp).convert('RGB').split()[0]
        m = ImageStat.Stat(ao).mean[0]
        info = f'ao mean {m:.0f}'
        if 60 < m < 250:
            h = ao.histogram(); tot = sum(h); acc = 0; p90 = 255
            for i, c in enumerate(h):
                acc += c
                if acc >= tot * 0.9: p90 = max(i, 1); break
            ao = ao.point(lambda v: int(255 - (255 - max(140, min(255, v * 255 / p90))) * aos))
            diff = ImageChops.multiply(diff, Image.merge('RGB', (ao, ao, ao)))
    if sat != 1: diff = ImageEnhance.Color(diff).enhance(sat)
    if PRE:
        # scans paint the unseen underside black: give it rock colour so an exposed edge still reads as rock
        import numpy as np
        from PIL import ImageFilter
        a = np.asarray(diff).astype(np.float32) / 255
        solid = (a.max(axis=2) > 0.06).astype(np.float32)
        solid = np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))).astype(np.float32) / 255
        pre = a * solid[..., None]
        fill = np.zeros_like(a); fill[:] = pre.reshape(-1, 3).sum(0) / max(solid.sum(), 1) * 0.8
        blur = lambda arr, r: np.asarray(Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255
        for r in (40, 12, 4):
            bc, bm = blur(pre, r), blur(solid, r)
            ok = bm > 0.03
            fill[ok] = (bc / np.maximum(bm, 1e-3)[..., None])[ok] * 0.85
        diff = Image.fromarray((np.clip(np.where(solid[..., None] > 0, a, fill), 0, 1) * 255).astype(np.uint8))
        info += ' dark %.2f' % (1 - solid.mean())
        diff.save(os.path.join(OUT, stem + '.png')); print('pre', stem, info); continue
    if ds != diff.size[0]: diff = diff.resize((ds, ds), Image.LANCZOS)
    diff.save(os.path.join(OUT, name + '_diff.jpg'), quality=84, optimize=True)
    if ns:
        nor = Image.open(os.path.join(tdir, f'{stem}_nor_gl_1k.jpg')).convert('RGB').resize((ns, ns), Image.LANCZOS)
        nor.save(os.path.join(OUT, name + '_nor.jpg'), quality=88, optimize=True)
    print(name, info, 'mean rgb', [round(x) for x in ImageStat.Stat(diff).mean])
