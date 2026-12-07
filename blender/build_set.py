"""The studio: stage, podiums, big screen, sign, light rig, bleachers, crowd seats.
An original set design. Run:  Blender -b -P build_set.py -- [--preview]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

PREVIEW = '--preview' in sys.argv
sc = reset()
random.seed(7)
V = Vector

# ------------------------------------------------------------------ materials
M_FLOOR = mat('StudioFloor', '#05060f', rough=0.25, metallic=0.2)
M_STAGE = mat('StageTop', '#0a0d24', rough=0.12, metallic=0.4)
M_SIDE = mat('StageSide', '#141a44', rough=0.5)
M_DARK = mat('DarkMetal', '#12141c', metallic=0.9, rough=0.4)
M_TRUSS = mat('Truss', '#2a2e3a', metallic=1.0, rough=0.35)
M_PANEL = mat('WallPanel', '#0b0e22', rough=0.6)
M_BLEACH = mat('Bleacher', '#161b3c', rough=0.7)
M_CY = mat('Glow_Cyan', '#06222b', emit='#2ee6ff', strength=5.0)
M_AM = mat('Glow_Amber', '#2b1a04', emit='#ffb52e', strength=5.0)
M_WH = mat('Glow_White', '#333333', emit='#ffffff', strength=4.0)
M_MG = mat('Glow_Magenta', '#2b0618', emit='#ff3f8e', strength=4.0)
M_SCREEN = mat('Screen_Big', '#05081c', emit='#0b1640', strength=1.0, rough=0.3)
M_SCR_AI = mat('Screen_PodiumAI', '#05081c', emit='#0b3540', strength=1.0, rough=0.3)
M_SCR_HU = mat('Screen_PodiumHumans', '#05081c', emit='#40300b', strength=1.0, rough=0.3)
M_STEEL = mat('PodiumSteel', '#59616d', metallic=1.0, rough=0.3)
M_COPPER = mat('Copper', '#c9793a', metallic=1.0, rough=0.3)
M_WOOD = mat('Wood', '#7a4a26', rough=0.45)
M_CREAM = mat('Cream', '#efe6d2', rough=0.6)
M_RED = mat('AppleRed', '#c62828', rough=0.3)
M_LEAF = mat('Leaf', '#2e7d32', rough=0.5)
M_BOOK1 = mat('BookBlue', '#27458f', rough=0.6)
M_BOOK2 = mat('BookGreen', '#2d6b4f', rough=0.6)
M_BUZZ = mat('Buzzer', '#c0182b', rough=0.25)
M_CAN = mat('LightCan', '#0c0d12', metallic=0.8, rough=0.4)

STAGE_R, STAGE_H = 5.6, 0.35
col_set = bpy.data.collections.new('Set'); sc.collection.children.link(col_set)
objs = []


def P(name, build, material, smooth=False, auto=False):
    ob = part(name, build, material, smooth=smooth or auto, collection=col_set)
    if auto:
        shade_auto(ob, 35)
    objs.append(ob)
    return ob


def disc(bm, r, z0, z1, seg=96, center=(0, 0)):
    add_cyl(bm, (center[0], center[1], z0), (center[0], center[1], z1), r, seg=seg)


def ring(bm, r0, r1, z, h=0.012, seg=96, a0=0.0, a1=360.0, center=(0, 0)):
    """Flat ring (or arc) lying on the floor."""
    n = max(4, int(seg * (a1 - a0) / 360))
    full = a1 - a0 >= 359.9
    cols = []
    for i in range(n if full else n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        c, s = math.cos(a), math.sin(a)
        cols.append([bm.verts.new((center[0] + r * c, center[1] + r * s, zz)) for r, zz in ((r0, z), (r1, z), (r1, z + h), (r0, z + h))])
    m = len(cols)
    for i in range(m if full else m - 1):
        a, b = cols[i], cols[(i + 1) % m]
        for j in range(4):
            bm.faces.new((a[j], b[j], b[(j + 1) % 4], a[(j + 1) % 4]))
    if not full:
        bm.faces.new(cols[0][::-1]); bm.faces.new(cols[-1])


def uv_quad(name, center, w, h, material, rot_z=0.0, tilt=0.0):
    """Upright rectangle facing -Y with 0..1 UVs, for a canvas texture in the web app."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new('UVMap')
    for loop, t in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = t
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    col_set.objects.link(ob)
    me.materials.append(material)
    ob.location = center
    ob.rotation_euler = (math.radians(tilt), 0, math.radians(rot_z))
    objs.append(ob)
    return ob


