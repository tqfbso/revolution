"""The vehicles, at true size: our tank and infantry carrier, theirs, and the supply lorry.

Parts the game moves: 1 turret, 2 gun (with the turret), 3 track (`_run` holds the way each
link is heading, so the shader can walk the links round), 10 and up the wheels, one each side
sharing a number; `meta` gives the axles. Everything else is hull.
"""

import math

import bpy  # noqa: F401 (first: it makes mathutils importable)
from mathutils import Vector

from lib import Builder, Surface

M = lambda y, z: (y, z)


def paints(base, two, three, mud="54452f", scale=1.0):
    p = {}
    a = Surface("armour", base, 0.72, 0.1)
    if two:
        a.patches(two, 0.62 * scale, 0.50, 0.525, 1, (1, 1, 0.7), detail=1)
        a.patches(three, 0.70 * scale, 0.585, 0.605, 1, (1, 1, 0.7), 4.3, detail=1)
    a.patches("8a8066", 2.2, 0.55, 0.9, 0.35, (1, 1, 0.25), 9.0, 6)  # streaks run down
    a.dust("8b7d60", 0.45).low(mud, 1.5, 0.95, 0.25, 4).worn("6f6a5c", 0.55, 0.02)
    a.relief(a.noise(90, 2, 0.5), 0.0016)
    p["a"] = a
    t = Surface("track", "2b2825", 0.7, 0.35)
    t.patches(mud, 7, 0.42, 0.62, 0.8).worn("77736c", 0.8, 0.02)
    p["t"] = t
    w = Surface("wheel", base, 0.75)
    w.patches(mud, 5, 0.35, 0.6, 0.9).worn("55504a", 0.5, 0.02)
    p["w"] = w
    p["r"] = Surface("rubber", "201f1d", 0.9)
    p["r"].patches(mud, 5, 0.40, 0.6, 0.8)
    s = Surface("steel", "2f302e", 0.5, 0.5)
    s.worn("8a8880", 0.6, 0.01).patches("4a3a2a", 9, 0.5, 0.8, 0.5)
    p["s"] = s
    p["g"] = Surface("glass", "10161a", 0.12)
    p["b"] = Surface("black", "191a19", 0.75)
    c = Surface("canvas", "5a5540", 0.95)
    c.relief(c.noise(5, 4, 0.55), 0.05).patches("463f2e", 4, 0.45, 0.7, 0.6)
    p["c"] = c
    o = Surface("stow", "4c4a36", 0.9)
    o.patches("39382a", 3, 0.5, 0.6, 0.8)
    p["o"] = o
    k = Surface("mark", "3d5f80", 0.85)
    p["k"] = k
    x = Surface("wood", "5d4a33", 0.85)
    x.patches("3b2d1f", 8, 0.45, 0.7, 0.8, (8, 1, 1))
    p["x"] = x
    return p


def track(b, x, width, path, surf, pitch=0.16, thick=0.06):
    """A loop of links round a path of (y, z, radius) wheels, walked clockwise seen from +x."""
    # Tangent points of the belt round the circles (all turned the same way).
    pts = []
    n = len(path)
    arcs = []
    for i in range(n):
        y0, z0, r0 = path[i]
        y1, z1, r1 = path[(i + 1) % n]
        d = math.hypot(y1 - y0, z1 - z0)
        a = math.atan2(z1 - z0, y1 - y0)
        o = math.acos(max(-1, min(1, (r0 - r1) / d)))
        arcs.append(a + o)
    for i in range(n):
        y, z, r = path[i]
        a0, a1 = arcs[i - 1], arcs[i]
        while a1 > a0 + 1e-6:
            a1 -= 2 * math.pi
        k = max(1, int((a0 - a1) / 0.35))
        for j in range(k + 1):
            a = a0 + (a1 - a0) * j / k
            pts.append((y + math.cos(a) * r, z + math.sin(a) * r))
    # Even links.
    L = [0]
    for p, q in zip(pts, pts[1:] + pts[:1]):
        L.append(L[-1] + math.hypot(q[0] - p[0], q[1] - p[1]))
    links = round(L[-1] / pitch)
    step = L[-1] / links
    at = []
    loop = pts + pts[:1]
    j = 0
    for i in range(links):
        for f in (0.0, 0.32, 0.36, 0.96):
            s = (i + f) * step
            while j + 1 < len(L) - 1 and L[j + 1] < s:
                j += 1
            t = (s - L[j]) / max(1e-6, L[j + 1] - L[j])
            p, q = loop[j], loop[j + 1]
            d = Vector((q[0] - p[0], q[1] - p[1])).normalized()
            at.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, d, f))
    rings = []
    for y, z, d, f in at:
        nrm = Vector((-d.y, d.x))  # out of the loop
        out = thick if f < 0.34 else thick * 0.45
        rings.append(
            [
                (x + sx * width / 2, y + nrm.x * o, z + nrm.y * o)
                for sx, o in ((-1, -0.012), (-1, out), (1, out), (1, -0.012))
            ]
        )
    first = len(b.bm.verts)
    b.part = 3
    b.loft(rings + rings[:1], surf, False, False)
    b.part = 0
    b.runs += [(first + 4 * i + k, math.atan2(at[i % len(at)][2].y, at[i % len(at)][2].x)) for i in range(len(at) + 1) for k in range(4)]
    b.pitch = step


