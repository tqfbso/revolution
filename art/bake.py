"""Bake Blender collections in metres to the native Revolution mesh stream.

Each object carries 'part' and 'origin' (Blender world coordinates of its joint).
Stores per-corner normals on seams, shared vertices elsewhere, and sRGB colour.
"""
import bpy, gzip, base64, struct
from mathutils import Vector

def bake(path, shade=None):
    parts = {}
    graph = bpy.context.evaluated_depsgraph_get()
    for original in bpy.context.scene.objects:
        if 'part' not in original or original.type not in ('MESH','CURVE','FONT'):
            continue
        obj = original.evaluated_get(graph)
        mesh = obj.to_mesh()
        mesh.calc_loop_triangles()
        M = obj.matrix_world
        N = M.to_3x3().inverted_safe().transposed()
        root = Vector(original['origin'])
        points, faces = parts.setdefault(original['part'], ({}, []))
        for tri in mesh.loop_triangles:
            paint = mesh.materials[tri.material_index]
            rgb = [round(min(1, max(0,c))**(1/2.2)*255) for c in paint.diffuse_color[:3]]
            for k in tri.loops:
                p = M @ mesh.vertices[mesh.loops[k].vertex_index].co - root
                n = (N @ mesh.corner_normals[k].vector).normalized()
                key = struct.pack('<hhhbbbBBBB',*(round(x*5000) for x in (p.x,p.z,-p.y)),
                        *(round(x*127) for x in (n.x,n.z,-n.y)),*(shade(original,p,n,rgb) if shade else rgb),int(paint.get('finish',0)))
                faces.append(points.setdefault(key,len(points)))
        obj.to_mesh_clear()
    out = bytearray()
    for name,(points,faces) in parts.items():
        print(name,len(points),len(faces)//3)
        out.extend(struct.pack('<16sII',name.encode(),len(points),len(faces)))
        for p in points:out.extend(p)
        out.extend(struct.pack('<%sI'%len(faces),*faces))
    with open(path,'wb') as f:f.write(base64.b64encode(gzip.compress(out,mtime=0)))
