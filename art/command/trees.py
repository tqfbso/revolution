"""Trees in late November: bare birch, lime and poplar, a bush, and the spruce of the woods.

Trunks and boughs are real shapes; the last twigs are painted on cards (twigs.webp: bare twigs
on the left, a spruce bough on the right). `_part`: 0 bark, 1 twigs, 2 needles, 3 birch bark.
"""

import math
import os
import random

import bpy  # noqa: F401 (first: it makes mathutils importable)
from mathutils import Matrix, Vector

import lib
from lib import Builder, Surface


def twigs_picture():
    from PIL import Image, ImageDraw

    S = 2048
    im = Image.new("RGBA", (S, S // 2), (70, 60, 50, 0))
    d = ImageDraw.Draw(im)
    r = random.Random(4)

    def twig(x, y, a, L, w, depth):
        n = 7
        for i in range(n):
            a += r.uniform(-0.16, 0.16) + (0.02 if a > -math.pi / 2 else -0.02)
            x1, y1 = x + math.cos(a) * L / n, y + math.sin(a) * L / n
            g = r.randint(-8, 10)
            d.line((x, y, x1, y1), fill=(74 + g, 63 + g, 53 + g, 255), width=max(2, int(w)))
            if depth and i > 0:
                for s in (-1, 1):
                    if r.random() < 0.80:
                        twig(x1, y1, a + s * r.uniform(0.45, 0.95), L * r.uniform(0.32, 0.55) * (1 - i / n * 0.5), w * 0.6, depth - 1)
            elif not depth and r.random() < 0.006:  # a leaf still hanging on
                q = r.randint(3, 5)
                c = r.choice([(121, 92, 44), (104, 72, 38), (134, 108, 58)])
                d.ellipse((x1 - q, y1 - q, x1 + q, y1 + q * 1.4), fill=(*c, 255))
            x, y, w = x1, y1, w * 0.86

    twig(S * 0.25, S // 2 - 6, -math.pi / 2, S * 0.40, 13, 3)
    twig(S * 0.25, S // 2 - 6, -math.pi / 2 - 0.5, S * 0.32, 9, 3)
    twig(S * 0.25, S // 2 - 6, -math.pi / 2 + 0.5, S * 0.32, 9, 3)
    # the spruce bough: a stem down the middle, shoots off it, needles on them
    x0, y0, y1 = S * 0.75, S // 2 - 4, 30
    for i in range(60):
        t = i / 60
        y = y0 + (y1 - y0) * t
        reach = S * 0.235 * (1 - t) ** 0.8 * (0.35 + 0.65 * min(1, t * 6)) + 20
        for s in (-1, 1):
            ax, ay = x0, y
            L = reach * r.uniform(0.75, 1.05)
            dx, dy = s * math.cos(0.62), -math.sin(0.62)
            m = int(L / 5)
            for j in range(m):
                px, py = ax + dx * L * j / m, ay + dy * L * j / m + 0.0009 * (L * j / m) ** 2
                for _ in range(3):
                    b = math.atan2(dy, dx) + r.uniform(-1.0, 1.0)
                    q = r.uniform(12, 26)
                    g = r.randint(-12, 12)
                    d.line((px, py, px + math.cos(b) * q, py + math.sin(b) * q), fill=(38 + g, 50 + g, 36 + g // 2, 255), width=3)
    d.line((x0, y0, x0, y1), fill=(56, 44, 34, 255), width=9)
    im = im.resize((S // 2, S // 4), Image.LANCZOS)
    # Colour carried out past the edges, so that shrinking does not fade twigs to black.
    a = im.getchannel("A")
    solid = Image.new("RGBA", im.size, (74, 63, 53, 255))
    solid.paste((38, 50, 36, 255), (S // 4, 0, S // 2, S // 4))
    solid.alpha_composite(im)
    out = Image.merge("RGBA", (*solid.convert("RGB").split(), a))
    out.save(os.path.join(lib.PUBLIC, "twigs.webp"), quality=88, method=6, exact=True)


class Tree:
    def __init__(self, seed):
        self.b = Builder()
        self.uv = []  # (first vertex, four corners)
        self.r = random.Random(seed)
        self.s = Surface("bark", "555555")

    def limb(self, pts, r0, r1, n, part):
        self.b.part = part
        k = len(pts) - 1
        self.b.tube(pts, [r0 + (r1 - r0) * (i / k) ** 0.8 for i in range(k + 1)], self.s, n, caps=False)

    def card(self, at, d, size, part, roll, right=False, wide=1.0):
        """A leaf-shaped card growing from a point along d."""
        import bmesh

        d = Vector(d).normalized()
        side = d.cross(Vector((0, 0, 1)))
        side = Vector((1, 0, 0)) if side.length < 0.05 else side.normalized()
        side = Matrix.Rotation(roll, 3, d) @ side
        t = bmesh.new()
        w = size * 0.5 * wide
        droop = Vector((0, 0, -0.05 * size))
        vs = [t.verts.new(p) for p in (at - side * w, at + side * w, at + side * w + d * size + droop, at - side * w + d * size + droop)]
        t.faces.new(vs)
        self.b.part = part
        self.uv.append((len(self.b.bm.verts), 0.5 if right else 0.0))
        self.b._add(t, self.s, True)

    def grow(self, p, d, L, rad, depth, bend, spread, part, count, card):
        r = self.r
        n = 4 if depth else 3
        pts = [Vector(p)]
        d = Vector(d).normalized()
        for i in range(n):
            d = (d + Vector((r.gauss(0, bend), r.gauss(0, bend), r.gauss(0, bend) + 0.05))).normalized()
            pts.append(pts[-1] + d * L / n)
        self.limb(pts, rad, rad * 0.45, (7, 5, 4, 3)[min(3, self.top - depth)], part)
        if depth == 0:
            for _ in range(card[1]):
                a = pts[1 + r.randrange(n)]
                q = (d + Vector((r.gauss(0, 0.5), r.gauss(0, 0.5), r.gauss(0, 0.4)))).normalized()
                self.card(a, q, card[0] * r.uniform(0.75, 1.2), 1, r.uniform(0, math.pi))
            return
        for i in range(count):
            t = 0.35 + 0.65 * (i + r.random()) / count
            k = min(n - 1, int(t * n))
            at = pts[k].lerp(pts[k + 1], t * n - k)
            az = i * 2.4 + r.uniform(-0.4, 0.4)
            u = d.cross(Vector((0.3, 0.2, 1))).normalized()
            o = Matrix.Rotation(az, 3, d) @ u
            q = (d * math.cos(spread) + o * math.sin(spread)).normalized()
            self.grow(at, q, L * r.uniform(0.5, 0.72), rad * 0.45, depth - 1, bend * 1.15, spread, part, max(2, count - 1), card)

    def done(self, name):
        ob = self.b.mesh(name, None, 80)
        me = ob.data
        uv = me.uv_layers.new(name="UVMap")
        cards = {}
        for first, u0 in self.uv:
            for i, (a, b) in enumerate(((0.0, 0.0), (0.5, 0.0), (0.5, 1.0), (0.0, 1.0))):
                cards[first + i] = (u0 + 0.01 + a * 0.98, b * 0.98 + 0.01)
        for lo in me.loops:
            v = me.vertices[lo.vertex_index]
            if lo.vertex_index in cards:
                uv.data[lo.index].uv = cards[lo.vertex_index]
            else:
                uv.data[lo.index].uv = (math.atan2(v.co.y, v.co.x), v.co.z)
        return ob


def bare(seed, height, trunk, spread, bend, part, count, card, boughs, first=0.28, up=0.55):
    t = Tree(seed)
    r = t.r
    t.top = 3
    pts = [Vector((0, 0, -0.3))]
    d = Vector((0, 0, 1))
    n = 7
    for i in range(n):
        d = (d + Vector((r.gauss(0, 0.035), r.gauss(0, 0.035), 0.1))).normalized()
        pts.append(pts[-1] + d * (height * 0.86 + 0.3) / n)
    t.limb(pts, trunk, trunk * 0.16, 8, part)
    for i in range(boughs):
        q = first + (1 - first) * (i + 0.5) / boughs
        k = min(n - 1, int(q * n))
        at = pts[k].lerp(pts[k + 1], q * n - k)
        az = i * 2.39996 + r.uniform(-0.3, 0.3)
        a = spread * (1.15 - 0.5 * q)
        o = Vector((math.cos(az) * math.sin(a), math.sin(az) * math.sin(a), math.cos(a)))
        L = height * up * (1.0 - 0.62 * q) * r.uniform(0.8, 1.1) * 0.62
        t.grow(at, o, L, trunk * 0.42 * (1.1 - 0.75 * q), 1, bend, 0.62, part, count, card)
    for _ in range(4):
        t.card(pts[-1 - r.randrange(2)], (r.gauss(0, 0.4), r.gauss(0, 0.4), 1), card[0], 1, r.uniform(0, 3))
    return t


def spruce(seed, height, tiers):
    t = Tree(seed)
    r = t.r
    t.limb([Vector((0, 0, -0.3)), Vector((0, 0, height * 0.5)), Vector((0.05, 0, height))], height * 0.016, 0.02, 6, 0)
    for i in range(tiers):
        q = i / tiers
        z = height * (0.10 + 0.86 * q ** 0.92)
        L = height * 0.24 * (1 - q) ** 0.85 + 0.35
        n = max(4, int(8 * (1 - q) + 3))
        for j in range(n):
            az = 2 * math.pi * (j + r.random() * 0.6) / n + i * 0.8
            d = Vector((math.cos(az), math.sin(az), -0.30 + 0.55 * q))
            t.card(Vector((0, 0, z + r.uniform(-0.15, 0.15))), d, L * r.uniform(0.85, 1.15), 2, r.uniform(-0.45, 0.45), True, 1.05)
    t.card(Vector((0, 0, height * 0.93)), (0, 0, 1), height * 0.09, 2, 0, True, 0.6)
    t.card(Vector((0, 0, height * 0.93)), (0, 0, 1), height * 0.09, 2, 1.57, True, 0.6)
    return t


def bush(seed):
    t = Tree(seed)
    r = t.r
    for i in range(11):
        az = i * 2.4
        d = Vector((math.cos(az) * 0.6, math.sin(az) * 0.6, 1))
        t.card(Vector((math.cos(az) * 0.25, math.sin(az) * 0.25, -0.05)), d, r.uniform(1.3, 2.1), 1, r.uniform(0, 3.1))
    return t


SPECIES = {
    "birch": lambda: bare(3, 13, 0.14, 0.75, 0.10, 3, 3, (1.7, 2), 11, 0.30, 0.52),
    "lime": lambda: bare(11, 14, 0.30, 0.95, 0.13, 0, 4, (2.0, 2), 10, 0.22, 0.72),
    "poplar": lambda: bare(21, 21, 0.28, 0.42, 0.06, 0, 3, (2.0, 2), 14, 0.14, 0.40),
    "fruit": lambda: bare(31, 5.5, 0.13, 1.0, 0.16, 0, 3, (1.25, 2), 7, 0.28, 0.85),
    "spruce": lambda: spruce(41, 19, 15),
    "spruce_far": lambda: spruce(43, 19, 7),
    "bush": lambda: bush(51),
}


def far(name, seed, h, w, n, size, part):
    """A tree seen from far off: a trunk and a few large cards."""
    t = Tree(seed)
    r = t.r
    t.limb([Vector((0, 0, -0.3)), Vector((0, 0, h * 0.75))], h * 0.016, 0.03, 4, part)
    for i in range(n):
        az, q = i * 2.4, (i + 0.5) / n
        d = Vector((math.cos(az) * w, math.sin(az) * w, 0.55 + 0.5 * q))
        t.card(Vector((0, 0, h * (0.22 + 0.5 * q))), d, size * h * (1.1 - 0.45 * q), 1, r.uniform(0, 3))
    return t.done(name)


FAR = {
    "birch_far": lambda: far("birch_far", 5, 13, 0.6, 9, 0.42, 3),
    "lime_far": lambda: far("lime_far", 6, 14, 0.9, 9, 0.48, 0),
    "poplar_far": lambda: far("poplar_far", 7, 21, 0.28, 9, 0.34, 0),
    "fruit_far": lambda: far("fruit_far", 8, 5.5, 1.0, 6, 0.55, 0),
}
