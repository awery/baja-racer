import os, sys; sys.path.insert(0, os.environ.get('PROPS_PYLIB', ''))
import bpy, os, json, math, glob
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = args[0], args[1]
RES = 512
ITEMS = [
  ('wild_rooibos_bush', ['wild_rooibos_bush_a', 'wild_rooibos_bush_b', 'wild_rooibos_bush_c', 'wild_rooibos_bush_d']),
  ('shrub_02', ['shrub_02_a', 'shrub_02_b', 'shrub_02_c', 'shrub_02_d']),
  ('othonna_cerarioides', ['othonna_cerarioides_a', 'othonna_cerarioides_b', 'othonna_cerarioides_d']),
  ('searsia_burchellii', ['searsia_burchellii_small_LOD0', 'searsia_burchellii_medium_LOD0', 'searsia_burchellii_large_LOD0']),
  ('shrub_03', ['shrub_03_a', 'shrub_03_b']),
]
only = args[2].split(',') if len(args) > 2 else None
os.makedirs(OUT, exist_ok=True)
meta = {}
for src, names in ITEMS:
    if only and src not in only: continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    f = glob.glob(os.path.join(SRC, src, '*.gltf'))[0]
    bpy.ops.import_scene.gltf(filepath=f, merge_vertices=False)
    # one material: scanned colour, cut out by the separate alpha map
    mat = bpy.data.materials.new('imp'); mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    def img(p, cs):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(p); n.image.colorspace_settings.name = cs; return n
    mdir = os.path.join(SRC, src, 'maps')
    d = img(glob.glob(os.path.join(mdir, 'diffuse_2k.*'))[0], 'sRGB'); a = img(glob.glob(os.path.join(mdir, 'alpha_2k.*'))[0], 'Non-Color')
    bs = nt.nodes.new('ShaderNodeBsdfDiffuse'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader'); out = nt.nodes.new('ShaderNodeOutputMaterial')
    ramp = nt.nodes.new('ShaderNodeMath'); ramp.operation = 'GREATER_THAN'; ramp.inputs[1].default_value = 0.4
    nt.links.new(d.outputs[0], bs.inputs[0]); nt.links.new(a.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(bs.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs[0])
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'
    scene.cycles.samples = 72; scene.cycles.use_denoising = False
    scene.cycles.transparent_max_bounces = 48; scene.cycles.max_bounces = 3
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = RES
    scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scene.collection.objects.link(sun)
    sun.data.energy = 1.6; sun.data.angle = math.radians(25); sun.rotation_euler = (math.radians(28), 0, 0)   # from above, leaning towards the camera
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.type = 'ORTHO'; cam.rotation_euler = (math.radians(90), 0, 0)
    objs = {o.name: o for o in scene.objects if o.type == 'MESH'}
    for o in objs.values(): o.hide_render = True
    for nm in names:
        o = objs[nm]
        o.data.materials.clear(); o.data.materials.append(mat)
        for p in o.data.polygons: p.material_index = 0
        o.hide_render = False
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        x0, x1 = min(v.x for v in bb), max(v.x for v in bb); y0 = min(v.y for v in bb); z0, z1 = min(v.z for v in bb), max(v.z for v in bb)
        wd, h = x1 - x0, z1 - z0
        size = max(wd, h) * 1.04
        cam.data.ortho_scale = size
        cam.location = ((x0 + x1) / 2, y0 - 20, z0 + size / 2 - size * 0.01)
        scene.render.filepath = os.path.join(OUT, nm + '.png')
        bpy.ops.render.render(write_still=True)
        o.hide_render = True
        meta[nm] = dict(size=round(size, 3), width=round(wd, 3), height=round(h, 3))
        print('IMP', nm, meta[nm], flush=True)
mp = os.path.join(OUT, 'meta.json')
old = json.load(open(mp)) if os.path.exists(mp) else {}
old.update(meta); json.dump(old, open(mp, 'w'), indent=1)
