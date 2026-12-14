"""A parked hatchback for the slice block's streets, built from extruded side profiles with
bevelled edges, about 4.2 m long, 1.45 m high and 1.8 m wide like the simulation's car
(src/sim/pieces.ts PROP_SOLID), its length along the game's x.

Writes one glTF with one mesh per material under a node "car": paint (the game tints each
car), glass, trim, tyre, hub and lamps. The game instances each mesh once per parked car.
Blender metres, z up; the glTF exporter turns it to the game's y up.
"""

import bpy  # noqa: I001 (bpy first: it makes bmesh importable)
import bmesh
from mathutils import Matrix, Vector

MATERIALS = [
    # name, linear colour, roughness, metallic
    ("paint", (0.8, 0.8, 0.8), 0.35, 0.6),  # white: the game multiplies in each car's colour
    ("glass", (0.02, 0.025, 0.03), 0.08, 0.0),
    ("trim", (0.025, 0.025, 0.025), 0.7, 0.0),
    ("tyre", (0.018, 0.018, 0.018), 0.92, 0.0),
    ("hub", (0.3, 0.31, 0.32), 0.4, 0.8),
    ("lamp", (0.75, 0.72, 0.62), 0.2, 0.0),
    ("taillamp", (0.35, 0.02, 0.02), 0.25, 0.0),
]


def material(name, rgb, rough, metal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


def prism(bm, profile, y0, y1, bevel=0.0):
    """A side profile [(x, z), ...] extruded across the car from y0 to y1."""
    verts = [bm.verts.new((x, y0, z)) for x, z in profile]
    face = bm.faces.new(verts)
    if face.normal.y > 0:
        face.normal_flip()
    r = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=Vector((0, y1 - y0, 0)), verts=top)
    geom = list({v for v in verts} | set(top))
    if bevel > 0:
        edges = list({e for v in geom for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", profile=0.6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def box(bm, x0, y0, z0, x1, y1, z1):
    r = bmesh.ops.create_cube(bm, size=1.0)
    m = Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    m = m @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1))
    bmesh.ops.transform(bm, matrix=m, verts=r["verts"])


def wheel(bm, x, y, tyre_bm):
    """A tyre with its hub showing on the outer side; y is the outer face."""
    r = 0.32
    w = 0.21
    inner = y - w if y > 0 else y + w
    c = bmesh.ops.create_cone(
        tyre_bm, cap_ends=True, segments=18, radius1=r, radius2=r, depth=w
    )
    m = Matrix.Translation((x, (y + inner) / 2, r)) @ Matrix.Rotation(1.5708, 4, "X")
    bmesh.ops.transform(tyre_bm, matrix=m, verts=c["verts"])
    h = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.2, radius2=0.17, depth=0.03)
    side = 1 if y > 0 else -1
    m = Matrix.Translation((x, y + side * 0.012, r)) @ Matrix.Rotation(1.5708, 4, "X")
    bmesh.ops.transform(bm, matrix=m, verts=h["verts"])


def finish(bm, name, mat, parent):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def build(out_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {n: material(n, c, r, m) for n, c, r, m in MATERIALS}
    root = bpy.data.objects.new("car", None)
    bpy.context.scene.collection.objects.link(root)
    W = 0.89  # half width
    meshes = {n: bmesh.new() for n in mats}

    # Lower body: bumper to bumper, wheel arches left as flats (dark trim fills them).
    body = [
        (-2.1, 0.3), (2.1, 0.3), (2.12, 0.62), (2.02, 0.84), (1.1, 0.95),
        (-1.9, 1.0), (-2.08, 0.9), (-2.12, 0.55),
    ]
    prism(meshes["paint"], body, -W, W, bevel=0.05)
    # Cabin: glass all round, with a painted roof and pillars over it.
    cabin = [(1.1, 0.95), (-1.85, 1.0), (-1.75, 1.42), (-0.2, 1.47), (0.35, 1.45)]
    prism(meshes["glass"], cabin, -W + 0.08, W - 0.08)
    prism(meshes["paint"], [(-1.78, 1.42), (-0.2, 1.48), (0.36, 1.46), (0.3, 1.40), (-1.72, 1.36)],
          -W + 0.06, W - 0.06, bevel=0.02)  # roof
    for y in (-W + 0.07, W - 0.11):
        prism(meshes["paint"], [(1.1, 0.95), (1.0, 0.95), (0.27, 1.43), (0.36, 1.45)], y, y + 0.04)  # A
        prism(meshes["paint"], [(-0.55, 0.97), (-0.42, 0.97), (-0.42, 1.46), (-0.55, 1.46)], y, y + 0.04)  # B
        prism(meshes["paint"], [(-1.85, 1.0), (-1.62, 1.0), (-1.62, 1.4), (-1.76, 1.42)], y, y + 0.04)  # C
    # Bumpers, sills, mirrors, grille.
    t = meshes["trim"]
    box(t, 2.02, -W + 0.02, 0.28, 2.16, W - 0.02, 0.48)
    box(t, -2.16, -W + 0.02, 0.28, -2.04, W - 0.02, 0.5)
    for s in (-1, 1):
        box(t, -1.6, s * W - 0.03, 0.3, 1.6, s * W + 0.03, 0.4)  # sill
        box(t, 0.85, s * (W + 0.05) - 0.07, 1.0, 1.0, s * (W + 0.05) + 0.07, 1.1)  # mirror
        for x in (1.3, -1.3):  # arch shadow
            box(t, x - 0.42, s * W - 0.01, 0.3, x + 0.42, s * W + 0.01, 0.72)
    box(t, 2.1, -0.45, 0.55, 2.14, 0.45, 0.68)  # grille
    # Lamps.
    for s in (-1, 1):
        box(meshes["lamp"], 2.04, s * 0.68 - 0.17, 0.66, 2.11, s * 0.68 + 0.17, 0.78)
        box(meshes["taillamp"], -2.13, s * 0.7 - 0.14, 0.72, -2.07, s * 0.7 + 0.14, 0.88)
    for x in (1.3, -1.3):
        for y in (W - 0.02, -W + 0.02):
            wheel(meshes["hub"], x, y, meshes["tyre"])

    tris = 0
    for n, bm in meshes.items():
        tris += sum(len(f.verts) - 2 for f in bm.faces)
        finish(bm, n, mats[n], root)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_yup=True)
    return {"triangles": tris}
