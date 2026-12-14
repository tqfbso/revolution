"""One building of the slice block in detail, built on the simulation's own structure
(art/out/block.json, written by tools/blockjson.ts), so every wall, opening, floor and
stair is where the fight thinks it is.

Writes one glTF with three groups:
- lod0: the building for close and mid views, one mesh per material: brick facade with
  window reveals, sills, frames and string courses, plastered inside faces, floors, stairs,
  roof with parapet coping, hatch, plant and a water tank;
- lod1: the same building as plain boxes for the command view;
- fragments (only with with_fragments; the game's debris does not use them yet): every wall
  panel cut into chunks along its own openings, one node per chunk named f<panel>_<n>.

Every vertex carries a _part code (see tag) naming the wall panel or floor cell it belongs
to and whether it shows intact, holed or both, so the game hides exactly what the fight
destroys and keeps one draw per material.
Game coordinates are millimetres with y up; Blender's are metres with z up, and its -y is
the game's +z, which the glTF exporter turns back.
"""

import json
import os
import random

import bpy  # noqa: I001 (bpy first: it makes bmesh importable)
import bmesh
from mathutils import Matrix

WALL = 300
SLAB = 250
PARAPET = 900
SKIN = 110  # brick skin on the outer face; the rest of the wall is plastered block

MATERIALS = [
    # name, linear colour, roughness
    ("brick", (0.32, 0.2, 0.14), 0.92),
    ("render", (0.5, 0.46, 0.4), 0.9),  # bands, sills, coping
    ("plaster", (0.62, 0.6, 0.56), 0.95),
    ("concrete", (0.36, 0.35, 0.33), 0.9),
    ("frame", (0.05, 0.05, 0.05), 0.6),
    ("roofing", (0.12, 0.12, 0.12), 0.95),
    ("metal", (0.25, 0.26, 0.27), 0.5),
]


# Each building its own facade (linear colours): red brick, brown brick, pale render over
# block, yellow stock brick, grey render, dark brick. Same order as the buildings.
FACADES = [
    ((0.32, 0.2, 0.14), (0.5, 0.46, 0.4)),
    ((0.24, 0.15, 0.11), (0.45, 0.43, 0.39)),
    ((0.55, 0.5, 0.42), (0.38, 0.36, 0.33)),
    ((0.45, 0.36, 0.22), (0.52, 0.5, 0.45)),
    ((0.4, 0.4, 0.39), (0.3, 0.3, 0.3)),
    ((0.2, 0.13, 0.1), (0.48, 0.45, 0.4)),
]


