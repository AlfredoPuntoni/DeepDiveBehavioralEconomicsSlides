"""Shared helpers for the build scripts. Run through Blender:  Blender -b -P build_x.py"""
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, Euler, Quaternion, noise

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
ASSETS = os.path.normpath(os.path.join(HERE, '..', 'web', 'assets'))
os.makedirs(OUT, exist_ok=True)
os.makedirs(ASSETS, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.render.fps = 30
    return sc


# ------------------------------------------------------------------ materials
def hex_rgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]  # sRGB -> linear


def mat(name, color, metallic=0.0, rough=0.5, emit=None, strength=0.0, alpha=1.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    rgb = hex_rgb(color) if isinstance(color, str) else list(color)
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    if emit:
        e = hex_rgb(emit) if isinstance(emit, str) else list(emit)
        b.inputs['Emission Color'].default_value = (*e, 1)
        b.inputs['Emission Strength'].default_value = strength
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    m.diffuse_color = (*rgb, alpha)
    return m


# ------------------------------------------------------------------ geometry (bmesh)
def rot_between(a, b):
    """Matrix turning unit vector a onto b."""
    return Vector(a).rotation_difference(Vector(b)).to_matrix().to_4x4()


def add_ell(bm, center, radii, rot=None, seg=28, rings=14):
    M = Matrix.Translation(center)
    if rot is not None:
        M = M @ Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
    M = M @ Matrix.Diagonal((*radii, 1))
    return bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1, matrix=M)['verts']


def add_capsule(bm, p1, p2, r1, r2=None, seg=20):
    """Tapered capsule from p1 to p2 (two balls and a cone; closed shells that overlap)."""
    r2 = r1 if r2 is None else r2
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    L = d.length
    R = rot_between((0, 0, 1), d.normalized())
    vs = []
    vs += bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=L,
                                matrix=Matrix.Translation((p1 + p2) / 2) @ R)['verts']
    vs += bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=10, radius=r1, matrix=Matrix.Translation(p1) @ R)['verts']
    vs += bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=10, radius=r2, matrix=Matrix.Translation(p2) @ R)['verts']
    return vs


def add_cyl(bm, p1, p2, r1, r2=None, seg=16, caps=True):
    r2 = r1 if r2 is None else r2
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    R = rot_between((0, 0, 1), d.normalized())
    return bmesh.ops.create_cone(bm, cap_ends=caps, segments=seg, radius1=r1, radius2=r2, depth=d.length,
                                 matrix=Matrix.Translation((p1 + p2) / 2) @ R)['verts']


def add_box(bm, center, size, rot=None, bevel=0.0, bevel_seg=2):
    M = Matrix.Translation(center)
    if rot is not None:
        M = M @ Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
    M = M @ Matrix.Diagonal((*size, 1))
    r = bmesh.ops.create_cube(bm, size=1, matrix=M)
    vs = r['verts']
    if bevel > 0:
        edges = list({e for v in vs for e in v.link_edges})
        res = bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=bevel_seg, affect='EDGES', profile=0.5)
        vs = res['verts'] + [v for v in vs if v.is_valid]
        vs = list({v for v in vs if v.is_valid})
    return vs


def add_torus(bm, center, R, r, rot=None, seg=32, rseg=8, arc=360.0, start=0.0):
    """Torus (or an arc of one) in the XY plane of its own frame."""
    M = Matrix.Translation(center)
    if rot is not None:
        M = M @ Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
    full = arc >= 359.9
    n = seg if full else seg + 1
    rings = []
    for i in range(n):
        a = math.radians(start + arc * i / seg)
        ring = []
        for j in range(rseg):
            b = 2 * math.pi * j / rseg
            p = Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
            ring.append(bm.verts.new(M @ p))
        rings.append(ring)
    cnt = n if full else n - 1
    for i in range(cnt):
        a, b = rings[i], rings[(i + 1) % n]
        for j in range(rseg):
            bm.faces.new((a[j], b[j], b[(j + 1) % rseg], a[(j + 1) % rseg]))
    if not full:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    return [v for ring in rings for v in ring]


