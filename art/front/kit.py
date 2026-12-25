"""What the buildings of a base are put together from: earth walls, sandbags, tents, containers,
nets, crates, sheet steel, and how each comes down when the building is destroyed.

A building is a list of pieces. A piece is one thing that is put in place in one go (a crate with
its battens, a stretch of wall). It carries `step`, when in the building of it it appears; `fate`,
what becomes of it in the ruin; and `char`, how burnt it is there. The whole building, its ruin
and its far version are cut from one mesh, so they share one pair of pictures.
"""

import contextlib
import math
import os
import random
import sys

import bpy  # noqa: F401 (first: it makes bmesh and mathutils importable)
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "command"))
import lib  # noqa: E402

TAU = 2 * math.pi
# Pieces that only the ruin or only the far version has are painted beside the building.
ASIDE = {"": 0, "ruin": 90, "far": -90}


# ---- what becomes of a piece -------------------------------------------------------------------


def stay(p, r):
    return p


def gone(p, r):
    return None


def _settle(p, floor):
    p[:, 2] += floor - p[:, 2].min()
    return p


def _turn(p, c, m):
    return (p - c) @ np.array(m.to_3x3()).T + c


def topple(az=None, tilt=84, floor=0.05, push=0.0):
    """Over on its side, away towards az (degrees)."""

    def f(p, r):
        a = math.radians(r.uniform(0, 360) if az is None else az + r.uniform(-14, 14))
        c = np.array([p[:, 0].mean(), p[:, 1].mean(), p[:, 2].min()])
        m = Matrix.Rotation(math.radians(tilt + r.uniform(-5, 5)), 4, Vector((-math.sin(a), math.cos(a), 0)))
        q = _turn(p, c, m)
        q[:, 0] += math.cos(a) * push
        q[:, 1] += math.sin(a) * push
        return _settle(q, floor)

    return f


def scatter(d=1.0, tilt=50, floor=0.05):
    """Thrown about."""

    def f(p, r):
        c = p.mean(0)
        m = Matrix.Rotation(r.uniform(0, TAU), 4, "Z") @ Matrix.Rotation(
            math.radians(r.uniform(-tilt, tilt)), 4, Vector((r.uniform(-1, 1), r.uniform(-1, 1), 0.01)).normalized()
        )
        q = _turn(p, c, m)
        a = r.uniform(0, TAU)
        s = d * math.sqrt(r.random())
        q[:, 0] += math.cos(a) * s
        q[:, 1] += math.sin(a) * s
        return _settle(q, floor)

    return f


def lean(deg, az=None):
    """Still up, but not straight."""

    def f(p, r):
        a = math.radians(r.uniform(0, 360) if az is None else az)
        c = np.array([p[:, 0].mean(), p[:, 1].mean(), p[:, 2].min()])
        return _turn(p, c, Matrix.Rotation(math.radians(deg), 4, Vector((-math.sin(a), math.cos(a), 0))))

    return f


def crumple(amp=0.15, scale=0.9, o=None):
    """Bent. With the same o, neighbours bend together."""

    def f(p, r, o=o):
        q = p.copy()
        o = r.uniform(0, 50) if o is None else o
        for i, v in enumerate(p):
            q[i] += np.array(noise.noise_vector(Vector(v) * scale + Vector((o, o, o)))) * amp
        q[:, 2] = np.maximum(q[:, 2], 0.03)
        return q

    return f


def sink(k=0.25, amp=0.3, scale=0.55, floor=0.06, o=None):
    """Cloth or thin sheet come down in a heap."""

    def f(p, r, o=o):
        q = p.copy()
        o = r.uniform(0, 50) if o is None else o
        for i, v in enumerate(p):
            n = noise.noise_vector(Vector((v[0], v[1], v[2] * 0.4)) * scale + Vector((o, o, 0)))
            up = min(1.0, max(0.0, v[2]) / 0.8)
            q[i, 0] += n.x * amp * 1.2 * up
            q[i, 1] += n.y * amp * 1.2 * up
            q[i, 2] = floor + max(0, v[2] - floor) * k + (n.z + 0.3) * amp * up
        q[:, 2] = np.maximum(q[:, 2], floor * 0.6)
        return q

    return f


def buckle(amp=0.9, scale=0.28, o=5.0, top=6.0):
    """A wall that has given way: the higher, the further out of line, neighbours alike."""

    def f(p, r):
        q = p.copy()
        for i, v in enumerate(p):
            n = noise.noise_vector(Vector((v[0], v[1], v[2] * 0.6)) * scale + Vector((o, o, o)))
            k = (max(0, v[2]) / top) ** 1.4
            q[i] += np.array((n.x * 1.6, n.y * 1.6, -abs(n.z) * 1.2)) * amp * k
        return q

    return f


def seq(*fs):
    def f(p, r):
        for g in fs:
            p = g(p, r)
            if p is None:
                return None
        return p

    return f


def some(k, f, other=gone):
    """f for a share k of the pieces, something else for the rest."""
    return lambda p, r: f(p, r) if r.random() < k else other(p, r)


# ---- paint -------------------------------------------------------------------------------------


# The game's morning sun is strong: what is pale is painted darker, to sit beside its vehicles.
SHADE = dict(
    brick=0.80, tile_x=0.80, tile_y=0.80,
    cloth=0.70, bag=0.76, conc=0.66, clad_x=0.72, clad_y=0.72, oxide=0.74, blue=0.70, rust_y=0.80, light_y=0.72, pale_x=0.74, pale_y=0.74, render=0.74, cabin=0.78, sheet_x=0.82, sheet_y=0.82, tan=0.72,
    ochre=0.74, white=0.78, linen=0.72, ply=0.78, sand=0.78, log=0.85, earth=0.84, tarp=0.84,
    canvas=0.84, oilfloor=0.8, zinc=0.85, wood=0.9, black=0.6, glass=0.8, blad=0.85,
)  # fmt: skip


class Paint(lib.Surface):
    def __init__(self, name, base, rough=0.9, metal=0.0, vary=0.16):
        super().__init__(name, base, rough, metal)
        self.vary = vary
        # Never a whole number: the game splits it at the point, and 95.0 can arrive as 94.9999.
        self.m["rm"] = round(rough * 100) + min(max(metal, 0.02), 0.97)

    def wave(self, axis, pitch, sharp=2.0):
        """Ridges, one every `pitch` metres along an axis: 0 in the trough, 1 on the flat."""
        sep = self.node("ShaderNodeSeparateXYZ")
        self.t.links.new(self.co, sep.inputs[0])
        s = self.math("SINE", self.math("MULTIPLY", sep.outputs["xyz".index(axis)], TAU / pitch), 0)
        return self.math("MINIMUM", self.math("MAXIMUM", self.math("ADD", self.math("MULTIPLY", s, sharp), 0.5), 0), 1)

    def line(self, axis, pitch, width, off=0.0):
        """Thin lines square to an axis."""
        sep = self.node("ShaderNodeSeparateXYZ")
        self.t.links.new(self.co, sep.inputs[0])
        f = self.math("FRACT", self.math("ADD", self.math("DIVIDE", sep.outputs["xyz".index(axis)], pitch), 100 + off), 0)
        return self.math("LESS_THAN", f, width / pitch)

    def inv(self, f):
        return self.math("SUBTRACT", 1, f)

    def done(self):
        if self.vary or self.m.name in SHADE:  # no two bags, planks or sheets are quite the same
            a = self.node("ShaderNodeAttribute", attribute_name="tone")
            k = self.math("ADD", 1 - self.vary, self.math("MULTIPLY", a.outputs["Fac"], 2 * self.vary))
            k = self.math("MULTIPLY", k, SHADE.get(self.m.name, 1))
            v = self.node("ShaderNodeVectorMath", operation="SCALE")
            self.t.links.new(self.c, v.inputs[0])
            self.t.links.new(k, v.inputs["Scale"])
            self.c = v.outputs[0]
        return super().done()


MUD = "54452f"


