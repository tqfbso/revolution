"""Street furniture and clutter for the slice block, modelled to the sizes the simulation
gives its props (src/sim/pieces.ts PROP_SOLID) so cover looks like what it is: a 1100 litre
wheelie container, a concrete jersey barrier, a slatted crate, a short wall of sandbags, a
bench, a street lamp and three trees; and the dressing the fight never sees: utility poles,
a manhole cover, a gully grate, traffic signs and litter.

Writes one glTF with a node per piece (named as in PIECES below), under it one mesh per
material. The game instances each mesh of a piece once per placement (src/client/street.ts).
Blender metres, z up, a piece's length along x; the glTF exporter turns it to the game's y up.
"""

import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

MATERIALS = [
    # name, linear colour, roughness, metallic
    ("plastic", (0.6, 0.6, 0.6), 0.6, 0.0),  # white: the game tints each container
    ("steel", (0.22, 0.23, 0.24), 0.45, 0.8),
    ("darksteel", (0.05, 0.05, 0.05), 0.6, 0.6),
    ("concrete", (0.4, 0.39, 0.36), 0.92, 0.0),
    ("wood", (0.28, 0.19, 0.11), 0.85, 0.0),
    ("hessian", (0.36, 0.3, 0.19), 0.97, 0.0),
    ("bark", (0.12, 0.09, 0.07), 0.95, 0.0),
    ("leaves", (0.09, 0.13, 0.05), 0.9, 0.0),
    ("leaves2", (0.12, 0.14, 0.05), 0.9, 0.0),
    ("glass", (0.6, 0.6, 0.55), 0.2, 0.0),
    ("paper", (0.62, 0.6, 0.55), 0.9, 0.0),
    ("card", (0.36, 0.26, 0.16), 0.9, 0.0),
    ("rubber", (0.02, 0.02, 0.02), 0.9, 0.0),
    ("red", (0.35, 0.03, 0.03), 0.5, 0.2),
    ("white", (0.7, 0.7, 0.68), 0.5, 0.0),
    ("blue", (0.03, 0.1, 0.3), 0.5, 0.0),
    ("bottle", (0.05, 0.12, 0.04), 0.15, 0.0),
    ("brick", (0.32, 0.17, 0.11), 0.9, 0.0),
]


def material(name, rgb, rough, metal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


class Piece:
    """One piece: a bmesh per material, gathered under a node of its own."""

    def __init__(self):
        self.meshes = {}

    def bm(self, mat):
        if mat not in self.meshes:
            self.meshes[mat] = bmesh.new()
        return self.meshes[mat]

    def box(self, mat, x0, y0, z0, x1, y1, z1, bevel=0.0):
        bm = self.bm(mat)
        r = bmesh.ops.create_cube(bm, size=1.0)
        m = Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        m = m @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1))
        bmesh.ops.transform(bm, matrix=m, verts=r["verts"])
        if bevel > 0:
            edges = list({e for v in r["verts"] for e in v.link_edges})
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", profile=0.5)
        return r["verts"]

    def cyl(self, mat, x, y, z0, z1, r0, r1=None, seg=10, rot=None):
        """A (tapered) cylinder standing from z0 to z1 at (x, y), optionally rotated about
        its base by a Matrix."""
        bm = self.bm(mat)
        r1 = r0 if r1 is None else r1
        c = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=z1 - z0)
        m = Matrix.Translation((0, 0, (z1 - z0) / 2))
        if rot is not None:
            m = rot @ m
        m = Matrix.Translation((x, y, z0)) @ m
        bmesh.ops.transform(bm, matrix=m, verts=c["verts"])
        for f in {f for v in c["verts"] for f in v.link_faces}:
            f.smooth = len(f.verts) == 4  # round sides, flat caps
        return c["verts"]

    def blob(self, mat, centre, radius, rng, squash=(1, 1, 1), subdiv=2, rough=0.25):
        bm = self.bm(mat)
        r = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
        for v in r["verts"]:
            k = 1 + rng.uniform(-rough, rough)
            v.co = Vector((v.co.x * squash[0] * k, v.co.y * squash[1] * k, v.co.z * squash[2] * k)) + Vector(centre)
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.smooth = True
        return r["verts"]

    def prism(self, mat, profile, y0, y1):
        """A profile [(x, z), ...] in the xz plane, extruded along y from y0 to y1."""
        bm = self.bm(mat)
        verts = [bm.verts.new((x, y0, z)) for x, z in profile]
        face = bm.faces.new(verts)
        r = bmesh.ops.extrude_face_region(bm, geom=[face])
        top = [v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=Vector((0, y1 - y0, 0)), verts=top)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

    def finish(self, name, mats, root):
        node = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(node)
        node.parent = root
        tris = 0
        for mat, bm in self.meshes.items():
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            tris += sum(len(f.verts) - 2 for f in bm.faces)
            me = bpy.data.meshes.new(f"{name}_{mat}")
            bm.to_mesh(me)
            bm.free()
            me.materials.append(mats[mat])
            ob = bpy.data.objects.new(f"{name}_{mat}", me)
            bpy.context.scene.collection.objects.link(ob)
            ob.parent = node
        return tris


