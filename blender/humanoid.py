"""Shared humanoid: skeleton, body shape, hands, and the animation helper.
Characters face -Y. Their left side is +X. Rest pose is an A-pose."""
import bpy, bmesh, math
from mathutils import Vector, Matrix, Euler, Quaternion
from lib import *

SIDES = (('L', 1), ('R', -1))


def V(*a):
    return Vector(a)


def mirror(v):
    return Vector((-v[0], v[1], v[2]))


# ------------------------------------------------------------------ joints
def make_joints(h=1.92, shoulder=0.24, hip=0.11, arm_deg=40, upper=0.33, fore=0.29, hand=0.095, neck_y=0.01, head_drop=0.0):
    z = lambda f: f * h
    a = math.radians(arm_deg)
    d = V(math.sin(a), 0, -math.cos(a))
    sh = V(shoulder, 0, z(0.8125))
    el = sh + d * upper
    wr = el + d * fore + V(0, -0.02, 0)
    kn = wr + d * hand + V(0, -0.005, 0)
    tip = kn + (d + V(-0.25, 0, -0.1)).normalized() * 0.075
    J = {
        'hips': V(0, 0, z(0.52)), 'spine': V(0, 0, z(0.583)), 'chest': V(0, 0, z(0.677)),
        'neck': V(0, neck_y, z(0.843) - head_drop * 0.5), 'head': V(0, 0, z(0.89) - head_drop), 'head_top': V(0, 0, h - head_drop),
        'clav': V(0.03, 0, z(0.8125)), 'shoulder': sh, 'elbow': el, 'wrist': wr, 'knuckle': kn, 'fingertip': tip,
        'hipj': V(hip, 0, z(0.52)), 'knee': V(hip + 0.01, -0.01, z(0.27)), 'ankle': V(hip + 0.01, 0.012, z(0.047)),
        'toe': V(hip + 0.015, -0.17, 0.02),
        'arm_dir': d, 'h': h,
    }
    J['thumb0'] = wr + d * 0.03 + V(0, -0.038, 0)
    J['thumb1'] = J['thumb0'] + (d * 0.75 + V(0, -0.65, 0)).normalized() * 0.06
    return J


def side(J, key, s):
    v = J[key]
    return v if s > 0 else mirror(v)


def make_armature(name, J):
    ad = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, ad)
    bpy.context.scene.collection.objects.link(arm)
    select_only(arm)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = ad.edit_bones

    def bone(n, head, tail, parent=None, deform=True):
        b = eb.new(n)
        b.head, b.tail = head, tail
        b.roll = 0
        if parent:
            b.parent = eb[parent]
        b.use_deform = deform
        return b

    bone('root', (0, 0, 0), (0, 0.25, 0), deform=False)
    bone('hips', J['hips'], J['spine'], 'root')
    bone('spine', J['spine'], J['chest'], 'hips')
    bone('chest', J['chest'], J['neck'], 'spine')
    bone('neck', J['neck'], J['head'], 'chest')
    bone('head', J['head'], J['head_top'], 'neck')
    for sfx, s in SIDES:
        g = lambda k: side(J, k, s)
        bone('shoulder.' + sfx, g('clav'), g('shoulder'), 'chest')
        bone('upper_arm.' + sfx, g('shoulder'), g('elbow'), 'shoulder.' + sfx)
        bone('forearm.' + sfx, g('elbow'), g('wrist'), 'upper_arm.' + sfx)
        bone('hand.' + sfx, g('wrist'), g('knuckle'), 'forearm.' + sfx)
        bone('fingers.' + sfx, g('knuckle'), g('fingertip'), 'hand.' + sfx)
        bone('thumb.' + sfx, g('thumb0'), g('thumb1'), 'hand.' + sfx)
        bone('thigh.' + sfx, g('hipj'), g('knee'), 'hips')
        bone('shin.' + sfx, g('knee'), g('ankle'), 'thigh.' + sfx)
        bone('foot.' + sfx, g('ankle'), g('toe'), 'shin.' + sfx)
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.show_in_front = True
    return arm