def wheel(b, k, x, y, z, r, w, p, dual=True, hub=0.4):
    b.part = 10 + k
    for s in (1, -1):
        for o in (-1, 1) if dual else (0,):
            c = s * (x + o * w * 0.29)
            b.disc((c, y, z), r, w * (0.38 if dual else 0.95), p["r"], "x", 20, bevel=0.015)
            b.disc((c + s * w * 0.03, y, z), r * 0.82, w * (0.38 if dual else 0.95), p["w"], "x", 20, bevel=0.012)
        e = s * (x + (w * 0.5 if dual else w * 0.5))
        b.disc((e, y, z), r * hub, 0.05, p["w"], "x", 12, r2=r * hub * 0.75, bevel=0.01)
        for j in range(6):
            a = j * math.pi / 3
            b.disc((e + s * 0.0, y + math.cos(a) * r * 0.58, z + math.sin(a) * r * 0.58), r * 0.07, 0.04, p["s"], "x", 6)
    b.part = 0
    b.axles.append((k, y, z, r))


def sprocket(b, k, x, y, z, r, w, p):
    b.part = 10 + k
    for s in (1, -1):
        for o in (-1, 1):
            c = s * (x + o * w * 0.36)
            b.disc((c, y, z), r * 0.92, 0.05, p["s"], "x", 24)
            for j in range(12):
                a = j * math.pi / 6
                b.box((c, y + math.cos(a) * r * 0.95, z + math.sin(a) * r * 0.95), (0.045, 0.06, 0.06), p["s"], 0, (math.degrees(a), 0, 0))
        b.disc((s * (x + w * 0.40), y, z), r * 0.45, 0.12, p["w"], "x", 12, bevel=0.015)
    b.part = 0
    b.axles.append((k, y, z, r))


def start():
    b = Builder()
    b.runs, b.axles, b.pitch = [], [], 0.16
    return b


def hatch(b, x, y, z, r, p):
    b.disc((x, y, z), r, 0.05, p["a"], "z", 18, bevel=0.012)
    b.box((x, y + r * 0.9, z + 0.02), (r * 0.6, 0.08, 0.06), p["a"], 0.01)
    b.box((x, y - r * 0.3, z + 0.045), (r * 0.5, 0.03, 0.03), p["s"], 0.006)


def scopes(b, x, y, z, r, n, p):
    for j in range(n):
        a = 2 * math.pi * j / n
        c, s = math.cos(a), math.sin(a)
        b.box((x + c * r, y + s * r, z), (0.09, 0.15, 0.08), p["a"], 0.01, (0, 0, math.degrees(a)))
        b.box((x + c * (r + 0.045), y + s * (r + 0.045), z + 0.005), (0.012, 0.11, 0.045), p["g"], 0, (0, 0, math.degrees(a)))


def antenna(b, x, y, z, h, p):
    b.disc((x, y, z + 0.05), 0.03, 0.10, p["b"], "z", 8)
    b.tube([(x, y, z + 0.1), (x + 0.01, y + 0.03, z + h * 0.6), (x + 0.02, y + 0.14, z + h)], [0.012, 0.008, 0.004], p["b"], 5)


def lights(b, x, y, z, p):
    for s in (1, -1):
        b.disc((s * x, y, z), 0.075, 0.10, p["a"], "y", 12, bevel=0.008)
        b.disc((s * x, y - 0.052, z), 0.058, 0.01, p["g"], "y", 12)
        b.box((s * x, y - 0.02, z + 0.10), (0.22, 0.05, 0.02), p["a"], 0.004)


def machinegun(b, x, y, z, p, s=1.0):
    b.box((x, y, z), (0.09 * s, 0.55 * s, 0.12 * s), p["s"], 0.01)
    b.tube([(x, y - 0.25 * s, z + 0.02), (x, y - 1.0 * s, z + 0.02)], 0.017 * s, p["s"], 8)
    b.tube([(x, y - 1.0 * s, z + 0.02), (x, y - 1.10 * s, z + 0.02)], 0.026 * s, p["s"], 8)
    b.box((x + 0.16 * s, y + 0.02, z - 0.03), (0.18 * s, 0.30 * s, 0.20 * s), p["o"], 0.01)
    b.box((x, y + 0.05, z - 0.14 * s), (0.06, 0.12, 0.20 * s), p["a"], 0.01)


def stow(b, box, p, seed):
    """Rolled canvas, packs and boxes strapped into a rack: lo, hi corners."""
    import random

    r = random.Random(seed)
    (x0, y0, z0), (x1, y1, z1) = box
    x = x0
    while x < x1 - 0.12:
        w = min(r.uniform(0.22, 0.5), x1 - x)
        h = (z1 - z0) * r.uniform(0.7, 1.15)
        d = (y1 - y0) * r.uniform(0.8, 1.0)
        c = (x + w / 2, (y0 + y1) / 2, z0 + h / 2)
        k = r.random()
        if k < 0.45:
            b.tube([(x + 0.02, c[1], c[2]), (x + 0.05, c[1], c[2]), (x + w - 0.05, c[1], c[2]), (x + w - 0.02, c[1], c[2])], [h * 0.30, h * 0.46, h * 0.46, h * 0.30], p["c"], 10)
        else:
            b.box(c, (w * 0.94, d, h), p["o"] if k < 0.8 else p["c"], 0.03, (0, 0, r.uniform(-4, 4)), None, 2, True)
        x += w


