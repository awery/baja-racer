import os, sys; sys.path.insert(0, os.environ.get('PROPS_PYLIB', ''))
import bpy, os, json, math, glob
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = args[0], args[1]
PREVIEW = len(args) > 2 and args[2]
PRE = os.path.join(OUT, 'pre'); BAKE = os.path.join(OUT, 'bake'); os.makedirs(BAKE, exist_ok=True)

ITEMS = [
  ('boulder_a', 'namaqualand_boulder_02', None, 1100, 'rock', 240),
  ('boulder_b', 'namaqualand_boulder_03', None, 1100, 'rock', 240),
  ('boulder_c', 'namaqualand_boulder_04', None, 1100, 'rock', 240),
  ('boulder_d', 'namaqualand_boulder_05', None, 1000, 'rock', 240),
  ('boulder_e', 'namaqualand_boulder_06', None, 1000, 'rock', 240),
  ('rock_a', 'namaqualand_boulders_01', ['namaqualand_rocks_01_a'], 110, 'rock'),
  ('rock_b', 'namaqualand_boulders_01', ['namaqualand_rocks_01_b'], 110, 'rock'),
  ('rock_c', 'namaqualand_rocks_01', ['namaqualand_rocks_02_a'], 110, 'rock'),
  ('rock_d', 'namaqualand_rocks_01', ['namaqualand_rocks_02_b'], 110, 'rock'),
  ('rock_e', 'namaqualand_rocks_01', ['namaqualand_rocks_02_c'], 110, 'rock'),
  ('rock_f', 'namaqualand_rocks_01', ['namaqualand_rocks_02_d'], 110, 'rock'),
  ('tyre', 'old_tyre', None, 420, 'real'),
  ('barrel', 'Barrel_01', None, 1000, 'real'),
  ('barrier', 'concrete_road_barrier', None, 500, 'real'),
  ('car', 'covered_car', None, 4500, 'real'),
  ('quiver_a', 'quiver_tree_01', None, 2800, 'real'),
  ('quiver_b', 'quiver_tree_02', None, 2400, 'real'),
  ('trunk', 'dead_quiver_trunk', None, 600, 'real'),
  # wreck sites (built on their own into wreck.glb: PROPS_ONLY=rim_a,... PROPS_GLB=wreck.glb)
  ('rim_a', 'rusted_wheel_rim_01', None, 1200, 'real'),
  ('rim_b', 'rusted_wheel_rim_02', None, 1200, 'real'),
  ('jerrycan_a', 'metal_jerrycan', None, 500, 'real'),
  ('jerrycan_b', 'metal_jerrycan_green', None, 500, 'real'),
  ('oiltin', 'oil_tin', None, 300, 'real'),
]
# PROPS_ONLY: build only these items (comma-separated names), into PROPS_GLB (props.glb by default)
ONLY = set(filter(None, os.environ.get('PROPS_ONLY', '').split(',')))
GLB = os.environ.get('PROPS_GLB', 'props.glb')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
keep = []
meta = {}

def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)