# ------------------------------------------------------------------ body shape
DEFAULT_BODY = dict(
    rib=(0.19, 0.118, 0.2), rib_dz=-0.19,
    pec=(0.115, 0.046, 0.078), pec_on=True,
    lat=(0.075, 0.07), lat_on=True,
    trap=(0.055, 0.046),
    belly=(0.148, 0.104, 0.17), belly_z=0.615,
    abs_on=True,
    pelvis=(0.15, 0.112, 0.12), pelvis_dz=0.03,
    glute=(0.088, 0.085, 0.10),
    neck=(0.07, 0.064),
    delt=(0.09, 0.088, 0.09),
    upper=(0.068, 0.054), biceps=(0.062, 0.064, 0.11), triceps=(0.054, 0.054, 0.105),
    fore=(0.058, 0.04), fore_bulge=(0.062, 0.058, 0.095),
    thigh=(0.098, 0.078), knee=0.078, shin=(0.078, 0.07),
    boot=(0.06, 0.052), boot_shaft=0.072, boot_top=0.30, sole=(0.115, 0.29, 0.06),
    bust=None,
    head_scale=1.0,
)


def add_body(bm, J, P=None, arms=('L', 'R')):
    P = {**DEFAULT_BODY, **(P or {})}
    zsh = J['shoulder'].z
    ad = math.degrees(math.atan2(J['arm_dir'].x, -J['arm_dir'].z))
    # torso
    add_ell(bm, (0, 0.005, zsh + P['rib_dz']), P['rib'])
    add_ell(bm, (0, -0.005, J['h'] * P['belly_z']), P['belly'])
    add_ell(bm, (0, 0.005, J['hips'].z + P['pelvis_dz']), P['pelvis'])
    add_capsule(bm, (0, 0.02, zsh + 0.02), J['head'] + V(0, 0.005, 0.03), *P['neck'])
    for sfx, s in SIDES:
        if P['pec_on']:
            add_ell(bm, (s * 0.092, -0.074, zsh - 0.125), P['pec'], rot=(6, 0, s * 6))
        if P['lat_on']:
            add_capsule(bm, (s * (J['shoulder'].x - 0.055), 0.025, zsh - 0.1), (s * 0.125, 0.0, zsh - 0.4), P['lat'][0], P['lat'][1])
        add_capsule(bm, (s * 0.04, 0.03, zsh + P.get('trap_rise', 0.07)), (s * (J['shoulder'].x - 0.05), 0.02, zsh + 0.015), *P['trap'])
        add_ell(bm, (s * P.get('glute_x', 0.085), 0.065, J['hips'].z - 0.03), P['glute'])
        if P['abs_on']:
            for k in range(3):
                add_ell(bm, (s * 0.04, -P['belly'][1] + 0.004, J['h'] * P['belly_z'] + 0.075 - k * 0.062), (0.036, 0.02, 0.027))
        if P['bust']:
            add_ell(bm, (s * 0.068, -0.062, zsh - 0.15), P['bust'])
        # legs and boots
        hipj, knee, ankle, toe = (side(J, k, s) for k in ('hipj', 'knee', 'ankle', 'toe'))
        add_capsule(bm, hipj, knee, *P['thigh'])
        add_ell(bm, knee, (P['knee'],) * 3)
        add_capsule(bm, knee, ankle + V(0, 0, 0.1), *P['shin'])
        add_capsule(bm, ankle + V(0, 0.01, -0.02), toe + V(0, 0.03, 0.035), *P['boot'])
        add_capsule(bm, ankle + V(0, 0, -0.02), V(ankle.x, ankle.y, P['boot_top']), P['boot_shaft'], P['boot_shaft'] * 0.95)
        add_box(bm, (ankle.x, ankle.y - P['sole'][1] * 0.155, P['sole'][2] / 3), P['sole'], bevel=0.02)
        # arms
        if sfx in arms:
            sh, el, wr = (side(J, k, s) for k in ('shoulder', 'elbow', 'wrist'))
            add_ell(bm, sh + V(s * 0.015, 0, 0), P['delt'])
            add_capsule(bm, sh, el, *P['upper'])
            mid = sh.lerp(el, 0.5)
            if P['biceps']:
                add_ell(bm, mid + V(0, -0.022, 0), P['biceps'], rot=(0, -s * ad, 0))
                add_ell(bm, sh.lerp(el, 0.45) + V(0, 0.025, 0), P['triceps'], rot=(0, -s * ad, 0))
            add_capsule(bm, el, wr, *P['fore'])
            if P['fore_bulge']:
                add_ell(bm, el.lerp(wr, 0.28), P['fore_bulge'], rot=(0, -s * ad, 0))


