"""Shared by the scripts that build the battle's models: shapes, surfaces, baking, export.

A model is one mesh. Its colour (with the shade that lies in its creases) and its relief are
painted by Blender materials and baked to two textures, so the game draws each model with one
material. Two numbers ride on every vertex: `_part` (which optional part it belongs to, 0 for
always there) and `_rm` (roughness in the whole number of hundredths, metal in the fraction).
Units are metres; the front of a model is Blender's -Y, which glTF turns into +Z.
"""

import math
import os

import bpy  # noqa: I001 (bpy first: it makes bmesh and mathutils importable)
import bmesh
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
PUBLIC = os.path.join(HERE, "..", "..", "public", "models", "command")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---- surfaces ------------------------------------------------------------------------------


def srgb(h):
    """A linear colour from a hex string."""
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1,)


class Surface:
    """A paint: a base colour, patches of other colours over it, then dirt, wear and relief."""

    def __init__(self, name, base, rough=0.85, metal=0.0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        self.m, self.rough, self.metal = m, rough, metal
        t = m.node_tree
        self.t = t
        self.bsdf = t.nodes["Principled BSDF"]
        self.bsdf.inputs["Roughness"].default_value = 1
        self.bsdf.inputs["Specular IOR Level"].default_value = 0
        self.co = t.nodes.new("ShaderNodeTexCoord").outputs["Object"]
        rgb = t.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = srgb(base)
        self.c = rgb.outputs[0]
        self.h = None
        m["rm"] = round(rough * 100) + min(metal, 0.99)

    def node(self, kind, **k):
        n = self.t.nodes.new(kind)
        for a, v in k.items():
            setattr(n, a, v)
        return n

    def noise(self, scale, detail=4, rough=0.55, stretch=(1, 1, 1), off=0.0):
        mp = self.node("ShaderNodeMapping")
        self.t.links.new(self.co, mp.inputs[0])
        mp.inputs["Scale"].default_value = stretch
        mp.inputs["Location"].default_value = (off, off * 1.7, off * 0.6)
        n = self.node("ShaderNodeTexNoise")
        self.t.links.new(mp.outputs[0], n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        return n.outputs[0]

    def ramp(self, f, lo, hi):
        r = self.node("ShaderNodeMapRange")
        self.t.links.new(f, r.inputs["Value"])
        r.inputs["From Min"].default_value = lo
        r.inputs["From Max"].default_value = hi
        return r.outputs[0]

    def math(self, op, a, b):
        n = self.node("ShaderNodeMath", operation=op)
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                self.t.links.new(v, n.inputs[i])
        return n.outputs[0]

    def over(self, colour, f, k=1.0):
        """Lay a colour over what is there, by the factor f (0..1) times k."""
        mix = self.node("ShaderNodeMix", data_type="RGBA")
        self.t.links.new(self.math("MULTIPLY", f, k), mix.inputs[0])
        self.t.links.new(self.c, mix.inputs[6])
        mix.inputs[7].default_value = srgb(colour)
        self.c = mix.outputs[2]
        return self

    def patches(self, colour, scale, lo, hi, k=1.0, stretch=(1, 1, 1), off=0.0, detail=3):
        return self.over(colour, self.ramp(self.noise(scale, detail, 0.5, stretch, off), lo, hi), k)

    def low(self, colour, top, k=0.8, bottom=0.0, scale=9):
        """Mud that has come up from the ground: thickest at `bottom`, gone at `top` (metres)."""
        sep = self.node("ShaderNodeSeparateXYZ")
        self.t.links.new(self.co, sep.inputs[0])
        z = self.ramp(sep.outputs[2], top, bottom)
        n = self.ramp(self.noise(scale, 6, 0.6), 0.25, 0.7)
        return self.over(colour, self.math("MULTIPLY", z, n), k)

    def dust(self, colour, k=0.4):
        """Dust on what faces up."""
        g = self.node("ShaderNodeNewGeometry")
        sep = self.node("ShaderNodeSeparateXYZ")
        self.t.links.new(g.outputs["Normal"], sep.inputs[0])
        n = self.ramp(self.noise(7, 5, 0.6), 0.3, 0.7)
        return self.over(colour, self.math("MULTIPLY", self.ramp(sep.outputs[2], 0.3, 1), n), k)

    def worn(self, colour, k=0.7, radius=0.012):
        """Paint gone from the edges."""
        b = self.node("ShaderNodeBevel", samples=6)
        b.inputs["Radius"].default_value = radius
        g = self.node("ShaderNodeNewGeometry")
        d = self.node("ShaderNodeVectorMath", operation="DOT_PRODUCT")
        self.t.links.new(b.outputs[0], d.inputs[0])
        self.t.links.new(g.outputs["Normal"], d.inputs[1])
        e = self.ramp(d.outputs["Value"], 0.995, 0.9)
        n = self.ramp(self.noise(22, 5, 0.65), 0.42, 0.62)
        return self.over(colour, self.math("MULTIPLY", e, n), k)

    def relief(self, f, depth):
        self.h = self.math("MULTIPLY", f, depth) if self.h is None else self.math(
            "ADD", self.h, self.math("MULTIPLY", f, depth)
        )
        return self

    def done(self):
        self.t.links.new(self.c, self.bsdf.inputs["Base Color"])
        if self.h is not None:
            b = self.node("ShaderNodeBump")
            b.inputs["Distance"].default_value = 1.0
            b.inputs["Strength"].default_value = 1.0
            self.t.links.new(self.h, b.inputs["Height"])
            self.t.links.new(b.outputs[0], self.bsdf.inputs["Normal"])
        return self


# ---- shapes --------------------------------------------------------------------------------


class Builder:
    """Collects shapes into one mesh, each with its surface, part number and bone weights."""

    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []
        self.part = 0
        self.lp = self.bm.verts.layers.float.new("_part")
        self.bones = []  # (first vertex, count, function from a point to {bone: weight})
        self.weigh = None
        self.xf = Matrix.Identity(4)

    def _add(self, tmp, surf, smooth):
        """Move a finished bmesh into the model."""
        if surf not in self.mats:
            self.mats.append(surf)
        k = self.mats.index(surf)
        tmp.transform(self.xf)
        if self.xf.determinant() < 0:
            bmesh.ops.reverse_faces(tmp, faces=tmp.faces[:])
        start = len(self.bm.verts)
        m = {}
        for v in tmp.verts:
            w = self.bm.verts.new(v.co)
            w[self.lp] = self.part
            m[v] = w
        for f in tmp.faces:
            try:
                g = self.bm.faces.new([m[v] for v in f.verts])
            except ValueError:
                continue
            g.material_index = k
            g.smooth = smooth
        self.bones.append((start, len(m), self.weigh))
        tmp.free()

    def box(self, c, s, surf, bevel=0.0, rot=None, taper=None, segs=1, smooth=False):
        """A box: centre, size, and a taper (x, y scale of its top)."""
        t = bmesh.new()
        bmesh.ops.create_cube(t, size=1)
        for v in t.verts:
            v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
            if taper and v.co.z > 0:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
        self._finish(t, c, rot, bevel, segs)
        self._add(t, surf, smooth)

    def _finish(self, t, c, rot, bevel, segs):
        if bevel:
            bmesh.ops.bevel(
                t, geom=t.edges[:], offset=bevel, segments=segs, affect="EDGES", profile=0.7
            )
        if rot:
            r = Matrix.Rotation(math.radians(rot[2]), 4, "Z")
            r = r @ Matrix.Rotation(math.radians(rot[1]), 4, "Y")
            t.transform(r @ Matrix.Rotation(math.radians(rot[0]), 4, "X"))
        t.transform(Matrix.Translation(Vector(c)))

    def prism(self, pts, axis, lo, hi, surf, bevel=0.0, segs=1, smooth=False):
        """An outline pushed along an axis. pts are the two other coordinates, in x, y, z order."""
        t = bmesh.new()

        def co(p, d):
            return {"x": (d, p[0], p[1]), "y": (p[0], d, p[1]), "z": (p[0], p[1], d)}[axis]

        a = [t.verts.new(co(p, lo)) for p in pts]
        b = [t.verts.new(co(p, hi)) for p in pts]
        t.faces.new(a)
        t.faces.new(b[::-1])
        n = len(pts)
        for i in range(n):
            t.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
        bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
        if bevel:
            bmesh.ops.bevel(
                t, geom=t.edges[:], offset=bevel, segments=segs, affect="EDGES", profile=0.7
            )
        self._add(t, surf, smooth)

    def tube(self, pts, radii, surf, n=10, caps=True, smooth=True, squash=1.0):
        """A round bar along points, each with its radius."""
        pts = [Vector(p) for p in pts]
        if not hasattr(radii, "__len__"):
            radii = [radii] * len(pts)
        rings = []
        up = Vector((0, 0, 1))
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if d.length == 0:
                d = Vector((0, 1, 0))
            ref = up if abs(d.dot(up)) < 0.95 else Vector((0, 1, 0))
            u = d.cross(ref).normalized()
            w = u.cross(d)
            r = radii[i]
            rings.append(
                [
                    p + u * math.cos(a) * r + w * math.sin(a) * r * squash
                    for a in (2 * math.pi * k / n for k in range(n))
                ]
            )
        self.loft(rings, surf, caps, smooth)

    def loft(self, rings, surf, caps=True, smooth=True):
        """A skin over rings of points (all with as many points)."""
        t = bmesh.new()
        vs = [[t.verts.new(Vector(p)) for p in r] for r in rings]
        n = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for k in range(n):
                t.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
        if caps:
            t.faces.new(vs[0][::-1])
            t.faces.new(vs[-1])
        bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
        self._add(t, surf, smooth)

    def disc(self, c, r, depth, surf, axis="x", n=16, r2=None, bevel=0.0, smooth=True):
        """A wheel, a hatch, a muzzle."""
        t = bmesh.new()
        bmesh.ops.create_cone(
            t, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=depth
        )
        if bevel:
            es = [e for e in t.edges if len(e.link_faces) == 2 and any(len(f.verts) > 4 for f in e.link_faces)]
            bmesh.ops.bevel(t, geom=es, offset=bevel, segments=1, affect="EDGES")
        if axis == "x":
            t.transform(Matrix.Rotation(math.pi / 2, 4, "Y"))
        elif axis == "y":
            t.transform(Matrix.Rotation(-math.pi / 2, 4, "X"))
        t.transform(Matrix.Translation(Vector(c)))
        self._add(t, surf, smooth)

    def mesh(self, name, bones=None, sharp=35):
        """The finished object, with sharp edges kept sharp and bone weights set."""
        me = bpy.data.meshes.new(name)
        self.bm.verts.index_update()
        self.bm.normal_update()
        self.bm.to_mesh(me)
        for s in self.mats:
            me.materials.append(s.done().m)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        me.set_sharp_from_angle(angle=math.radians(sharp))
        rm = me.attributes.new("_rm", "FLOAT", "POINT")
        val = np.zeros(len(me.vertices), np.float32)
        for p in me.polygons:
            for v in p.vertices:
                val[v] = me.materials[p.material_index]["rm"]
        rm.data.foreach_set("value", val)
        if bones:
            groups = {b: ob.vertex_groups.new(name=b) for b in bones}
            for start, count, f in self.bones:
                for i in range(start, start + count):
                    for b, w in f(me.vertices[i].co).items():
                        if w > 0.001:
                            groups[b].add([i], w, "REPLACE")
        return ob


# ---- baking and export ---------------------------------------------------------------------


def unwrap(ob, margin=0.004, angle=60):
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.2)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(ob, name, size=1024, ao=0.75, ao_dist=0.5, samples=24, ground=False):
    """Paint the surfaces, with their shade, and the relief into <name>.webp and <name>_n.webp."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 6
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = ao_dist
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        for o in bpy.context.selected_objects:
            o.select_set(o == ob)

    def run(kind, non_color, **k):
        im = bpy.data.images.new(kind, size, size, float_buffer=True, is_data=non_color)
        for m in ob.data.materials:
            t = m.node_tree
            n = t.nodes.new("ShaderNodeTexImage")
            n.image = im
            t.nodes.active = n
        bpy.ops.object.bake(type=kind, **k)
        a = np.empty(size * size * 4, np.float32)
        im.pixels.foreach_get(a)
        return a.reshape(size, size, 4)[::-1, :, :3]

    col = run("DIFFUSE", False, pass_filter={"COLOR"})
    occ = run("AO", True)
    nor = run("NORMAL", True, normal_space="TANGENT")
    col = col * (1 - ao + ao * occ)
    col = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.maximum(col, 1e-6) ** (1 / 2.4) - 0.055)
    from PIL import Image

    for a, n, q in ((col, name, 88), (nor, name + "_n", 90)):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        # The relief is soft: half the size looks the same, and saves the graphics card 300 MB.
        if n != name and im.width > 1024:
            im = im.resize((im.width // 2, im.height // 2), Image.BOX)
        im.save(os.path.join(PUBLIC, n + ".webp"), quality=q, method=6)
    return col


def export(obs, name, tangents=True):
    for o in bpy.context.scene.objects:
        o.select_set(o in obs)
    for ob in obs:  # the game has its own material: ship one, plain
        ob.data.materials.clear()
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_materials="NONE",
        export_attributes=True,
        export_animations=False,
        export_apply=False,
        export_tangents=tangents,
        export_skins=False,
    )
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs)


def picture(path, eye, at, size=(1200, 800), lens=60, samples=32, sun=(50, 0, 40)):
    """A quick look at whatever is in the scene."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = lens
    cam.location = eye
    cam.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(cam)
    sc.camera = cam
    l = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    l.data.energy = 3
    l.data.angle = 0.05
    l.rotation_euler = [math.radians(a) for a in sun]
    sc.collection.objects.link(l)
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.65, 0.7, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.view_settings.view_transform = "AgX"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