def wheelie_bin(p):
    """1100 litre container: 1.2 x 0.8 footprint, 1.1 high, tapered body, domed lid, castors."""
    bm = p.bm("plastic")
    r = bmesh.ops.create_cube(bm, size=1.0)
    for v in r["verts"]:
        top = v.co.z > 0
        s = 1.0 if top else 0.9
        v.co = Vector((v.co.x * 1.2 * s, v.co.y * 0.8 * s, 0.22 + (0.85 if top else 0.0)))
    edges = list({e for v in r["verts"] for e in v.link_edges})
    bmesh.ops.bevel(bm, geom=edges, offset=0.03, segments=2, affect="EDGES", profile=0.5)
    p.box("plastic", -0.64, -0.44, 1.05, 0.64, 0.44, 1.1, bevel=0.015)  # rim
    p.prism("plastic", [(-0.66, 1.1), (0.66, 1.1), (0.66, 1.13), (0.0, 1.2), (-0.66, 1.13)], -0.46, 0.46)  # lid
    p.box("darksteel", -0.5, -0.47, 0.9, 0.5, -0.44, 0.95)  # front bar
    for sx in (-0.45, 0.45):
        for sy in (-0.28, 0.28):
            p.box("darksteel", sx - 0.04, sy - 0.04, 0.12, sx + 0.04, sy + 0.04, 0.22)
            p.cyl("rubber", sx, sy - 0.025, 0.0, 0.05, 0.065, seg=10, rot=None)
    for sx in (-0.66, 0.66):
        p.box("darksteel", sx - 0.02, -0.25, 0.75, sx + 0.02, 0.25, 0.8)  # side handles


def jersey(p):
    """Concrete jersey barrier, 1.5 long, 0.8 high, 0.5 at the foot."""
    prof = [(-0.25, 0.0), (0.25, 0.0), (0.25, 0.08), (0.16, 0.25), (0.08, 0.8), (-0.08, 0.8), (-0.16, 0.25), (-0.25, 0.08)]
    p.prism("concrete", [(z, y) for z, y in prof], -0.74, 0.74)
    # turn it so the length runs along x
    bm = p.bm("concrete")
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi / 2, 4, "Z"), verts=bm.verts[:])
    p.box("darksteel", -0.76, -0.04, 0.5, -0.74, 0.04, 0.62)
    p.box("darksteel", 0.74, -0.04, 0.5, 0.76, 0.04, 0.62)


def crate(p, rng):
    """A slatted wooden crate, 0.8 cube."""
    s = 0.4
    for x in (-s, s - 0.07):
        for y in (-s, s - 0.07):
            p.box("wood", x, y, 0, x + 0.07, y + 0.07, 0.8)
    for z in (0.02, 0.27, 0.52):
        h = 0.2
        p.box("wood", -s, -s, z, s, -s + 0.025, z + h)
        p.box("wood", -s, s - 0.025, z, s, s, z + h)
        p.box("wood", -s, -s, z, -s + 0.025, s, z + h)
        p.box("wood", s - 0.025, -s, z, s, s, z + h)
    for k in range(5):
        x = -s + 0.02 + k * 0.155
        p.box("wood", x, -s, 0.77, x + 0.14, s, 0.8)
    p.box("paper", -0.15, -s - 0.003, 0.35, 0.15, -s, 0.5)  # stencilled label


def sandbags(p, rng):
    """A short wall of filled bags, 1.1 long, two courses, 0.45 high."""
    bm = p.bm("hessian")
    for z, xs in ((0.0, (-0.55, 0.0)), (0.22, (-0.28,))):
        for x in xs:
            before = set(bm.verts)
            r = bmesh.ops.create_cube(bm, size=1.0)
            edges = list({e for v in r["verts"] for e in v.link_edges})
            bmesh.ops.subdivide_edges(bm, edges=edges, cuts=2, use_grid_fill=True)
            for v in set(bm.verts) - before:
                c = v.co.copy()
                c = c * 0.6 + c.normalized() * 0.32  # pillow
                v.co = Vector((c.x * 0.53 + x + 0.27, c.y * (0.42 + rng.uniform(-0.02, 0.02)), c.z * 0.26 + z + 0.12))


