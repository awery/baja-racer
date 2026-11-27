import os, sys; sys.path.insert(0, os.environ.get('PROPS_PYLIB', ''))
import os, json
import numpy as np
from PIL import Image, ImageFilter, ImageEnhance
IMP, OUT = sys.argv[1], sys.argv[2]
meta = json.load(open(os.path.join(IMP, 'meta.json')))
T = 512; N = 4
# file stem, kind, saturation, brightness, in-game size of the tile in metres
ITEMS = [
  ('wild_rooibos_bush_a', 'tuft', 0.9, 1.0, 1.15), ('wild_rooibos_bush_b', 'tuft', 0.9, 1.0, 0.95),
  ('wild_rooibos_bush_c', 'tuft', 0.9, 1.0, 0.8), ('wild_rooibos_bush_d', 'tuft', 0.9, 1.0, 0.75),
  ('searsia_burchellii_small_LOD0', 'bush', 0.8, 1.12, 1.7), ('searsia_burchellii_medium_LOD0', 'bush', 0.8, 1.12, 2.4),
  ('searsia_burchellii_large_LOD0', 'bush', 0.8, 1.12, 3.0), ('othonna_cerarioides_a', 'tall', 0.6, 1.0, 1.9),
  ('shrub_02_a', 'twig', 0.85, 1.0, 1.5), ('shrub_02_b', 'twig', 0.85, 1.0, 1.4),
  ('shrub_02_c', 'twig', 0.85, 1.0, 1.6), ('shrub_02_d', 'twig', 0.85, 1.0, 1.3),
  ('othonna_cerarioides_b', 'tall', 0.6, 1.0, 1.6), ('othonna_cerarioides_d', 'tall', 0.6, 1.0, 1.2),
  ('shrub_03_a', 'weed', 0.7, 1.0, 0.6), ('shrub_03_b', 'weed', 0.7, 1.0, 0.55),
]
atlas = Image.new('RGBA', (T * N, T * N), (0, 0, 0, 0))
out = []
for i, (stem, kind, sat, bri, size) in enumerate(ITEMS):
    im = Image.open(os.path.join(IMP, stem + '.png')).convert('RGBA')
    rgb = ImageEnhance.Brightness(ImageEnhance.Color(im.convert('RGB')).enhance(sat)).enhance(bri)
    im = Image.merge('RGBA', (*rgb.split(), im.split()[3]))
    cx, cy = i % N, i // N
    atlas.paste(im, (cx * T, cy * T))
    m = meta[stem]
    # uv origin of the tile (v counted from the bottom, as WebGL does), plant extent as a fraction of the tile
    out.append(dict(kind=kind, cx=cx, cy=cy, size=size, w=round(m['width'] / m['size'], 3), h=round(m['height'] / m['size'], 3)))
a = np.asarray(atlas).astype(np.float32) / 255
alpha = a[..., 3]
solid = (alpha > 0.5).astype(np.float32)
pre = a[..., :3] * solid[..., None]
def blur(arr, r):
    return np.asarray(Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255
fill = np.zeros_like(pre); have = np.zeros_like(solid)
mean = pre.reshape(-1, 3).sum(0) / max(solid.sum(), 1)
fill[:] = mean
for r in (64, 24, 10, 4, 1.5):                      # coarse to fine: nearer colours win
    bc, bm = blur(pre, r), blur(solid, r)
    ok = bm > 0.02
    fill[ok] = (bc / np.maximum(bm, 1e-3)[..., None])[ok]
col = np.where(solid[..., None] > 0, a[..., :3], fill)
Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, 'scrub_diff.jpg'), quality=86, optimize=True)
al = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))
al.save(os.path.join(OUT, 'scrub_alpha.png'), optimize=True)
json.dump(out, open(os.path.join(OUT, 'scrub.json'), 'w'))
print('mean colour', (mean * 255).round(), 'coverage', round(float(solid.mean()), 3))
for f in ('scrub_diff.jpg', 'scrub_alpha.png'): print(f, os.path.getsize(os.path.join(OUT, f)))
