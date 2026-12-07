"""The two teachers on Team Human. These are stand-ins: same skeleton and clips as the final
characters, with looks set by the LOOKS table below. Change LOOKS once the photos arrive.
Run:  Blender -b -P build_teacher.py -- --variant A|B [--preview]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from humanoid import *
import animations

PREVIEW = '--preview' in sys.argv
VAR = sys.argv[sys.argv.index('--variant') + 1] if '--variant' in sys.argv else 'A'

LOOKS = {
    'A': dict(height=1.66, skin='#d9a27e', hair='#3a2418', hair_style='bob', glasses=False,
              jacket='#c9483f', blouse='#f2ead8', trousers='#1c2440', shoes='#15161a', iris='#4a3323'),
    'B': dict(height=1.71, skin='#e0b08f', hair='#8a5a2b', hair_style='bun', glasses=True,
              jacket='#1f7a6d', blouse='#ffffff', trousers='#2b2b33', shoes='#3a2418', iris='#2f5d7a'),
}[VAR]

sc = reset()
h = LOOKS['height']
J = make_joints(h=h, shoulder=0.182, hip=0.085, upper=0.255, fore=0.225, hand=0.08, head_drop=0.035)
arm = make_armature('Teacher' + VAR, J)
zsh = J['shoulder'].z

SKIN = mat('Skin', LOOKS['skin'], rough=0.55)
JACKET = mat('Jacket', LOOKS['jacket'], rough=0.75)
BLOUSE = mat('Blouse', LOOKS['blouse'], rough=0.7)
TROUSERS = mat('Trousers', LOOKS['trousers'], rough=0.8)
SHOES = mat('Shoes', LOOKS['shoes'], rough=0.4)
HAIR = mat('Hair', LOOKS['hair'], rough=0.7)
EYE_W = mat('EyeWhite', '#f1eee8', rough=0.25)
EYE_I = mat('EyeIris', LOOKS['iris'], rough=0.2)
DARK = mat('Dark', '#101114', rough=0.5)
LIPS = mat('Lips', '#b5524f', rough=0.5)
FRAME = mat('Frames', '#1a1a1f', metallic=0.6, rough=0.3)

BODY = dict(
    rib=(0.137, 0.098, 0.17), rib_dz=-0.16, pec_on=False, lat_on=False, abs_on=False,
    trap=(0.042, 0.036), trap_rise=0.045,
    belly=(0.112, 0.088, 0.15), belly_z=0.615,
    pelvis=(0.15, 0.108, 0.115), pelvis_dz=0.02, glute=(0.082, 0.08, 0.095), glute_x=0.075,
    neck=(0.045, 0.042), delt=(0.048, 0.048, 0.05),
    upper=(0.046, 0.039), biceps=None, triceps=None, fore=(0.039, 0.029), fore_bulge=None,
    thigh=(0.085, 0.058), knee=0.056, shin=(0.056, 0.042),
    boot=(0.04, 0.036), boot_shaft=0.043, boot_top=0.1, sole=(0.085, 0.24, 0.045),
    bust=(0.06, 0.05, 0.056),
)

bm = bmesh.new()
add_body(bm, J, BODY)
HC = add_head(bm, J, sc=1.12, jaw=0.95, nose=0.9, soft=True)
body = new_obj('Body', bm)
voxel_remesh(body, 0.0085, 7, 0.5)
for v in body.data.vertices:
    if v.co.z < 0:
        v.co.z = 0

HEM = J['hips'].z - 0.05
ZV = zsh - 0.2


def jacket_field(c):
    f_top = min(zsh + 0.085 - c.z, math.hypot(c.x, c.y - 0.012) - 0.07)
    if c.y < 0.0:
        v = 0.075 * max(0.0, min(1.3, (c.z - ZV) / (zsh + 0.06 - ZV)))
        f_v = abs(c.x) - v
    else:
        f_v = 1.0
    return min(f_top, f_v, c.z - HEM if abs(c.x) < 0.3 else 1.0)


def blouse_field(c):
    return zsh + 0.03 - 0.3 * abs(c.x) - c.z


bisect_planes(body, [((0, 0, 0.085), (0, 0, 1)), ((0, 0, HEM), (0, 0, 1))])
cut_isoline(body, jacket_field)
cut_isoline(body, blouse_field)
skin_to(arm, body)

jf, bf = face_field(body, jacket_field), face_field(body, blouse_field)
me = body.data
me.materials.clear()
for m_ in (SKIN, JACKET, BLOUSE, TROUSERS, SHOES):
    me.materials.append(m_)
for p_, fj, fb in zip(me.polygons, jf, bf):
    c = p_.center
    if fj > 0:
        p_.material_index = 1
    elif c.z < HEM and abs(c.x) < 0.3:
        p_.material_index = 4 if c.z < 0.085 else 3
    elif fb > 0 and c.z > HEM:
        p_.material_index = 2
    else:
        p_.material_index = 0
bpy.context.view_layer.update()


def front(x, z, lift=0.0):
    ok, loc, nor, _ = body.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
    return (loc + nor * lift, nor) if ok else (Vector((x, -0.1, z)), Vector((0, -1, 0)))


parts = []


def rigid(name, bone, material, build, auto=False):
    ob = part(name, build, material)
    if auto:
        shade_auto(ob)
    weight_all(ob, bone)
    parts.append(ob)
    return ob


# ------------------------------------------------------------------ hair
S = 1.12  # head scale


def hair_build(bm):
    add_ell(bm, HC + V(0, 0.008, 0.024) * S, (0.108 * S, 0.128 * S, 0.128 * S))
    if LOOKS['hair_style'] == 'bob':
        for s in (1, -1):
            add_ell(bm, HC + V(s * 0.082, 0.012, -0.055) * S, (0.04 * S, 0.085 * S, 0.105 * S))
            add_ell(bm, HC + V(s * 0.045, -0.085, 0.085) * S, (0.06 * S, 0.035 * S, 0.035 * S), rot=(-20, 0, s * 25))
        add_ell(bm, HC + V(0, 0.07, -0.06) * S, (0.092 * S, 0.062 * S, 0.115 * S))
    else:
        add_ell(bm, HC + V(0, 0.105, 0.085) * S, (0.052 * S,) * 3)
        add_ell(bm, HC + V(0.02, -0.075, 0.1) * S, (0.075 * S, 0.04 * S, 0.03 * S), rot=(-18, 0, 12))


hair = part('Hair', hair_build, HAIR)
voxel_remesh(hair, 0.0075, 3)


def hair_field(c):
    x, y, z = (c.x - HC.x) / S, (c.y - HC.y) / S, (c.z - HC.z) / S
    if LOOKS['hair_style'] == 'bob':
        part_line = 0.07 + 0.012 * abs(x + 0.03) / 0.09  # parted fringe
        return max(z - part_line, y + 0.012, abs(x) - 0.086)
    pts = ((-0.2, 0.07), (-0.07, 0.066), (-0.04, 0.03), (0.02, 0.028), (0.06, -0.07), (0.3, -0.075))
    line = pts[-1][1]
    for (y0, z0), (y1, z1) in zip(pts, pts[1:]):
        if y <= y1:
            line = z0 + (z1 - z0) * max(0.0, (y - y0) / (y1 - y0))
            break
    return z - line


cut_isoline(hair, hair_field)
delete_faces_where(hair, [f < 0 for f in face_field(hair, hair_field)])
weight_all(hair, 'head'); parts.append(hair)

# ------------------------------------------------------------------ face
for s in (1, -1):
    e = HC + V(s * 0.04, -0.089, 0.004) * S
    rigid(f'Eye{s}', 'head', EYE_W, lambda bm: add_ell(bm, e, (0.0172 * S,) * 3))
    rigid(f'Iris{s}', 'head', EYE_I, lambda bm: add_ell(bm, e + V(0, -0.0125 * S, 0), (0.0092 * S, 0.006 * S, 0.0092 * S)))
    rigid(f'Pupil{s}', 'head', DARK, lambda bm: add_ell(bm, e + V(0, -0.0168 * S, 0), (0.0046 * S, 0.003 * S, 0.0046 * S)))

    def lid(bm):
        add_ell(bm, e, (0.0188 * S,) * 3, seg=20, rings=12)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=e + V(0, 0, 0.0085 * S), plane_no=(0, -0.3, 1), clear_inner=True)
    rigid(f'Lid{s}', 'head', SKIN, lid)
    rigid(f'Lash{s}', 'head', DARK, lambda bm: add_tube(bm, [e + V(-s * 0.016 * S, -0.0135 * S, 0.0075 * S), e + V(0, -0.0185 * S, 0.0115 * S), e + V(s * 0.019 * S, -0.012 * S, 0.0085 * S)], 0.0016, seg=5))
    rigid(f'Brow{s}', 'head', HAIR, lambda bm: add_tube(bm, [HC + V(s * 0.02, -0.107, 0.036) * S, HC + V(s * 0.042, -0.106, 0.042) * S, HC + V(s * 0.062, -0.094, 0.036) * S], 0.0032, seg=6))
    if LOOKS['glasses']:
        rigid(f'Lens{s}', 'head', FRAME, lambda bm: add_torus(bm, e + V(0, -0.024 * S, -0.002), 0.024 * S, 0.0022, rot=(90, 0, 0), seg=24, rseg=6))
        rigid(f'Temple{s}', 'head', FRAME, lambda bm: add_tube(bm, [e + V(s * 0.024 * S, -0.024 * S, 0), HC + V(s * 0.092, -0.03, 0.004) * S, HC + V(s * 0.098, 0.03, 0.0) * S], 0.0018, seg=5))
if LOOKS['glasses']:
    eL, eR = HC + V(0.04, -0.089, 0.004) * S, HC + V(-0.04, -0.089, 0.004) * S
    rigid('Bridge', 'head', FRAME, lambda bm: add_tube(bm, [eR + V(0.024 * S, -0.024 * S, 0.004), V(0, eL.y - 0.028 * S, eL.z + 0.007), eL + V(-0.024 * S, -0.024 * S, 0.004)], 0.0022, seg=5))

# a friendly smile
smile = [front(x * S, HC.z + (-0.088 + 0.009 * (abs(x) / 0.026) ** 2) * S, 0.0012)[0] for x in (-0.026, -0.014, 0, 0.014, 0.026)]
rigid('Smile', 'head', LIPS, lambda bm: add_tube(bm, smile, 0.0034, seg=6))

for sfx, s in SIDES:
    parts += add_human_hand(J, s, sfx, SKIN, scale=0.9)

# name badge on the jacket (a slot for a printed name later)
bp, bn = front(0.085, zsh - 0.115, 0.002)
rigid('Badge', 'chest', mat('Badge', '#f5f5f5', rough=0.4), lambda bm: add_box(bm, bp, (0.055, 0.006, 0.03), rot=(math.degrees(math.atan2(-bn.z, -bn.y)), 0, 0), bevel=0.002, bevel_seg=1), auto=True)

for ob in parts:
    for md in list(ob.modifiers):
        ob.modifiers.remove(md)
mesh = join(parts + [body], f'Teacher{VAR}_Mesh')
for md in list(mesh.modifiers):
    mesh.modifiers.remove(md)
bind_rigid(arm, mesh)
print('TEACHER tris:', tri_count(mesh))

anim = animations.build(arm, J, 'teacher')

if PREVIEW:
    setup_preview(sc, (900, 1200))
    add_light('AREA', (-2.5, -3, 3), 900, size=3, target=(0, 0, 1.2), name='Key')
    add_light('AREA', (3, -2, 2), 350, color=(0.6, 0.8, 1), size=3, target=(0, 0, 1.2), name='Fill')
    add_light('AREA', (0.5, 3, 3), 600, color=(1, 0.75, 0.5), size=2, target=(0, 0, 1.4), name='Rim')
    part('Floor', lambda bm: add_box(bm, (0, 0, -0.01), (12, 12, 0.02)), mat('Floor', '#20232b', rough=0.6), smooth=False)
    T = OUT + '/tmp/'
    arm.hide_render = True
    shots = sys.argv[sys.argv.index('--shots') + 1].split(',') if '--shots' in sys.argv else ['front', 'face']
    if 'front' in shots:
        render(T + f't{VAR}_front.png', add_camera('c1', (0.8, -4.4, 1.1), (0, 0, 0.9), 50))
    if 'face' in shots:
        sc.render.resolution_x, sc.render.resolution_y = 1000, 900
        render(T + f't{VAR}_face.png', add_camera('c4', (0.2, -1.15, 1.5), (0, 0, 1.4), 50))
    if 'poses' in shots:
        sc.render.resolution_x, sc.render.resolution_y = 560, 620
        sc.eevee.taa_render_samples = 12
        part('Podium', lambda bm: add_box(bm, (0, -0.5, 0.48), (1.0, 0.45, 0.96)), mat('Pod', '#39406a', rough=0.5), smooth=False)
        cam = add_camera('c6', (1.2, -3.6, 1.6), (0, -0.1, 1.15), 50)
        for name, frame in animations.PREVIEW_FRAMES:
            anim.show(name, frame)
            render(T + f't{VAR}_pose_{name}.png', cam)
else:
    bpy.ops.wm.save_as_mainfile(filepath=OUT + f'/teacher_{VAR.lower()}.blend')
    export_glb(ASSETS + f'/teacher_{VAR.lower()}.glb', [arm, mesh])
