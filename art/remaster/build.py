"""Builds the aircraft of the remaster:  python3 build.py [names...]

Needs Python 3.13 with bpy==5.3.1, numpy, scipy, numba and Pillow. lib.py is The Velna's
(branch v2, art/command), and so is what makes the models small afterwards: v2's
tools/compress.mjs art/remaster/out remaster/models/air
"""

import json
import os
import sys

import bpy  # noqa: F401 (first: it makes bmesh and mathutils importable)
import mathutils
import numpy as np

import aircraft
import lib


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
    kd = mathutils.kdtree.KDTree(len(ob.data.vertices))
    for v in ob.data.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    near = [kd.find(v.co)[1] for v in c.data.vertices]
    for a in ("_part", "_rm"):
        src = np.zeros(len(ob.data.vertices), np.float32)
        ob.data.attributes[a].data.foreach_get("value", src)
        c.data.attributes[a].data.foreach_set("value", src[near])
    return c


def make(n):
    lib.reset()
    b = aircraft.ALL[n]()
    ob = b.mesh(n)
    lib.unwrap(ob, 0.002)
    far = thin(ob, 0.2, n + "_far")
    far.hide_render = True
    ob.select_set(True)
    far.select_set(False)
    bpy.context.view_layer.objects.active = ob
    # The blades turn, so what they shade must not be painted on: the shade reaches less far.
    # What flies high and is gone in seconds needs no more than half the picture.
    lib.bake(ob, n, 2048 if n.startswith(("gunship", "lift")) else 1024, 0.8, 0.7, 10)
    far.hide_render = False
    print("made", n, lib.export([ob], n), lib.export([far], n + "_far"), flush=True)
    with open(os.path.join(lib.OUT, n + ".json"), "w") as f:
        json.dump(aircraft.meta(b), f)


if __name__ == "__main__":
    os.makedirs(lib.OUT, exist_ok=True)
    os.makedirs(lib.PUBLIC, exist_ok=True)
    for n in sys.argv[1:] or aircraft.ALL:
        make(n)
    have = {
        f[:-5]: json.load(open(os.path.join(lib.OUT, f)))
        for f in sorted(os.listdir(lib.OUT))
        if f.endswith(".json")
    }
    with open(os.path.join(lib.PUBLIC, "aircraft.json"), "w") as f:
        json.dump(have, f)