def add_head(bm, J, sc=1.0, jaw=1.0, brow=1.0, nose=1.0, soft=False):
    """Stylised head. soft=True gives a rounder, gentler face. Returns the head centre."""
    hc = J['head'] + V(0, -0.005, 0.09 * sc)
    S = lambda *r: tuple(x * sc for x in r)
    O = lambda x, y, z: hc + V(x * sc, y * sc, z * sc)
    add_ell(bm, O(0, 0.012, 0.012), S(0.092, 0.108, 0.115))
    if soft:
        add_ell(bm, O(0, -0.022, -0.05), S(0.08 * jaw, 0.088, 0.088))
        add_ell(bm, O(0, -0.06, -0.106), S(0.04 * jaw, 0.036, 0.03))
        add_ell(bm, O(0, -0.106, -0.03), S(0.012 * nose, 0.02 * nose, 0.026), rot=(-18, 0, 0))
        add_ell(bm, O(0, -0.117, -0.046), S(0.0145 * nose, 0.014 * nose, 0.0125 * nose))
        for s in (1, -1):
            add_ell(bm, O(s * 0.046, -0.058, -0.045), S(0.036, 0.04, 0.036))
            add_ell(bm, O(s * 0.094, 0.012, -0.012), S(0.011, 0.024, 0.032), rot=(0, 0, s * 15))
        return hc
    add_ell(bm, O(0, -0.03, -0.062), S(0.074 * jaw, 0.082, 0.078))
    add_ell(bm, O(0, -0.072, -0.118), S(0.042 * jaw, 0.032, 0.028))
    add_ell(bm, O(0, -0.108, -0.018), S(0.016 * nose, 0.026 * nose, 0.036), rot=(-18, 0, 0))
    add_ell(bm, O(0, -0.124, -0.042), S(0.019 * nose, 0.019 * nose, 0.017 * nose))
    for s in (1, -1):
        add_ell(bm, O(s * 0.016, -0.112, -0.046), S(0.012 * nose, 0.013 * nose, 0.011 * nose))
    add_ell(bm, O(0, -0.097, -0.078), S(0.03, 0.013, 0.011))
    for s in (1, -1):
        add_ell(bm, O(s * 0.058, -0.012, -0.085), S(0.028 * jaw, 0.04, 0.035))
        add_ell(bm, O(s * 0.04, -0.09, 0.024), S(0.042, 0.022 * brow, 0.016 * brow), rot=(0, s * -6, 0))
        add_ell(bm, O(s * 0.055, -0.068, -0.03), S(0.03, 0.03, 0.022))
        add_ell(bm, O(s * 0.094, 0.012, -0.012), S(0.012, 0.026, 0.036), rot=(0, 0, s * 15))
    return hc


# ------------------------------------------------------------------ hands
def hand_frame(J, s):
    """Axes of a hand in rest pose: u along the fingers, f toward the thumb, n out of the palm."""
    u = side(J, 'arm_dir', s).normalized()
    f = V(0, -1, 0)
    n = u.cross(f)
    if n.x * s > 0:  # palm faces the body
        n = -n
    return u, f, n


def add_human_hand(J, s, sfx, material, scale=1.0):
    """Mitten-style hand with a finger block and a thumb. Returns objects weighted to hand/fingers/thumb."""
    u, f, n = hand_frame(J, s)
    wr = side(J, 'wrist', s)
    kn = side(J, 'knuckle', s)
    obs = []
    palm_len = (kn - wr).length

    def palm(bm):
        M = Matrix((u, f, n)).transposed().to_4x4()
        M.translation = wr + u * (palm_len * 0.55)
        vs = bmesh.ops.create_cube(bm, size=1, matrix=M @ Matrix.Diagonal((palm_len * 1.05, 0.082 * scale, 0.032 * scale, 1)))['verts']
        bmesh.ops.bevel(bm, geom=list({e for v in vs for e in v.link_edges}), offset=0.012 * scale, segments=3, affect='EDGES')
        add_ell(bm, wr + u * 0.01, (0.036 * scale,) * 3)
    obs.append(weight_all(part('palm.' + sfx, palm, material), 'hand.' + sfx))

    def fingers(bm):
        for i, off in enumerate((0.03, 0.01, -0.01, -0.03)):
            L = (0.07, 0.078, 0.073, 0.058)[i] * scale
            b0 = kn + f * off * scale - u * 0.006
            b1 = b0 + (u + n * 0.25).normalized() * L * 0.55
            b2 = b1 + (u + n * 0.75).normalized() * L * 0.5
            add_capsule(bm, b0, b1, 0.0105 * scale, 0.0098 * scale, seg=10)
            add_capsule(bm, b1, b2, 0.0098 * scale, 0.0088 * scale, seg=10)
    obs.append(weight_all(part('fingers.' + sfx, fingers, material), 'fingers.' + sfx))

    def thumb(bm):
        t0, t1 = side(J, 'thumb0', s), side(J, 'thumb1', s)
        add_capsule(bm, t0 - (t1 - t0) * 0.3, t1, 0.0135 * scale, 0.011 * scale, seg=10)
    obs.append(weight_all(part('thumb.' + sfx, thumb, material), 'thumb.' + sfx))
    return obs


