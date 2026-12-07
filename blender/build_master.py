"""One Blender file with the whole show in it: studio, the three contestants and a seated crowd.
Run after the other build scripts:  Blender -b --factory-startup -P blender/build_master.py [-- --preview]
Open blender/out/show.blend to look around. Each character keeps its clips in the NLA editor."""
import bpy, sys, os, math, random
sys.path.insert(0, os.path.dirname(__file__))
from lib import *

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
reset()
sc = bpy.context.scene

def append(blend, into):
    col = bpy.data.collections.new(into); sc.collection.children.link(col)
    with bpy.data.libraries.load(os.path.join(OUT, blend)) as (src, dst):
        dst.objects = list(src.objects)
    obs = [o for o in dst.objects if o is not None]
    for o in obs:
        col.objects.link(o)
    return col, obs

_, set_obs = append('set.blend', 'Studio')
by_name = {o.name: o for o in set_obs}
for blend, slot, name in (('cyborg.blend', 'Slot_Cyborg', 'Cyborg'), ('teacher_a.blend', 'Slot_TeacherA', 'TeacherA'), ('teacher_b.blend', 'Slot_TeacherB', 'TeacherB')):
    _, obs = append(blend, name)
    for o in obs:
        if o.parent is None and o.type not in ('CAMERA', 'LIGHT'):
            o.parent = by_name[slot]
        if o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o)
    arm = next((o for o in obs if o.type == 'ARMATURE'), None)
    if arm and arm.animation_data:  # show the idle clip on the timeline
        idle = bpy.data.actions.get('Idle') or next((a for a in bpy.data.actions if a.name.startswith('Idle')), None)
        for tr in arm.animation_data.nla_tracks:
            for st in tr.strips:
                if st.action and st.action.name.split('.')[0] == 'Idle':
                    tr.mute = False

# one crowd member as a collection, then an instance of it on every seat
member, parts = append('crowd.blend', 'CrowdMember')
parts = [p for p in parts if p.type == 'MESH']
arm_ob = next(p for p in parts if p.name.startswith('Crowd_Arm'))
for sx in (-1, 1):
    a = arm_ob if sx == 1 else arm_ob.copy()
    if sx == -1: member.objects.link(a)
    a.location = (sx * 0.215, 0, 0.5); a.rotation_euler = (0, 0, 0)
for p in parts:
    if p.name.startswith('Crowd_Hair') and not p.name.startswith('Crowd_Hair1'):
        p.hide_render = True; p.hide_viewport = True
shirt = bpy.data.materials.new('CrowdShirt'); shirt.use_nodes = True
nt = shirt.node_tree; bsdf = nt.nodes['Principled BSDF']
info = nt.nodes.new('ShaderNodeObjectInfo'); hsv = nt.nodes.new('ShaderNodeHueSaturation')
hsv.inputs['Color'].default_value = (0.85, 0.3, 0.2, 1); hsv.inputs['Saturation'].default_value = 0.9
nt.links.new(info.outputs['Random'], hsv.inputs['Hue']); nt.links.new(hsv.outputs['Color'], bsdf.inputs['Base Color'])
skin = mat('CrowdSkin', '#c68c63', rough=0.7); hair = mat('CrowdHair', '#2a1a12', rough=0.8); legs = mat('CrowdLegs', '#1c2440', rough=0.8)
for p in parts + [o for o in member.objects if o not in parts]:
    m = shirt if 'Body' in p.name else legs if 'Legs' in p.name else hair if 'Hair' in p.name else skin
    p.data.materials.clear(); p.data.materials.append(m)
sc.collection.children.unlink(member)  # keep the template out of the scene itself
crowd = bpy.data.collections.new('Crowd'); sc.collection.children.link(crowd)
seats = [o for o in set_obs if o.name.startswith('Seat_')]
random.seed(4)
for s in seats:
    e = bpy.data.objects.new('Fan_' + s.name[5:], None)
    e.instance_type = 'COLLECTION'; e.instance_collection = member; e.empty_display_size = 0.2
    e.parent = s; crowd.objects.link(e)
print('MASTER', len(set_obs), 'set objects,', len(seats), 'crowd seats')

setup_preview(sc)
add_light('SPOT', (-4.5, -6.5, 7.4), 2600, (0.8, 0.92, 1), target=(-2.9, 0.2, 1.4), name='Key_AI', spot_deg=42)
add_light('SPOT', (4.6, -6.5, 7.4), 2600, (1, 0.94, 0.84), target=(2.9, 0.3, 1.3), name='Key_Humans', spot_deg=48)
add_light('AREA', (0, -9, 8), 900, size=8, target=(0, 0, 1.5), name='Fill')
cam = add_camera('Cam_Wide', (0, -15.6, 3.4), (0, 1, 2.5), lens=42)
sc.camera = cam
if '--preview' in args:
    os.makedirs(os.path.join(OUT, 'tmp'), exist_ok=True)
    render(os.path.join(OUT, 'tmp', 'master.png'), cam)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'show.blend'))
print('SAVED show.blend')
