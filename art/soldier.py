"""The soldier: a low-poly rifleman built from shapes, rigged with a simple skeleton, with
the slice's animations keyed by hand from poses written down below.

Run through art/build.py (headless Blender, the `bpy` package). Every part of the body is
weighted wholly to one bone (rigid skinning): no stretching to tune, and joints are hidden
under pads, sleeves and gear. Units are metres; Blender's -Y is the soldier's front, which
glTF turns into +Z.
"""

import math

import bpy  # noqa: I001 (bpy first: it makes bmesh and mathutils importable)
import bmesh
from mathutils import Euler, Matrix, Vector

FPS = 30

# Bones: name, head, tail, parent. A man 1.80 m tall in a relaxed A pose.
BONES = [
    ("hips", (0, 0, 0.95), (0, 0, 1.08), None),
    ("spine", (0, 0, 1.08), (0, 0, 1.28), "hips"),
    ("chest", (0, 0, 1.28), (0, 0, 1.48), "spine"),
    ("neck", (0, 0, 1.48), (0, 0, 1.58), "chest"),
    ("head", (0, 0, 1.58), (0, 0, 1.80), "neck"),
    ("upper_arm.L", (0.2, 0, 1.44), (0.23, 0, 1.16), "chest"),
    ("forearm.L", (0.23, 0, 1.16), (0.24, 0, 0.92), "upper_arm.L"),
    ("hand.L", (0.24, 0, 0.92), (0.24, 0, 0.82), "forearm.L"),
    ("upper_arm.R", (-0.2, 0, 1.44), (-0.23, 0, 1.16), "chest"),
    ("forearm.R", (-0.23, 0, 1.16), (-0.24, 0, 0.92), "upper_arm.R"),
    ("hand.R", (-0.24, 0, 0.92), (-0.24, 0, 0.82), "forearm.R"),
    ("thigh.L", (0.1, 0, 0.93), (0.1, 0, 0.51), "hips"),
    ("shin.L", (0.1, 0, 0.51), (0.1, 0, 0.09), "thigh.L"),
    ("foot.L", (0.1, 0, 0.09), (0.1, -0.15, 0.03), "shin.L"),
    ("thigh.R", (-0.1, 0, 0.93), (-0.1, 0, 0.51), "hips"),
    ("shin.R", (-0.1, 0, 0.51), (-0.1, 0, 0.09), "thigh.R"),
    ("foot.R", (-0.1, 0, 0.09), (-0.1, -0.15, 0.03), "shin.R"),
]

# Materials: (name, base colour, roughness). "uniform" and "gear" are recoloured per side in
# the game; the rest stay.
MATERIALS = [
    # linear colour values: a muted olive uniform, darker coyote-olive gear
    ("uniform", (0.105, 0.11, 0.075), 0.92),
    ("gear", (0.075, 0.07, 0.05), 0.88),
    ("skin", (0.42, 0.25, 0.17), 0.7),
    ("boots", (0.035, 0.03, 0.025), 0.8),
    ("helmet", (0.085, 0.09, 0.065), 0.75),
    ("weapon", (0.02, 0.02, 0.022), 0.45),
]