# ------------------------------------------------------------------ skinning
def skin_to(arm, ob, no_deform=()):
    """Automatic weights, with some bones left out."""
    hidden = []
    for b in arm.data.bones:
        if b.use_deform and (b.name in no_deform or b.name.startswith(('fingers', 'thumb'))):
            b.use_deform = False
            hidden.append(b)
    select_only(ob, arm)
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for b in hidden:
        b.use_deform = True
    if not ob.vertex_groups or not any(v.groups for v in ob.data.vertices):
        raise RuntimeError('automatic weights failed for ' + ob.name)
    return ob


def bind_rigid(arm, ob):
    """Parent an object that already has vertex groups."""
    ob.parent = arm
    m = ob.modifiers.new('Armature', 'ARMATURE')
    m.object = arm
    return ob


def assign_materials(ob, materials, classify):
    """classify(center, normal) -> index into materials."""
    me = ob.data
    me.materials.clear()
    for m in materials:
        me.materials.append(m)
    for p in me.polygons:
        p.material_index = classify(p.center, p.normal)


def delete_faces(ob, test):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    doomed = [f for f in bm.faces if test(f.calc_center_median(), f.normal)]
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    bm.to_mesh(ob.data); bm.free()


def keep_faces(ob, test):
    delete_faces(ob, lambda c, n: not test(c, n))


def shrink(ob, dist):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bm.normal_update()
    for v in bm.verts:
        v.co -= v.normal * dist
    bm.to_mesh(ob.data); bm.free()


# ------------------------------------------------------------------ animation
class Animator:
    """Author poses as XYZ degrees about the armature's own axes (X = to the character's left,
    -Y = forward, Z = up). Each pose is complete: bones left out take the base pose."""

    def __init__(self, arm, J, base=None):
        self.arm, self.J = arm, J
        self.rest = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
        self.base = base or {}
        arm.animation_data_create()
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
        self.curl_axis = {}
        for sfx, s in SIDES:
            u, f, n = hand_frame(J, s)
            self.curl_axis['fingers.' + sfx] = u.cross(n).normalized()
            self.curl_axis['thumb.' + sfx] = (n * -1.0).normalized() if s > 0 else n.normalized()
        self.actions = []

    def local_quat(self, bone, D):
        R = self.rest[bone]
        return (R.inverted() @ D @ R).to_quaternion()

    def pose_quats(self, pose):
        """Bone values: (x, y, z) degrees, or ('dir', (x, y, z)[, twist]) to aim a limb in armature space."""
        full = {**self.base, **pose}
        out = {}
        W = {'root': Matrix.Identity(3)}
        for bone in self.arm.data.bones:
            b = bone.name
            if b == 'root':
                continue
            Wp = W[bone.parent.name]
            v = full.get(b)
            if b in self.curl_axis:
                D = Matrix.Rotation(math.radians(v if v is not None else 0), 3, self.curl_axis[b])
            elif v is not None and v[0] == 'dir':
                target = Vector(v[1]).normalized()
                cur = (Wp @ (self.rest[b] @ Vector((0, 1, 0)))).normalized()
                Wb = cur.rotation_difference(target).to_matrix() @ Wp
                if len(v) > 2 and v[2]:
                    Wb = Matrix.Rotation(math.radians(v[2]), 3, target) @ Wb
                D = Wp.inverted() @ Wb
            else:
                x, y, z = v if v is not None else (0, 0, 0)
                D = Euler((math.radians(x), math.radians(y), math.radians(z)), 'XYZ').to_matrix()
            W[b] = Wp @ D
            out[b] = self.local_quat(b, D)
        loc = full.get('move', (0, 0, 0))
        return out, self.rest['hips'].inverted() @ Vector(loc)

    def action(self, name, keys, loop=False):
        """keys: list of (frame, pose dict). 'move' is a hips offset in metres. Curl bones take one angle."""
        arm = self.arm
        act = bpy.data.actions.new(name)
        arm.animation_data.action = act
        prev = {}
        last = max(f for f, _ in keys)
        for frame, pose in keys:
            quats, loc = self.pose_quats(pose)
            for b, q in quats.items():
                if b in prev and prev[b].dot(q) < 0:
                    q = -q
                prev[b] = q
                pb = arm.pose.bones[b]
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=frame, group=b)
            hp = arm.pose.bones['hips']
            hp.location = loc
            hp.keyframe_insert('location', frame=frame, group='hips')
        act.frame_range = (min(f for f, _ in keys), last)
        act.use_frame_range = True
        act['loop'] = bool(loop)
        act.use_fake_user = True
        self.actions.append(act)
        return act

    def finish(self):
        """Stash every action on its own NLA track so the glTF exporter writes them all."""
        arm = self.arm
        ad = arm.animation_data
        ad.action = None
        for act in self.actions:
            tr = ad.nla_tracks.new()
            tr.name = act.name
            st = tr.strips.new(act.name, int(act.frame_range[0]), act)
            st.name = act.name
            if hasattr(st, 'action_slot') and act.slots:
                st.action_slot = act.slots[0]
            tr.mute = True
        for pb in arm.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)

    def show(self, name, frame):
        """Pose the rig from one action at one frame (for preview renders)."""
        ad = self.arm.animation_data
        act = bpy.data.actions[name]
        ad.action = act
        if hasattr(ad, 'action_slot') and act.slots:
            ad.action_slot = act.slots[0]
        bpy.context.scene.frame_set(frame)