# ------------------------------------------------------------------ floor and stage
P('StudioFloor', lambda bm: disc(bm, 30, -0.05, 0, seg=64), M_FLOOR)
P('StageBase', lambda bm: disc(bm, STAGE_R + 0.5, 0, STAGE_H * 0.5), M_SIDE, auto=True)
P('StageBody', lambda bm: disc(bm, STAGE_R, STAGE_H * 0.5, STAGE_H - 0.01), M_SIDE, auto=True)
P('StageTop', lambda bm: disc(bm, STAGE_R - 0.02, STAGE_H - 0.01, STAGE_H), M_STAGE, auto=True)
# light rings: cyan on the AI's side (x < 0), amber on the humans' side
for nm, m_, a0, a1 in (('AI', M_CY, 92, 268), ('Humans', M_AM, -88, 88)):
    P(f'Ring_Edge_{nm}', lambda bm: ring(bm, STAGE_R - 0.16, STAGE_R - 0.06, STAGE_H, a0=a0, a1=a1), m_)
    P(f'Ring_Mid_{nm}', lambda bm: ring(bm, 3.55, 3.62, STAGE_H, a0=a0, a1=a1), m_)
    P(f'Ring_Step_{nm}', lambda bm: ring(bm, STAGE_R + 0.2, STAGE_R + 0.27, STAGE_H * 0.5, a0=a0, a1=a1), m_)
P('Ring_Center', lambda bm: ring(bm, 1.38, 1.46, STAGE_H), M_WH)
# spokes
def spokes(bm):
    for k in range(24):
        a = math.radians(k * 15 + 7.5)
        c, s = math.cos(a), math.sin(a)
        add_box(bm, (2.55 * c, 2.55 * s, STAGE_H + 0.004), (1.7, 0.025, 0.008), rot=(0, 0, k * 15 + 7.5))
P('Floor_Spokes', spokes, mat('Glow_Dim', '#101533', emit='#3b4bd6', strength=1.2))


# centre emblem: a tooth with a circuit trace (dentistry meets machine)
def tooth(bm):
    pts = [(-0.62, 0.52), (-0.5, 0.78), (-0.22, 0.86), (0, 0.74), (0.22, 0.86), (0.5, 0.78), (0.62, 0.52), (0.58, 0.12),
           (0.46, -0.3), (0.36, -0.82), (0.22, -0.9), (0.12, -0.5), (0, -0.28), (-0.12, -0.5), (-0.22, -0.9), (-0.36, -0.82),
           (-0.46, -0.3), (-0.58, 0.12)]
    vs = [bm.verts.new((x, y, STAGE_H + 0.002)) for x, y in pts]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, 0.014))
P('Emblem_Tooth', tooth, M_WH)
def trace(bm):
    for pts in ([(-0.3, 0.45), (-0.05, 0.45), (0.1, 0.25), (0.34, 0.25)], [(-0.34, 0.05), (-0.1, 0.05), (0.02, -0.1)], [(0.05, 0.52), (0.3, 0.52)]):
        for a, b in zip(pts, pts[1:]):
            add_cyl(bm, (a[0], a[1], STAGE_H + 0.022), (b[0], b[1], STAGE_H + 0.022), 0.022, seg=8)
        for x, y in (pts[0], pts[-1]):
            add_cyl(bm, (x, y, STAGE_H + 0.014), (x, y, STAGE_H + 0.03), 0.05, seg=12)
P('Emblem_Circuit', trace, M_CY)

