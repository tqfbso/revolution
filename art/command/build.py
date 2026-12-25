"""Builds everything the battle draws and moves:  npm run art:command  [names...]

Needs Python 3.13 with bpy==5.3.1, numpy, scipy, numba and Pillow. With no names it makes all
of it (about eight minutes on four cores); names are soldiers, vehicles, trees, smoke, moves.
"""

import json
import os
import sys

import bpy  # noqa: F401 (first: it makes bmesh and mathutils importable)
import numpy as np

import lib
import moves


def thin(ob, ratio, name):
    """A copy with fewer triangles, for when it is far away."""
    c = ob.copy()
    c.data = ob.data.copy()
    c.name = name
    bpy.context.scene.collection.objects.link(c)
    m = c.modifiers.new("d", "DECIMATE")
    m.ratio = ratio
    for o in bpy.context.selected_objects:
        o.select_set(False)
    c.select_set(True)
    bpy.context.view_layer.objects.active = c
    bpy.ops.object.modifier_apply(modifier="d")
    # Numbers that name a thing must not be blended by the thinning: take the nearest original.
    import mathutils

    kd = mathutils.kdtree.KDTree(len(ob.data.vertices))
    for v in ob.data.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    near = [kd.find(v.co)[1] for v in c.data.vertices]
    for a in ("_part", "_rm", "_run"):
        if a in ob.data.attributes:
            src = np.zeros(len(ob.data.vertices), np.float32)
            ob.data.attributes[a].data.foreach_get("value", src)
            c.data.attributes[a].data.foreach_set("value", src[near])
    return c


def bind(ob):
    """The two bones that move each vertex most, and the first one's share."""
    names = [g.name for g in ob.vertex_groups]
    out = np.zeros((len(ob.data.vertices), 3), np.float32)
    for v in ob.data.vertices:
        w = sorted(((g.weight, moves.IX[names[g.group]]) for g in v.groups), reverse=True)[:2]
        if len(w) == 1:
            w.append((0.0, w[0][1]))
        t = w[0][0] + w[1][0] or 1
        out[v.index] = (w[0][1], w[1][1], w[0][0] / t)
    ob.data.attributes.new("_bones", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", out.ravel())
    ob.vertex_groups.clear()


def soldiers(names=("ours", "theirs", "rebels")):
    import soldier

    for side, name in enumerate(("ours", "theirs", "rebels")):
        if name not in names:
            continue
        lib.reset()
        b, _ = soldier.build(side, name)
        ob = b.mesh(name, moves.BONES)
        lib.unwrap(ob, 0.003)
        far = thin(ob, 0.13, name + "_far")
        far.hide_render = True
        ob.select_set(True)
        far.select_set(False)
        bpy.context.view_layer.objects.active = ob
        lib.bake(ob, name, 1024, 0.8, 0.12, 16)
        far.hide_render = False
        bind(ob)
        bind(far)
        print("made", name, lib.export([ob], name), lib.export([far], name + "_far"))


def vehicle(n):
    import rebels
    import support
    import vehicles

    lib.reset()
    b = {**vehicles.ALL, **support.ALL, **rebels.ALL}[n]()
    ob = b.mesh(n)
    vehicles.finish(b, ob)
    lib.unwrap(ob, 0.002)
    far = thin(ob, 0.14, n + "_far")
    far.hide_render = True
    ob.select_set(True)
    far.select_set(False)
    bpy.context.view_layer.objects.active = ob
    lib.bake(ob, n, 2048 if n != "lorry" else 1024, 0.85, 0.9, 12, ground=True)
    far.hide_render = False
    print("made", n, lib.export([ob], n), lib.export([far], n + "_far"))
    with open(os.path.join(lib.OUT, n + ".json"), "w") as f:
        json.dump(vehicles.meta(b), f)


def trees():
    import trees as T

    T.twigs_picture()
    lib.reset()
    obs = []
    for n, f in {**T.SPECIES, **T.FAR}.items():
        q = f()
        ob = q.done(n) if hasattr(q, "done") else q
        obs.append(ob)
        print("made", n, sum(len(p.vertices) - 2 for p in ob.data.polygons))
    lib.export(obs, "trees", tangents=False)


def main(names):
    os.makedirs(lib.OUT, exist_ok=True)
    os.makedirs(lib.PUBLIC, exist_ok=True)
    every = ["moves", "soldiers", "trees", "tank", "tank_e", "ifv", "ifv_e", "flak", "flak_e", "howitzer", "howitzer_e", "plough", "plough_e", "lorry", "pickup", "guntruck", "rockets", "mule", "crawler", "smoke"]
    for n in names or every:
        if n == "moves":
            moves.build(lib.PUBLIC)
        elif n == "soldiers":
            soldiers()
        elif n in ("ours", "theirs", "rebels"):
            soldiers((n,))
        elif n == "trees":
            trees()
        elif n == "smoke":
            import smoke

            smoke.main([])
        else:
            vehicle(n)
    path = os.path.join(lib.PUBLIC, "vehicles.json")
    have = json.load(open(path)) if os.path.exists(path) else {}
    for f in sorted(os.listdir(lib.OUT)):
        if f.endswith(".json"):
            have[f[:-5]] = json.load(open(os.path.join(lib.OUT, f)))
    with open(path, "w") as f:
        json.dump(dict(sorted(have.items())), f)


if __name__ == "__main__":
    main(sys.argv[1:])