def bench(p):
    """Park bench, 1.8 long: concrete ends, timber seat and back."""
    for x in (-0.75, 0.65):
        p.box("concrete", x, -0.25, 0, x + 0.1, 0.22, 0.42)
        p.box("concrete", x, 0.15, 0.42, x + 0.1, 0.22, 0.85)
    for k in range(4):
        y = -0.24 + k * 0.1
        p.box("wood", -0.9, y, 0.42, 0.9, y + 0.085, 0.47, bevel=0.008)
    for k in range(3):
        z = 0.55 + k * 0.1
        p.box("wood", -0.9, 0.2, z, 0.9, 0.24, z + 0.08, bevel=0.008)


def lamp(p):
    """Street lamp, 6 m: tapered steel column on a base, an arm out over the road, a lantern."""
    p.cyl("steel", 0, 0, 0, 0.5, 0.13, 0.11, seg=10)
    p.cyl("steel", 0, 0, 0.5, 6.0, 0.08, 0.05, seg=10)
    for k in range(6):
        a = k / 6 * math.pi / 2
        x0 = 0.35 * (1 - math.cos(a))
        z0 = 6.0 + 0.35 * math.sin(a)
        p.box("steel", x0 - 0.04, -0.035, z0 - 0.04, x0 + 0.1, 0.035, z0 + 0.04)
    p.box("steel", 0.35, -0.035, 6.31, 1.15, 0.035, 6.38)
    p.box("steel", 0.95, -0.16, 6.2, 1.45, 0.16, 6.36, bevel=0.03)
    p.box("glass", 1.0, -0.13, 6.17, 1.4, 0.13, 6.2)
    p.box("darksteel", -0.07, 0.09, 1.0, 0.07, 0.11, 1.5)  # access door


def tree(p, rng, height):
    """A street tree: trunk, a few limbs and clumped crowns, not a ball on a stick."""
    p.cyl("bark", 0, 0, 0, height * 0.55, 0.2, 0.13, seg=9)
    crown = []
    for k in range(4):
        a = k * math.pi / 2 + rng.uniform(-0.5, 0.5)
        tilt = rng.uniform(0.25, 0.45)
        length = height * rng.uniform(0.3, 0.4)
        z0 = height * rng.uniform(0.45, 0.55)
        rot = Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(tilt, 4, "Y")
        p.cyl("bark", 0, 0, 0, length, 0.1, 0.04, seg=7, rot=Matrix.Translation((0, 0, z0)) @ rot)
        tip = Matrix.Translation((0, 0, z0)) @ rot @ Vector((0, 0, length))
        crown.append(tip)
    crown.append(Vector((0, 0, height * 0.82)))
    for c in crown:
        for _ in range(7):
            o = Vector((rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), rng.uniform(-0.3, 0.8)))
            mat = "leaves" if rng.random() < 0.6 else "leaves2"
            p.blob(mat, c + o, rng.uniform(0.5, 0.8), rng, squash=(1, 1, 0.75), subdiv=1, rough=0.22)


def utility_pole(p, transformer):
    """Concrete distribution pole, 9 m, crossarm with insulators, sometimes a transformer."""
    p.cyl("concrete", 0, 0, 0, 9.0, 0.16, 0.1, seg=8)
    p.box("steel", -0.9, -0.05, 8.4, 0.9, 0.05, 8.5)
    for x in (-0.8, 0.0, 0.8):
        p.cyl("white", x, 0, 8.5, 8.68, 0.045, 0.03, seg=8)
    p.box("steel", -0.05, -0.05, 7.6, 0.05, 0.05, 8.4)
    if transformer:
        p.cyl("steel", 0, -0.42, 5.8, 7.0, 0.3, seg=12)
        p.box("steel", -0.06, -0.2, 6.2, 0.06, 0.0, 6.4)
        for x in (-0.12, 0.12):
            p.cyl("white", x, -0.42, 7.0, 7.18, 0.04, seg=8)
    p.box("white", -0.08, -0.13, 2.4, 0.08, -0.11, 2.6)  # number plate


def manhole(p):
    p.cyl("darksteel", 0, 0, -0.01, 0.012, 0.36, seg=20)
    for k in range(-3, 4):
        p.box("steel", -0.3, k * 0.08 - 0.012, 0.012, 0.3, k * 0.08 + 0.012, 0.016)


def gully(p):
    p.box("darksteel", -0.25, -0.17, -0.01, 0.25, 0.17, 0.01)
    for k in range(-4, 5):
        p.box("steel", k * 0.05 - 0.008, -0.15, 0.01, k * 0.05 + 0.008, 0.15, 0.018)


