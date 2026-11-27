import os, sys; sys.path.insert(0, os.environ.get('PROPS_PYLIB', ''))
import os, glob
import numpy as np
from PIL import Image, ImageFilter
BAKE, OUT = sys.argv[1], sys.argv[2]
def blur(arr, r):
    return np.asarray(Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255
for f in sorted(glob.glob(os.path.join(BAKE, '*.png'))):
    name = os.path.basename(f)[:-4]
    a = np.asarray(Image.open(f).convert('RGBA')).astype(np.float32) / 255
    solid = (a[..., 3] > 0.5).astype(np.float32)
    pre = a[..., :3] * solid[..., None]
    fill = np.zeros_like(pre)
    fill[:] = (0.5, 0.5, 1.0) if name.endswith('_nor') else pre.reshape(-1, 3).sum(0) / max(solid.sum(), 1)
    for r in (48, 16, 6, 2):
        bc, bm = blur(pre, r), blur(solid, r)
        ok = bm > 0.02
        fill[ok] = (bc / np.maximum(bm, 1e-3)[..., None])[ok]
    col = np.where(solid[..., None] > 0, a[..., :3], fill)
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '.jpg'), quality=88 if name.endswith('_nor') else 85, optimize=True)
    print(name, a.shape[0], 'coverage', round(float(solid.mean()), 2))