def rack(b, lo, hi, p, bars=3):
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    for i in range(bars):
        z = z0 + (z1 - z0) * i / (bars - 1)
        b.tube([(x0, y0, z), (x0, y1, z), (x1, y1, z), (x1, y0, z)], 0.013, p["s"], 5, smooth=False)
    n = max(2, int(abs(x1 - x0) / 0.35))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        b.tube([(x, y1, z0), (x, y1, z1)], 0.011, p["s"], 5)


# ---- ours: a heavy western tank with wedge armour on a long turret ----------------------------


def hull_ours(b, p):
    """The hull and running gear of our tank."""
    x, w = 1.42, 0.62
    # hull: tub, sponsons, glacis
    b.prism([(-3.55, 1.02), (-3.05, 0.50), (3.35, 0.50), (3.62, 1.00), (3.62, 1.18), (-3.55, 1.18)], "x", -1.08, 1.08, p["a"], 0.02)
    b.prism([(-3.68, 1.12), (-1.55, 1.60), (3.70, 1.66), (3.70, 1.12), (3.40, 1.04), (-3.30, 1.04)], "x", -1.78, 1.78, p["a"], 0.025)
    b.box((0, 2.75, 1.72), (2.6, 1.75, 0.10), p["a"], 0.02)  # engine deck
    for s in (1, -1):
        b.disc((s * 0.75, 2.75, 1.79), 0.52, 0.06, p["a"], "z", 24, bevel=0.012)
        b.disc((s * 0.75, 2.75, 1.80), 0.42, 0.06, p["b"], "z", 24)
        for j in range(5):
            b.box((s * 0.75, 2.43 + 0.16 * j, 1.838), (0.84 * math.cos(0.75 * (j - 2) / 2), 0.035, 0.02), p["a"], 0)
        b.box((s * 1.2, 3.72, 1.38), (0.75, 0.05, 0.30), p["b"], 0.01)
        for j in range(5):
            b.box((s * 1.2, 3.76, 1.27 + 0.055 * j), (0.72, 0.05, 0.018), p["a"], 0, (30, 0, 0))
        # skirts: heavy blocks ahead, lighter plates behind
        for j in range(3):
            b.box((s * 1.86, -2.95 + 0.82 * j, 1.10), (0.13, 0.79, 0.60), p["a"], 0.02)
            b.box((s * 1.935, -2.95 + 0.82 * j, 1.28), (0.03, 0.10, 0.05), p["s"], 0.005)
        for j in range(4):
            b.box((s * 1.83, -0.40 + 1.02 * j, 1.12), (0.035, 0.99, 0.52), p["b"], 0.008)
        b.box((s * 1.6, 3.85, 1.35), (0.45, 0.22, 0.30), p["o"], 0.02)
        b.box((s * 1.52, -3.72, 0.98), (0.60, 0.05, 0.26), p["b"], 0.01, (12, 0, 0))
        b.tube([(s * 0.85, -3.62, 0.86), (s * 0.85, -3.74, 0.86)], 0.05, p["s"], 8)
    lights(b, 1.25, -3.28, 1.35, p)
    b.box((0, -2.55, 1.46), (0.55, 0.40, 0.10), p["a"], 0.02, (-12, 0, 0))
    for j in range(6):  # spare links on the glacis
        b.box((-0.62 + 0.25 * j, -3.05, 1.29), (0.21, 0.16, 0.06), p["t"], 0.01, (-13, 0, 0))
    b.tube([(-1.68, 0.3, 1.70), (-1.68, 3.1, 1.74)], 0.035, p["s"], 6)
    b.box((1.62, 0.9, 1.70), (0.12, 1.5, 0.06), p["x"], 0.01)
    # running gear
    ys = [-2.50 + 0.80 * i for i in range(7)]
    for i, y in enumerate(ys):
        wheel(b, i, x, y, 0.42, 0.35, w, p)
    wheel(b, 7, x, -3.22, 0.72, 0.30, w, p)
    sprocket(b, 8, x, 3.22, 0.74, 0.33, w, p)
    for s in (1, -1):
        track(b, s * x, w, [(-3.22, 0.72, 0.33), (-1.0, 0.83, 0.25), (1.2, 0.83, 0.25), (3.22, 0.74, 0.34), (2.35, 0.42, 0.36), (-2.50, 0.42, 0.36)], p["t"])
    # turret