# ------------------------------------------------------------------ big screen and sign
SCR_W, SCR_H, SCR_Y, SCR_Z = 7.2, 4.05, 5.25, 3.75
uv_quad('BigScreen', (0, SCR_Y, SCR_Z), SCR_W, SCR_H, M_SCREEN)
def frame(bm):
    t = 0.22
    for x, z, w, h in ((0, SCR_Z + SCR_H / 2 + t / 2, SCR_W + 2 * t, t), (0, SCR_Z - SCR_H / 2 - t / 2, SCR_W + 2 * t, t),
                       (-SCR_W / 2 - t / 2, SCR_Z, t, SCR_H), (SCR_W / 2 + t / 2, SCR_Z, t, SCR_H)):
        add_box(bm, (x, SCR_Y + 0.12, z), (w, 0.36, h), bevel=0.03)
    add_box(bm, (0, SCR_Y + 0.2, SCR_Z), (SCR_W + 0.1, 0.2, SCR_H + 0.1))
    for sx in (-1, 1):
        add_box(bm, (sx * 2.6, SCR_Y + 0.3, (SCR_Z - SCR_H / 2) / 2), (0.3, 0.3, SCR_Z - SCR_H / 2), bevel=0.03)
        add_box(bm, (sx * 2.6, SCR_Y + 0.3, 0.06), (1.4, 1.2, 0.12), bevel=0.03)
P('ScreenFrame', frame, M_DARK, auto=True)
def frame_glow(bm):
    t, g = 0.22, 0.05
    W, H = SCR_W + 2 * t + g, SCR_H + 2 * t + g
    for x, z, w, h in ((0, SCR_Z + H / 2, W + g, g), (0, SCR_Z - H / 2, W + g, g)):
        add_box(bm, (x, SCR_Y + 0.02, z), (w, 0.06, h))
P('ScreenFrame_GlowTop', frame_glow, M_MG)
for sx, m_, nm in ((-1, M_CY, 'AI'), (1, M_AM, 'Humans')):
    P(f'ScreenFrame_Glow_{nm}', lambda bm: add_box(bm, (sx * (SCR_W / 2 + 0.245), SCR_Y + 0.02, SCR_Z), (0.05, 0.06, SCR_H + 0.49)), m_)

# sign above the screen
FONT = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Impact.ttf')


def text(name, body, size, loc, material, extrude=0.06, align='CENTER'):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body; cu.font = FONT; cu.size = size; cu.extrude = extrude; cu.bevel_depth = 0.008
    cu.align_x = align; cu.align_y = 'CENTER'
    ob = bpy.data.objects.new(name, cu)
    col_set.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (math.radians(90), 0, 0)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mo = bpy.data.objects.new(name, me)
    col_set.objects.link(mo)
    mo.matrix_world = ob.matrix_world.copy()
    bpy.data.objects.remove(ob)
    me.materials.clear(); me.materials.append(material)
    objs.append(mo)
    return mo


SIGN_Z = SCR_Z + SCR_H / 2 + 1.25
P('SignBoard', lambda bm: add_box(bm, (0, SCR_Y + 0.25, SIGN_Z), (8.6, 0.25, 1.9), bevel=0.06), M_DARK, auto=True)
text('Sign_Line1', 'ARE YOU SMARTER', 0.72, (0, SCR_Y + 0.1, SIGN_Z + 0.4), M_WH)
text('Sign_Line2', 'THAN AN', 0.72, (-0.8, SCR_Y + 0.1, SIGN_Z - 0.42), M_WH)
text('Sign_AI', 'AI?', 0.98, (1.5, SCR_Y + 0.08, SIGN_Z - 0.42), M_CY, extrude=0.09)
def bulbs(bm):
    W, H = 8.6, 1.9
    n_w, n_h = 30, 7
    for i in range(n_w + 1):
        for z in (SIGN_Z + H / 2 - 0.09, SIGN_Z - H / 2 + 0.09):
            add_ell(bm, (-W / 2 + 0.12 + (W - 0.24) * i / n_w, SCR_Y + 0.1, z), (0.05,) * 3, seg=8, rings=6)
    for j in range(1, n_h):
        for x in (-W / 2 + 0.12, W / 2 - 0.12):
            add_ell(bm, (x, SCR_Y + 0.1, SIGN_Z - H / 2 + 0.09 + (H - 0.18) * j / n_h), (0.05,) * 3, seg=8, rings=6)
P('Sign_Bulbs', bulbs, M_AM, smooth=True)