def material(name, rgb, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    return m


SHOW_ALWAYS = 0
SHOW_INTACT = 1  # only while the owner is intact
SHOW_HOLED = 2  # only once a breach is blown through it


def tag(owner, variant=SHOW_ALWAYS):
    """The _part code the game reads to hide what is destroyed: owner*4 + variant, where
    owner is panel index + 1, -(slab index + 1), or 0 for what never falls."""
    return owner * 4 + variant



class Mesh:
    """Boxes in game millimetres, gathered into one Blender mesh by material. Every vertex
    carries a _part attribute (see tag) so the game can drop what the fight destroys."""

    def __init__(self):
        self.bm = bmesh.new()
        self.names = [m[0] for m in MATERIALS]
        self.part = self.bm.verts.layers.float.new("_part")
        self.tag = 0

    def box(self, x0, y0, z0, x1, y1, z1, mat):
        if x1 <= x0 or y1 <= y0 or z1 <= z0:
            return
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        s = 1 / 1000
        m = Matrix.Translation(((x0 + x1) / 2 * s, -(z0 + z1) / 2 * s, (y0 + y1) / 2 * s))
        m = m @ Matrix.Diagonal(((x1 - x0) * s, (z1 - z0) * s, (y1 - y0) * s, 1))
        bmesh.ops.transform(self.bm, matrix=m, verts=r["verts"])
        for v in r["verts"]:
            v[self.part] = self.tag
        idx = self.names.index(mat)
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = idx

    def finish(self, name, mats, parent):
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.parent = parent
        return ob


def frame_of(p):
    """A panel as (along x?, a, b, c): span a..b along the wall, centreline c across it."""
    along_x = p["az"] == p["bz"]
    a = min(p["ax"], p["bx"]) if along_x else min(p["az"], p["bz"])
    b = max(p["ax"], p["bx"]) if along_x else max(p["az"], p["bz"])
    c = p["az"] if along_x else p["ax"]
    return along_x, a, b, c


def outward(p):
    """+1 if the panel's outside is toward +x or +z, -1 toward -x or -z."""
    return {0: -1, 1: 1, 2: 1, 3: -1}[p["side"]]


def wall_spans(p, holed=False):
    """The solid parts of a panel as (u0, u1, y0, y1), as src/sim/pieces.ts makes them."""
    _, a, b, _ = frame_of(p)
    y0 = p["y0"]
    y1 = p["y1"] - SLAB
    out = []
    if holed:
        pier = (b - a - (1600 if p["kind"] == 1 else 1400)) // 2
        out += [(a, a + pier, y0, y0 + 2200), (b - pier, b, y0, y0 + 2200), (a, b, y0 + 2200, y1)]
    elif p["kind"] == 0:
        out.append((a, b, y0, y1))
    elif p["kind"] == 1:
        pier = (b - a - 1600) // 2
        out += [(a, b, y0, y0 + 900), (a, b, y0 + 2200, y1)]
        out += [(a, a + pier, y0 + 900, y0 + 2200), (b - pier, b, y0 + 900, y0 + 2200)]
    else:
        pier = (b - a - 1100) // 2
        out += [(a, a + pier, y0, y0 + 2200), (b - pier, b, y0, y0 + 2200), (a, b, y0 + 2200, y1)]
    return out


def put(M, p, u0, u1, y0, y1, d0, d1, mat):
    """A box on a panel: u along the wall, d across it (from the centreline, + is outward)."""
    along_x, _, _, c = frame_of(p)
    o = outward(p) if p["side"] >= 0 else 1
    w0, w1 = sorted((c + o * d0, c + o * d1))
    if along_x:
        M.box(u0, y0, w0, u1, y1, w1, mat)
    else:
        M.box(w0, y0, u0, w1, y1, u1, mat)


def detailed_panel(M, p, top):
    """A panel as two variants, intact and holed, plus what stays either way (parapet)."""
    h = WALL // 2
    owner = p["index"] + 1
    for holed in (False, True):
        M.tag = tag(owner, SHOW_HOLED if holed else SHOW_INTACT)
        spans = wall_spans(p, holed)
        if p["side"] < 0:
            for u0, u1, y0, y1 in spans:
                put(M, p, u0, u1, y0, y1, -h, h, "plaster")
            continue
        for u0, u1, y0, y1 in spans:
            put(M, p, u0, u1, y0, y1, h - SKIN, h, "brick")  # outer skin
            put(M, p, u0, u1, y0, y1, -h, h - SKIN, "plaster")  # block, plastered inside
        _, a, b, _ = frame_of(p)
        y = p["y0"]
        mid = (a + b) // 2
        # String course at each floor and a plinth at the street, broken by a breach.
        runs = [(u0, u1) for u0, u1, sy0, _ in spans if sy0 == y] if holed else [(a, b)]
        for u0, u1 in runs:
            if p["floor"] > 0:
                put(M, p, u0, u1, y - 120, y + 60, h - 5, h + 35, "render")
            else:
                put(M, p, u0, u1, 0, 450, h - 5, h + 25, "concrete")
        if holed:
            continue
        if p["kind"] == 1:
            # Reveal frame set back in the opening, mullion, projecting sill, render lintel.
            put(M, p, mid - 800, mid + 800, y + 900, y + 950, h - 200, h - 120, "frame")
            put(M, p, mid - 800, mid + 800, y + 2150, y + 2200, h - 200, h - 120, "frame")
            put(M, p, mid - 800, mid - 750, y + 900, y + 2200, h - 200, h - 120, "frame")
            put(M, p, mid + 750, mid + 800, y + 900, y + 2200, h - 200, h - 120, "frame")
            put(M, p, mid - 25, mid + 25, y + 900, y + 2200, h - 200, h - 120, "frame")
            put(M, p, mid - 880, mid + 880, y + 860, y + 910, h - 220, h + 60, "render")
            put(M, p, mid - 880, mid + 880, y + 2200, y + 2330, h - 5, h + 20, "render")
        elif p["kind"] == 2:
            put(M, p, mid - 600, mid + 600, y + 2200, y + 2260, h - 200, h - 120, "frame")
            put(M, p, mid - 600, mid - 550, y, y + 2200, h - 200, h - 120, "frame")
            put(M, p, mid + 550, mid + 600, y, y + 2200, h - 200, h - 120, "frame")
            put(M, p, mid - 650, mid + 650, y, y + 120, h - 100, h + 200, "concrete")  # step
    if top and p["side"] >= 0:
        _, a, b, _ = frame_of(p)
        M.tag = tag(owner)
        put(M, p, a, b, p["y1"], p["y1"] + PARAPET, -h, h, "brick")
        put(M, p, a - 40, b + 40, p["y1"] + PARAPET, p["y1"] + PARAPET + 70, -h - 50, h + 50, "render")


def plain_panel(M, p, top):
    h = WALL // 2
    owner = p["index"] + 1
    mat = "brick" if p["side"] >= 0 else "plaster"
    for holed in (False, True):
        M.tag = tag(owner, SHOW_HOLED if holed else SHOW_INTACT)
        for u0, u1, y0, y1 in wall_spans(p, holed):
            put(M, p, u0, u1, y0, y1, -h, h, mat)
    if top and p["side"] >= 0:
        _, a, b, _ = frame_of(p)
        M.tag = tag(owner)
        put(M, p, a, b, p["y1"], p["y1"] + PARAPET, -h, h, "brick")


def stairs(M, bld, slab_at):
    """Flight f rests on the landing past the stair opening on floor f + 1 and falls with it,
    as in src/sim/pieces.ts."""
    bay = 3000
    sx0 = bld["x0"] + bld["stairI"] * bay + 300
    sz0 = bld["z0"] + bld["stairJ"] * bay
    for f in range(bld["floors"]):
        base = f * 3000
        land = slab_at(f + 1, sx0 + 100, sz0 + bay + 100)
        M.tag = tag(-(land + 1)) if land >= 0 else 0
        for k in range(16):
            rise = 3000 * (k + 1) // 16
            M.box(sx0, base + rise - 190, sz0 + k * bay // 16, sx0 + 1200, base + rise, sz0 + (k + 1) * bay // 16, "concrete")
        M.box(sx0 + 1200, base, sz0, sx0 + 1250, base + 3000, sz0 + bay, "metal")  # rail panel


def roof(M, bld, rng, slab_at):
    """Roof plant, each piece falling with the roof cell it stands on."""
    y = bld["floors"] * 3000
    bay = 3000
    hx = bld["x0"] + bld["stairI"] * bay
    hz = bld["z0"] + bld["stairJ"] * bay
    real_box = M.box

    def box(x0, y0, z0, x1, y1, z1, mat):
        cell = slab_at(bld["floors"], (x0 + x1) // 2, (z0 + z1) // 2)
        M.tag = tag(-(cell + 1)) if cell >= 0 else 0
        real_box(x0, y0, z0, x1, y1, z1, mat)

    M.box = box
    M.box(hx + 200, y, hz + 200, hx + bay - 200, y + 700, hz + bay - 200, "concrete")  # hatch box
    M.box(hx + 300, y + 700, hz + 300, hx + bay - 300, y + 760, hz + bay - 300, "metal")
    for _ in range(3):  # air conditioning units
        x = rng.randint(bld["x0"] + 1500, bld["x1"] - 2500)
        z = rng.randint(bld["z0"] + 1500, bld["z1"] - 2500)
        M.box(x, y, z, x + 900, y + 700, z + 600, "metal")
    tx = bld["x0"] + 2500
    tz = bld["z0"] + 2500
    for dx in (0, 1400):
        for dz in (0, 1400):
            M.box(tx + dx, y, tz + dz, tx + dx + 100, y + 1500, tz + dz + 100, "metal")
    M.box(tx - 100, y + 1500, tz - 100, tx + 1600, y + 3000, tz + 1600, "metal")  # water tank
    M.box(bld["x1"] - 1200, y, bld["z0"] + 900, bld["x1"] - 1150, y + 5000, bld["z0"] + 950, "metal")  # mast
    del M.box


def fragments(p, rng):
    """Cut a panel's solid parts into chunks: uneven columns, two or three courses high."""
    h = WALL // 2
    out = []
    for u0, u1, y0, y1 in wall_spans(p):
        cols = max(1, round((u1 - u0) / 700))
        rows = max(1, round((y1 - y0) / 900))
        us = [u0] + sorted(rng.randint(u0 + 100, u1 - 100) for _ in range(cols - 1)) + [u1]
        ys = [y0] + sorted(rng.randint(y0 + 100, y1 - 100) for _ in range(rows - 1)) + [y1]
        for i in range(cols):
            for j in range(rows):
                if us[i + 1] - us[i] < 60 or ys[j + 1] - ys[j] < 60:
                    continue
                out.append((us[i], us[i + 1], ys[j], ys[j + 1], -h, h))
    return out


def build(out_path, block_path, building=0, with_fragments=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    data = json.load(open(block_path))
    bld = data["buildings"][building]
    panels = [p for p in data["panels"] if p["building"] == building]
    every = [s for s in data["slabs"] if s["building"] == building]
    slabs = [s for s in every if not s["stair"]]

    def slab_at(floor, x, z):
        for s in every:
            if s["floor"] == floor and s["x0"] <= x < s["x1"] and s["z0"] <= z < s["z1"]:
                return s["index"]
        return -1

    brick, render = FACADES[building % len(FACADES)]
    colours = {"brick": brick, "render": render}
    mats = [material(n, colours.get(n, rgb), r) for n, rgb, r in MATERIALS]
    rng = random.Random(building * 7919 + 17)
    scene = bpy.context.scene
    root = bpy.data.objects.new(f"building_{building}", None)
    scene.collection.objects.link(root)
    groups = {}
    for g in ("lod0", "lod1", "fragments"):
        ob = bpy.data.objects.new(g, None)
        scene.collection.objects.link(ob)
        ob.parent = root
        groups[g] = ob

    top = bld["floors"] - 1
    lod0 = Mesh()
    lod1 = Mesh()
    for p in panels:
        detailed_panel(lod0, p, p["floor"] == top)
        plain_panel(lod1, p, p["floor"] == top)
    for s in slabs:
        roof_cell = s["floor"] == bld["floors"]
        y0 = 0 if s["floor"] == 0 else s["y"] - SLAB
        y1 = 120 if s["floor"] == 0 else s["y"]
        mat = "roofing" if roof_cell else "concrete"
        lod0.tag = lod1.tag = tag(-(s["index"] + 1))
        lod0.box(s["x0"], y0, s["z0"], s["x1"], y1, s["z1"], mat)
        lod1.box(s["x0"], y0, s["z0"], s["x1"], y1, s["z1"], mat)
        if 0 < s["floor"] < bld["floors"]:
            # screed: a lighter floor surface on every storey
            lod0.box(s["x0"] + 20, y1, s["z0"] + 20, s["x1"] - 20, y1 + 15, s["z1"] - 20, "render")
    stairs(lod0, bld, slab_at)
    roof(lod0, bld, rng, slab_at)
    lod0.finish("lod0_mesh", mats, groups["lod0"])
    lod1.finish("lod1_mesh", mats, groups["lod1"])

    count = 0
    for p in panels if with_fragments else []:
        for k, (u0, u1, y0, y1, d0, d1) in enumerate(fragments(p, rng)):
            M = Mesh()
            put(M, p, u0, u1, y0, y1, d0, d1, "brick" if p["side"] >= 0 else "plaster")
            M.finish(f"f{p['index']}_{k}", mats, groups["fragments"])
            count += 1

    tris = {}
    for g in ("lod0", "lod1"):
        me = bpy.data.objects[f"{g}_mesh"].data
        tris[g] = sum(len(f.vertices) - 2 for f in me.polygons)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True, export_attributes=True)
    return {"triangles_lod0": tris["lod0"], "triangles_lod1": tris["lod1"], "fragments": count}