def tank_ours():
    b = start()
    p = paints("4d5540", "2c2c27", "5f4a35")
    hull_ours(b, p)
    b.part = 1
    z0 = 1.74
    b.disc((0, 0.0, 1.70), 1.12, 0.14, p["a"], "z", 28)
    plan = [(-0.62, -1.62), (0.62, -1.62), (1.40, -1.15), (1.42, 1.55), (1.15, 2.05), (-1.15, 2.05), (-1.42, 1.55), (-1.40, -1.15)]
    top = [(-0.60, -1.40), (0.60, -1.40), (1.24, -0.98), (1.24, 1.50), (1.02, 2.00), (-1.02, 2.00), (-1.24, 1.50), (-1.24, -0.98)]
    b.loft([[(X, Y, z0) for X, Y in plan], [(X, Y, z0 + 0.42) for X, Y in plan], [(X, Y, z0 + 0.80) for X, Y in top]], p["a"], True, False)
    for s in (1, -1):  # the arrow wedges
        t = [(s * 0.34, -2.42, z0 + 0.36), (s * 1.44, -1.50, z0 + 0.36), (s * 1.46, -0.55, z0 + 0.36)]
        lo = [(s * 0.34, -1.55, z0 + 0.03), (s * 1.38, -1.12, z0 + 0.03), (s * 1.43, -0.55, z0 + 0.03)]
        hi = [(s * 0.34, -1.35, z0 + 0.79), (s * 1.20, -0.92, z0 + 0.79), (s * 1.25, -0.55, z0 + 0.79)]
        b.loft([[lo[i], t[i], hi[i]] for i in range(3)], p["a"], True, False)
        for j in range(4):  # smoke dischargers
            b.tube([(s * (1.44 + 0.02 * j), 0.25 + 0.17 * j, z0 + 0.42), (s * (1.60 + 0.02 * j), 0.13 + 0.17 * j, z0 + 0.56)], 0.042, p["s"], 8)
        antenna(b, s * 0.95, 1.80, z0 + 0.80, 1.9, p)
        b.box((s * 1.46, 1.15, z0 + 0.40), (0.10, 0.75, 0.46), p["a"], 0.02)
    rack(b, (-1.1, 2.02, z0 + 0.08), (1.1, 2.55, z0 + 0.62), p)
    stow(b, ((-1.05, 2.07, z0 + 0.10), (1.05, 2.50, z0 + 0.56)), p, 3)
    hatch(b, 0.52, 0.45, z0 + 0.86, 0.34, p)
    hatch(b, -0.55, 0.35, z0 + 0.84, 0.36, p)
    scopes(b, 0.52, 0.45, z0 + 0.86, 0.43, 8, p)
    b.box((0.58, -0.55, z0 + 0.93), (0.42, 0.52, 0.26), p["a"], 0.03)
    b.box((0.58, -0.82, z0 + 0.94), (0.30, 0.02, 0.15), p["g"])
    b.disc((0.10, 0.05, z0 + 0.98), 0.15, 0.36, p["a"], "z", 14, bevel=0.02)
    b.box((0.10, -0.09, z0 + 1.03), (0.16, 0.06, 0.16), p["g"], 0.01)
    machinegun(b, -0.55, -0.05, z0 + 1.10, p)
    b.box((0, 1.1, z0 + 0.82), (1.5, 0.9, 0.05), p["a"], 0.015)
    # gun
    b.part = 2
    g = z0 + 0.36
    b.box((0, -1.55, g), (0.62, 0.62, 0.56), p["a"], 0.05)
    b.box((0, -1.98, g), (0.40, 0.36, 0.40), p["a"], 0.05)
    b.tube([(0, -2.0, g), (0, -2.7, g)], [0.155, 0.12], p["a"], 14)
    b.tube([(0, -2.7, g), (0, -4.10, g), (0, -4.12, g), (0, -4.80, g), (0, -4.82, g), (0, -7.05, g)], [0.105, 0.098, 0.135, 0.135, 0.092, 0.082], p["a"], 14)
    b.disc((0, -7.02, g), 0.098, 0.12, p["a"], "y", 14, bevel=0.01)
    b.disc((0, -7.09, g), 0.060, 0.02, p["b"], "y", 14)
    b.part = 0
    b.pivot = (0, 0.0, z0), (0, -1.45, g), (0, -7.1, g)
    return b


# ---- theirs: a low eastern tank, round turret under reactive armour ---------------------------


def hull_theirs(b, p):
    """The hull and running gear of theirs."""
    x, w = 1.40, 0.56
    b.prism([(-3.20, 0.92), (-2.85, 0.45), (3.00, 0.45), (3.25, 0.85), (3.25, 1.05), (-3.20, 1.05)], "x", -1.06, 1.06, p["a"], 0.02)
    b.prism([(-3.30, 1.00), (-1.55, 1.38), (3.32, 1.42), (3.32, 0.98)], "x", -1.72, 1.72, p["a"], 0.02)
    b.box((0, 2.35, 1.45), (2.3, 1.7, 0.08), p["a"], 0.02)
    b.box((0, 2.85, 1.50), (2.1, 0.55, 0.05), p["b"])
    for j in range(7):
        b.box((0, 2.63 + 0.075 * j, 1.53), (2.1, 0.03, 0.03), p["a"], 0, (30, 0, 0))
    for i in range(6):  # bricks on the glacis, two rows, a V left for the driver
        for j in range(2):
            b.box((-0.98 + 0.39 * i, -2.30 - 0.44 * j, 1.30 - 0.095 * j), (0.36, 0.41, 0.10), p["a"], 0.018, (-12.3, 0, 0))
    for s in (1, -1):
        for j in range(4):
            b.box((s * 1.79, -2.45 + 0.78 * j, 1.02), (0.10, 0.75, 0.44), p["a"], 0.018)
            for q in range(2):
                b.box((s * 1.85, -2.64 + 0.78 * j + 0.37 * q, 1.02), (0.05, 0.34, 0.38), p["a"], 0.012)
        for j in range(3):
            b.box((s * 1.76, 0.75 + 0.92 * j, 1.00), (0.03, 0.90, 0.40), p["b"], 0.008)
        b.box((s * 1.45, 0.6, 1.52), (0.45, 1.5, 0.20), p["a"], 0.02)
        b.box((s * 1.45, 2.3, 1.52), (0.42, 1.1, 0.18), p["o"], 0.02)
        b.tube([(s * 0.75 - 0.42, 3.52, 1.42), (s * 0.75 - 0.40, 3.52, 1.42), (s * 0.75 + 0.40, 3.52, 1.42), (s * 0.75 + 0.42, 3.52, 1.42)], [0.25, 0.27, 0.27, 0.25], p["a"], 16)
    lights(b, 1.05, -2.98, 1.22, p)
    b.tube([(-1.5, 3.42, 1.02), (1.5, 3.42, 1.02)], 0.11, p["x"], 9)  # the unditching log
    b.box((-1.78, 1.6, 1.25), (0.16, 0.55, 0.20), p["s"], 0.02)  # exhaust, on the left
    for i in range(6):
        wheel(b, i, x, -2.22 + 0.86 * i, 0.42, 0.375, w, p)
    wheel(b, 6, x, -2.98, 0.68, 0.27, w, p)
    sprocket(b, 7, x, 2.92, 0.68, 0.30, w, p)
    for s in (1, -1):
        track(b, s * x, w, [(-2.98, 0.68, 0.30), (-1.0, 0.84, 0.17), (1.0, 0.84, 0.17), (2.92, 0.68, 0.31), (2.08, 0.42, 0.385), (-2.22, 0.42, 0.385)], p["t"], 0.145)