# ------------------------------------------------------------------ back wall of light panels
def wall(bm, glow, side):
    R = 11.5
    for k in range(9):
        a = math.radians(100 + k * 9.2) if side < 0 else math.radians(80 - k * 9.2)
        c, s = math.cos(a), math.sin(a)
        x, y = R * c, R * s - 2.0
        rz = math.degrees(a) - 90
        hgt = 6.5 + 1.6 * math.sin(k * 0.8 + 1)
        if glow:
            for off in (-0.45, 0.0, 0.45):
                ox, oy = -s * off, c * off
                add_box(bm, (x + ox - c * 0.09, y + oy - s * 0.09, hgt * 0.5 + 0.1), (0.07, 0.04, hgt - 0.6), rot=(0, 0, rz + 90))
        else:
            add_box(bm, (x, y, hgt / 2), (1.55, 0.16, hgt), rot=(0, 0, rz), bevel=0.02)
for side, m_, nm in ((-1, M_CY, 'AI'), (1, M_AM, 'Humans')):
    P(f'Wall_{nm}', lambda bm: wall(bm, False, side), M_PANEL, auto=True)
    P(f'Wall_Glow_{nm}', lambda bm: wall(bm, True, side), m_)

# ------------------------------------------------------------------ light rig
def truss_arc(bm, R, z, a0, a1, cy=0.0, n=28):
    pts = [(R * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + R * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
    for dz, dr in ((0, 0), (0.4, 0), (0.2, 0.3)):
        for a, b in zip(pts, pts[1:]):
            fa, fb = 1 + dr / R, 1 + dr / R
            add_cyl(bm, (a[0] * fa, cy + (a[1] - cy) * fa, z + dz), (b[0] * fb, cy + (b[1] - cy) * fb, z + dz), 0.035, seg=6)
    for i, a in enumerate(pts):
        f = 1 + 0.3 / R
        top = (a[0] * f, cy + (a[1] - cy) * f, z + 0.2)
        add_cyl(bm, (a[0], a[1], z), (a[0], a[1], z + 0.4), 0.02, seg=5)
        add_cyl(bm, (a[0], a[1], z), top, 0.02, seg=5)
        add_cyl(bm, (a[0], a[1], z + 0.4), top, 0.02, seg=5)
P('Truss_Front', lambda bm: truss_arc(bm, 7.2, 7.6, 200, 340, cy=1.0), M_TRUSS, auto=True)
P('Truss_Back', lambda bm: truss_arc(bm, 7.6, 8.6, 20, 160, cy=-1.0), M_TRUSS, auto=True)
def towers(bm):
    for sx in (-1, 1):
        for sy in (-2.6, 3.4):
            x = sx * 7.4
            for dx, dy in ((-.2, -.2), (.2, -.2), (.2, .2), (-.2, .2)):
                add_cyl(bm, (x + dx, sy + dy, 0), (x + dx, sy + dy, 8.9), 0.035, seg=6)
            for k in range(11):
                z = 0.4 + k * 0.8
                for (ax, ay), (bx, by) in (((-.2, -.2), (.2, -.2)), ((.2, -.2), (.2, .2)), ((.2, .2), (-.2, .2)), ((-.2, .2), (-.2, -.2))):
                    add_cyl(bm, (x + ax, sy + ay, z), (x + bx, sy + by, z + 0.4), 0.018, seg=5)
P('Truss_Towers', towers, M_TRUSS, auto=True)

LIGHTS = []  # (position, aim) for the stage lights; the web app reads the empties
def cans(bm, lens):
    for k in range(9):
        a = math.radians(208 + k * 15.5)
        p = V((7.2 * math.cos(a), 1.0 + 7.2 * math.sin(a), 7.35))
        aim = V((p.x * 0.35, 0.3, 1.2))
        d = (aim - p).normalized()
        if lens:
            add_cyl(bm, p + d * 0.36, p + d * 0.375, 0.13, seg=14)
        else:
            add_cyl(bm, p - d * 0.05, p + d * 0.36, 0.11, 0.16, seg=14)
            add_cyl(bm, p + V((0, 0, 0.05)), p + V((0, 0, 0.3)), 0.02, seg=6)
        if not lens:
            LIGHTS.append((p + d * 0.38, aim))
    for k in range(8):
        a = math.radians(30 + k * 17.1)
        p = V((7.6 * math.cos(a), -1.0 + 7.6 * math.sin(a), 8.35))
        aim = V((p.x * 0.5, 1.5, 0.5))
        d = (aim - p).normalized()
        if lens:
            add_cyl(bm, p + d * 0.36, p + d * 0.375, 0.13, seg=14)
        else:
            add_cyl(bm, p - d * 0.05, p + d * 0.36, 0.11, 0.16, seg=14)
            add_cyl(bm, p + V((0, 0, 0.05)), p + V((0, 0, 0.3)), 0.02, seg=6)
P('Light_Cans', lambda bm: cans(bm, False), M_CAN, auto=True)
P('Light_Lenses', lambda bm: cans(bm, True), M_WH)

# ------------------------------------------------------------------ podiums
SLOTS = {  # name: (x, y, facing degrees about Z)
    'Slot_Cyborg': (-2.85, 0.25, 13),
    'Slot_TeacherA': (2.2, 0.25, -11),
    'Slot_TeacherB': (3.55, 0.55, -15),
}
slot_obs = {}
for nm, (x, y, rz) in SLOTS.items():
    e = bpy.data.objects.new(nm, None)
    col_set.objects.link(e)
    e.empty_display_type = 'ARROWS'; e.empty_display_size = 0.5
    e.location = (x, y, STAGE_H); e.rotation_euler = (0, 0, math.radians(rz))
    slot_obs[nm] = e; objs.append(e)


def at_slot(ob, slot, local=(0, 0, 0)):
    ob.parent = slot_obs[slot]
    ob.location = local
    return ob


# the AI's podium: angular steel with cyan light
PA_TOP = 1.1
def podium_ai(bm):
    vs = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, -0.58, PA_TOP / 2)) @ Matrix.Diagonal((1.25, 0.62, PA_TOP, 1)))['verts']
    for v in vs:  # taper to a narrower foot, lean the face back
        if v.co.z < PA_TOP / 2:
            v.co.x *= 0.72
            v.co.y = -0.58 + (v.co.y + 0.58) * 0.8
    bmesh.ops.bevel(bm, geom=list({e for v in vs for e in v.link_edges}), offset=0.03, segments=2, affect='EDGES')
    add_box(bm, (0, -0.58, PA_TOP + 0.02), (1.38, 0.72, 0.05), bevel=0.015)
    add_box(bm, (0, -0.58, 0.03), (1.15, 0.7, 0.06), bevel=0.015)