def activate(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

for name, src, names, target, mode, *rest in ITEMS:
    if ONLY and name not in ONLY: continue
    before = set(scene.objects)
    f = glob.glob(os.path.join(SRC, src, '*.gltf'))[0]
    bpy.ops.import_scene.gltf(filepath=f, merge_vertices=True)
    new = [o for o in scene.objects if o not in before]
    use = [o for o in new if o.type == 'MESH' and (names is None or o.name in names)]
    for o in new:
        if o not in use: bpy.data.objects.remove(o, do_unlink=True)
    activate(use)
    if len(use) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    if o.data.shape_keys: o.shape_key_clear()          # (a rest pose is all a prop needs; decimation refuses shape keys)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = o.data
    t0 = tri_count(me)
    # placement is measured on the full-detail scan so every level of detail lines up
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    hx, hy, h = (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2, max(zs) - min(zs)
    s = 1 / math.sqrt(hx * hy) if mode == 'rock' else 1
    # how deep the rock has to sit before its outline on the ground is nearly its full footprint
    seat = 0
    if mode == 'rock':
        order = sorted(range(len(zs)), key=lambda i: zs[i])
        x0 = y0 = 1e9; x1 = y1 = -1e9
        for i in order:
            x0 = min(x0, xs[i]); x1 = max(x1, xs[i]); y0 = min(y0, ys[i]); y1 = max(y1, ys[i])
            if x1 - x0 >= 1.7 * hx and y1 - y0 >= 1.7 * hy:
                seat = (zs[i] - min(zs)) / h; break
    if mode == 'real' and name.startswith(('quiver', 'trunk')): cx = cy = 0      # keep the trunk on the origin
    me.transform(Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-cx, -cy, -min(zs)))))
    me.update()
    def decimate(ob, tgt):
        activate([ob])
        for it in range(3):
            cur = tri_count(ob.data)
            if cur <= tgt * 1.04: break
            m = ob.modifiers.new('dec', 'DECIMATE')
            m.decimate_type = 'COLLAPSE'; m.ratio = tgt / cur
            bpy.ops.object.modifier_apply(modifier=m.name)
        if 'custom_normal' in ob.data.attributes: ob.data.attributes.remove(ob.data.attributes['custom_normal'])
        ob.data.shade_smooth()
    hi = None
    if mode == 'rock':
        # keep the full scan as the bake source, with the occlusion-darkened colour
        hi = o.copy(); hi.data = o.data.copy(); scene.collection.objects.link(hi)
        hm = hi.data.materials[0].copy(); hi.data.materials[0] = hm
        bsdf = next(n for n in hm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        tn = bsdf.inputs['Base Color'].links[0].from_node
        stem = os.path.basename(tn.image.filepath).replace('_diff_1k.jpg', '')
        tn.image = bpy.data.images.load(os.path.join(PRE, stem + '.png'))
    decimate(o, target)
    me = o.data
    if mode == 'rock':
        big = name.startswith('boulder')
        # fresh UVs for the reduced mesh, then bake colour (and surface normals) from the scan
        while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
        me.uv_layers.new(name='UVMap')
        activate([o])
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.012 if big else 0.03)
        bpy.ops.object.mode_set(mode='OBJECT')
        bm_ = bpy.data.materials.new(name + '_bake'); bm_.use_nodes = True
        me.materials.clear(); me.materials.append(bm_)
        node = bm_.node_tree.nodes.new('ShaderNodeTexImage')
        bm_.node_tree.nodes.active = node
        scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 4
        bk = scene.render.bake
        bk.use_selected_to_active = True; bk.cage_extrusion = 0.06; bk.max_ray_distance = 0.25; bk.margin = 6; bk.use_clear = True
        bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o
        jobs = [('diff', 1024 if big else 256, 'DIFFUSE')] + ([('nor', 512, 'NORMAL')] if big else [])
        for kind, res, btype in jobs:
            img = bpy.data.images.new(name + '_' + kind, res, res, alpha=True)
            if kind == 'nor': img.colorspace_settings.name = 'Non-Color'
            node.image = img
            if btype == 'DIFFUSE':
                bk.use_pass_direct = False; bk.use_pass_indirect = False; bk.use_pass_color = True
            else:
                bk.normal_space = 'TANGENT'
            bpy.ops.object.bake(type=btype)
            img.filepath_raw = os.path.join(BAKE, name + '_' + kind + '.png'); img.file_format = 'PNG'; img.save()
        bpy.data.objects.remove(hi, do_unlink=True)
        activate([o])
    lo = None
    if rest:
        lo = o.copy(); lo.data = o.data.copy(); scene.collection.objects.link(lo)
        decimate(lo, rest[0])
        lo.name = name + '_lo'; lo.data.name = lo.name
    o.name = name; me.name = name
    mats = [m.name for m in me.materials]
    parts = [o]
    if len(mats) > 1 and name.startswith('quiver'):
        activate([o])
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.separate(type='MATERIAL'); bpy.ops.object.mode_set(mode='OBJECT')
        parts = [p for p in scene.objects if p.name.startswith(name) and p not in keep]
        for p in parts:
            mn = p.data.materials[0].name if p.data.materials else ''
            p.name = name + ('_leaf' if 'leaf' in mn else '_trunk'); p.data.name = p.name
    if lo: parts.append(lo)
    for p in parts:
        keep.append(p)
        meta[p.name] = dict(src=src, tris=tri_count(p.data), from_tris=t0,
                            half=[round(hx * s, 3), round(hy * s, 3)], height=round(h * s, 3), scale=round(s, 4), seat=round(seat, 3),
                            material=p.data.materials[0].name if p.data.materials else None)
    print('ITEM', name, t0, '->', [(p.name, tri_count(p.data)) for p in parts], 'half', round(hx * s, 2), round(hy * s, 2), 'h', round(h * s, 2), 'seat', round(seat, 2), flush=True)

os.makedirs(OUT, exist_ok=True)
activate(keep)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, GLB), export_format='GLB', use_selection=True,
                          export_materials='NONE', export_apply=True, export_yup=True, export_tangents=False,
                          export_normals=True, export_texcoords=True, export_animations=False, export_cameras=False, export_lights=False)
json.dump(meta, open(os.path.join(OUT, GLB.replace('.glb', '_meta.json')), 'w'), indent=1)
print('GLB', os.path.getsize(os.path.join(OUT, GLB)))

if PREVIEW:
    x = 0
    row = 0
    for i, o in enumerate(keep):
        if o.name.endswith('_leaf'):
            o.location = keep[i - 1].location; continue
        w = max(o.dimensions.x, 1.0)
        if x + w > 16: x = 0; row += 1
        o.location = (x + w / 2, row * 7.0, 0); x += w + 0.6
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24; scene.cycles.use_denoising = False
    scene.cycles.device = 'CPU'
    scene.render.resolution_x = 1800; scene.render.resolution_y = 1100
    scene.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.7
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scene.collection.objects.link(sun)
    sun.data.energy = 3.5; sun.rotation_euler = (math.radians(55), 0, math.radians(35))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 19
    cam.location = (8, -40, 22); cam.rotation_euler = (math.radians(68), 0, 0)
    # ground
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.01))
    g = bpy.context.active_object; gm = bpy.data.materials.new('g'); gm.diffuse_color = (0.6, 0.5, 0.4, 1); g.data.materials.append(gm)
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