def paints():
    p = {}

    def P(key, *a, **k):
        p[key] = Paint(key, *a, **k)
        return p[key]

    g = P("pad", "5b5140", 0.97, vary=0)  # trodden ground with gravel thrown on it
    g.patches("6f685a", 0.55, 0.44, 0.62, 0.85, detail=6).patches("453827", 0.4, 0.52, 0.68, 0.8, (1, 0.35, 1), 7, 5)
    g.patches("8a8475", 26, 0.60, 0.70, 0.55, detail=2).patches("3a3022", 9, 0.60, 0.74, 0.5, (1, 0.4, 1), 3)
    g.relief(g.noise(24, 3, 0.6), 0.02).relief(g.noise(2.2, 4, 0.55), 0.10)

    e = P("earth", "564a38", 0.98)
    e.patches("6c604b", 2.6, 0.45, 0.68, 0.8, detail=6).patches("3f3325", 5, 0.52, 0.72, 0.7, off=5)
    e.relief(e.noise(14, 4, 0.6), 0.03)

    h = P("cloth", "857a61", 0.95, vary=0.12)  # the lining of the wire baskets
    h.patches("9a9076", 1.7, 0.45, 0.7, 0.6, (1, 1, 0.4), detail=5).patches("5f5642", 2.3, 0.50, 0.75, 0.7, (1, 1, 0.3), 4, 5)
    grid = h.math("MAXIMUM", h.line("z", 0.15, 0.022), h.math("MAXIMUM", h.line("x", 0.15, 0.022, 0.4), h.line("y", 0.15, 0.022, 0.4)))
    h.over("4c4a42", grid, 0.36).low(MUD, 0.7, 0.8, 0, 3).dust("7a6a4e", 0.5)
    h.relief(h.noise(6, 4, 0.55), 0.05).relief(grid, 0.006)

    b = P("bag", "8a7f66", 0.96, vary=0.24)
    b.patches("6f6650", 3, 0.45, 0.7, 0.7, detail=5).dust("76664b", 0.5).low(MUD, 0.45, 0.6, 0, 5)
    b.relief(b.noise(16, 3, 0.6), 0.02)

    c = P("canvas", "585841", 0.95, vary=0.06)
    c.patches("6b6a50", 0.9, 0.42, 0.68, 0.7, (1, 1, 0.35), detail=6).patches("45452f", 1.6, 0.52, 0.72, 0.65, (1, 1, 0.3), 6, 5)
    c.over("3c3c2a", c.line("y", 1.45, 0.035), 0.55)
    c.low(MUD, 0.8, 0.85, 0, 4).dust("7d7355", 0.35)
    c.relief(c.noise(2.6, 4, 0.5, (1, 1, 0.45)), 0.10)

    t = P("tarp", "6c654c", 0.92, vary=0.15)
    t.patches("807759", 1.4, 0.45, 0.7, 0.6, detail=5).patches("4d4835", 2.2, 0.5, 0.72, 0.6, off=3)
    t.dust("7d7355", 0.35).relief(t.noise(3.4, 4, 0.5), 0.12)

    for k, col, two in (("net1", "4a4d36", "3d4030"), ("net2", "5b563e", "4d4935")):
        n = P(k, col, 0.97, vary=0.28)
        n.patches(two, 3, 0.45, 0.6, 0.8)

    w = P("wood", "6a5c47", 0.9, vary=0.26)
    w.patches("4a3f31", 7, 0.45, 0.7, 0.7, (1, 0.12, 1), detail=5).patches("857b67", 5, 0.52, 0.75, 0.5, (0.12, 1, 1), 5)
    w.low(MUD, 0.3, 0.6).worn("8a7a5e", 0.4, 0.012)
    p["wood"].relief(w.noise(30, 3, 0.5, (0.2, 0.2, 1)), 0.004)
    l = P("log", "5a4934", 0.95, vary=0.2)
    l.patches("3c3022", 9, 0.42, 0.66, 0.8, (1, 1, 1), detail=6).patches("7a6a50", 6, 0.55, 0.75, 0.5, off=2)
    l.relief(l.noise(20, 4, 0.6), 0.02)
    y = P("ply", "7f735b", 0.88, vary=0.14)
    y.patches("6d5c42", 2.2, 0.45, 0.7, 0.7, (1, 1, 0.3), detail=5).over("4f4432", y.line("z", 1.22, 0.02), 0.6).low(MUD, 0.7, 0.8, 0, 4)

    def painted(key, col, wear="6f6a5c", vary=0.06, mud=1.2, rust=0.6, metal=0.1):
        a = P(key, col, 0.74, metal, vary)
        a.patches("8a8066", 1.6, 0.55, 0.9, 0.35, (1, 1, 0.2), 9.0, 6)
        a.patches("56402c", 4.5, 0.62, 0.72, rust, (1, 1, 0.35), 2.0, 6)
        a.dust("8b7d60", 0.4).low(MUD, mud, 0.8, 0.0, 4).worn(wear, 0.6, 0.02)
        a.relief(a.noise(40, 2, 0.5), 0.0016)
        return a

    painted("green", "4d5540")
    painted("tan", "7d735a")
    painted("grey", "6a6d69")
    painted("ochre", "77663b", vary=0.03)
    painted("sand", "8a7d60", vary=0.03)
    painted("cabin", "a8a18a", vary=0.07, mud=0.9, rust=0.35)  # the walls of living containers
    painted("oxide", "67463a", vary=0.05)
    painted("blue", "4f5b60", vary=0.05)

    n = P("render", "a59c84", 0.94, vary=0.05)  # plaster, streaked by rain, patched and chipped
    n.patches("8b836d", 0.8, 0.45, 0.72, 0.7, (1, 1, 0.3), detail=6).patches("6a6352", 1.6, 0.56, 0.78, 0.6, (1, 1, 0.12), 5, 6)
    n.patches("7a766c", 1.1, 0.63, 0.66, 0.9, off=11, detail=5).low("5a604c", 1.1, 0.75, 0, 9).low(MUD, 0.5, 0.8, 0, 4)
    n.relief(n.noise(24, 3, 0.6), 0.004)
    q = P("felt", "4a4945", 0.96, vary=0.10)  # tarred roofing, puddled and gritty
    q.patches("5f5c52", 0.7, 0.45, 0.7, 0.8, detail=6).patches("363532", 1.6, 0.52, 0.72, 0.7, off=4).over("2f2e2c", q.line("x", 1.0, 0.05), 0.5)
    q.relief(q.noise(30, 3, 0.6), 0.006)

    def sheet(key, col, axis, pitch, rust):
        s = P(key, col, 0.62, 0.35, 0.13)
        s.patches("9a9b94", 1.3, 0.5, 0.8, 0.4, (1, 1, 0.3), detail=5)
        s.patches("5e4029", 1.1, 0.56, 0.70, rust, (1, 1, 0.45), 3, 7).patches("463022", 3.0, 0.62, 0.74, rust, (1, 1, 0.4), 8, 6)
        wv = s.wave(axis, pitch)
        s.over("33342f", s.inv(wv), 0.42).dust("8b7d60", 0.3).low(MUD, 0.9, 0.7, 0, 4)
        s.relief(wv, 0.035)

    sheet("sheet_y", "7c827d", "y", 0.25, 0.75)
    sheet("sheet_x", "7c827d", "x", 0.25, 0.75)
    sheet("clad_y", "5f6a5b", "y", 0.25, 0.55)
    sheet("rust_y", "6b4c3f", "y", 0.25, 0.8)
    sheet("pale_x", "8f866c", "x", 0.25, 0.7)
    sheet("pale_y", "8f866c", "y", 0.25, 0.7)
    sheet("light_y", "a5a893", "y", 0.25, 0.1)  # the sheets that let the day in
    sheet("clad_x", "5f6a5b", "x", 0.25, 0.55)

    k = P("brick", "7d5446", 0.94, vary=0.08)  # old brick, limed once, salt and soot on it
    k.patches("94735f", 1.9, 0.45, 0.72, 0.7, detail=6).patches("5a3b32", 3.4, 0.52, 0.72, 0.7, off=4).patches("a29a88", 0.8, 0.60, 0.68, 0.65, off=9, detail=6)
    k.over("968c79", k.math("MAXIMUM", k.line("z", 0.085, 0.012), k.math("MULTIPLY", k.line("x", 0.26, 0.012), k.line("y", 0.26, 0.248))), 0.5)
    k.low("4c4a3c", 0.8, 0.7, 0, 5).relief(k.noise(26, 3, 0.6), 0.006).relief(k.line("z", 0.085, 0.012), -0.006)
    for key, ax in (("tile_x", "x"), ("tile_y", "y")):  # ridged clay tiles, for a roof whose eaves run along that axis
        k = P(key, "6c4a3e", 0.92, vary=0.16)
        k.patches("5c3a30", 1.4, 0.45, 0.7, 0.8, detail=6).patches("84695a", 3.2, 0.52, 0.74, 0.7, off=5).patches("5b5f45", 1.1, 0.60, 0.74, 0.7, off=11, detail=6)
        w = k.wave(ax, 0.23)
        k.over("35241d", k.line("z", 0.21, 0.035), 0.7).over("3c2a22", k.inv(w), 0.35)
        k.relief(w, 0.03).relief(k.line("z", 0.21, 0.035), -0.02)
    s = P("steel", "373735", 0.55, 0.5, 0.05)
    s.worn("8a8880", 0.6, 0.01).patches("4a3a2a", 6, 0.5, 0.75, 0.6)
    f = P("frame", "4d4f46", 0.7, 0.3, 0.05)  # painted structural steel
    f.patches("5e4029", 2.4, 0.55, 0.72, 0.75, detail=6).worn("77736c", 0.5, 0.02)
    z = P("zinc", "85888a", 0.5, 0.6, 0.06)
    z.patches("6a6c6a", 3, 0.45, 0.7, 0.7).patches("5e4a35", 5, 0.62, 0.75, 0.6)
    w = P("barb", "56524b", 0.7, 0.4, 0.12)
    w.patches("5a3f2b", 6, 0.45, 0.65, 0.8)
    k = P("conc", "8a867c", 0.92, vary=0.08)
    k.patches("6d695f", 1.3, 0.45, 0.72, 0.8, detail=6).patches("4d463a", 2.5, 0.58, 0.75, 0.7, off=4).low(MUD, 0.35, 0.5, 0, 3)
    k.relief(k.noise(30, 3, 0.6), 0.006)
    o = P("oilfloor", "5f5c55", 0.85, vary=0.05)
    o.patches("2c2925", 0.9, 0.54, 0.66, 0.8, detail=6).patches("7a766c", 1.7, 0.5, 0.75, 0.6, off=3).patches(MUD, 0.7, 0.55, 0.75, 0.7, off=8, detail=5)
    r = P("rubber", "232220", 0.92, vary=0.12)
    r.patches(MUD, 5, 0.45, 0.65, 0.6)
    P("blad", "49503f", 0.6, vary=0.05).patches("5c6350", 0.8, 0.45, 0.7, 0.7, detail=5).dust("7d7355", 0.55)
    p["blad"].relief(p["blad"].noise(1.6, 3, 0.5), 0.06)
    P("glass", "12181b", 0.15, vary=0)
    P("black", "1b1c1b", 0.8, vary=0)
    P("white", "b3ae9f", 0.85, vary=0.05).patches("8d8674", 2, 0.5, 0.75, 0.6, detail=5)
    P("medic", "2c5a3c", 0.85, vary=0.05)
    P("red", "6d3a32", 0.85, vary=0.05).patches("5d2a24", 3, 0.5, 0.7, 0.6)
    P("rope", "4b4636", 0.95, vary=0.1)
    P("linen", "8d8b7b", 0.95, vary=0.3)
    k = P("pit", "42382c", 0.98)
    k.patches("2a2520", 1.6, 0.45, 0.68, 0.8, detail=6).patches("5e503d", 5, 0.52, 0.7, 0.7, off=4)
    k.relief(k.noise(7, 5, 0.6), 0.08)
    a = P("ash", "2a2724", 0.98, vary=0.2)
    a.patches("4b4640", 2.0, 0.48, 0.68, 0.8, detail=6).patches("151312", 4, 0.5, 0.7, 0.8, off=5).patches("6a6258", 11, 0.62, 0.72, 0.6)
    a.relief(a.noise(9, 5, 0.6), 0.06)
    q = P("brass", "7d6a3c", 0.5, 0.5, 0.1)
    q.patches("4d4228", 8, 0.5, 0.7, 0.6)
    return p