def tank_theirs():
    b = start()
    p = paints("474c36", None, None)
    p["k"] = Surface("mark", "8f8d85", 0.85)
    hull_theirs(b, p)
    b.part = 1
    z0 = 1.42
    ring_ = lambda r, z, q=1.0, fy=0.0: [(math.cos(a) * r * 1.02, math.sin(a) * r * q + fy, z) for a in (2 * math.pi * i / 28 for i in range(28))]
    b.loft([ring_(1.10, z0 - 0.06), ring_(1.42, z0 + 0.10, 1.0, -0.1), ring_(1.45, z0 + 0.25, 1.0, -0.1), ring_(1.25, z0 + 0.52, 0.98, -0.05), ring_(0.92, z0 + 0.70, 0.98), ring_(0.4, z0 + 0.74)], p["a"])
    for s in (1, -1):  # wedge bricks round the front
        for i in range(5):
            a = math.radians(-90 + s * (24 + 21 * i))
            c = (math.cos(a) * 1.44, math.sin(a) * 1.44 - 0.10, z0 + 0.30)
            b.box(c, (0.40, 0.50, 0.17), p["a"], 0.02, (-20, 0, math.degrees(a) + 90))
            c = (math.cos(a) * 1.40, math.sin(a) * 1.40 - 0.10, z0 + 0.10)
            b.box(c, (0.38, 0.46, 0.15), p["a"], 0.02, (24, 0, math.degrees(a) + 90))
        for i in range(3):
            for j in range(2):
                b.box((s * (0.42 + 0.29 * j), -0.62 + 0.36 * i, z0 + 0.71 - 0.07 * j), (0.27, 0.33, 0.08), p["a"], 0.012, (0, s * 14, 0))
        for j in range(4):
            b.tube([(s * 1.40, 0.10 + 0.15 * j, z0 + 0.36), (s * 1.56, -0.02 + 0.15 * j, z0 + 0.50)], 0.045, p["s"], 8)
        b.box((s * 0.42, -1.42, z0 + 0.52), (0.28, 0.24, 0.26), p["b"], 0.02)
    b.box((0, 1.52, z0 + 0.26), (1.9, 0.44, 0.40), p["o"], 0.03)
    b.box((1.22, 0.98, z0 + 0.26), (0.42, 0.75, 0.40), p["a"], 0.03, (0, 0, -36))
    b.box((-1.22, 0.98, z0 + 0.26), (0.42, 0.75, 0.40), p["a"], 0.03, (0, 0, 36))
    b.tube([(-0.95, 1.80, z0 + 0.34), (-0.92, 1.80, z0 + 0.34), (0.92, 1.80, z0 + 0.34), (0.95, 1.80, z0 + 0.34)], [0.10, 0.13, 0.13, 0.10], p["c"], 10)
    b.disc((0.52, 0.30, z0 + 0.80), 0.42, 0.16, p["a"], "z", 20, bevel=0.03)
    hatch(b, 0.52, 0.32, z0 + 0.90, 0.32, p)
    hatch(b, -0.52, 0.30, z0 + 0.76, 0.33, p)
    machinegun(b, 0.52, -0.10, z0 + 1.10, p)
    b.box((-0.45, -0.72, z0 + 0.80), (0.34, 0.42, 0.26), p["a"], 0.03)
    b.box((-0.45, -0.94, z0 + 0.81), (0.22, 0.02, 0.14), p["g"])
    antenna(b, -0.75, 0.95, z0 + 0.60, 2.0, p)
    b.part = 2
    g = z0 + 0.28
    b.box((0, -1.42, g), (0.42, 0.40, 0.42), p["c"], 0.08, None, None, 2, True)
    b.tube([(0, -1.5, g), (0, -2.6, g), (0, -2.62, g), (0, -3.85, g), (0, -3.86, g), (0, -4.40, g), (0, -4.42, g), (0, -6.35, g)], [0.115, 0.11, 0.098, 0.098, 0.145, 0.145, 0.092, 0.080], p["a"], 14)
    b.disc((0, -6.38, g), 0.062, 0.02, p["b"], "y", 14)
    b.part = 0
    b.pivot = (0, 0, z0), (0, -1.30, g), (0, -6.4, g)
    return b


# ---- ours: a tracked infantry carrier with a cannon turret ------------------------------------