def material(name, rgb, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


class Builder:
    """Collects shapes into one bmesh, each shape tagged with a material and a bone."""

    def __init__(self):
        self.bm = bmesh.new()
        self.deform = self.bm.verts.layers.deform.verify()
        self.bones = [b[0] for b in BONES]
        self.mats = [m[0] for m in MATERIALS]

    def _tag(self, geom, mat, bone):
        verts = [g for g in geom if isinstance(g, bmesh.types.BMVert)]
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = self.mats.index(mat)
            f.smooth = False
        b = self.bones.index(bone)
        for v in verts:
            v[self.deform][b] = 1.0
        return verts

    def box(self, centre, size, mat, bone, rot=(0, 0, 0), bevel=0.0):
        before = set(self.bm.verts)
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = r["verts"]
        m = Matrix.Translation(centre) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
        m = m @ Matrix.Diagonal((*size, 1))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        if bevel > 0:
            edges = list({e for v in verts for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect="EDGES")
            verts = [v for v in self.bm.verts if v not in before]
        return self._tag(verts, mat, bone)

    def limb(self, a, b, r1, r2, mat, bone, sides=8):
        """A tapered cylinder from point a (radius r1) to point b (radius r2)."""
        a, b = Vector(a), Vector(b)
        d = b - a
        r = bmesh.ops.create_cone(
            self.bm, cap_ends=True, segments=sides, radius1=r1, radius2=r2, depth=d.length
        )
        rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        m = Matrix.Translation((a + b) / 2) @ rot
        bmesh.ops.transform(self.bm, matrix=m, verts=r["verts"])
        return self._tag(r["verts"], mat, bone)

    def ball(self, centre, radius, mat, bone, scale=(1, 1, 1), cut=None, segs=10):
        r = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=max(4, segs // 2 + 1), radius=radius)
        verts = r["verts"]
        if cut is not None:
            # keep the top of the sphere only (a helmet shell)
            gone = [v for v in verts if v.co.z < cut * radius]
            bmesh.ops.delete(self.bm, geom=gone, context="VERTS")
            verts = [v for v in verts if v.is_valid]
        m = Matrix.Translation(centre) @ Matrix.Diagonal((*scale, 1))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        return self._tag(verts, mat, bone)


def body(B: Builder):
    # Head, face and helmet.
    B.ball((0, -0.01, 1.67), 0.105, "skin", "head", scale=(0.9, 1.0, 1.12))
    B.ball((0, 0.0, 1.70), 0.135, "helmet", "head", scale=(1.0, 1.08, 0.9), cut=-0.05, segs=12)
    B.box((0, -0.115, 1.73), (0.2, 0.04, 0.035), "gear", "head")  # night vision mount
    B.limb((0, 0, 1.49), (0, 0, 1.60), 0.055, 0.05, "skin", "neck")
    # Torso: shirt, plate carrier with pouches, belt, pack.
    B.box((0, 0, 1.36), (0.36, 0.22, 0.26), "uniform", "chest", bevel=0.03)
    B.box((0, 0, 1.16), (0.32, 0.2, 0.2), "uniform", "spine", bevel=0.03)
    B.box((0, 0, 1.0), (0.34, 0.21, 0.16), "uniform", "hips", bevel=0.03)
    B.box((0, -0.005, 1.33), (0.39, 0.28, 0.3), "gear", "chest", bevel=0.02)
    for x in (-0.11, 0.0, 0.11):
        B.box((x, -0.16, 1.2), (0.09, 0.06, 0.12), "gear", "spine", bevel=0.01)
    B.box((0, 0, 1.065), (0.36, 0.23, 0.05), "gear", "hips")
    B.box((0.14, 0.03, 1.0), (0.06, 0.12, 0.12), "gear", "hips", bevel=0.01)  # dump pouch
    B.box((0, 0.2, 1.32), (0.3, 0.15, 0.38), "gear", "chest", bevel=0.03)  # assault pack
    B.box((0, 0.19, 1.53), (0.26, 0.1, 0.06), "gear", "chest", bevel=0.02)  # bedroll
    for s, side in ((1, "L"), (-1, "R")):
        # Arms: sleeve, shoulder cap, forearm, glove, elbow pad.
        B.ball((0.2 * s, 0, 1.43), 0.07, "uniform", f"upper_arm.{side}")
        B.limb((0.2 * s, 0, 1.44), (0.23 * s, 0, 1.16), 0.062, 0.054, "uniform", f"upper_arm.{side}")
        B.limb((0.23 * s, 0, 1.17), (0.24 * s, 0, 0.93), 0.052, 0.043, "uniform", f"forearm.{side}")
        B.box((0.233 * s, 0.03, 1.16), (0.09, 0.07, 0.1), "gear", f"forearm.{side}", bevel=0.01)
        B.box((0.24 * s, -0.01, 0.865), (0.065, 0.1, 0.12), "boots", f"hand.{side}", bevel=0.01)
        # Legs: thigh, knee pad, shin, boot.
        B.limb((0.1 * s, 0, 0.95), (0.1 * s, 0, 0.5), 0.098, 0.074, "uniform", f"thigh.{side}")
        B.box((0.13 * s, -0.01, 0.78), (0.05, 0.12, 0.16), "gear", f"thigh.{side}", bevel=0.01)
        B.limb((0.1 * s, 0, 0.52), (0.1 * s, 0, 0.12), 0.072, 0.058, "uniform", f"shin.{side}")
        B.box((0.1 * s, -0.055, 0.5), (0.11, 0.06, 0.13), "gear", f"shin.{side}", bevel=0.015)
        B.box((0.1 * s, -0.045, 0.07), (0.11, 0.29, 0.13), "boots", f"foot.{side}", bevel=0.02)


def rifle(B: Builder):
    """A carbine along the -Y axis from the grip, held by the right hand."""
    B.box((0, -0.12, 0), (0.05, 0.42, 0.08), "weapon", "hand.R", bevel=0.005)  # receiver
    B.box((0, -0.36, 0.01), (0.055, 0.2, 0.065), "weapon", "hand.R", bevel=0.005)  # handguard
    B.limb((0, -0.46, 0.015), (0, -0.66, 0.015), 0.011, 0.011, "weapon", "hand.R", sides=6)
    B.box((0, 0.18, -0.02), (0.045, 0.2, 0.09), "weapon", "hand.R", bevel=0.005)  # stock
    B.box((0, -0.07, -0.09), (0.03, 0.06, 0.13), "weapon", "hand.R", rot=(-12, 0, 0))  # magazine
    B.box((0, 0.0, -0.06), (0.03, 0.04, 0.09), "weapon", "hand.R", rot=(15, 0, 0))  # grip
    B.box((0, -0.12, 0.065), (0.035, 0.1, 0.05), "weapon", "hand.R")  # optic


# Poses: bone -> (x, y, z) Euler degrees in the bone's own frame. For bones that point up,
# +x leans forward; for the arms and legs, which point down, -x swings forward.
# The rifle points where the right hand points, so the three right-arm x angles add up to
# the rifle's pitch: -90 is level, -70 the low ready.
HOLD = {  # rifle at the low ready, muzzle a little down and to the left
    "upper_arm.R": (-25, 0, -8),
    "forearm.R": (-60, 0, 20),
    "hand.R": (15, 0, 0),
    "upper_arm.L": (-45, 0, 20),
    "forearm.L": (-55, 0, -25),
    "chest": (4, 0, 0),
}
AIM = {  # rifle shouldered, levelled, elbow out
    "upper_arm.R": (-65, 0, -35),
    "forearm.R": (-40, 0, 30),
    "hand.R": (15, 0, 0),
    "upper_arm.L": (-75, 0, 25),
    "forearm.L": (-20, 0, -30),
    "chest": (6, 0, 0),
    "head": (8, 0, 0),
}


def merge(*poses):
    out = {}
    for p in poses:
        out.update(p)
    return out


def leg(phase, stride, lift, bend):
    """Thigh, shin, foot angles at a phase (0..1) of a step cycle."""
    s = math.sin(phase * 2 * math.pi)
    c = math.cos(phase * 2 * math.pi)
    thigh = -stride * s
    shin = bend * max(0.0, c) + 8
    foot = -thigh * 0.4 - lift * max(0.0, -s)
    return thigh, shin, foot


def cycle(frames, stride, bend, bob, lean, arms):
    keys = []
    for k in range(0, frames + 1, max(1, frames // 8)):
        ph = k / frames
        tl, sl, fl = leg(ph, stride, 10, bend)
        tr, sr, fr = leg(ph + 0.5, stride, 10, bend)
        p = merge(
            arms,
            {
                "thigh.L": (tl, 0, 0),
                "shin.L": (sl, 0, 0),
                "foot.L": (fl, 0, 0),
                "thigh.R": (tr, 0, 0),
                "shin.R": (sr, 0, 0),
                "foot.R": (fr, 0, 0),
                "spine": (lean, 0, 3 * math.sin(ph * 2 * math.pi)),
            },
        )
        loc = (0, 0, -bob * abs(math.cos(ph * 2 * math.pi)))
        keys.append((k, p, loc))
    return keys


def sneak_cycle(frames=40, stride=22):
    """A crouched walk: knees bent through the whole step, hips low, chest forward."""
    keys = []
    for k in range(0, frames + 1, frames // 8):
        ph = k / frames
        pose = dict(HOLD)
        for side, off in (("L", 0.0), ("R", 0.5)):
            sn = math.sin((ph + off) * 2 * math.pi)
            cs = math.cos((ph + off) * 2 * math.pi)
            thigh = -45 - stride * sn
            shin = 75 + 25 * max(0.0, cs)
            pose["thigh." + side] = (thigh, 0, 0)
            pose["shin." + side] = (shin, 0, 0)
            pose["foot." + side] = (-(thigh + shin) - 4 * max(0.0, -sn), 0, 0)
        pose["spine"] = (24, 0, 3 * math.sin(ph * 2 * math.pi))
        pose["chest"] = (6, 0, 0)
        keys.append((k, pose, (0, 0, -0.19 - 0.015 * abs(math.cos(ph * 2 * math.pi)))))
    return keys


CROUCH = {
    "thigh.L": (-70, 0, 6),
    "shin.L": (100, 0, 0),
    "foot.L": (-25, 0, 0),
    "thigh.R": (-20, 0, -4),
    "shin.R": (120, 0, 0),
    "foot.R": (-60, 0, 0),
    "spine": (18, 0, 0),
}
CROUCH_LOC = (0, 0, -0.42)
PRONE_HIPS = {"hips": (88, 0, 0)}  # pitched forward: face down
PRONE = merge(
    PRONE_HIPS,
    {
        "spine": (-4, 0, 0),
        "chest": (-6, 0, 0),
        "head": (-50, 0, 0),
        "neck": (-20, 0, 0),
        "thigh.L": (4, 0, 8),
        "thigh.R": (4, 0, -8),
        "shin.L": (10, 0, 0),
        "shin.R": (10, 0, 0),
        "foot.L": (60, 0, 0),
        "foot.R": (60, 0, 0),
        "upper_arm.R": (-150, 0, -20),
        "forearm.R": (-40, 0, 20),
        "hand.R": (30, 0, 0),
        "upper_arm.L": (-160, 0, 20),
        "forearm.L": (-20, 0, -20),
    },
)
PRONE_LOC = (0, 0.55, -0.78)

ACTIONS = {
    "idle": [
        (0, merge(HOLD, {"chest": (4, 0, 0)}), (0, 0, 0)),
        (45, merge(HOLD, {"chest": (6, 0, 0)}), (0, 0, -0.005)),
        (90, merge(HOLD, {"chest": (4, 0, 0)}), (0, 0, 0)),
    ],
    "walk": cycle(32, 24, 40, 0.025, 6, HOLD),
    "run": cycle(20, 42, 75, 0.05, 16, merge(HOLD, {"upper_arm.R": (-45, 0, -10)})),
    "sneak": sneak_cycle(),
    "crouch": [
        (0, merge(HOLD, CROUCH), CROUCH_LOC),
        (60, merge(HOLD, CROUCH, {"chest": (8, 0, 0)}), CROUCH_LOC),
        (120, merge(HOLD, CROUCH), CROUCH_LOC),
    ],
    "prone": [
        (0, PRONE, PRONE_LOC),
        (60, merge(PRONE, {"chest": (-8, 0, 0)}), PRONE_LOC),
        (120, PRONE, PRONE_LOC),
    ],
    "fire": [
        (0, AIM, (0, 0, 0)),
        (2, merge(AIM, {"chest": (1, 0, 0), "head": (5, 0, 0)}), (0, 0.02, 0)),
        (6, AIM, (0, 0, 0)),
    ],
    "reload": [
        (0, HOLD, (0, 0, 0)),
        (8, merge(HOLD, {"upper_arm.L": (-30, 0, 10), "forearm.L": (-40, 0, 0)}), (0, 0, 0)),
        (18, merge(HOLD, {"upper_arm.L": (-10, 0, 15), "forearm.L": (-80, 0, 20)}), (0, 0, 0)),
        (30, merge(HOLD, {"upper_arm.L": (-45, 0, 25), "forearm.L": (-75, 0, 35)}), (0, 0, 0)),
        (45, HOLD, (0, 0, 0)),
    ],
    "hit": [
        (0, HOLD, (0, 0, 0)),
        (4, merge(HOLD, {"spine": (-14, 6, 0), "chest": (-10, 0, 8), "head": (-15, 0, 0)}), (0, 0.06, -0.03)),
        (16, HOLD, (0, 0, 0)),
    ],
    "wounded": [
        (
            0,
            {
                "hips": (-85, 0, 0),
                "spine": (8, 0, 6),
                "chest": (10, 0, 0),
                "head": (30, 10, 0),
                "thigh.L": (-40, 0, 10),
                "shin.L": (70, 0, 0),
                "thigh.R": (-5, 0, -8),
                "shin.R": (10, 0, 0),
                "upper_arm.L": (-40, 0, -50),
                "forearm.L": (-90, 0, 0),
                "upper_arm.R": (-20, 0, 40),
                "forearm.R": (-100, 0, 0),
            },
            (0, -0.6, -0.8),
        ),
        (
            40,
            {
                "hips": (-85, 0, 0),
                "spine": (10, 0, 4),
                "chest": (12, 0, 0),
                "head": (34, 14, 0),
                "thigh.L": (-45, 0, 10),
                "shin.L": (75, 0, 0),
                "thigh.R": (-5, 0, -8),
                "shin.R": (10, 0, 0),
                "upper_arm.L": (-42, 0, -50),
                "forearm.L": (-92, 0, 0),
                "upper_arm.R": (-20, 0, 40),
                "forearm.R": (-100, 0, 0),
            },
            (0, -0.6, -0.8),
        ),
        (
            80,
            {
                "hips": (-85, 0, 0),
                "spine": (8, 0, 6),
                "chest": (10, 0, 0),
                "head": (30, 10, 0),
                "thigh.L": (-40, 0, 10),
                "shin.L": (70, 0, 0),
                "thigh.R": (-5, 0, -8),
                "shin.R": (10, 0, 0),
                "upper_arm.L": (-40, 0, -50),
                "forearm.L": (-90, 0, 0),
                "upper_arm.R": (-20, 0, 40),
                "forearm.R": (-100, 0, 0),
            },
            (0, -0.6, -0.8),
        ),
    ],
    "carried": [
        (
            0,
            {
                "hips": (-80, 0, 0),
                "spine": (-15, 0, 0),
                "chest": (-15, 0, 0),
                "head": (-30, 0, 10),
                "upper_arm.L": (-170, 0, 5),
                "upper_arm.R": (-170, 0, -5),
                "thigh.L": (60, 0, 0),
                "thigh.R": (60, 0, 0),
                "shin.L": (40, 0, 0),
                "shin.R": (50, 0, 0),
            },
            (0, 0, 0.35),
        ),
    ],
}


def build(out_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS

    # Skeleton.
    arm_data = bpy.data.armatures.new("soldier_rig")
    rig = bpy.data.objects.new("soldier", arm_data)
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, head, tail, parent in BONES:
        b = arm_data.edit_bones.new(name)
        b.head = head
        b.tail = tail
        b.roll = 0
        if parent:
            b.parent = arm_data.edit_bones[parent]
            b.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")

    # Body and rifle.
    B = Builder()
    body(B)
    # The rifle is modelled at the grip, then placed in the right hand's rest position.
    before = set(B.bm.verts)
    rifle(B)
    gun = [v for v in B.bm.verts if v not in before]
    # Muzzle along the hand bone (down, at rest), so a forearm raised level levels the rifle.
    grip = Matrix.Translation((-0.24, -0.01, 0.86)) @ Euler((math.radians(90), 0, 0)).to_matrix().to_4x4()
    bmesh.ops.transform(B.bm, matrix=grip, verts=gun)
    me = bpy.data.meshes.new("soldier_mesh")
    B.bm.to_mesh(me)
    B.bm.free()
    for name, rgb, rough in MATERIALS:
        me.materials.append(material(name, rgb, rough))
    mesh = bpy.data.objects.new("soldier_body", me)
    scene.collection.objects.link(mesh)
    for name, *_ in BONES:
        mesh.vertex_groups.new(name=name)
    # vertex groups follow the deform layer order set by the builder
    mesh.parent = rig
    mod = mesh.modifiers.new("rig", "ARMATURE")
    mod.object = rig

    # Animations, one action each.
    rig.animation_data_create()
    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
    for action_name, keys in ACTIONS.items():
        act = bpy.data.actions.new(action_name)
        act.use_fake_user = True
        rig.animation_data.action = act
        for pb in rig.pose.bones:
            pb.rotation_euler = (0, 0, 0)
            pb.location = (0, 0, 0)
        for frame, pose, loc in keys:
            for pb in rig.pose.bones:
                ang = pose.get(pb.name, (0, 0, 0))
                pb.rotation_euler = [math.radians(a) for a in ang]
                pb.keyframe_insert("rotation_euler", frame=frame)
                if pb.name == "hips":
                    # hips location in its own frame: y is up, z is forward (world -y)
                    pb.location = (loc[0], loc[2], -loc[1])
                    pb.keyframe_insert("location", frame=frame)
        # make every action loop-friendly: no ease at the ends
        try:
            for fc in act.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = "BEZIER"
        except AttributeError:
            pass  # layered actions in newer Blender keep curves in channelbags
        track = rig.animation_data.nla_tracks.new()
        track.name = action_name
        strip = track.strips.new(action_name, int(keys[0][0]), act)
        strip.name = action_name
        track.mute = True
    rig.animation_data.action = None

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_apply=False,
        export_yup=True,
        export_draco_mesh_compression_enable=False,
    )
    return {"triangles": sum(len(p.vertices) - 2 for p in me.polygons)}