# ------------------------------------------------------------------ clean region edges
def bisect_planes(ob, planes):
    """Cut edge loops into the mesh at the given planes: list of (point, normal)."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, dist=1e-5)
    bm.to_mesh(ob.data); bm.free()


def snap_isoline(ob, F, iters=3):
    """Slide vertices next to the zero line of field F onto it, staying on the surface.
    After this, faces sit cleanly on one side, so region edges come out smooth, not stepped."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new(); bm.from_mesh(ob.data)
    tree = BVHTree.FromBMesh(bm)
    val = {v.index: F(v.co) for v in bm.verts}
    move = set()
    for e in bm.edges:
        a, b = e.verts
        fa, fb = val[a.index], val[b.index]
        if (fa > 0) != (fb > 0):
            move.add(a if abs(fa) <= abs(fb) else b)
    eps = 1e-3
    for v in move:
        p = v.co.copy()
        for _ in range(iters):
            f0 = F(p)
            g = Vector(((F(p + Vector((eps, 0, 0))) - f0) / eps, (F(p + Vector((0, eps, 0))) - f0) / eps, (F(p + Vector((0, 0, eps))) - f0) / eps))
            g2 = g.dot(g)
            if g2 < 1e-10:
                break
            step = g * (f0 / g2)
            if step.length > 0.012:
                step *= 0.012 / step.length
            p = p - step
            hit = tree.find_nearest(p)
            if hit[0] is not None:
                p = hit[0]
        v.co = p
    bm.to_mesh(ob.data); bm.free()


def face_field(ob, F):
    """Mean of F over each face's corners (use after snap_isoline)."""
    me = ob.data
    vals = [F(v.co) for v in me.vertices]
    return [sum(vals[i] for i in p.vertices) / len(p.vertices) for p in me.polygons]


def delete_faces_where(ob, flags):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f, k in zip(bm.faces, flags) if k], context='FACES')
    bm.to_mesh(ob.data); bm.free()


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def cut_isoline(ob, F):
    """Cut the mesh along the zero line of field F (marching squares on the surface), so that
    every face lies on one side. Run before skinning."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    val = {v: F(v.co) for v in bm.verts}
    on_line = set()
    for e in list(bm.edges):
        a, b = e.verts
        fa, fb = val[a], val[b]
        if (fa > 0) == (fb > 0):
            continue
        t = fa / (fa - fb)
        if t < 0.12:
            on_line.add(a); val[a] = 0.0; continue
        if t > 0.88:
            on_line.add(b); val[b] = 0.0; continue
        ne, nv = bmesh.utils.edge_split(e, a, t)
        val[nv] = 0.0
        on_line.add(nv)
    bmesh.ops.connect_verts(bm, verts=list(on_line), check_degenerate=True)
    bm.to_mesh(ob.data); bm.free()