def add_tube(bm, pts, r, seg=8, sub=4):
    """Round tube swept through a list of points (Catmull-Rom smoothed), with capped ends."""
    pts = [Vector(p) for p in pts]
    sm = []
    for i in range(len(pts) - 1):
        p0 = pts[max(i - 1, 0)]; p1 = pts[i]; p2 = pts[i + 1]; p3 = pts[min(i + 2, len(pts) - 1)]
        for k in range(sub):
            t = k / sub
            t2, t3 = t * t, t * t * t
            sm.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    sm.append(pts[-1])
    # parallel-transport frame
    tan = [(sm[min(i + 1, len(sm) - 1)] - sm[max(i - 1, 0)]).normalized() for i in range(len(sm))]
    up = Vector((0, 0, 1)) if abs(tan[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = (up - tan[0] * up.dot(tan[0])).normalized()
    rings = []
    for i, p in enumerate(sm):
        if i > 0:
            q = tan[i - 1].rotation_difference(tan[i])
            nrm = (q @ nrm).normalized()
        bi = tan[i].cross(nrm)
        rings.append([bm.verts.new(p + (nrm * math.cos(2 * math.pi * j / seg) + bi * math.sin(2 * math.pi * j / seg)) * r) for j in range(seg)])
    for a_, b_ in zip(rings, rings[1:]):
        for j in range(seg):
            bm.faces.new((a_[j], a_[(j + 1) % seg], b_[(j + 1) % seg], b_[j]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1])
    return [v for ring in rings for v in ring]


def new_obj(name, bm=None, material=None, smooth=True, collection=None):
    me = bpy.data.meshes.new(name)
    if bm is not None:
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    if material:
        me.materials.append(material)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def part(name, build, material, smooth=True, collection=None):
    """Make an object from a function that fills a bmesh."""
    bm = bmesh.new()
    build(bm)
    return new_obj(name, bm, material, smooth, collection)


def select_only(*obs):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[-1]


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)


def voxel_remesh(ob, size=0.012, smooth_iters=3, smooth_factor=0.5):
    m = ob.modifiers.new('remesh', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = size
    m.adaptivity = 0
    m.use_smooth_shade = True
    mats = list(ob.data.materials)
    apply_modifiers(ob)
    for mm in mats:
        ob.data.materials.append(mm)
    if smooth_iters:
        bm = bmesh.new(); bm.from_mesh(ob.data)
        for _ in range(smooth_iters):
            bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=smooth_factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.to_mesh(ob.data); bm.free()
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def join(obs, name=None):
    obs = [o for o in obs if o]
    select_only(*obs)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    if name:
        ob.name = name; ob.data.name = name
    return ob


def weight_all(ob, bone):
    vg = ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)
    vg.add(range(len(ob.data.vertices)), 1.0, 'REPLACE')
    return ob


def shade_auto(ob, angle=40):
    """Smooth shading that keeps hard edges sharp (for mechanical parts)."""
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    bm = bmesh.new(); bm.from_mesh(me)
    lim = math.radians(angle)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0) < lim
    bm.to_mesh(me); bm.free()
    return ob


# ------------------------------------------------------------------ render previews
def setup_preview(sc, res=(1280, 720), samples=32, world=(0.02, 0.025, 0.05)):
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.eevee.taa_render_samples = samples
    try:
        sc.eevee.use_raytracing = True
    except Exception:
        pass
    w = bpy.data.worlds.new('World'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*world, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    sc.view_settings.view_transform = 'AgX'


def add_light(kind, loc, energy, color=(1, 1, 1), size=1.0, target=None, name='Light', spot_deg=45):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy; ld.color = color
    if kind == 'AREA':
        ld.size = size
    if kind == 'SPOT':
        ld.spot_size = math.radians(spot_deg); ld.spot_blend = 0.4
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    if target is not None:
        look_at(ob, target)
    return ob


def look_at(ob, target):
    d = Vector(target) - Vector(ob.location)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def add_camera(name, loc, target, lens=50):
    cd = bpy.data.cameras.new(name); cd.lens = lens
    ob = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    look_at(ob, target)
    return ob


def render(path, cam=None, frame=None):
    sc = bpy.context.scene
    if cam:
        sc.camera = cam
    if frame is not None:
        sc.frame_set(frame)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def export_glb(path, objects=None, animations=True):
    if objects is not None:
        select_only(*objects)
    kw = dict(filepath=path, export_format='GLB', use_selection=objects is not None, export_apply=True,
              export_yup=True, export_cameras=True, export_extras=True,
              export_animations=animations)
    if animations:
        kw.update(export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_step=1,
                  export_optimize_animation_size=True, export_anim_slide_to_zero=True)
    bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', path, round(os.path.getsize(path) / 1e6, 2), 'MB')