at_slot(P('Podium_AI', podium_ai, M_STEEL, auto=True), 'Slot_Cyborg')
def podium_ai_glow(bm):
    for sx in (-1, 1):
        add_box(bm, (sx * 0.52, -0.895, PA_TOP * 0.56), (0.035, 0.03, PA_TOP * 0.8), rot=(-3.2, sx * -9.3, 0))
    add_box(bm, (0, -0.58, PA_TOP - 0.012), (1.39, 0.73, 0.014))
at_slot(P('Podium_AI_Glow', podium_ai_glow, M_CY), 'Slot_Cyborg')
at_slot(P('Podium_AI_Trim', lambda bm: [add_cyl(bm, (sx * 0.62, -0.58, PA_TOP + 0.045), (sx * 0.62, -0.58, PA_TOP + 0.075), 0.045, seg=10) for sx in (-1, 1)], M_COPPER, auto=True), 'Slot_Cyborg')
at_slot(P('Buzzer_AI_Base', lambda bm: add_cyl(bm, (0.2, -0.5, PA_TOP + 0.045), (0.2, -0.5, PA_TOP + 0.075), 0.1, seg=20), M_DARK, auto=True), 'Slot_Cyborg')
at_slot(P('Buzzer_AI', lambda bm: add_ell(bm, (0.2, -0.5, PA_TOP + 0.075), (0.08, 0.08, 0.045), seg=20, rings=10), M_BUZZ, smooth=True), 'Slot_Cyborg')
scr = uv_quad('Screen_PodiumAI', (0, 0, 0), 0.78, 0.44, M_SCR_AI)
scr.parent = slot_obs['Slot_Cyborg']; scr.location = (0, -0.9, PA_TOP * 0.6); scr.rotation_euler = (math.radians(-3.2), 0, 0)

