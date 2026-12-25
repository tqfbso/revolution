"""Builds the models of a base:  npm run art:front  [names...]

Needs Python 3.13 with bpy==5.3.1, numpy and Pillow, like art/command. For each kind it writes the
building, its far version and its ruin (glTF, to out/, which tools/compress.mjs then makes small)
and the two pictures all three share. `python build.py --look DIR names...` only takes pictures:
finished, half built and ruined.

Every vertex carries `_part` and `_rm` as in art/command, and `_step`: in the building and its far
version, when in the building of it that piece appears (0 to 1, one value to a piece); in the ruin,
how burnt it is there (0 to 1), which the game turns into soot. marks.json holds the points the
game has to know: the gun's pivots, the mortars' muzzles, the drones' pads, the bunker's slot.
"""

import json
import os
import random
import sys

import bpy  # noqa: F401 (first: it makes bmesh and mathutils importable)
import bmesh
import numpy as np
from mathutils import Vector, noise

import kit
import sites
import village

lib = kit.lib
ALL = {**sites.ALL, **village.ALL}
HERE = os.path.dirname(os.path.abspath(__file__))
lib.OUT = os.path.join(HERE, "out")
lib.PUBLIC = os.path.join(HERE, "..", "..", "public", "models", "front")


def cut(ob, site, name, keep, ruin=False):
    """A copy with only the pieces wanted, each put where it belongs (or where it fell)."""
    me = ob.data.copy()
    n = len(me.vertices)
    grp, small = np.zeros(n, np.int32), np.zeros(n, np.int32)
    me.attributes["grp"].data.foreach_get("value", grp)
    me.attributes["small"].data.foreach_get("value", small)
    co = np.zeros(n * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    step = np.zeros(n, np.float32)
    me.attributes["_step"].data.foreach_get("value", step)
    drop = np.zeros(n, bool)
    torn = {}
    for i, q in enumerate(site.pieces):
        at = np.nonzero(grp == i)[0]
        if not len(at):
            continue
        if not keep(q):
            drop[at] = True
            continue
        co[at, 1] -= kit.ASIDE[q["only"]]
        if ruin:
            r = random.Random(i * 7919 + 13)
            p = q["fate"](co[at], r)
            if p is None:
                drop[at] = True
                continue
            co[at] = p
            step[at] = q["char"](p) if callable(q["char"]) else q["char"] * r.uniform(0.85, 1.1)
            if q["holes"]:
                torn[i] = q["holes"]
    if name.endswith("_far"):
        drop |= small > 0
    me.vertices.foreach_set("co", co.astype(np.float32).ravel())
    me.attributes["_step"].data.foreach_set("value", np.clip(step, 0, 1))
    b = bmesh.new()
    b.from_mesh(me)
    b.verts.ensure_lookup_table()
    lg = b.verts.layers.int["grp"]
    if torn:
        rag = []
        for f in b.faces:
            k = f.verts[0][lg]
            if k in torn and not drop[f.verts[0].index]:
                c = f.calc_center_median()
                v = noise.noise(c * 1.1 + Vector((k * 3.3, 0, 0))) * 0.6 + noise.noise(c * 3.1) * 0.4
                (rag if v * 0.8 + 0.5 < torn[k] else torn.setdefault("keep", [])).append(f)
        kept = torn.pop("keep", [])
        dead = [v for v in b.verts if drop[v.index]]
        # What is left of the cloth can be seen from both sides.
        new = bmesh.ops.duplicate(b, geom=kept)["geom"]
        nf = [g for g in new if isinstance(g, bmesh.types.BMFace)]
        bmesh.ops.reverse_faces(b, faces=nf)
        for v in (g for g in new if isinstance(g, bmesh.types.BMVert)):
            v.co.z -= 0.02
        bmesh.ops.delete(b, geom=rag, context="FACES")
        bmesh.ops.delete(b, geom=[v for v in dead if v.is_valid], context="VERTS")
    else:
        bmesh.ops.delete(b, geom=[v for v in b.verts if drop[v.index]], context="VERTS")
    b.to_mesh(me)
    b.free()
    kit.sharpen(me)
    c = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(c)
    return c


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def three(ob, site, name):
    whole = cut(ob, site, name, lambda q: q["only"] == "")
    ruin = cut(ob, site, name + "_ruin", lambda q: q["only"] in ("", "ruin"), True)
    far = cut(ob, site, name + "_far", lambda q: (q["only"] == "" and not q["near"]) or q["only"] == "far")
    k = tris(whole) / 7 / tris(far)
    if k < 1:
        m = far.modifiers.new("d", "DECIMATE")
        m.ratio = k
        for o in bpy.context.selected_objects:
            o.select_set(False)
        far.select_set(True)
        bpy.context.view_layer.objects.active = far
        bpy.ops.object.modifier_apply(modifier="d")
    return whole, far, ruin


def unwrap(ob, site, margin=0.0016):
    """Like lib.unwrap, but a piece can ask for less of the picture than its size gives it."""
    for o in bpy.context.selected_objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.05, island_margin=margin, area_weight=0.2)
    bpy.ops.object.mode_set(mode="OBJECT")
    me = ob.data
    grp = np.zeros(len(me.vertices), np.int32)
    me.attributes["grp"].data.foreach_get("value", grp)
    lv = np.zeros(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", lv)
    uv = np.zeros(len(me.loops) * 2, np.float32)
    layer = me.uv_layers.active.data
    layer.foreach_get("uv", uv)
    tx = np.array([q["tx"] for q in site.pieces], np.float32)[grp[lv]]
    layer.foreach_set("uv", (uv.reshape(-1, 2) * tx[:, None]).ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=margin, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")




def bake(ob, name, size):
    """lib.bake, with no more samples than each picture needs: these are far bigger than a tank."""
    import time

    from PIL import Image

    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 6
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.light_settings.distance = 0.8
    got = {}
    for kind, samples, k in (
        ("DIFFUSE", 4, dict(pass_filter={"COLOR"})),
        ("NORMAL", 3, dict(normal_space="TANGENT")),
        ("AO", 16, {}),
    ):
        if kind == "AO":  # needs only the shapes: without the paint it takes a tenth of the time
            for m in ob.data.materials:
                t = m.node_tree
                for i in t.nodes["Principled BSDF"].inputs:
                    for l in list(i.links):
                        t.links.remove(l)
        t0 = time.time()
        sc.cycles.samples = samples
        im = bpy.data.images.new(kind, size, size, float_buffer=True, is_data=kind != "DIFFUSE")
        for m in ob.data.materials:
            n = m.node_tree.nodes.new("ShaderNodeTexImage")
            n.image = im
            m.node_tree.nodes.active = n
        bpy.ops.object.bake(type=kind, **k)
        a = np.empty(size * size * 4, np.float32)
        im.pixels.foreach_get(a)
        got[kind] = a.reshape(size, size, 4)[::-1, :, :3]
        print("baked", name, kind, round(time.time() - t0), "s")
    col = got["DIFFUSE"] * (0.2 + 0.8 * got["AO"])
    col = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.maximum(col, 1e-6) ** (1 / 2.4) - 0.055)
    for a, n, q in ((col, name, 84), (got["NORMAL"], name + "_n", 82)):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        # The relief is soft: half the size looks the same, and saves the graphics card 300 MB.
        if n != name and im.width > 1024:
            im = im.resize((im.width // 2, im.height // 2), Image.BOX)
        im.save(os.path.join(lib.PUBLIC, n + ".webp"), quality=q, method=6)


def look(name, folder, half=0.45):
    """Pictures straight from the paints, before the long work of baking."""
    lib.reset()
    fn, *_ = ALL[name]
    s = fn()
    ob = s.finish(name + "_all")
    whole, far, ruin = three(ob, s, name)
    print("look", name, "whole", tris(whole), "far", tris(far), "ruin", tris(ruin))
    w = max(abs(v) for v in ob.dimensions[:1])
    lo = [min(v.co[i] for v in whole.data.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in whole.data.vertices) for i in range(3)]
    print("  size", [round(h - l, 2) for l, h in zip(lo, hi)])
    ob.hide_render = True
    built = whole.copy()
    built.data = whole.data.copy()
    bpy.context.scene.collection.objects.link(built)
    b = bmesh.new()
    b.from_mesh(built.data)
    ls = b.verts.layers.float["_step"]
    bmesh.ops.delete(b, geom=[v for v in b.verts if v[ls] > half], context="VERTS")
    b.to_mesh(built.data)
    obs = dict(whole=whole, half=built, ruin=ruin, far=far)
    bpy.ops.mesh.primitive_plane_add(size=300, location=(0, 0, 0))
    g = bpy.context.object
    m = bpy.data.materials.new("grass")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = lib.srgb("5a5a3e")
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1
    g.data.materials.append(m)
    w = max(hi[0] - lo[0], hi[1] - lo[1])
    want = os.environ.get("VIEWS", "whole,half,ruin").split(",")
    zoom = float(os.environ.get("ZOOM", "1"))
    for k in want:
        for n, o in obs.items():
            o.hide_render = n != k
        d = w * 1.45 / zoom
        a = np.radians(float(os.environ.get("TURN", "-55")))
        eye = (np.cos(a) * d, np.sin(a) * d, d * float(os.environ.get("RISE", "0.72")))
        for o in [o for o in bpy.data.objects if o.name.startswith(("cam", "sun"))]:
            bpy.data.objects.remove(o)
        lib.picture(os.path.join(folder, f"{name}_{k}.png"), eye, (0, 0, (hi[2] if hi[2] < 6 else 5) * 0.3), (1100, 760), 46, 12)


def make(name):
    lib.reset()
    fn, size = ALL[name]
    s = fn()
    ob = s.finish(name + "_all")
    unwrap(ob, s)
    for y in kit.ASIDE.values():
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, y, 0))
    for o in bpy.context.scene.objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    bake(ob, name, size)
    obs = three(ob, s, name)
    marks = getattr(s, "marks", None)
    if marks:
        with open(os.path.join(lib.OUT, name + ".json"), "w") as f:
            json.dump(marks, f)
    print("made", name, *(lib.export([o], o.name, False) for o in obs))


if __name__ == "__main__":
    os.makedirs(lib.OUT, exist_ok=True)
    os.makedirs(lib.PUBLIC, exist_ok=True)
    args = sys.argv[1:]
    if args[:1] == ["--look"]:
        for n in args[2:] or ALL:
            look(n, args[1])
    else:
        for n in args or ALL:
            make(n)
        # Where things are that the game has to find, in its own axes: y up, z ahead.
        turn = lambda v: [turn(i) for i in v] if isinstance(v[0], (list, tuple)) else [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]
        have = {}
        for f in sorted(os.listdir(lib.OUT)):
            if f.endswith(".json"):
                have[f[:-5]] = {k: turn(v) for k, v in json.load(open(os.path.join(lib.OUT, f))).items()}
        with open(os.path.join(lib.PUBLIC, "marks.json"), "w") as f:
            json.dump(have, f)