def ifv_ours():
    b = start()
    p = paints("4d5540", "2c2c27", "5f4a35")
    x, w = 1.28, 0.50
    b.prism([(-2.95, 1.00), (-2.55, 0.48), (3.00, 0.48), (3.15, 1.0), (3.15, 1.1), (-2.95, 1.1)], "x", -1.0, 1.0, p["a"], 0.02)
    b.prism([(-3.20, 1.08), (-1.30, 1.72), (-0.6, 1.86), (3.18, 1.92), (3.25, 1.0), (-3.0, 0.98)], "x", -1.52, 1.52, p["a"], 0.03)
    b.box((0, 3.25, 1.35), (1.35, 0.12, 1.05), p["a"], 0.03)  # rear door
    b.box((0.55, 3.33, 1.4), (0.05, 0.05, 0.3), p["s"], 0.01)
    for s in (1, -1):
        for j in range(5):  # bolted side armour
            b.box((s * 1.60, -2.05 + 1.10 * j, 1.46), (0.13, 1.06, 0.62), p["a"], 0.025)
            for q in (-0.42, 0.42):
                b.disc((s * 1.672, -2.05 + 1.10 * j + q, 1.68), 0.028, 0.02, p["s"], "x", 6)
        for j in range(5):
            b.box((s * 1.58, -2.1 + 1.08 * j, 0.96), (0.03, 1.05, 0.34), p["b"], 0.006)
        b.box((s * 1.18, 3.38, 1.45), (0.62, 0.28, 0.75), p["a"], 0.03)
        b.box((s * 1.18, 3.60, 1.75), (0.56, 0.20, 0.26), p["c"], 0.05, None, None, 2, True)
        b.box((s * 1.38, -2.98, 0.98), (0.46, 0.04, 0.22), p["b"], 0.008)
    lights(b, 1.12, -2.72, 1.32, p)
    b.box((-0.72, -1.45, 1.70), (0.90, 1.05, 0.05), p["a"], 0.015, (-14, 0, 0))
    for j in range(8):
        b.box((-0.72, -1.88 + 0.12 * j, 1.62 + 0.030 * j), (0.80, 0.035, 0.03), p["b"], 0, (-14, 0, 0))
    hatch(b, 0.80, -1.05, 1.83, 0.30, p)
    b.box((0, 2.2, 1.94), (2.3, 1.5, 0.05), p["a"], 0.015)
    for s in (1, -1):
        b.box((s * 0.55, 2.2, 1.98), (1.0, 1.35, 0.05), p["a"], 0.02)
        antenna(b, s * 1.35, 2.95, 1.92, 1.7, p)
    b.box((0.95, 1.05, 1.98), (0.5, 0.5, 0.18), p["c"], 0.06, None, None, 2, True)
    for i in range(7):
        wheel(b, i, x, -2.12 + 0.70 * i, 0.38, 0.31, w, p)
    wheel(b, 7, x, 2.78, 0.66, 0.26, w, p)
    sprocket(b, 8, x, -2.70, 0.72, 0.29, w, p)
    for s in (1, -1):
        track(b, s * x, w, [(-2.70, 0.72, 0.30), (-1.0, 0.74, 0.17), (1.0, 0.74, 0.17), (2.78, 0.66, 0.29), (2.08, 0.38, 0.32), (-2.12, 0.38, 0.32)], p["t"], 0.14, 0.05)
    b.part = 1
    z0, y = 1.93, 0.15
    b.disc((0, y, z0), 0.92, 0.12, p["a"], "z", 26)
    plan = [(-0.52, -1.10), (0.52, -1.10), (1.05, -0.62), (1.08, 0.80), (0.78, 1.22), (-0.78, 1.22), (-1.08, 0.80), (-1.05, -0.62)]
    top = [(-0.46, -0.88), (0.46, -0.88), (0.86, -0.50), (0.88, 0.74), (0.66, 1.10), (-0.66, 1.10), (-0.88, 0.74), (-0.86, -0.50)]
    b.loft([[(X, Y + y, z0 + 0.03) for X, Y in plan], [(X * 1.02, Y * 1.02 + y, z0 + 0.32) for X, Y in plan], [(X, Y + y, z0 + 0.66) for X, Y in top]], p["a"], True, False)
    hatch(b, 0.42, 0.45, z0 + 0.70, 0.28, p)
    hatch(b, -0.42, 0.45, z0 + 0.70, 0.28, p)
    scopes(b, 0.42, 0.45, z0 + 0.71, 0.36, 7, p)
    b.box((-0.46, -0.35, z0 + 0.79), (0.36, 0.44, 0.24), p["a"], 0.03)
    b.box((-0.46, -0.58, z0 + 0.80), (0.24, 0.02, 0.14), p["g"])
    for s in (1, -1):
        for j in range(3):
            b.tube([(s * 1.04, -0.35 + 0.15 * j, z0 + 0.40), (s * 1.20, -0.46 + 0.15 * j, z0 + 0.54)], 0.040, p["s"], 8)
    b.box((1.14, 0.45, z0 + 0.42), (0.18, 0.95, 0.40), p["a"], 0.03)
    rack(b, (-0.75, 1.25, z0 + 0.08), (0.75, 1.68, z0 + 0.50), p)
    stow(b, ((-0.70, 1.30, z0 + 0.10), (0.70, 1.62, z0 + 0.46)), p, 8)
    b.part = 2
    g = z0 + 0.34
    b.box((0, -1.02, g), (0.36, 0.40, 0.38), p["a"], 0.04)
    b.tube([(0, -1.15, g), (0, -1.75, g), (0, -1.76, g), (0, -3.30, g)], [0.075, 0.062, 0.044, 0.040], p["s"], 12)
    b.tube([(0, -3.28, g), (0, -3.52, g)], 0.062, p["s"], 12)
    b.part = 0
    b.pivot = (0, y, z0), (0, -0.95, g), (0, -3.55, g)
    return b