def sharpen(me):
    """Keep an edge sharp when it is sharper than its shape asked for."""
    b = bmesh.new()
    b.from_mesh(me)
    lc = b.verts.layers.float["crease"]
    for e in b.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < e.verts[0][lc]
    b.to_mesh(me)
    b.free()


# ---- the building ------------------------------------------------------------------------------


class Site(lib.Builder):
    def __init__(self, seed=1):
        super().__init__()
        self.r = random.Random(seed)
        self.p = paints()
        self.pieces = []
        self.step, self.fate, self.char = 0.0, stay, 0.5
        self.only = ""  # "ruin" or "far": there and nowhere else
        self.near = False  # too small to be seen from far away
        self.tx = 1.0  # share of the picture it gets, against its size
        self.holes = 0.0  # share of its skin missing in the ruin
        self.crease = 35  # the angle at which an edge is sharp
        self.cur = None

    def tube(self, pts, radii, surf, n=10, caps=True, smooth=True, squash=1.0):
        with self.set(crease=360 / n + 8 if smooth and self.crease == 35 else self.crease):
            super().tube(pts, radii, surf, n, caps, smooth, squash)

    @contextlib.contextmanager
    def set(self, **k):
        old = {a: getattr(self, a) for a in k}
        for a, v in k.items():
            setattr(self, a, v)
        try:
            yield self
        finally:
            for a, v in old.items():
                setattr(self, a, v)

    @contextlib.contextmanager
    def piece(self, **k):
        """Everything made inside is one thing: it is put up, and comes down, together."""
        with self.set(**k):
            old = self.cur
            if old is None:
                self.cur = self._new()
            try:
                yield self
            finally:
                self.cur = old

    @contextlib.contextmanager
    def at(self, x=0, y=0, z=0, rot=0, flip=False):
        old = self.xf
        m = Matrix.Translation(Vector((x, y, z))) @ Matrix.Rotation(math.radians(rot), 4, "Z")
        self.xf = old @ m @ (Matrix.Scale(-1, 4, Vector((1, 0, 0))) if flip else Matrix.Identity(4))
        try:
            yield self
        finally:
            self.xf = old

    def _new(self):
        self.pieces.append({a: getattr(self, a) for a in ("step", "fate", "char", "only", "near", "tx", "holes")})
        return len(self.pieces) - 1

    def _add(self, tmp, surf, smooth):
        if isinstance(surf, str):
            surf = self.p[surf]
        i = self._new() if self.cur is None else self.cur
        self.weigh = (i, self.near, self.r.random(), self.crease)
        keep = self.xf
        self.xf = Matrix.Translation(Vector((0, ASIDE[self.pieces[i]["only"]], 0))) @ keep
        super()._add(tmp, surf, smooth)
        self.xf = keep

    def finish(self, name):
        """The mesh, with who belongs to which piece on every vertex."""
        ob = self.mesh(name)
        me = ob.data
        n = len(me.vertices)
        grp, small, tone = np.zeros(n, np.int32), np.zeros(n, np.int32), np.zeros(n, np.float32)
        crease = np.zeros(n, np.float32)
        for start, count, (i, near, t, sharp) in self.bones:
            crease[start : start + count] = math.radians(sharp)
            grp[start : start + count] = i
            small[start : start + count] = near
            tone[start : start + count] = t
        for a, v, t in (("crease", crease, "FLOAT"), ("grp", grp, "INT"), ("small", small, "INT"), ("tone", tone, "FLOAT")):
            me.attributes.new(a, t, "POINT").data.foreach_set("value", v)
        step = np.array([q["step"] for q in self.pieces], np.float32)[grp]
        sharpen(me)
        me.attributes.new("_step", "FLOAT", "POINT").data.foreach_set("value", np.clip(step, 0, 1))
        return ob

    # -- plain shapes ----------------------------------------------------------------------------

    def bar(self, a, b, r, surf, n=5):
        self.tube([a, b], r, surf, n)

    def beam(self, a, b, w, h, surf, bevel=0.0):
        """A squared timber or a steel section from a to b."""
        a, b = Vector(a), Vector(b)
        d = b - a
        yaw = math.degrees(math.atan2(d.y, d.x))
        pitch = -math.degrees(math.atan2(d.z, math.hypot(d.x, d.y)))
        self.box((a + b) / 2, (d.length, w, h), surf, bevel, (0, pitch, yaw))

    def section(self, a, b, w, h, surf, t=0.03, up=(0, 0, 1)):
        """An I section from a to b."""
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = Vector(up)
        s = d.cross(u).normalized()
        u = s.cross(d)
        W, H, T = w / 2, h / 2, t / 2
        o = [(-W, -H), (W, -H), (W, -H + t), (T, -H + t), (T, H - t), (W, H - t), (W, H), (-W, H), (-W, H - t), (-T, H - t), (-T, -H + t), (-W, -H + t)]
        self.loft([[c + s * x + u * y for x, y in o] for c in (a, b)], surf, True, False)

    def sheet(self, a, b, c, d, surf, nu=1, nv=3, back=True, thick=0.03):
        """A flat sheet with corners a b c d (seen anticlockwise from its face), fine enough to buckle."""
        a, b, c, d = (Vector(v) for v in (a, b, c, d))
        nrm = (b - a).cross(d - a).normalized()
        t = bmesh.new()
        for side in (0, 1) if back else (0,):
            g = [
                [t.verts.new(a.lerp(b, i / nu).lerp(d.lerp(c, i / nu), j / nv) - nrm * thick * side) for i in range(nu + 1)]
                for j in range(nv + 1)
            ]
            for j in range(nv):
                for i in range(nu):
                    q = (g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i])
                    t.faces.new(q if not side else q[::-1])
        self._add(t, surf, False)

    def cloth(self, f, nu, nv, surf, back=False, skip=None):
        """A soft sheet: f(u, v) gives points, u and v from 0 to 1, anticlockwise from its face."""

        def at(u, v, under):
            p = Vector(f(u, v))
            if not under:
                return p
            e = 0.01
            n = (Vector(f(u + e, v)) - Vector(f(u - e, v))).cross(Vector(f(u, v + e)) - Vector(f(u, v - e)))
            return p - n.normalized() * under

        t = bmesh.new()
        for side in (0, 1) if back else (0,):
            g = [[t.verts.new(at(i / nu, j / nv, 0.02 * side)) for i in range(nu + 1)] for j in range(nv + 1)]
            for j in range(nv):
                for i in range(nu):
                    if skip and skip((i + 0.5) / nu, (j + 0.5) / nv):
                        continue
                    q = (g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i])
                    t.faces.new(q if not side else q[::-1])
        bmesh.ops.delete(t, geom=[v for v in t.verts if not v.link_faces], context="VERTS")
        self._add(t, surf, True)

    # -- ground and earth ------------------------------------------------------------------------

    def pad(self, w, d, surf="pad", cell=1.5, z=0.05, step=0.0):
        """Trodden ground with a ragged edge, burnt towards the middle in the ruin."""
        nu, nv = max(4, round(w / cell)), max(4, round(d / cell))

        def f(u, v):
            x, y = 2 * u - 1, 2 * v - 1
            q = max(abs(x), abs(y))
            # corners rounded off
            k = q / max(1e-6, (abs(x) ** 9 + abs(y) ** 9) ** (1 / 9))
            x, y = x * k * w / 2, y * k * d / 2
            n = noise.noise(Vector((x * 0.6, y * 0.6, 3.1)))
            rag = noise.noise(Vector((x * 0.9, y * 0.9, 7.7))) + 0.6 * noise.noise(Vector((x * 2.3, y * 2.3, 1.7)))
            e = 1 - (0.05 + 0.09 * max(0, 0.5 + rag)) * q**3
            # Runs out into the ground about it: the last ring lies under that.
            return x * e, y * e, -0.10 if q > 0.999 else z + 0.03 * n

        def burnt(p):
            c = np.hypot(p[:, 0] / (w * 0.42), p[:, 1] / (d * 0.42))
            return np.clip(1.25 - c, 0.05, 0.85)

        with self.set(step=step, tx=0.62, fate=stay, char=burnt):
            old, self.part = self.part, 9  # the game paints it like the ground round it
            self.cloth(f, nu, nv, surf)
            self.part = old

    def mound(self, x, y, rx, ry, h, surf="earth", n=12, rings=4, z=0.0, seed=None):
        o = self.r.uniform(0, 99) if seed is None else seed
        rows = []
        for j in range(rings):
            k = 1 - j / rings
            rows.append([])
            for i in range(n):
                a = TAU * i / n
                q = 1 + 0.28 * noise.noise(Vector((math.cos(a) * 1.3 + o, math.sin(a) * 1.3, j * 0.4)))
                rows[-1].append((x + math.cos(a) * rx * k * q, y + math.sin(a) * ry * k * q, z + h * (1 - k**1.6) * (0.85 + 0.3 * q - 0.3) - (0.12 if j == 0 else 0)))
        self.loft(rows, surf, True, True)

    def basket(self, x, y, h=1.35, w=1.1, d=1.1, rot=0, heap=True):
        """One cell of an earth wall: a lined wire basket, bulging, heaped with soil."""
        r = self.r
        with self.at(x, y, 0, rot), self.piece():
            rows = []
            m = 2
            for z, bulge in ((-0.12, 0.0), (h * 0.33, 0.05), (h * 0.7, 0.045), (h, 0.0)):
                ring = []
                for s in range(4):
                    for i in range(m):
                        t = -0.5 + i / m
                        px, py = [(t, -0.5), (0.5, t), (-t, 0.5), (-0.5, -t)][s]
                        k = bulge * (1 if i else 0.15) * r.uniform(0.6, 1.5)
                        nx, ny = [(0, -1), (1, 0), (0, 1), (-1, 0)][s]
                        ring.append((px * w + nx * k, py * d + ny * k, z + r.uniform(-0.015, 0.015)))
                rows.append(ring)
            self.loft(rows, "cloth", False, False)
            if heap:
                o = r.uniform(0, 99)
                top = [(p[0] * 0.98, p[1] * 0.98, h - 0.02) for p in rows[-1]]
                mid = [(p[0] * 0.6, p[1] * 0.6, h + 0.09 + 0.09 * noise.noise(Vector((p[0] * 2 + o, p[1] * 2, 0)))) for p in rows[-1]]
                self.loft([top, mid], "earth", False, True)
                self.loft([mid, [(p[0] * 0.05, p[1] * 0.05, h + 0.14) for p in mid]], "earth", True, True)
            with self.set(near=True):
                for cx, cy in ((-w / 2, -d / 2), (-w / 2, d / 2)):
                    self.bar((cx, cy, 0), (cx, cy, h + 0.03), 0.018, "steel", 3)

    def earthwall(self, pts, h=1.35, w=1.1, step=0.02, span=0.14, hit=0.35):
        """A row of baskets along points. `hit` is the share of them burst in the ruin."""
        cells = []
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            L = math.hypot(x1 - x0, y1 - y0)
            n = max(1, round(L / w))
            a = math.degrees(math.atan2(y1 - y0, x1 - x0))
            for i in range(n):
                t = (i + 0.5) / n
                cells.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, a, L / n))
        for i, (x, y, a, L) in enumerate(cells):
            st = step + span * i / len(cells)
            burst = self.r.random() < hit
            with self.set(step=st, fate=gone if burst else crumple(0.12, 1.1), char=0.35):
                self.basket(x, y, h * self.r.uniform(0.97, 1.03), L, w, a)
            if burst:
                with self.set(only="ruin", char=0.4):
                    with self.piece():
                        self.mound(x, y, w * 0.85, w * 0.85, h * 0.55, n=9, rings=3)
                    with self.piece(fate=scatter(0.5, 70)):
                        self.sheet((x - 0.5, y, 0), (x + 0.5, y, 0), (x + 0.5, y, h * 0.7), (x - 0.5, y, h * 0.7), "cloth", 2, 2)

    def bag(self, x, y, z, rot=0, L=0.5, W=0.29, H=0.16, tilt=0, n=5):
        r = self.r
        rows = []
        for t, k in ((-0.5, 0.6), (-0.22, 1.0), (0.22, 1.0), (0.5, 0.6)):
            kk = k * r.uniform(0.94, 1.06)
            rows.append(
                [
                    (t * L * (1 if abs(t) < 0.4 else 0.97), math.cos(a) * W / 2 * kk, H / 2 + math.sin(a) * H / 2 * (kk if k == 1 else 0.7))
                    for a in (TAU * (i + 0.5) / n for i in range(n))
                ]
            )
        with self.at(x, y, z, rot):
            old = self.xf
            if tilt:
                self.xf = old @ Matrix.Rotation(math.radians(tilt), 4, "X")
            with self.set(crease=180):
                self.loft(rows, "bag", True, True)
            self.xf = old

    def bagwall(self, pts, rows=5, step=0.2, span=0.1, hit=0.4, deep=1, closed=False, L=0.5):
        """Sandbags laid in courses along points."""
        if closed:
            pts = list(pts) + [pts[0]]
        run = [0.0]
        for p, q in zip(pts, pts[1:]):
            run.append(run[-1] + math.dist(p, q))
        total = run[-1]
        n = max(1, round(total / L))

        def where(s):
            s = min(max(s, 0), total - 1e-6)
            i = max(j for j in range(len(run) - 1) if run[j] <= s)
            t = (s - run[i]) / (run[i + 1] - run[i])
            p, q = pts[i], pts[i + 1]
            return p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))

        o = self.r.uniform(0, 99)
        for j in range(rows):
            for q in range(deep if j < rows * 0.6 else max(1, deep - 1)):
                for i in range(n):
                    s = (i + 0.5 + (0.5 if j % 2 else 0)) * total / n
                    if s > total:
                        if closed:
                            s -= total
                        else:
                            continue
                    x, y, a = where(s)
                    side = (q - (deep - 1) / 2) * 0.27
                    x -= math.sin(math.radians(a)) * side
                    y += math.cos(math.radians(a)) * side
                    broken = noise.noise(Vector((s * 0.6 + o, 0, 0))) * 0.5 + 0.5 < hit + 0.25 * (j / rows)
                    f = (some(0.6, scatter(0.9, 25, 0.03)) if j < 3 else gone) if broken else stay
                    with self.set(step=step + span * (j + i / n) / rows, fate=f, char=0.35):
                        self.bag(x + self.r.uniform(-0.02, 0.02), y + self.r.uniform(-0.02, 0.02), 0.02 + j * 0.145, a + self.r.uniform(-5, 5), L * 1.02)

    # -- cloth -----------------------------------------------------------------------------------

    def net(self, x0, x1, y0, y1, h, step=0.9, cell=0.34, gap=0.24, fate=None, char=0.8):
        """A camouflage net: scraps of cloth on a mesh, over the height h(x, y)."""
        r = self.r
        fate = fate or sink(0.16, 0.35)

        def scraps(cell, gap, big):
            nx, ny = round((x1 - x0) / cell), round((y1 - y0) / cell)
            bins = {"net1": bmesh.new(), "net2": bmesh.new()}
            o = r.uniform(0, 99)
            for i in range(nx):
                for j in range(ny):
                    if r.random() < gap:
                        continue
                    cx, cy = x0 + (i + 0.5) * (x1 - x0) / nx, y0 + (j + 0.5) * (y1 - y0) / ny
                    t = bins["net1" if noise.noise(Vector((cx * 0.45 + o, cy * 0.45, 0))) + r.uniform(-0.2, 0.2) > -0.08 else "net2"]
                    a0 = r.uniform(0, TAU)
                    vs = []
                    for k in range(5):
                        a = a0 + TAU * k / 5
                        q = cell * big * r.uniform(0.42, 0.88)
                        px, py = cx + math.cos(a) * q, cy + math.sin(a) * q
                        px, py = min(max(px, x0), x1), min(max(py, y0), y1)
                        vs.append(t.verts.new((px, py, h(px, py) + r.uniform(-0.07, 0.07))))
                    t.faces.new(vs)
            for k, t in bins.items():
                if t.verts:
                    self._add(t, k, False)
                else:
                    t.free()

        with self.set(step=step, fate=fate, char=char, holes=0.3):
            with self.piece(near=True, tx=0.7):
                scraps(cell, gap, 1.0)
                e = []  # the hem
                m = 8
                for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
                    e += [(a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m) for i in range(m)]
                e.append(e[0])
                self.tube([(x, y, h(x, y)) for x, y in e], 0.022, "rope", 3, False)
            with self.piece(only="far", tx=0.3):
                scraps(1.0, 0.0, 1.15)

    def rope(self, a, b, r=0.012, sag=0.0):
        a, b = Vector(a), Vector(b)
        m = (a + b) / 2 - Vector((0, 0, sag))
        with self.set(near=True, char=0.8):
            self.tube([a, m, b] if sag else [a, b], r, "rope", 3, False)

    def tent(self, x, y, L, W, eave=1.7, ridge=2.7, step=0.3, skin=0.5, bays=5, surf="canvas", rot=0, door=True, side=0):
        """A frame tent, long way along y, its door towards -y."""
        r = self.r
        with self.at(x, y, 0, rot):
            H = W / 2
            arch = [(-H, 0.05), (-H * 0.985, eave), (-H * 0.5, (eave + ridge) / 2 + 0.04), (0, ridge), (H * 0.5, (eave + ridge) / 2 + 0.04), (H * 0.985, eave), (H, 0.05)]
            for i in range(bays + 1):
                yy = -L / 2 + 0.06 + (L - 0.12) * i / bays
                f = some(0.6, lean(r.uniform(8, 38), r.choice((90, -90)))) if 0 < i < bays else topple(90 if i else -90, 70)
                with self.piece(step=step + 0.12 * i / bays, fate=f, char=0.9, near=True):
                    self.tube([(px * 0.965, yy, pz - 0.05) for px, pz in arch], 0.028, "zinc", 4)
            for px, pz in ((-H * 0.95, eave - 0.06), (0, ridge - 0.07), (H * 0.95, eave - 0.06)):
                with self.piece(step=step + 0.13, fate=gone, near=True):
                    self.bar((px, -L / 2 + 0.06, pz), (px, L / 2 - 0.06, pz), 0.025, "zinc", 4)
            # the skin hangs a little between the arches
            rows = []
            k = 4
            o = r.uniform(0, 99)
            for i in range(bays * k + 1):
                yy = -L / 2 + L * i / (bays * k)
                s = 0.5 - 0.5 * math.cos(TAU * i / k)
                n = lambda j: 0.035 * noise.noise(Vector((yy * 0.9 + o, j * 1.7, 0)))
                rows.append(
                    [
                        (-H - 0.16, yy, -0.05),
                        (-H - 0.02 + 0.03 * s + n(1), yy, 0.45),
                        (-H * 0.99 + 0.07 * s + n(2), yy, eave * 0.62),
                        (-H * 1.01 + 0.03 * s, yy, eave - 0.03 * s),
                        (-H * 0.5, yy, (eave + ridge) / 2 + 0.05 - 0.09 * s + n(3)),
                        (0, yy, ridge + 0.02 - 0.05 * s),
                        (H * 0.5, yy, (eave + ridge) / 2 + 0.05 - 0.09 * s + n(4)),
                        (H * 1.01 - 0.03 * s, yy, eave - 0.03 * s),
                        (H * 0.99 - 0.07 * s + n(5), yy, eave * 0.62),
                        (H + 0.02 - 0.03 * s + n(6), yy, 0.45),
                        (H + 0.16, yy, -0.05),
                    ]
                )
            with self.piece(step=skin, fate=sink(0.30, 0.85, 0.75), char=0.85, holes=0.40):
                self.loft(rows, surf, True, True)
            fr = -L / 2
            with self.set(step=skin + 0.06, fate=gone, char=0.8):
                if door:
                    with self.piece():
                        self.prism([(-0.62, 0.05), (0.62, 0.05), (0.62, 1.95), (0, 2.12), (-0.62, 1.95)], "y", fr - 0.012, fr + 0.02, "black")
                        self.tube([(-0.62, fr - 0.09, 2.08), (0, fr - 0.10, 2.16), (0.62, fr - 0.09, 2.08)], 0.085, surf, 6)
                        self.box((-0.76, fr - 0.05, 1.02), (0.30, 0.07, 1.95), surf, 0.02)
                        self.box((0.74, fr - 0.05, 1.02), (0.24, 0.07, 1.95), surf, 0.02)
                with self.piece(near=True):
                    for i in range(bays):
                        yy = -L / 2 + L * (i + 0.5) / bays
                        for s in (-1, 1):  # windows with their flaps rolled up
                            self.box((s * (H * 0.975), yy, eave * 0.64), (0.08, 0.86, 0.52), "black", 0.0)
                            self.tube([(s * (H * 1.0), yy - 0.5, eave * 0.64 + 0.33), (s * (H * 1.0), yy + 0.5, eave * 0.64 + 0.33)], 0.065, surf, 5)
            with self.piece(step=skin + 0.08, fate=gone, near=True):
                for i in range(bays + 1):
                    yy = -L / 2 + L * i / bays
                    for s in (-1, 1):
                        if side and s == side:
                            continue
                        self.rope((s * H, yy, eave), (s * (H + 0.75), yy, 0.05))
                        self.bar((s * (H + 0.70), yy, 0.0), (s * (H + 0.80), yy, 0.22), 0.02, "wood", 4)

    def fly(self, x, y, W, D, h0, h1, step=0.6, surf="tarp", rot=0):
        """A tarpaulin on poles, high side h1 towards -y."""
        with self.at(x, y, 0, rot):
            hh = lambda u, v: h1 + (h0 - h1) * v
            for u, v in ((0, 0), (0.5, 0), (1, 0), (0, 1), (0.5, 1), (1, 1)):
                px, py = (u - 0.5) * (W - 0.1), (v - 0.5) * (D - 0.1)
                with self.piece(step=step, fate=topple(tilt=80), char=0.8):
                    self.bar((px, py, 0), (px, py, hh(u, v) + 0.12), 0.035, "wood", 5)
                with self.piece(step=step + 0.05, fate=gone, near=True):
                    s = 1 if v else -1
                    self.rope((px, py, hh(u, v) + 0.08), (px + (u - 0.5) * 0.7, py + s * 0.9, 0.05))

            def f(u, v):
                sag = 0.22 * (math.sin(TAU * u) ** 2) * (0.4 + math.sin(math.pi * v)) + 0.10 * math.sin(math.pi * v)
                return (u - 0.5) * W, (v - 0.5) * D, hh(u, v) + 0.12 - sag * 0.8

            with self.piece(step=step + 0.06, fate=sink(0.14, 0.35), char=0.85, holes=0.3):
                self.cloth(f, 12, 6, surf, True)

    # -- things ----------------------------------------------------------------------------------

    def container(self, x, y, z=0.0, rot=0, L=6.06, surf="green", step=0.3, doors=True, fate=None, char=0.8, windows=()):
        """A steel shipping container, long way along y, doors towards -y. windows: (side, y)."""
        W, H = 2.44, 2.59
        with self.at(x, y, z, rot), self.piece(step=step, fate=fate or crumple(0.35, 0.5), char=char):
            def side(n, a, b, out, zz):
                pts = []
                for i in range(n):
                    for q, o in ((0.0, 0), (0.30, 0), (0.42, 1), (0.88, 1)):
                        t = (i + q) / n
                        pts.append((a[0] + (b[0] - a[0]) * t - out[0] * 0.04 * o, a[1] + (b[1] - a[1]) * t - out[1] * 0.04 * o))
                pts.append(b)
                g = bmesh.new()
                rows = [[g.verts.new((p[0], p[1], q)) for p in pts] for q in zz]
                for lo, hi in zip(rows, rows[1:]):
                    for i in range(len(pts) - 1):
                        g.faces.new((lo[i], lo[i + 1], hi[i + 1], hi[i]))
                self._add(g, surf, False)

            w, l = W / 2 - 0.02, L / 2 - 0.05
            zz = (0.14, H / 2, H - 0.10)
            n = round(L / 0.30)
            side(n, (w, -l), (w, l), (1, 0), zz)
            side(n, (-w, l), (-w, -l), (-1, 0), zz)
            side(8, (w, l), (-w, l), (0, 1), zz)
            self.sheet((-w, -l, H - 0.04), (w, -l, H - 0.04), (w, l, H - 0.04), (-w, l, H - 0.04), surf, 4, 8, False)
            with self.set(near=True):
                for i in range(1, n, 2):
                    self.box((0, -l + 2 * l * i / n, H - 0.035), (W - 0.24, 0.10, 0.03), surf)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    self.box((sx * (W / 2 - 0.06), sy * (L / 2 - 0.06), H / 2), (0.13, 0.13, H), surf, 0.01)
                self.box((sx * (W / 2 - 0.05), 0, 0.09), (0.10, L - 0.1, 0.17), surf, 0.01)
                self.box((sx * (W / 2 - 0.05), 0, H - 0.05), (0.10, L - 0.1, 0.10), surf, 0.01)
            for sy in (-1, 1):
                self.box((0, sy * (L / 2 - 0.05), 0.09), (W - 0.1, 0.10, 0.17), surf, 0.01)
                self.box((0, sy * (L / 2 - 0.05), H - 0.06), (W - 0.1, 0.10, 0.12), surf, 0.01)
            f = -L / 2
            if doors:
                for s in (-1, 1):
                    self.box((s * 0.555, f + 0.05, H / 2), (1.08, 0.05, H - 0.32), surf, 0.012)
                    with self.set(near=True):
                        for q in (0.25, 0.82):
                            self.bar((s * q, f + 0.0, 0.2), (s * q, f + 0.0, H - 0.16), 0.02, "zinc", 5)
                            self.box((s * (q - 0.10), f - 0.01, 1.15), (0.26, 0.025, 0.05), "zinc")
                        for q in (0.55, 1.3, 2.05):
                            self.box((s * 1.08, f + 0.02, q), (0.06, 0.05, 0.16), "steel")
            else:  # a way in, with a step
                self.sheet((-w, f + 0.06, 0.14), (w, f + 0.06, 0.14), (w, f + 0.06, H - 0.1), (-w, f + 0.06, H - 0.1), surf, 4, 3, False)
                self.box((-0.45, f + 0.03, 1.15), (0.92, 0.05, 2.02), "grey", 0.015)
                self.box((-0.45, f, 1.65), (0.42, 0.03, 0.42), "glass")
                self.bar((-0.12, f - 0.04, 1.0), (-0.12, f - 0.04, 1.25), 0.018, "zinc", 4)
                self.box((0.62, f + 0.02, 1.62), (0.66, 0.06, 0.52), "black", 0.01)
                self.box((0.62, f - 0.01, 1.95), (0.80, 0.12, 0.05), surf, 0.01)
            for s, yy in windows:
                c = s * (W / 2 - 0.02)
                self.box((c, yy, 1.60), (0.08, 1.04, 0.72), "grey", 0.012)
                self.box((c + s * 0.02, yy, 1.60), (0.07, 0.88, 0.56), "glass")
                self.box((c + s * 0.05, yy, 1.60), (0.05, 0.05, 0.56), "grey")
                self.box((c + s * 0.12, yy, 2.02), (0.30, 1.12, 0.03), surf, 0.0, (0, s * 18, 0))

    def aircon(self, x, y, z, rot=0):
        with self.at(x, y, z, rot):
            self.box((0, 0, 0), (0.80, 0.34, 0.56), "white", 0.02)
            self.disc((-0.10, -0.18, 0), 0.21, 0.02, "black", "y", 14)
            with self.set(near=True):
                for i in range(4):
                    self.box((-0.10, -0.195, -0.15 + 0.1 * i), (0.44, 0.012, 0.014), "grey")
                self.box((0, 0.1, -0.34), (0.7, 0.4, 0.05), "steel")

    def crate(self, x, y, z, sx, sy, sz, rot=0, surf="wood", lid=True):
        """A boarded box with battens. Call it inside a piece to keep a stack together."""
        with self.at(x, y, z, rot), self.piece():
            self.box((0, 0, sz / 2), (sx, sy, sz), surf, 0.01)
            with self.set(near=True):
                for s in (-1, 1):
                    for q in (-0.36, 0.36):
                        self.box((q * sx, s * (sy / 2 + 0.012), sz / 2), (0.08, 0.026, sz), surf)
                    self.box((s * (sx / 2 + 0.012), 0, sz * 0.5), (0.026, 0.09, sz), surf)
                    if lid:
                        self.box((s * sx * 0.36, 0, sz + 0.012), (0.08, sy, 0.026), surf)
                for s in (-1, 1):
                    self.bar((s * (sx / 2 + 0.05), -0.07, sz * 0.6), (s * (sx / 2 + 0.05), 0.07, sz * 0.6), 0.014, "rope", 3)

    def pallet(self, x, y, z=0.05, rot=0, w=1.2, d=1.0):
        with self.at(x, y, z, rot), self.piece():
            for i in range(3):
                self.box((-w / 2 + 0.06 + (w - 0.12) * i / 2, 0, 0.055), (0.10, d, 0.09), "wood")
            for i in range(6):
                self.box((0, -d / 2 + 0.06 + (d - 0.12) * i / 5, 0.112), (w, 0.12, 0.022), "wood")

    def load(self, x, y, kind, step, rot=0, h=1.0, char=0.7):
        """A pallet with something on it, strapped."""
        r = self.r
        with self.at(x, y, 0.05, rot), self.piece(step=step, fate=some(0.7, scatter(0.5, 28)), char=char):
            self.pallet(0, 0, 0)
            if kind == "ammo":
                k = max(1, round(h / 0.27))
                for j in range(k):
                    for i in range(2):
                        if j == k - 1 and r.random() < 0.3:
                            continue
                        self.crate(0, -0.24 + 0.48 * i, 0.125 + j * 0.27, 1.08, 0.44, 0.255, r.uniform(-2, 2), "green", j == k - 1)
            elif kind == "wood":
                self.crate(0, 0, 0.125, 1.1, 0.92, h, r.uniform(-2, 2))
            elif kind == "cans":
                for i in range(5):
                    for j in range(3):
                        self.jerry(-0.46 + 0.23 * i, -0.33 + 0.33 * j, 0.125)
            elif kind == "bags":
                for j in range(int(h / 0.16)):
                    for i in range(4):
                        a = 90 if j % 2 else 0
                        px, py = (-0.28 + 0.56 * (i % 2), -0.24 + 0.48 * (i // 2))
                        self.bag(px, py, 0.125 + j * 0.15, a, 0.56 if not a else 0.5, 0.46 if not a else 0.52, 0.17)
            elif kind == "tarp":
                self.shrouded(0, 0, 0.12, 1.15, 0.98, h)
            elif kind == "water":
                for i in range(3):
                    for j in range(3):
                        for q in range(max(1, int(h / 0.32))):
                            self.box((-0.36 + 0.36 * i, -0.31 + 0.31 * j, 0.28 + 0.31 * q), (0.34, 0.29, 0.30), "linen", 0.03)
            elif kind == "drums":
                for i in range(2):
                    for j in range(2):
                        self.drum(-0.3 + 0.6 * i, -0.3 + 0.6 * j, 0.125)

    def shrouded(self, x, y, z, w, d, h, surf="tarp"):
        """Something square under a tied-down sheet."""
        r = self.r
        o = r.uniform(0, 99)
        rows = []
        for zz, k in ((0.0, 1.07), (0.35, 1.02), (0.8, 1.0), (0.98, 0.97), (1.0, 0.86)):
            ring = []
            m = 5
            for s in range(4):
                for i in range(m):
                    t = -0.5 + i / m
                    px, py = [(t, -0.5), (0.5, t), (-t, 0.5), (-0.5, -t)][s]
                    n = 1 + 0.07 * noise.noise(Vector((px * 5 + o, py * 5, zz * 1.5)))
                    ring.append((x + px * w * k * n, y + py * d * k * n, z + h * zz * (1 + 0.05 * noise.noise(Vector((px * 3, py * 3 + o, 1))))))
            rows.append(ring)
        self.loft(rows, surf, True, True)
        with self.set(near=True):
            for q in (-0.25, 0.25):
                e = 0.02
                self.tube([(x + q * w, y - d / 2 * 1.06 - e, z), (x + q * w, y - d / 2 - e, z + h * 0.97), (x + q * w, y - d * 0.4, z + h + 0.03), (x + q * w, y + d * 0.4, z + h + 0.03), (x + q * w, y + d / 2 + e, z + h * 0.97), (x + q * w, y + d / 2 * 1.06 + e, z)], 0.012, "rope", 3, False)

    def drum(self, x, y, z=0.05, surf="green", lying=False, rot=0):
        with self.at(x, y, z, rot), self.piece():
            old = self.xf
            if lying:
                self.xf = old @ Matrix.Translation(Vector((0, 0, 0.29))) @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Translation(Vector((0, 0, -0.44)))
            r = 0.285
            prof = [(0, r), (0.02, r + 0.008), (0.04, r), (0.28, r), (0.30, r + 0.012), (0.32, r), (0.57, r), (0.59, r + 0.012), (0.61, r), (0.85, r), (0.87, r + 0.008), (0.88, r - 0.01), (0.865, r - 0.02)]
            self.loft([[(math.cos(a) * q, math.sin(a) * q, h) for a in (TAU * i / 12 for i in range(12))] for h, q in prof], surf, True, True)
            with self.set(near=True):
                self.disc((0.17, 0, 0.875), 0.035, 0.025, "steel", "z", 6)
            self.xf = old

    def jerry(self, x, y, z=0.05, rot=0, surf="green"):
        with self.at(x, y, z, rot), self.piece():
            self.prism([(-0.17, 0.0), (0.17, 0.0), (0.17, 0.40), (0.08, 0.465), (-0.17, 0.465)], "y", -0.08, 0.08, surf, 0.018)
            with self.set(near=True):
                self.box((-0.03, 0, 0.485), (0.22, 0.03, 0.03), surf)
                self.disc((0.13, 0, 0.455), 0.03, 0.04, surf, "z", 6)

    def tyre(self, x, y, z, r=0.52, w=0.32, rim=False):
        """Lying flat."""
        n = 12
        k = r * 0.56
        prof = [(k, 0.05), (k + 0.05, 0.0), (r - 0.05, 0.0), (r, 0.07), (r, w - 0.07), (r - 0.05, w), (k + 0.05, w), (k, w - 0.05)]
        ring = lambda q, h: [(x + math.cos(a) * q, y + math.sin(a) * q, z + h) for a in (TAU * i / n for i in range(n))]
        self.loft([ring(*q) for q in prof] + [ring(*prof[0])], "rubber", False, True)
        if rim:
            self.disc((x, y, z + w * 0.5), k, w * 0.5, "green", "z", 12, bevel=0.02)

    def tyres(self, x, y, n, step, r=0.52):
        for i in range(n):
            with self.piece(step=step + 0.01 * i, fate=scatter(1.3, 20) if i > 1 else stay, char=0.7):
                self.tyre(x + self.r.uniform(-0.05, 0.05), y + self.r.uniform(-0.05, 0.05), 0.05 + 0.31 * i, r)

    def barrier(self, x, y, rot=0, L=2.0, step=0.12):
        with self.at(x, y, 0, rot), self.piece(step=step, fate=some(0.5, topple(tilt=70)), char=0.3):
            self.prism([(-0.30, 0.0), (0.30, 0.0), (0.30, 0.10), (0.13, 0.36), (0.09, 0.86), (-0.09, 0.86), (-0.13, 0.36), (-0.30, 0.10)], "x", -L / 2, L / 2, "conc", 0.015)
            with self.set(near=True):
                for s in (-1, 1):
                    self.tube([(s * L * 0.28, -0.05, 0.86), (s * L * 0.28, -0.05, 0.93), (s * L * 0.28, 0.05, 0.93), (s * L * 0.28, 0.05, 0.86)], 0.012, "steel", 3)

    def duckboard(self, x, y, L, rot=0, W=0.8, step=0.2):
        with self.at(x, y, 0.05, rot), self.piece(step=step, fate=some(0.7, crumple(0.12, 1.5)), char=0.7):
            for s in (-1, 1):
                self.box((s * W * 0.36, 0, 0.04), (0.08, L, 0.08), "wood")
            n = round(L / 0.17)
            for i in range(n):
                self.box((self.r.uniform(-0.02, 0.02), -L / 2 + (i + 0.5) * L / n, 0.092), (W, 0.12, 0.024), "wood", 0, (0, 0, self.r.uniform(-2, 2)))

    def generator(self, x, y, rot=0, step=0.7):
        with self.at(x, y, 0, rot), self.piece(step=step, fate=topple(tilt=22), char=0.85):
            self.box((0, 0, 0.42), (1.15, 2.3, 0.10), "steel", 0.01)
            self.box((0, 0, 0.98), (1.05, 2.05, 1.02), "green", 0.045, None, (0.96, 0.98))
            for s in (-1, 1):
                self.box((s * 0.52, 0.42, 1.0), (0.03, 0.8, 0.62), "black")
                with self.set(near=True):
                    for i in range(6):
                        self.box((s * 0.535, 0.42, 0.75 + 0.1 * i), (0.03, 0.8, 0.035), "green", 0, (0, s * 30, 0))
                self.box((s * 0.52, -0.52, 1.0), (0.025, 0.75, 0.74), "green", 0.01)
                self.disc((s * 0.66, 0.15, 0.34), 0.34, 0.20, "rubber", "x", 14, bevel=0.03)
                self.disc((s * 0.70, 0.15, 0.34), 0.17, 0.16, "green", "x", 10)
            self.box((0, -1.05, 1.08), (0.6, 0.04, 0.46), "black", 0.01)
            self.tube([(0.25, 0.7, 1.45), (0.25, 0.7, 1.72), (0.25, 0.82, 1.80)], 0.045, "steel", 7)
            self.tube([(0.3, -1.1, 0.42), (0, -1.75, 0.40), (-0.3, -1.1, 0.42)], 0.035, "steel", 5)
            self.bar((0, -1.6, 0.40), (0, -1.6, 0.05), 0.03, "steel", 5)

    def lattice(self, x, y, h, step=0.86, z=0.0, w=0.32, fate=None):
        """A three-legged lattice mast with guys."""
        with self.at(x, y, z), self.piece(step=step, fate=fate or topple(tilt=80), char=0.6):
            legs = [(math.cos(a) * w * 0.58, math.sin(a) * w * 0.58) for a in (math.pi / 2 + TAU * i / 3 for i in range(3))]
            for a, b in legs:
                self.bar((a, b, 0), (a, b, h), 0.024, "zinc", 4)
            n = round(h / 0.45)
            with self.set(near=True):
                for i in range(n):
                    z0, z1 = h * i / n, h * (i + 1) / n
                    for k in range(3):
                        a, b = legs[k], legs[(k + 1) % 3]
                        if i % 2:
                            a, b = b, a
                        self.bar((*a, z0), (*b, z1), 0.011, "zinc", 3)

    def whip(self, x, y, z, h, step=0.95):
        with self.piece(step=step, fate=gone):
            self.disc((x, y, z + 0.08), 0.05, 0.16, "black", "z", 6)
            self.tube([(x, y, z + 0.1), (x + 0.02, y + 0.03, z + h * 0.6), (x + 0.05, y + 0.16, z + h)], [0.018, 0.013, 0.007], "black", 4)

    def dish(self, x, y, z, r=0.6, az=200, el=35, step=0.94):
        with self.piece(step=step, fate=scatter(1.0, 80), char=0.6):
            m = Matrix.Translation(Vector((x, y, z))) @ Matrix.Rotation(math.radians(az), 4, "Z") @ Matrix.Rotation(math.radians(90 - el), 4, "Y")
            old = self.xf
            self.xf = old @ m
            ring = lambda q, h: [(math.cos(a) * q, math.sin(a) * q, h) for a in (TAU * i / 16 for i in range(16))]
            self.loft([ring(0.05, 0), ring(r * 0.55, r * 0.08), ring(r, r * 0.26), ring(r * 1.02, r * 0.24), ring(r * 0.55, 0.03 * r), ring(0.05, -0.05)], "sand", True, True)
            self.bar((0, 0, 0), (0, 0, r * 0.75), 0.02, "steel", 4)
            self.box((0, 0, r * 0.78), (0.10, 0.10, 0.12), "steel", 0.01)
            self.xf = old
            for a in range(3):
                self.bar((x, y, z - 0.05), (x + math.cos(a * 2.1) * 0.5, y + math.sin(a * 2.1) * 0.5, z - 0.75), 0.022, "steel", 4)

    def floodlight(self, x, y, h=4.2, rot=0, step=0.85):
        with self.at(x, y, 0, rot), self.piece(step=step, fate=topple(), char=0.6):
            self.bar((0, 0, 0), (0, 0, h), 0.05, "zinc", 6)
            self.box((0, 0, h), (0.9, 0.07, 0.07), "steel")
            for s in (-1, 1):
                self.box((s * 0.32, -0.08, h - 0.02), (0.40, 0.14, 0.28), "steel", 0.02, (25, 0, 0))
                self.box((s * 0.32, -0.155, h - 0.05), (0.34, 0.012, 0.22), "white", 0, (25, 0, 0))

    # -- the ruin's own --------------------------------------------------------------------------

    def heap(self, x, y, rx, ry, h, chunks=10, bits=("wood", "steel"), char=0.7):
        """A burnt heap with things sticking out of it."""
        r = self.r
        with self.set(only="ruin", char=char, fate=stay):
            self.mound(x, y, rx, ry, h, "ash", 14, 4)
            for i in range(chunks):
                a, k = r.uniform(0, TAU), math.sqrt(r.random())
                px, py = x + math.cos(a) * rx * k, y + math.sin(a) * ry * k
                pz = h * (1 - k**1.6) * 0.8
                s = r.choice(bits)
                L = r.uniform(0.5, 1.6)
                with self.piece():
                    if r.random() < 0.6:
                        self.box((px, py, pz + 0.08), (L, r.uniform(0.07, 0.14), r.uniform(0.05, 0.12)), s, 0.0, (r.uniform(-20, 20), r.uniform(-38, 38), r.uniform(0, 360)))
                    else:
                        self.box((px, py, pz + 0.05), (L * 0.6, L * r.uniform(0.3, 0.6), 0.04), s, 0.0, (r.uniform(-35, 35), r.uniform(-35, 35), r.uniform(0, 360)))

    def crater(self, x, y, R=1.5):
        with self.set(only="ruin", char=0.6, fate=stay):
            n = 14
            r = self.r
            q = [r.uniform(0.86, 1.14) for _ in range(n)]
            ring = lambda k, z: [(x + math.cos(TAU * i / n) * R * k * q[i], y + math.sin(TAU * i / n) * R * k * q[i], z * (0.7 + 0.3 * q[i])) for i in range(n)]
            self.loft([ring(1.35, 0.02), ring(1.0, 0.24), ring(0.72, 0.13), ring(0.35, 0.10), ring(0.05, 0.11)], "pit", False, True)