# Team Human's desk: one wide warm desk for the two teachers (placed between their slots)
desk = bpy.data.objects.new('Slot_HumanDesk', None)
col_set.objects.link(desk); objs.append(desk)
desk.location = (2.9, -0.2, STAGE_H); desk.rotation_euler = (0, 0, math.radians(-13))
slot_obs['Slot_HumanDesk'] = desk
PH_TOP = 0.98
def desk_body(bm):
    add_box(bm, (0, 0, PH_TOP / 2), (2.7, 0.6, PH_TOP - 0.04), bevel=0.04)
    add_box(bm, (0, 0, 0.03), (2.8, 0.68, 0.06), bevel=0.015)
at_slot(P('Desk_Humans', desk_body, M_WOOD, auto=True), 'Slot_HumanDesk')
at_slot(P('Desk_Humans_Top', lambda bm: add_box(bm, (0, 0, PH_TOP), (2.86, 0.74, 0.05), bevel=0.015), M_CREAM, auto=True), 'Slot_HumanDesk')
def desk_glow(bm):
    add_box(bm, (0, 0, PH_TOP - 0.032), (2.87, 0.75, 0.014))
    for sx in (-1, 1):
        add_box(bm, (sx * 1.2, -0.305, PH_TOP * 0.5), (0.035, 0.02, PH_TOP * 0.78))
at_slot(P('Desk_Humans_Glow', desk_glow, M_AM), 'Slot_HumanDesk')
scr = uv_quad('Screen_PodiumHumans', (0, 0, 0), 1.9, 0.5, M_SCR_HU)
scr.parent = desk; scr.location = (0, -0.312, PH_TOP * 0.52)
for i, x in enumerate((-0.62, 0.72)):
    at_slot(P(f'Buzzer_Humans_Base{i}', lambda bm: add_cyl(bm, (x, -0.1, PH_TOP + 0.025), (x, -0.1, PH_TOP + 0.055), 0.1, seg=20), M_DARK, auto=True), 'Slot_HumanDesk')
    at_slot(P(f'Buzzer_Humans{i}', lambda bm: add_ell(bm, (x, -0.1, PH_TOP + 0.055), (0.08, 0.08, 0.045), seg=20, rings=10), M_BUZZ, smooth=True), 'Slot_HumanDesk')
# an apple and a stack of books, for the teachers
def apple(bm):
    add_ell(bm, (1.12, 0.02, PH_TOP + 0.085), (0.062, 0.062, 0.056), seg=18, rings=10)
at_slot(P('Apple', apple, M_RED, smooth=True), 'Slot_HumanDesk')
at_slot(P('Apple_Leaf', lambda bm: (add_cyl(bm, (1.12, 0.02, PH_TOP + 0.13), (1.125, 0.02, PH_TOP + 0.165), 0.006, seg=6), add_ell(bm, (1.15, 0.02, PH_TOP + 0.16), (0.03, 0.014, 0.006), rot=(0, -25, 0), seg=10, rings=6)), M_LEAF, smooth=True), 'Slot_HumanDesk')
at_slot(P('Books_A', lambda bm: (add_box(bm, (-1.12, 0.03, PH_TOP + 0.05), (0.26, 0.34, 0.05), rot=(0, 0, 6), bevel=0.006), add_box(bm, (-1.11, 0.03, PH_TOP + 0.143), (0.22, 0.3, 0.04), rot=(0, 0, 14), bevel=0.006)), M_BOOK1, auto=True), 'Slot_HumanDesk')
at_slot(P('Books_B', lambda bm: add_box(bm, (-1.13, 0.03, PH_TOP + 0.099), (0.24, 0.32, 0.045), rot=(0, 0, -5), bevel=0.006), M_BOOK2, auto=True), 'Slot_HumanDesk')

# ------------------------------------------------------------------ bleachers and seats
seats = bpy.data.objects.new('Seats', None)
col_set.objects.link(seats); objs.append(seats)
SEATS = []


def seat(name, pos, face_to):
    e = bpy.data.objects.new(name, None)
    col_set.objects.link(e)
    e.empty_display_type = 'SINGLE_ARROW'; e.empty_display_size = 0.3
    e.location = pos
    d = V(face_to) - V(pos)
    e.rotation_euler = (0, 0, math.atan2(d.y, d.x) + math.pi / 2)  # local -Y points at the stage
    e.parent = seats
    objs.append(e)
    SEATS.append(e)