# ---- theirs: a low carrier with a sharp bow and a small turret --------------------------------


def carrier_theirs(b, p):
    """The hull and running gear of their carrier."""
    x, w = 1.30, 0.34
    b.prism([(-2.75, 0.95), (-2.35, 0.42), (2.85, 0.42), (3.0, 0.95), (3.0, 1.1), (-2.75, 1.1)], "x", -1.10, 1.10, p["a"], 0.02)
    b.prism([(-3.35, 1.02), (-1.30, 1.48), (3.12, 1.56), (3.18, 0.98), (-3.0, 0.86)], "x", -1.30, 1.30, p["a"], 0.025)
    for s in (1, -1):
        b.prism([(-3.05, 1.00), (-1.6, 1.32), (3.10, 1.36), (3.10, 0.98), (-2.9, 0.92)], "x", s * 1.30, s * 1.58, p["a"], 0.02)
        for j in range(5):
            b.box((s * 1.59, -2.0 + 1.05 * j, 0.98), (0.03, 1.02, 0.26), p["a"], 0.008)
        b.box((s * 0.62, 3.20, 1.12), (0.98, 0.16, 0.85), p["a"], 0.05)
        for j in range(3):
            b.disc((s * 1.31, 0.85 + 0.75 * j, 1.44), 0.05, 0.04, p["b"], "x", 8)
        b.box((s * 0.60, 2.0, 1.585), (0.85, 1.25, 0.05), p["a"], 0.02)
    for j in range(7):  # ribs of the bow plate
        b.box((0, -2.75 + 0.17 * j, 1.18 + 0.038 * j), (2.35, 0.04, 0.05), p["a"], 0.008, (-12.6, 0, 0))
    lights(b, 1.10, -2.25, 1.40, p)
    hatch(b, -0.75, -1.25, 1.52, 0.28, p)
    hatch(b, -0.75, -0.55, 1.53, 0.28, p)
    b.box((0.75, -1.0, 1.52), (0.8, 0.95, 0.06), p["b"], 0.01)
    for j in range(7):
        b.box((0.75, -1.40 + 0.13 * j, 1.56), (0.78, 0.04, 0.03), p["a"], 0, (25, 0, 0))
    b.tube([(-1.0, 3.35, 1.45), (1.0, 3.35, 1.45)], 0.10, p["x"], 8)
    for i in range(6):
        wheel(b, i, x, -2.02 + 0.80 * i, 0.38, 0.315, w, p)
    wheel(b, 6, x, 2.68, 0.66, 0.24, w, p)
    sprocket(b, 7, x, -2.62, 0.70, 0.27, w, p)
    for s in (1, -1):
        track(b, s * x, w, [(-2.62, 0.70, 0.28), (-0.9, 0.72, 0.13), (0.9, 0.72, 0.13), (2.68, 0.66, 0.27), (1.98, 0.38, 0.325), (-2.02, 0.38, 0.325)], p["t"], 0.13, 0.045)


def ifv_theirs():
    b = start()
    p = paints("474c36", None, None)
    carrier_theirs(b, p)
    b.part = 1
    z0, y = 1.55, 0.25
    R = lambda r, z, q=1.0: [(math.cos(a) * r, y + math.sin(a) * r * q, z) for a in (2 * math.pi * i / 24 for i in range(24))]
    b.loft([R(0.95, z0 - 0.02), R(1.02, z0 + 0.08), R(0.86, z0 + 0.42), R(0.74, z0 + 0.50), R(0.2, z0 + 0.52)], p["a"])
    hatch(b, 0.36, 0.42, z0 + 0.55, 0.27, p)
    hatch(b, -0.36, 0.42, z0 + 0.54, 0.25, p)
    scopes(b, 0.36, 0.42, z0 + 0.54, 0.33, 6, p)
    b.box((0, 0.05, z0 + 0.62), (0.12, 0.35, 0.18), p["a"], 0.02)
    b.tube([(0, 0.65, z0 + 0.80), (0, -0.55, z0 + 0.84)], 0.075, p["o"], 10)  # the missile's tube
    for s in (1, -1):
        for j in range(3):
            b.tube([(s * 0.90, -0.10 + 0.14 * j, z0 + 0.30), (s * 1.06, -0.20 + 0.14 * j, z0 + 0.43)], 0.038, p["s"], 8)
        b.disc((s * 0.36, -0.55, z0 + 0.42), 0.09, 0.12, p["b"], "y", 10)
    antenna(b, -0.55, 0.85, z0 + 0.45, 1.8, p)
    b.part = 2
    g = z0 + 0.27
    b.box((0, -0.75, g), (0.30, 0.34, 0.28), p["a"], 0.05)
    b.tube([(0, -0.85, g), (0, -1.35, g), (0, -1.36, g), (0, -3.00, g)], [0.060, 0.050, 0.030, 0.027], p["s"], 10)
    b.tube([(0, -2.98, g), (0, -3.20, g)], 0.045, p["s"], 10)
    b.part = 0
    b.pivot = (0, y, z0), (0, -0.65, g), (0, -3.2, g)
    return b


# ---- the supply lorry --------------------------------------------------------------------------


