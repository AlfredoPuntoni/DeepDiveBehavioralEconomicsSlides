"""M.O.L.A.R. — the AI contestant. An original half-man, half-machine design.
Run:  Blender -b -P build_cyborg.py -- [--preview]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from humanoid import *
import animations

PREVIEW = '--preview' in sys.argv
NOANIM = '--noanim' in sys.argv

sc = reset()
J = make_joints(shoulder=0.255)
arm = make_armature('Cyborg', J)
SH, EL, WR, KN = J['shoulder'], J['elbow'], J['wrist'], J['knuckle']  # left (machine) arm
zsh = SH.z

# ------------------------------------------------------------------ materials
SKIN = mat('Skin', '#c58a63', rough=0.55)
TOP = mat('TankTop', '#1d2b36', rough=0.8)
PANTS = mat('Pants', '#3a4034', rough=0.85)
BOOTS = mat('Boots', '#15161a', rough=0.45)
BELT = mat('Belt', '#241a12', rough=0.5)
RIM = mat('SkinEdge', '#3b2a2a', rough=0.7)
HAIR = mat('Hair', '#2a1b12', rough=0.75)
ENDO = mat('Endo', '#59616d', metallic=1.0, rough=0.32)
ENDO_D = mat('EndoDark', '#23272e', metallic=1.0, rough=0.45)
STEEL = mat('Steel', '#aab4c0', metallic=1.0, rough=0.22)
COPPER = mat('Copper', '#c9793a', metallic=1.0, rough=0.3)
RUBBER = mat('Rubber', '#101114', rough=0.6)
GLOW = mat('Glow_Cyan', '#0a2a33', emit='#2ee6ff', strength=6.0, rough=0.3)
EYE_W = mat('EyeWhite', '#e9e6df', rough=0.25)
EYE_I = mat('EyeIris', '#25435c', rough=0.2)
MOUTH = mat('Mouth', '#5a2f2a', rough=0.6)


def seg_dist(p, a, b):
    ab = b - a
    t = max(0, min(1, (p - a).dot(ab) / ab.dot(ab)))
    return (p - (a + ab * t)).length


def nz(c, scale=22.0):
    return noise.noise(c * scale)


# ------------------------------------------------------------------ flesh
J2 = dict(J)
bm = bmesh.new()
add_body(bm, J, arms=('R',))
HC = add_head(bm, J, sc=1.1, jaw=1.1, brow=1.2, nose=1.0)
body = new_obj('Body', bm)
voxel_remesh(body, 0.0095, 7, 0.5)
for v in body.data.vertices:
    if v.co.z < 0:
        v.co.z = 0


def top_field(c):
    """> 0 where the tank top covers the torso."""
    ax, z = abs(c.x), c.z
    arm_x = 0.26 - 0.115 * smoothstep(zsh - 0.22, zsh - 0.08, z)
    if z >= zsh:
        scoop = 0.085
    else:
        bottom = zsh - (0.13 if c.y < 0.01 else 0.06)
        t = (zsh - z) / (zsh - bottom)
        scoop = 0.085 * math.sqrt(max(0.0, 1 - t * t)) if t < 1 else -1.0
    return min(arm_x - ax, ax - scoop, zsh + 0.1 - z, z - 1.08)


def cut_field(c):
    """> 0 where the flesh is torn away: left of the face and neck, the left shoulder, a patch of chest."""
    w = nz(c)
    xedge = 0.036 - 0.03 * smoothstep(J['head'].z - 0.03, J['head'].z + 0.005, c.z)
    f_face = min(c.x - xedge - 0.011 * w, c.z - (J['neck'].z - 0.035))
    f_sh = 0.118 + 0.02 * w - (c - SH).length
    e = ((c.x - CHEST_C.x) / 0.08) ** 2 + ((c.z - CHEST_C.z) / 0.095) ** 2
    f_chest = min((1 + 0.3 * w - e) * 0.045, 0.02 - c.y)
    return max(f_face, f_sh, f_chest)


CHEST_C = V(0.1, -0.1, zsh - 0.165)
bisect_planes(body, [((0, 0, 0.315), (0, 0, 1)), ((0, 0, 1.045), (0, 0, 1)), ((0, 0, 1.09), (0, 0, 1))])
cut_isoline(body, top_field)
cut_isoline(body, cut_field)
skin_to(arm, body, no_deform=('upper_arm.L', 'forearm.L', 'hand.L'))

tf = face_field(body, top_field)
me = body.data
me.materials.clear()
for m_ in [SKIN, TOP, PANTS, BOOTS, BELT] + [RIM] * 5:
    me.materials.append(m_)
for p_, t in zip(me.polygons, tf):
    c = p_.center
    if abs(c.x) < 0.32 and c.z < 1.09:
        p_.material_index = 3 if c.z < 0.315 else 2 if c.z < 1.045 else 4
    else:
        p_.material_index = 1 if t > 0 else 0

# machine underlayer: a copy of the body just under the skin, kept only around the tears
endo = body.copy(); endo.data = body.data.copy(); endo.name = 'Endo'
sc.collection.objects.link(endo)
shrink(endo, 0.0075)
delete_faces_where(endo, [f < -0.03 for f in face_field(endo, cut_field)])
endo.data.materials.clear(); endo.data.materials.append(ENDO)

delete_faces_where(body, [f > 0 for f in face_field(body, cut_field)])
sol = body.modifiers.new('rim', 'SOLIDIFY')
sol.thickness = 0.0065; sol.offset = -1; sol.use_rim_only = True; sol.material_offset_rim = 5
select_only(body)
bpy.ops.object.modifier_apply(modifier='rim')
bpy.context.view_layer.update()


def hit(origin, direction, lift=0.0):
    """First point of the machine underlayer along a ray."""
    ok, loc, nor, _ = endo.ray_cast(Vector(origin), Vector(direction).normalized())
    if not ok:
        ok, loc, nor, _ = endo.closest_point_on_mesh(Vector(origin))
    return loc + nor * lift, nor


def front(x, z, lift=0.0):
    return hit((x, -0.6, z), (0, 1, 0), lift)


def lside(y, z, lift=0.0):
    return hit((0.6, y, z), (-1, 0, 0), lift)


parts = []  # rigid pieces


def rigid(name, bone, material, build, auto=True):
    ob = part(name, build, material)
    if auto:
        shade_auto(ob)
    weight_all(ob, bone)
    parts.append(ob)
    return ob


# ------------------------------------------------------------------ human half of the head
def hair_build(bm):
    add_ell(bm, HC + V(0, 0.016, 0.018), (0.105, 0.121, 0.126))
    for k, x in enumerate((-0.08, -0.05, -0.018, 0.012)):
        add_capsule(bm, HC + V(x, -0.085 + 0.008 * k, 0.118), HC + V(x * 0.9, 0.05, 0.126), 0.022, 0.018, seg=12)


hair = part('Hair', hair_build, HAIR)
voxel_remesh(hair, 0.0075, 2)


def hair_field(c):
    y, z = c.y - HC.y, c.z - HC.z
    pts = ((-0.2, 0.078), (-0.06, 0.07), (-0.035, 0.036), (0.025, 0.03), (0.06, -0.08), (0.3, -0.085))
    line = pts[-1][1]
    for (y0, z0), (y1, z1) in zip(pts, pts[1:]):
        if y <= y1:
            line = z0 + (z1 - z0) * max(0.0, (y - y0) / (y1 - y0))
            break
    return min(z - line, -(c.x - 0.004 - 0.008 * nz(c, 40)))


cut_isoline(hair, hair_field)
delete_faces_where(hair, [f < 0 for f in face_field(hair, hair_field)])
weight_all(hair, 'head'); parts.append(hair)

EYE_R = HC + V(-0.04, -0.09, 0.006)
rigid('Brow', 'head', HAIR, lambda bm: add_ell(bm, HC + V(-0.043, -0.117, 0.036), (0.03, 0.009, 0.0075), rot=(0, 10, 8)), auto=False)
rigid('EyeR', 'head', EYE_W, lambda bm: add_ell(bm, EYE_R, (0.0175,) * 3), auto=False)
rigid('IrisR', 'head', EYE_I, lambda bm: add_ell(bm, EYE_R + V(0, -0.0122, 0), (0.0085, 0.006, 0.0085)), auto=False)
rigid('PupilR', 'head', RUBBER, lambda bm: add_ell(bm, EYE_R + V(0, -0.0165, 0), (0.0042, 0.003, 0.0042)), auto=False)


def lid(bm):
    add_ell(bm, EYE_R, (0.0192,) * 3, seg=20, rings=12)
    r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=EYE_R + V(0, 0, 0.0065), plane_no=(0, -0.45, 1), clear_inner=True)


rigid('LidR', 'head', SKIN, lid, auto=False)
rigid('MouthR', 'head', MOUTH, lambda bm: add_ell(bm, HC + V(-0.019, -0.1135, -0.0925), (0.022, 0.007, 0.0036), rot=(0, 0, -12)), auto=False)

# ------------------------------------------------------------------ machine half of the head
EYE = HC + V(0.04, -0.086, 0.006)


def eye_socket(bm):
    add_torus(bm, EYE + V(0, -0.012, 0), 0.02, 0.0065, rot=(90, 0, 0), seg=20, rseg=8)
    add_cyl(bm, EYE + V(0, 0.012, 0), EYE + V(0, -0.012, 0), 0.021, 0.018, seg=20)


rigid('EyeSocket', 'head', ENDO_D, eye_socket)
rigid('EyeGlow', 'head', GLOW, lambda bm: add_ell(bm, EYE + V(0, -0.011, 0), (0.0135, 0.008, 0.0135)), auto=False)


def vent(z, x0=0.012, x1=0.056, n=6, lift=0.004):
    return [front(x0 + (x1 - x0) * k / (n - 1), HC.z + z, lift)[0] for k in range(n)]


rigid('MouthVents', 'head', STEEL, lambda bm: [add_tube(bm, vent(z), 0.0042, seg=6) for z in (-0.082, -0.108)], auto=False)
rigid('MouthGlow', 'head', GLOW, lambda bm: add_tube(bm, vent(-0.095, lift=0.002), 0.0036, seg=6), auto=False)

CHK_A = front(0.07, HC.z - 0.02, 0.007)[0]
CHK_B = lside(-0.04, HC.z - 0.105, 0.007)[0]
HINGE = lside(0.0, HC.z - 0.055)[0]
EAR = lside(0.016, HC.z - 0.005)[0]


def face_mech(bm):
    add_cyl(bm, CHK_A, CHK_A.lerp(CHK_B, 0.55), 0.008, seg=12)
    add_ell(bm, CHK_A, (0.0115,) * 3, seg=12, rings=8)
    add_ell(bm, CHK_B, (0.0115,) * 3, seg=12, rings=8)
    add_cyl(bm, HINGE + V(-0.004, 0, 0), HINGE + V(0.012, 0, 0), 0.023, seg=20)
    add_cyl(bm, EAR + V(-0.004, 0, 0), EAR + V(0.015, 0, 0), 0.029, 0.025, seg=20)
    for x, z in ((0.035, 0.07), (0.075, 0.055), (0.05, 0.105)):
        add_ell(bm, front(x, HC.z + z, 0.001)[0], (0.0062,) * 3, seg=10, rings=6)
    for y, z in ((-0.05, 0.075), (0.05, 0.085), (0.07, 0.02)):
        add_ell(bm, lside(y, HC.z + z, 0.001)[0], (0.0062,) * 3, seg=10, rings=6)


rigid('FaceMech', 'head', ENDO_D, face_mech)
ANT = EAR + V(0.03, 0.04, 0.095)


def face_rods(bm):
    add_cyl(bm, CHK_A, CHK_B, 0.0045, seg=10)
    add_cyl(bm, EAR + V(0.01, 0, 0), ANT, 0.0036, seg=8)
    add_torus(bm, EAR + V(0.0155, 0, 0), 0.018, 0.0036, rot=(0, 90, 0), seg=18, rseg=6)
    # two seams over the skull, front to back
    for z in (0.05, 0.095):
        pts = []
        for k in range(8):
            y = HC.y - 0.07 + 0.15 * k / 7
            ok, loc, nor, _ = endo.ray_cast(Vector((0.6, y, HC.z + z)), Vector((-1, 0, 0)))
            if ok and loc.x > 0.03:
                pts.append(loc + nor * 0.0008)
        if len(pts) > 2:
            add_tube(bm, pts, 0.0028, seg=6)


rigid('FaceRods', 'head', STEEL, face_rods)
rigid('AntennaTip', 'head', GLOW, lambda bm: add_ell(bm, ANT, (0.0075,) * 3, seg=10, rings=6), auto=False)


def neck_cables(bm):
    for k, (y0, r) in enumerate(((-0.03, 0.0085), (0.008, 0.0098), (0.042, 0.0075))):
        top = lside(y0, HC.z - 0.135, 0.004)[0]
        bot = hit((0.09 + 0.012 * k, y0 * 0.8, 2.2), (0, 0, -1), 0.004)[0]
        mid = top.lerp(bot, 0.5) + V(0.02, 0, 0)
        add_tube(bm, [top + V(-0.004, 0, 0.02), top, mid, bot, bot + V(0.012, 0, -0.02)], r, seg=7)


rigid('NeckCables', 'neck', RUBBER, neck_cables, auto=False)

# ------------------------------------------------------------------ chest opening
CORE, CORE_N = front(CHEST_C.x, CHEST_C.z)


def ribs(bm):
    for dz in (-0.06, -0.02, 0.02, 0.06):
        pts = [front(CHEST_C.x - 0.09 + 0.18 * k / 6, CHEST_C.z + dz + 0.006 * math.cos(k * 1.05), 0.008)[0] for k in range(7)]
        add_tube(bm, pts, 0.0075, seg=7)


rigid('Ribs', 'chest', STEEL, ribs, auto=False)


def core_ring(bm):
    rot = tuple(math.degrees(a) for a in rot_between((0, 0, 1), CORE_N).to_euler('XYZ'))
    add_torus(bm, CORE + CORE_N * 0.003, 0.036, 0.0065, rot=rot, seg=24, rseg=8)


rigid('CoreRing', 'chest', COPPER, core_ring)
rigid('Core', 'chest', GLOW, lambda bm: add_cyl(bm, CORE - CORE_N * 0.004, CORE + CORE_N * 0.004, 0.033, seg=24))

# belt buckle
rigid('Buckle', 'hips', STEEL, lambda bm: add_box(bm, hit((0, -0.6, 1.068), (0, 1, 0))[0] if False else (0, -0.112, 1.068), (0.06, 0.02, 0.04), bevel=0.005))

# ------------------------------------------------------------------ machine arm
D = J['arm_dir'].normalized()
FWD = V(0, -1, 0)
OUTW = D.cross(FWD).normalized()
if OUTW.x < 0:
    OUTW = -OUTW  # points away from the body


def shoulder_ball(bm):
    add_ell(bm, SH, (0.072,) * 3, seg=24, rings=12)


rigid('ShoulderBall', 'shoulder.L', ENDO, shoulder_ball, auto=False)
rigid('ShoulderRing', 'shoulder.L', COPPER, lambda bm: add_torus(bm, SH + V(-0.03, 0, 0.01), 0.066, 0.008, rot=(0, 75, 0), seg=28, rseg=8))


def pauldron(bm):
    add_ell(bm, SH + V(0.012, 0, 0.02), (0.094, 0.09, 0.08), seg=28, rings=14)
    no = (OUTW * 0.75 + V(0, 0, 0.65)).normalized()
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=SH + no * 0.028, plane_no=no, clear_inner=True)


pd = rigid('Pauldron', 'upper_arm.L', ENDO_D, pauldron, auto=False)
m = pd.modifiers.new('s', 'SOLIDIFY'); m.thickness = 0.008; m.offset = 1
apply_modifiers(pd); pd.data.materials.append(ENDO_D)
for p in pd.data.polygons:
    p.use_smooth = True


def upper_arm(bm):
    add_cyl(bm, SH, EL, 0.027, 0.024, seg=14)
    for sy in (1, -1):
        o = FWD * 0.036 * sy
        a, b = SH + D * 0.07 + o, EL - D * 0.035 + o
        add_cyl(bm, a, a.lerp(b, 0.58), 0.0165, seg=12)
        add_ell(bm, a, (0.02,) * 3, seg=12, rings=8)
        add_ell(bm, b, (0.018,) * 3, seg=12, rings=8)
    # inner strut on the body side
    o = -OUTW * 0.034
    add_cyl(bm, SH + D * 0.08 + o, EL - D * 0.04 + o, 0.011, seg=10)


rigid('UpperArm', 'upper_arm.L', ENDO, upper_arm)


def upper_rods(bm):
    for sy in (1, -1):
        o = FWD * 0.036 * sy
        add_cyl(bm, SH + D * 0.07 + o, EL - D * 0.035 + o, 0.0085, seg=10)


rigid('UpperRods', 'upper_arm.L', STEEL, upper_rods)


def arm_plate(bm):
    c = SH.lerp(EL, 0.5) + OUTW * 0.03
    M = Matrix((OUTW, FWD, D)).transposed().to_4x4()
    M.translation = c
    vs = bmesh.ops.create_cube(bm, size=1, matrix=M @ Matrix.Diagonal((0.022, 0.085, 0.17, 1)))['verts']
    bmesh.ops.bevel(bm, geom=list({e for v in vs for e in v.link_edges}), offset=0.008, segments=2, affect='EDGES')


rigid('ArmPlate', 'upper_arm.L', COPPER, arm_plate)


def elbow(bm):
    add_cyl(bm, EL - FWD * 0.05, EL + FWD * 0.05, 0.043, seg=20)
    add_cyl(bm, EL - FWD * 0.058, EL + FWD * 0.058, 0.02, seg=12)


rigid('Elbow', 'upper_arm.L', ENDO_D, elbow)
rigid('ElbowCaps', 'upper_arm.L', COPPER, lambda bm: [add_torus(bm, EL + FWD * 0.05 * s, 0.03, 0.006, rot=(90, 0, 0), seg=20, rseg=6) for s in (1, -1)])

FD = (WR - EL).normalized()


def forearm(bm):
    for sy in (1, -1):
        o = FWD * 0.024 * sy
        add_cyl(bm, EL + o, WR + o * 0.8, 0.0135, 0.012, seg=10)
    a, b = EL + FD * 0.05, EL + FD * 0.22
    add_cyl(bm, a, b, 0.047, 0.038, seg=8)
    add_cyl(bm, b, b + FD * 0.012, 0.038, 0.03, seg=8)
    add_cyl(bm, a - FD * 0.012, a, 0.036, 0.047, seg=8)
    add_ell(bm, WR, (0.03,) * 3, seg=16, rings=8)


rigid('Forearm', 'forearm.L', ENDO, forearm, auto=True)


def fore_strip(bm):
    M = Matrix((OUTW, FWD, FD)).transposed().to_4x4()
    M.translation = EL + FD * 0.135 + OUTW * 0.042
    bmesh.ops.create_cube(bm, size=1, matrix=M @ Matrix.Diagonal((0.008, 0.016, 0.13, 1)))


rigid('ForeStrip', 'forearm.L', GLOW, fore_strip)
rigid('WristCuff', 'forearm.L', COPPER, lambda bm: add_torus(bm, WR - FD * 0.025, 0.027, 0.007,
                                                              rot=tuple(math.degrees(a) for a in rot_between((0, 0, 1), FD).to_euler()), seg=20, rseg=6))

# machine hand
u, f, n = hand_frame(J, 1)
HM = Matrix((u, f, n)).transposed().to_4x4()


def mech_palm(bm):
    M = HM.copy(); M.translation = WR + u * 0.055
    vs = bmesh.ops.create_cube(bm, size=1, matrix=M @ Matrix.Diagonal((0.085, 0.082, 0.03, 1)))['verts']
    bmesh.ops.bevel(bm, geom=list({e for v in vs for e in v.link_edges}), offset=0.008, segments=2, affect='EDGES')
    add_cyl(bm, KN - f * 0.042 - u * 0.004, KN + f * 0.042 - u * 0.004, 0.0125, seg=12)


rigid('MechPalm', 'hand.L', ENDO_D, mech_palm)


def mech_fingers(bm):
    for off in (0.029, 0.0, -0.029):
        b0 = KN + f * off
        b1 = b0 + (u + n * 0.25).normalized() * 0.045
        b2 = b1 + (u + n * 0.8).normalized() * 0.04
        add_cyl(bm, b0, b1, 0.0105, 0.0095, seg=8)
        add_cyl(bm, b1, b2, 0.0095, 0.006, seg=8)


rigid('MechFingers', 'fingers.L', ENDO, mech_fingers)


def mech_knuckles(bm):
    for off in (0.029, 0.0, -0.029):
        b0 = KN + f * off
        b1 = b0 + (u + n * 0.25).normalized() * 0.045
        add_ell(bm, b0, (0.0135,) * 3, seg=10, rings=6)
        add_ell(bm, b1, (0.0118,) * 3, seg=10, rings=6)


rigid('MechKnuckles', 'fingers.L', COPPER, mech_knuckles, auto=False)


def mech_thumb(bm):
    t0, t1 = J['thumb0'], J['thumb1']
    add_cyl(bm, t0, t1, 0.012, 0.0085, seg=8)
    add_ell(bm, t0, (0.015,) * 3, seg=10, rings=6)


rigid('MechThumb', 'thumb.L', ENDO, mech_thumb)

# ------------------------------------------------------------------ human right hand
parts += add_human_hand(J, -1, 'R', SKIN, scale=1.12)

# ------------------------------------------------------------------ assemble
print('TRIS', sorted(((tri_count(o), o.name) for o in parts + [endo, body]), reverse=True)[:12])
for ob in parts + [endo]:
    for md in list(ob.modifiers):
        ob.modifiers.remove(md)
mesh = join(parts + [endo, body], 'Cyborg_Mesh')
for md in list(mesh.modifiers):
    mesh.modifiers.remove(md)
bind_rigid(arm, mesh)
print('CYBORG tris:', sum(len(p.vertices) - 2 for p in mesh.data.polygons), 'verts:', len(mesh.data.vertices))

if not NOANIM:
    anim = animations.build(arm, J, 'cyborg')

if PREVIEW:
    setup_preview(sc, (1100, 1300))
    add_light('AREA', (-2.5, -3, 3), 900, size=3, target=(0, 0, 1.2), name='Key')
    add_light('AREA', (3, -2, 2), 350, color=(0.6, 0.8, 1), size=3, target=(0, 0, 1.2), name='Fill')
    add_light('AREA', (0.5, 3, 3), 600, color=(1, 0.75, 0.5), size=2, target=(0, 0, 1.4), name='Rim')
    floor = part('Floor', lambda bm: add_box(bm, (0, 0, -0.01), (12, 12, 0.02)), mat('Floor', '#20232b', rough=0.6), smooth=False)
    T = OUT + '/tmp/'
    shots = sys.argv[sys.argv.index('--shots') + 1].split(',') if '--shots' in sys.argv else ['front', 'left', 'face']
    arm.hide_render = True
    if 'front' in shots:
        render(T + 'cy_front.png', add_camera('c1', (0, -5.2, 1.15), (0, 0, 1.0), 50))
    if 'left' in shots:
        render(T + 'cy_left.png', add_camera('c2', (3.4, -3.6, 1.6), (0.05, 0, 1.05), 50))
    if 'right' in shots:
        render(T + 'cy_right.png', add_camera('c3', (-3.4, -3.6, 1.6), (0, 0, 1.05), 50))
    if 'back' in shots:
        render(T + 'cy_back.png', add_camera('c5', (1.5, 4.8, 1.6), (0, 0, 1.05), 50))
    if 'face' in shots:
        sc.render.resolution_x, sc.render.resolution_y = 1200, 1100
        render(T + 'cy_face.png', add_camera('c4', (0.25, -1.25, 1.72), (0.02, 0, 1.6), 50))
    if 'poses' in shots and not NOANIM:
        sc.render.resolution_x, sc.render.resolution_y = 560, 620
        sc.eevee.taa_render_samples = 12
        part('Podium', lambda bm: add_box(bm, (0, -0.55, 0.55), (1.0, 0.5, 1.1)), mat('Pod', '#39406a', rough=0.5), smooth=False)
        cam = add_camera('c6', (1.6, -4.6, 1.75), (0, -0.1, 1.2), 50)
        only = sys.argv[sys.argv.index('--clips') + 1].split(',') if '--clips' in sys.argv else None
        for name, frame in animations.PREVIEW_FRAMES:
            if only and name not in only:
                continue
            anim.show(name, frame)
            render(T + f'cy_pose_{name}.png', cam)
else:
    bpy.ops.wm.save_as_mainfile(filepath=OUT + '/cyborg.blend')
    export_glb(ASSETS + '/cyborg.glb', [arm, mesh])