def back_block(bm, side):
    """Raked seating to one side of the big screen, angled at the stage."""
    cx, cy, rz = side * 7.3, 5.0, side * 28
    R = Matrix.Rotation(math.radians(rz), 4, 'Z')
    for r in range(5):
        z = 0.85 + r * 0.5
        c = Matrix.Translation((cx, cy, 0)) @ R @ V((0, r * 0.85, 0))
        add_box(bm, (c.x, c.y, z / 2), (5.4, 0.86, z), rot=(0, 0, rz))
        for k in range(9):
            if bm is not None and side:
                p = Matrix.Translation((cx, cy, 0)) @ R @ V((-2.3 + k * 0.575 + (0.28 if r % 2 else 0) * 0, r * 0.85 + 0.1, z))
                seat(f'Seat_{"L" if side < 0 else "R"}_{r}_{k}', p, (0, 0, 1.5))
    c = Matrix.Translation((cx, cy, 0)) @ R @ V((0, -0.5, 0))
    add_box(bm, (c.x, c.y, 0.6), (5.5, 0.08, 1.2), rot=(0, 0, rz))
for side, nm in ((-1, 'L'), (1, 'R')):
    P(f'Bleacher_{nm}', lambda bm: back_block(bm, side), M_BLEACH)
for side, m_, nm in ((-1, M_CY, 'AI'), (1, M_AM, 'Humans')):
    def rail(bm):
        cx, cy, rz = side * 7.3, 5.0, side * 28
        c = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.radians(rz), 4, 'Z') @ V((0, -0.55, 0))
        add_box(bm, (c.x, c.y, 1.18), (5.5, 0.05, 0.05), rot=(0, 0, rz))
    P(f'Bleacher_Rail_{nm}', rail, m_)

# the floor audience in front of the stage, backs to the camera
def front_rows(bm):
    for r in range(3):
        R = 9.2 + r * 1.05
        z = 0.05 + r * 0.28
        n = 13 + r * 2
        for k in range(n):
            a = math.radians(270 + (k - (n - 1) / 2) * (62 / n))
            p = V((R * math.cos(a), R * math.sin(a) + 1.0, z))
            seat(f'Seat_F_{r}_{k}', p, (0, 1.0, 1.5))
            add_box(bm, (p.x, p.y + 0.02, z / 2 - 0.02), (0.56, 0.6, max(0.06, z)), rot=(0, 0, math.degrees(a) + 90))
P('FrontRows', front_rows, M_BLEACH)
print('SEATS', len(SEATS))

# the web app reads where the stage lights sit
lights = bpy.data.objects.new('StageLights', None)
col_set.objects.link(lights); objs.append(lights)
for i, (p, aim) in enumerate(LIGHTS):
    e = bpy.data.objects.new(f'StageLight_{i}', None)
    col_set.objects.link(e)
    e.location = p
    e.parent = lights
    e['aim'] = list(aim)
    objs.append(e)

bpy.context.view_layer.update()
print('SET tris:', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.type == 'MESH'))

if PREVIEW:
    setup_preview(sc, (1600, 900), samples=24, world=(0.004, 0.005, 0.012))
    for i, (p, aim) in enumerate(LIGHTS):
        add_light('SPOT', p, 9000, color=(0.75, 0.9, 1) if p.x < -1 else (1, 0.85, 0.6) if p.x > 1 else (1, 1, 1), target=aim, spot_deg=38, name=f'Spot{i}')
    add_light('AREA', (0, -9, 7), 6000, size=8, target=(0, 0, 1.5), name='Front')
    T = OUT + '/tmp/'
    render(T + 'set_wide.png', add_camera('wide', (0, -15.5, 3.4), (0, 1.0, 2.9), 32))
    if '--more' in sys.argv:
        render(T + 'set_high.png', add_camera('high', (-9, -11, 9), (0, 1.5, 1.5), 28))
        render(T + 'set_pod.png', add_camera('pod', (0.5, -6, 1.9), (0.3, 0, 1.2), 35))
else:
    bpy.ops.wm.save_as_mainfile(filepath=OUT + '/set.blend')
    export_glb(ASSETS + '/set.glb', objs, animations=False)