def lorry():
    b = start()
    p = paints("4d5540", "2c2c27", "5f4a35", scale=1.3)
    b.box((0, 0.3, 0.98), (0.86, 7.2, 0.24), p["s"], 0.02)
    # cab over the engine
    b.prism([(-3.78, 0.86), (-3.82, 1.55), (-3.58, 2.52), (-3.35, 2.66), (-2.10, 2.66), (-1.98, 2.50), (-1.98, 0.95)], "x", -1.22, 1.22, p["a"], 0.05, 2)
    b.prism([(-3.835, 1.62), (-3.625, 2.45), (-3.60, 2.45), (-3.81, 1.62)], "x", -1.08, 1.08, p["g"])
    b.box((0, -3.87, 1.28), (1.7, 0.05, 0.42), p["b"], 0.01)
    for j in range(5):
        b.box((0, -3.90, 1.13 + 0.075 * j), (1.66, 0.04, 0.03), p["a"])
    b.box((0, -3.92, 0.76), (2.45, 0.22, 0.30), p["a"], 0.03)
    for s in (1, -1):
        b.prism([(-3.52, 1.72), (-3.36, 2.42), (-2.46, 2.42), (-2.46, 1.72)], "x", s * 1.215, s * 1.232, p["g"])
        b.box((s * 0.95, -4.04, 0.80), (0.30, 0.03, 0.15), p["g"], 0.01)
        b.box((s * 1.42, -3.72, 2.05), (0.07, 0.10, 0.42), p["b"], 0.02)
        b.tube([(s * 1.2, -3.68, 2.35), (s * 1.42, -3.72, 2.25)], 0.014, p["s"], 5)
        b.box((s * 1.18, -1.62, 1.10), (0.42, 0.55, 0.50), p["a"], 0.03)
        b.box((s * 0.98, 0.35, 0.86), (0.42, 1.15, 0.48), p["a"], 0.05)
        b.prism([(-3.72, 0.98), (-3.45, 1.28), (-2.55, 1.28), (-2.28, 0.98), (-2.34, 0.96), (-2.60, 1.20), (-3.40, 1.20), (-3.66, 0.96)], "x", s * 0.86, s * 1.25, p["b"])
    # bed and tilt
    b.box((0, 1.35, 1.22), (2.46, 5.0, 0.14), p["a"], 0.02)
    for s in (1, -1):
        for j in range(4):
            b.box((s * 1.225, -0.50 + 1.24 * j, 1.52), (0.05, 1.20, 0.50), p["a"], 0.015)
    b.box((0, 3.86, 1.52), (2.42, 0.05, 0.50), p["a"], 0.015)
    rows = []
    for j in range(13):
        yy = -1.12 + 4.98 * j / 12
        sag = 0.045 * (0.5 - 0.5 * math.cos(2 * math.pi * j / 3))
        arch = [(-1.24 + sag * 0.6, 1.66), (-1.24 + sag, 2.4), (-1.12 + sag, 2.86 - sag), (-0.75, 3.05 - sag), (0, 3.12 - sag), (0.75, 3.05 - sag), (1.12 - sag, 2.86 - sag), (1.24 - sag, 2.4), (1.24 - sag * 0.6, 1.66)]
        rows.append([(X, yy, Z) for X, Z in arch])
    b.loft(rows, p["c"])
    for i, y in enumerate((-3.0, 1.55, 2.95)):
        b.part = 10 + i
        for s in (1, -1):
            b.disc((s * 1.02, y, 0.62), 0.62, 0.42, p["r"], "x", 24, bevel=0.06)
            b.disc((s * 1.10, y, 0.62), 0.33, 0.30, p["w"], "x", 16, bevel=0.03)
            b.disc((s * 1.26, y, 0.62), 0.12, 0.08, p["s"], "x", 10, bevel=0.01)
        b.part = 0
        b.axles.append((i, y, 0.62, 0.62))
    b.pivot = (0, 0, 0), (0, 0, 0), (0, 0, 0)
    return b


ALL = dict(tank=tank_ours, tank_e=tank_theirs, ifv=ifv_ours, ifv_e=ifv_theirs, lorry=lorry)


def finish(b, ob):
    """The way each track vertex heads, as an attribute."""
    a = ob.data.attributes.new("_run", "FLOAT", "POINT")
    val = [0.0] * len(ob.data.vertices)
    for i, r in b.runs:
        val[i] = r
    a.data.foreach_set("value", val)


def meta(b):
    """In the game's axes: y up, z ahead."""
    f = lambda v: [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]
    more = dict(wide=b.wide) if hasattr(b, "wide") else {}
    return dict(
        **more,
        pitch=round(b.pitch, 4),
        axles=[[k, round(z, 3), round(-y, 3), round(r, 3)] for k, y, z, r in b.axles],
        turret=f(b.pivot[0]),
        gun=f(b.pivot[1]),
        muzzle=f(b.pivot[2]),
    )


def look(path, names, turn=0.7):
    """A quick picture of some of them side by side."""
    import lib

    lib.reset()
    for i, n in enumerate(names):
        b = ALL[n]()
        ob = b.mesh(n)
        print(n, len(ob.data.vertices), sum(len(q.vertices) - 2 for q in ob.data.polygons))
        ob.location = (i * 5.2, 0, 0)
        ob.rotation_euler = (0, 0, turn)
    bpy.ops.mesh.primitive_plane_add(size=200)
    n = len(names)
    m = (n - 1) * 2.6
    lib.picture(path, (m, -13 * max(1, n * 0.62), 5.5), (m, -0.3, 1.2), (900 * min(n, 2), 700), 42 if n > 1 else 50, 20)


if __name__ == "__main__":
    import sys

    look(sys.argv[1], sys.argv[2:])