def sign(p, shape):
    """Traffic sign on a grey post: 'round' (no entry), 'triangle' (warning) or 'square'."""
    p.cyl("steel", 0, 0, 0, 2.6, 0.035, seg=8)
    if shape == "round":
        p.cyl("red", 0, 0.05, 2.0, 2.04, 0.3, seg=20, rot=Matrix.Rotation(math.pi / 2, 4, "X"))
        p.box("white", -0.2, 0.0, 2.24, 0.2, 0.012, 2.31)
    elif shape == "triangle":
        p.prism("red", [(-0.35, 1.95), (0.35, 1.95), (0.0, 2.56)], 0.03, 0.06)
        p.prism("white", [(-0.26, 2.0), (0.26, 2.0), (0.0, 2.45)], 0.015, 0.03)
    else:
        p.box("blue", -0.3, 0.03, 1.95, 0.3, 0.06, 2.55)
        p.box("white", -0.08, 0.015, 2.05, 0.08, 0.03, 2.45)


def litter(p, kind, rng):
    if kind == "paper":
        bm = p.bm("paper")
        r = bmesh.ops.create_grid(bm, x_segments=3, y_segments=3, size=0.15)
        for v in r["verts"]:
            v.co.z = 0.004 + abs(rng.gauss(0, 0.012))
    elif kind == "can":
        p.cyl("red", 0, 0.06, 0.033, 0.153, 0.033, seg=10, rot=Matrix.Rotation(math.pi / 2, 4, "X"))
    elif kind == "bottle":
        rot = Matrix.Rotation(math.pi / 2, 4, "Y")
        p.cyl("bottle", -0.12, 0, 0.035, 0.235, 0.035, seg=10, rot=rot)
        p.cyl("bottle", 0.08, 0, 0.035, 0.115, 0.013, seg=8, rot=rot)
    elif kind == "card":
        p.box("card", -0.3, -0.22, 0, 0.3, 0.22, 0.012)
        p.box("card", -0.3, 0.22, 0, 0.3, 0.32, 0.03)
    elif kind == "box":
        v = p.box("card", -0.2, -0.15, 0, 0.2, 0.15, 0.25)
        for x in v:
            x.co.z *= rng.uniform(0.5, 1.0)
            x.co.x += rng.uniform(-0.03, 0.03)
    elif kind == "tyre":
        p.cyl("rubber", 0, 0, 0, 0.2, 0.32, seg=16)
        p.cyl("darksteel", 0, 0, 0.2, 0.205, 0.19, seg=12)
    elif kind == "bricks":
        for _ in range(5):
            x, y = rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4)
            a = rng.uniform(0, math.pi)
            v = p.box("brick", -0.11, -0.05, 0, 0.11, 0.05, 0.065)
            bmesh.ops.transform(p.bm("brick"), matrix=Matrix.Translation((x, y, 0)) @ Matrix.Rotation(a, 4, "Z"), verts=v)
    elif kind == "bag":
        p.blob("rubber", (0, 0, 0.12), 0.22, rng, squash=(1.2, 1, 0.55), subdiv=2, rough=0.2)


PIECES = [
    "bin", "barrier", "crate", "sandbag", "bench", "lamp", "tree0", "tree1", "tree2",
    "pole", "pole_tx", "manhole", "gully", "sign_round", "sign_triangle", "sign_square",
    "litter_paper", "litter_can", "litter_bottle", "litter_card", "litter_box", "litter_tyre",
    "litter_bricks", "litter_bag",
]


def build(out_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {n: material(n, c, r, m) for n, c, r, m in MATERIALS}
    root = bpy.data.objects.new("props", None)
    bpy.context.scene.collection.objects.link(root)
    rng = random.Random(5)
    report = {}
    for name in PIECES:
        p = Piece()
        if name == "bin":
            wheelie_bin(p)
        elif name == "barrier":
            jersey(p)
        elif name == "crate":
            crate(p, rng)
        elif name == "sandbag":
            sandbags(p, rng)
        elif name == "bench":
            bench(p)
        elif name == "lamp":
            lamp(p)
        elif name.startswith("tree"):
            tree(p, random.Random(int(name[-1]) * 31 + 7), 7.5 + int(name[-1]))
        elif name.startswith("pole"):
            utility_pole(p, name == "pole_tx")
        elif name == "manhole":
            manhole(p)
        elif name == "gully":
            gully(p)
        elif name.startswith("sign_"):
            sign(p, name[5:])
        elif name.startswith("litter_"):
            litter(p, name[7:], rng)
        report[name] = p.finish(name, mats, root)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True)
    return {"triangles": sum(report.values()), "pieces": len(report)}
