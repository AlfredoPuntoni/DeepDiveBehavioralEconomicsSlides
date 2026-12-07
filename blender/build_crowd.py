"""Crowd member parts. The web app draws hundreds of these as instances and animates them by mood.
Run:  Blender -b -P build_crowd.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

sc = reset()
W = mat('CrowdWhite', '#ffffff', rough=0.8)
objs = []


def P(name, build):
    ob = part(name, build, W, smooth=True)
    objs.append(ob)
    return ob


def body(bm):
    add_box(bm, (0, 0, 0.3), (0.38, 0.22, 0.5), bevel=0.08, bevel_seg=3)
    add_cyl(bm, (0, 0, 0.52), (0, 0, 0.62), 0.05, seg=10)


def legs(bm):
    for sx in (-1, 1):
        add_box(bm, (sx * 0.095, -0.2, 0.08), (0.16, 0.42, 0.15), bevel=0.05, bevel_seg=2)
        add_box(bm, (sx * 0.095, -0.38, -0.12), (0.14, 0.14, 0.4), bevel=0.04, bevel_seg=2)


def head(bm):
    add_ell(bm, (0, -0.005, 0.72), (0.105, 0.115, 0.125), seg=14, rings=10)
    add_ell(bm, (0, -0.112, 0.7), (0.02, 0.022, 0.026), seg=8, rings=6)
    for sx in (-1, 1):
        add_ell(bm, (sx * 0.105, 0.0, 0.715), (0.016, 0.026, 0.034), seg=8, rings=6)


def hair_short(bm):
    add_ell(bm, (0, 0.012, 0.745), (0.112, 0.122, 0.118), seg=14, rings=10)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, -0.03, 0.76), plane_no=(0, -0.75, 0.66), clear_inner=False, clear_outer=False)
    doomed = [v for v in bm.verts if (v.co - Vector((0, -0.03, 0.76))).dot(Vector((0, -0.75, -0.3))) > 0.03 and v.co.z < 0.78]
    bmesh.ops.delete(bm, geom=doomed, context='VERTS')


def hair_long(bm):
    hair_short(bm)
    add_ell(bm, (0, 0.07, 0.6), (0.115, 0.07, 0.17), seg=12, rings=8)
    for sx in (-1, 1):
        add_ell(bm, (sx * 0.1, 0.02, 0.63), (0.035, 0.07, 0.13), seg=10, rings=8)


def hair_big(bm):
    add_ell(bm, (0, 0.02, 0.775), (0.145, 0.145, 0.13), seg=14, rings=10)
    doomed = [v for v in bm.verts if v.co.y < -0.06 and v.co.z < 0.775]
    bmesh.ops.delete(bm, geom=doomed, context='VERTS')


def arm(bm):
    add_capsule(bm, (0, 0, 0), (0, -0.04, -0.2), 0.05, 0.043, seg=10)
    add_capsule(bm, (0, -0.04, -0.2), (0, -0.1, -0.37), 0.043, 0.036, seg=10)
    add_ell(bm, (0, -0.115, -0.41), (0.04, 0.04, 0.048), seg=10, rings=6)


P('Crowd_Body', body); P('Crowd_Legs', legs); P('Crowd_Head', head)
P('Crowd_Hair1', hair_short); P('Crowd_Hair2', hair_long); P('Crowd_Hair3', hair_big)
P('Crowd_Arm', arm)
print('CROWD tris per member ~', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.name in ('Crowd_Body', 'Crowd_Legs', 'Crowd_Head', 'Crowd_Hair1')) + 2 * sum(len(p.vertices) - 2 for p in objs[-1].data.polygons))
bpy.ops.wm.save_as_mainfile(filepath=OUT + '/crowd.blend')
export_glb(ASSETS + '/crowd.glb', objs, animations=False)
