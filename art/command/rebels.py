"""What the Rebels drive, at true size: a pickup with a heavy machine gun in its bed, an old lorry
that carries twin anti-aircraft guns, rocket tubes or supplies, and a tracked robot with a charge.
None of it was made for war: car paint and rust, welded plates, planks, sandbags and tarpaulins.
Parts are as in vehicles.py. The game paints whatever has the roughness of CAR in one of several
colours, so the cars here are nearly white.
"""

import math

from lib import Surface
from vehicles import antenna, machinegun, paints, start, stow, track

CAR = 0.55


def rust(base="b9b6ab", mud="5b4b36"):
    p = paints("4a4a42", None, None, mud=mud)
    a = Surface("car", base, CAR, 0.0)
    a.patches("8d8a80", 1.6, 0.48, 0.75, 0.45, detail=5)
    a.patches("6a4a33", 5.5, 0.60, 0.68, 0.85, (1, 1, 0.6), 2.0, 5)
    a.dust("8b7d60", 0.45).low(mud, 1.15, 0.95, 0.30, 5).worn("5d3b27", 0.85, 0.016)
    p["car"] = a
    q = Surface("plate", "4b4640", 0.7, 0.3)
    q.patches("6b4028", 3.2, 0.46, 0.66, 0.85, detail=6).patches("2e2b28", 7, 0.5, 0.7, 0.6).worn("85786a", 0.6, 0.012)
    p["plate"] = q
    s = Surface("sack", "81745a", 0.95)
    s.patches("5f5542", 3, 0.45, 0.65, 0.7).relief(s.noise(60, 2, 0.5), 0.004)
    p["sack"] = s
    b = Surface("tarp", "59604f", 0.95)
    b.patches("767867", 3, 0.5, 0.7, 0.6).relief(b.noise(6, 4, 0.55), 0.05)
    p["tarp"] = b
    for k, c in (("skin", "a37b60"), ("coat", "4a4636"), ("jeans", "38414c"), ("scarf", "6b6a55"), ("boot", "2a2520")):
        p[k] = Surface(k, c, 0.9)
    p["coat"].patches("33301f", 9, 0.45, 0.65, 0.6)
    p["g"] = Surface("glass", "191e20", 0.42)  # dusty: it does not mirror the sky
    p["g"].patches("3b3c37", 5, 0.5, 0.8, 0.5)
    p["lamp"] = Surface("lamp", "6a2f28", 0.5)
    p["lamp"].patches("4c2b22", 6, 0.5, 0.7, 0.8)
    return p


def arch(y, z, r, n=9):
    """The cut over a wheel, from the front of it to the back, for an outline that runs backwards."""
    return [(y - math.cos(math.pi * i / n) * r, z + math.sin(math.pi * i / n) * r) for i in range(n + 1)]


def tyre(b, k, x, y, r, w, p, dual=False):
    b.part = 10 + k
    for s in (1, -1):
        for o in (-0.6, 0.6) if dual else (0,):
            c = s * (x + o * w)
            b.tube([(c - w / 2, y, r), (c - w * 0.36, y, r), (c + w * 0.36, y, r), (c + w / 2, y, r)], [r * 0.90, r, r, r * 0.90], p["r"], 20)
        e = s * (x + (0.6 * w if dual else 0) + w * 0.5)
        b.disc((e - s * 0.02, y, r), r * 0.60, 0.05, p["car"], "x", 16, bevel=0.012)
        b.disc((e, y, r), r * 0.24, 0.06, p["s"], "x", 10, bevel=0.01)
        for j in range(5):
            a = j * math.tau / 5
            b.disc((e + s * 0.012, y + math.cos(a) * r * 0.40, r + math.sin(a) * r * 0.40), r * 0.06, 0.02, p["b"], "x", 6)
    b.part = 0
    b.axles.append((k, y, r, r))


def sacks(b, x0, x1, y, z, rows, p, along="x", seed=1):
    """A low wall of filled sacks, laid like bricks."""
    import random

    q = random.Random(seed)
    for j in range(rows):
        n = max(1, round((x1 - x0) / 0.46))
        for i in range(n + (j % 2)):
            c = x0 + (i + (0.5 if j % 2 == 0 else 0)) * (x1 - x0) / n
            c = min(x1 - 0.12, max(x0 + 0.12, c))
            at = (c, y + q.uniform(-0.02, 0.02), z + 0.09 + 0.165 * j)
            if along == "y":
                at = (at[1], at[0], at[2])
            size = (0.44, 0.25, 0.18) if along == "x" else (0.25, 0.44, 0.18)
            b.box(at, size, p["sack"], 0.06, (0, q.uniform(-4, 4), q.uniform(-7, 7)), None, 2, True)


def person(b, x, y, z, p, turn=0.0, lean=0.12, hands=None, seated=False, cap="scarf", coat="coat"):
    """Somebody at a gun: feet at z, facing -y (turned by `turn`), hands where the grips are."""
    c, s = math.cos(turn), math.sin(turn)

    def at(u, v, w):
        return (x + u * c - v * s, y + u * s + v * c, z + w)

    hip = 0.46 if seated else 0.92
    for q in (1, -1):
        if seated:
            leg = [at(q * 0.10, 0.02, hip), at(q * 0.15, -0.42, hip + 0.03), at(q * 0.15, -0.50, 0.08)]
        else:
            leg = [at(q * 0.09, 0.04, hip), at(q * 0.14, -0.04, 0.50), at(q * 0.16, 0.06, 0.08)]
        b.tube(leg, [0.105, 0.078, 0.058], p["jeans"], 8)
        f = leg[2]
        b.box((f[0] + 0.05 * s, f[1] - 0.05 * c, f[2] - 0.03), (0.11, 0.27, 0.11), p["boot"], 0.03, (0, 0, math.degrees(turn)), None, 1, True)
    chest = hip + 0.36
    b.tube(
        [at(0, 0.03, hip - 0.06), at(0, 0.02, hip + 0.12), at(0, -lean * 0.6, chest), at(0, -lean, chest + 0.17), at(0, -lean, chest + 0.24)],
        [0.155, 0.165, 0.195, 0.165, 0.07],
        p[coat],
        10,
        squash=0.78,
    )
    b.box(at(0, -lean * 0.6 - 0.13, chest - 0.06), (0.30, 0.10, 0.26), p["o"], 0.03, (0, 0, math.degrees(turn)), None, 1, True)
    neck = chest + 0.24
    for q in (1, -1):
        h = hands[0 if q > 0 else 1] if hands else at(q * 0.14, -0.46, chest - 0.02)
        a = at(q * 0.205, -lean, chest + 0.13)
        m = tuple((a[i] + h[i]) / 2 for i in range(3))
        out = at(q * 0.10, 0.06, 0)
        e = (m[0] + out[0] - x, m[1] + out[1] - y, m[2] - 0.13)
        b.tube([a, e, h], [0.068, 0.052, 0.04], p[coat], 7)
        b.tube([h, (h[0], h[1] - 0.05, h[2])], [0.045, 0.035], p["skin"], 6)
    o = at(0, -lean - 0.03, neck + 0.13)
    b.tube([(o[0], o[1], o[2] - 0.13), (o[0], o[1], o[2] - 0.07), o, (o[0], o[1], o[2] + 0.09), (o[0], o[1], o[2] + 0.125)], [0.058, 0.082, 0.098, 0.078, 0.03], p["skin"], 9)
    b.tube([(o[0], o[1], o[2] + 0.0), (o[0], o[1], o[2] + 0.05), (o[0], o[1], o[2] + 0.12), (o[0], o[1], o[2] + 0.145)], [0.104, 0.112, 0.092, 0.03], p[cap], 9)
    b.tube([(o[0], o[1], o[2] - 0.15), (o[0], o[1], o[2] - 0.09), (o[0], o[1], o[2] - 0.05)], [0.10, 0.112, 0.085], p["scarf"], 9)


def heavy_gun(b, y, g, p):
    """A heavy machine gun with a cooling jacket of rings, its drum of rounds and its grips."""
    b.box((0, y, g), (0.15, 0.78, 0.18), p["s"], 0.02)
    b.box((0, y - 0.02, g + 0.10), (0.10, 0.50, 0.05), p["b"], 0.01)
    b.tube([(0, y - 0.36, g + 0.02), (0, y - 1.62, g + 0.02)], [0.030, 0.024], p["s"], 8)
    for i in range(8):
        b.disc((0, y - 0.44 - 0.075 * i, g + 0.02), 0.052, 0.028, p["s"], "y", 9)
    b.tube([(0, y - 1.58, g + 0.02), (0, y - 1.62, g + 0.02), (0, y - 1.74, g + 0.02)], [0.03, 0.058, 0.042], p["s"], 8)
    b.box((0.24, y - 0.02, g - 0.02), (0.26, 0.36, 0.30), p["o"], 0.02)
    b.box((0.12, y - 0.02, g + 0.06), (0.10, 0.14, 0.05), p["s"], 0.01)
    for s in (1, -1):
        b.tube([(s * 0.06, y + 0.38, g - 0.02), (s * 0.13, y + 0.50, g - 0.04), (s * 0.13, y + 0.52, g + 0.10)], 0.017, p["s"], 6)


def pickup():
    b = start()
    p = rust()
    a = p["car"]
    f, r = -1.62, 1.50
    # nose, doors and cab floor in one piece, the wheels cut out of it
    b.prism(
        [(-2.52, 0.50), (-2.62, 0.62), (-2.62, 0.90), (-2.54, 1.02), (-2.36, 1.07), (-1.12, 1.17), (0.84, 1.17), (0.84, 0.42), (-1.10, 0.42)]
        + arch(f, 0.42, 0.47)[::-1],
        "x",
        -0.89,
        0.89,
        a,
        0.03,
        2,
    )
    b.box((0, -0.1, 0.50), (1.5, 4.4, 0.20), p["b"], 0.02)
    # the cab
    def ring(z, half, y0, y1, cut=0.10):
        return [(-half + cut, y0, z), (half - cut, y0, z), (half, y0 + cut * 1.4, z), (half, y1 - cut, z), (half - cut, y1, z), (-half + cut, y1, z), (-half, y1 - cut, z), (-half, y0 + cut * 1.4, z)]

    b.loft([ring(1.14, 0.86, -1.16, 0.80), ring(1.42, 0.80, -0.80, 0.77), ring(1.68, 0.73, -0.46, 0.72), ring(1.74, 0.66, -0.34, 0.64)], a, True, False)
    g = p["g"]
    b.prism([(-1.125, 1.20), (-0.535, 1.635), (-0.565, 1.665), (-1.155, 1.23)], "x", -0.66, 0.66, g)
    b.prism([(0.745, 1.28), (0.72, 1.60), (0.765, 1.60), (0.80, 1.28)], "x", -0.58, 0.58, g)
    for s in (1, -1):
        for y0, y1, t0, t1 in ((-0.86, -0.17, -0.46, -0.17), (-0.09, 0.66, -0.09, 0.62)):
            v = [(s * 0.862, y0, 1.21), (s * 0.862, y1, 1.21), (s * 0.755, t1, 1.63), (s * 0.755, t0, 1.63)]
            b.loft([v, [(X - s * 0.05, Y, Z) for X, Y, Z in v]], g, True, False)
        b.box((s * 0.895, -0.13, 0.80), (0.012, 0.02, 0.66), p["b"])
        b.box((s * 0.895, -1.02, 0.80), (0.012, 0.02, 0.62), p["b"])
        for y in (-0.25, 0.55):
            b.box((s * 0.905, y, 1.07), (0.03, 0.14, 0.035), p["b"], 0.008)
        b.box((s * 1.02, -0.92, 1.24), (0.20, 0.09, 0.15), p["b"], 0.02)
        b.box((s * 0.70, -2.60, 0.84), (0.30, 0.06, 0.15), g, 0.015)
        b.box((s * 0.80, 2.60, 0.92), (0.10, 0.03, 0.26), p["lamp"], 0.01)
        b.box((s * 0.90, -0.16, 0.42), (0.16, 1.7, 0.05), p["s"], 0.015)
        # the bed's sides, with the arch, and its rim
        side = [(0.88, 0.50), (0.88, 1.17), (2.56, 1.17), (2.60, 0.66), (2.52, 0.50)] + arch(r, 0.44, 0.47)[::-1]
        b.prism(side, "x", min(s * 0.80, s * 0.89), max(s * 0.80, s * 0.89), a, 0.012)
        b.tube([(s * 0.85, 0.90, 1.19), (s * 0.85, 2.56, 1.19)], 0.03, p["b"], 6)
        b.box((s * 0.69, r, 0.84), (0.24, 0.94, 0.20), p["b"], 0.03)
    # welded plates over the grille, with slits, and the bumper
    b.box((0, -2.64, 0.85), (1.10, 0.04, 0.30), p["b"], 0.01)
    b.box((0.02, -2.675, 0.86), (1.16, 0.03, 0.13), p["plate"], 0.004, (6, 0, 0.6))
    b.box((-0.02, -2.67, 0.71), (1.12, 0.03, 0.12), p["plate"], 0.004, (-4, 0, -0.7))
    b.tube([(-0.86, -2.62, 0.55), (-0.70, -2.76, 0.56), (0.70, -2.76, 0.56), (0.86, -2.62, 0.55)], 0.055, p["s"], 7)
    b.prism([(-0.95, 1.31), (-0.545, 1.625), (-0.575, 1.665), (-0.99, 1.34)], "x", 0.02, 0.64, p["plate"])
    b.box((0, 1.72, 0.76), (1.60, 1.70, 0.05), p["s"], 0.0)
    b.box((0, 2.585, 0.90), (1.62, 0.06, 0.52), a, 0.012)
    # bedding and boxes on the roof, cans, and sacks round the gun
    for y in (-0.22, 0.52):
        b.tube([(-0.66, y, 1.77), (0.66, y, 1.77)], 0.016, p["s"], 5)
    stow(b, ((-0.60, -0.24, 1.78), (0.58, 0.52, 2.02)), p, 4)
    sacks(b, -0.74, 0.74, 0.98, 0.79, 3, p, "x", 3)
    for j in range(2):
        b.box((-0.60 + 0.20 * j, 2.42, 1.00), (0.17, 0.26, 0.42), p["o"], 0.03)
    b.tube([(-0.62, 2.62, 0.72), (-0.2, 2.66, 0.60), (0.34, 2.63, 0.70)], 0.022, p["x"], 5)
    antenna(b, 0.80, 0.86, 1.18, 1.9, p)
    for k, y in ((0, f), (1, r)):
        tyre(b, k, 0.765, y, 0.385, 0.25, p)
    # the gun on its post, its shield, and the man at it
    b.part = 1
    y0, z0 = 1.52, 0.80
    for i in range(3):
        q = i * math.tau / 3 + 0.5
        b.tube([(math.sin(q) * 0.42, y0 + math.cos(q) * 0.42, z0), (0, y0, z0 + 0.42)], 0.028, p["s"], 6)
    b.tube([(0, y0, z0 + 0.30), (0, y0, z0 + 0.92)], 0.045, p["s"], 8)
    gz = z0 + 1.08
    b.box((0, y0, gz - 0.13), (0.20, 0.18, 0.10), p["s"], 0.015)
    for s in (1, -1):
        v = [(s * 0.09, y0 - 0.52, gz - 0.34), (s * 0.52, y0 - 0.36, gz - 0.30), (s * 0.50, y0 - 0.33, gz + 0.36), (s * 0.09, y0 - 0.48, gz + 0.42)]
        b.loft([v, [(X, Y - 0.018, Z) for X, Y, Z in v]], p["plate"], True, False)
    person(b, 0.02, y0 + 0.78, z0, p, 0, 0.14, ((0.13, y0 + 0.53, gz + 0.03), (-0.13, y0 + 0.53, gz + 0.03)))
    b.part = 2
    heavy_gun(b, y0, gz, p)
    b.part = 0
    b.pivot = (0, y0, z0), (0, y0, gz), (0, y0 - 1.75, gz + 0.02)
    return b


def old_lorry(b, p):
    """A bonneted lorry from a farm or a quarry, on three axles: everything ahead of the bed."""
    a = p["car"]
    axles = (-2.35, 1.35, 2.62)
    for s in (1, -1):
        b.box((s * 0.42, 0.35, 0.92), (0.12, 7.0, 0.22), p["s"], 0.01)
    for y in (-2.9, -0.6, 1.0, 2.0, 3.6):
        b.box((0, y, 0.92), (0.86, 0.10, 0.18), p["s"], 0.0)
    # bonnet
    def nose(y, half, low, high):
        return [(-half, y, low), (-half, y, high - 0.16), (-half * 0.72, y, high), (half * 0.72, y, high), (half, y, high - 0.16), (half, y, low)]

    b.loft([nose(-3.30, 0.50, 0.98, 1.60), nose(-3.22, 0.55, 0.96, 1.68), nose(-1.70, 0.74, 1.0, 1.86)], a, True, False)
    b.box((0, -3.32, 1.28), (0.82, 0.05, 0.50), p["b"], 0.01)
    for j in range(7):
        b.box((-0.36 + 0.12 * j, -3.35, 1.28), (0.035, 0.03, 0.50), a, 0.0)
    # mudguards
    for s in (1, -1):
        o = arch(axles[0], 0.62, 0.72, 10)
        i = arch(axles[0], 0.62, 0.66, 10)
        for u, v in zip(range(10), range(1, 11)):
            q = [(o[u][0], o[u][1]), (o[v][0], o[v][1]), (i[v][0], i[v][1]), (i[u][0], i[u][1])]
            b.prism(q, "x", min(s * 0.62, s * 1.18), max(s * 0.62, s * 1.18), a)
        b.disc((s * 0.84, -3.12, 1.36), 0.12, 0.16, a, "y", 14, bevel=0.01)
        b.disc((s * 0.84, -3.205, 1.36), 0.10, 0.015, p["g"], "y", 14)
        b.box((s * 0.98, -1.30, 0.74), (0.36, 0.60, 0.05), p["s"], 0.01)
        b.box((s * 0.98, 0.10, 0.78), (0.44, 0.86, 0.44), p["s"], 0.10, None, None, 3, True)
    b.box((0, -3.52, 0.86), (2.10, 0.14, 0.24), p["s"], 0.03)
    # cab
    b.prism([(-1.72, 1.05), (-1.72, 1.86), (-1.46, 2.52), (-1.32, 2.62), (-0.38, 2.62), (-0.28, 2.52), (-0.28, 1.05)], "x", -1.04, 1.04, a, 0.05, 2)
    b.prism([(-1.735, 1.93), (-1.525, 2.44), (-1.49, 2.44), (-1.70, 1.93)], "x", -0.92, 0.92, p["g"])
    b.box((0, -1.665, 2.18), (0.05, 0.05, 0.62), a, 0.005, (-22, 0, 0))
    b.box((0, -0.265, 2.18), (1.1, 0.03, 0.34), p["g"], 0.01)
    for s in (1, -1):
        b.prism([(-1.58, 1.92), (-1.38, 2.42), (-0.52, 2.42), (-0.52, 1.92)], "x", min(s * 1.035, s * 1.052), max(s * 1.035, s * 1.052), p["g"])
        b.box((s * 1.045, -0.96, 1.48), (0.02, 1.02, 0.78), a, 0.008)
        b.box((s * 1.06, -0.56, 1.72), (0.03, 0.15, 0.035), p["b"], 0.006)
        b.tube([(s * 1.04, -1.60, 2.30), (s * 1.30, -1.72, 2.26), (s * 1.30, -1.72, 1.96)], 0.013, p["s"], 5)
        b.box((s * 1.31, -1.73, 2.10), (0.05, 0.10, 0.30), p["b"], 0.015)
    # a plate hung over half the windscreen and one door
    b.prism([(-1.775, 1.98), (-1.60, 2.42), (-1.57, 2.42), (-1.745, 1.98)], "x", -0.90, -0.04, p["plate"])
    b.box((1.075, -0.98, 1.45), (0.03, 0.92, 0.66), p["plate"], 0.004, (0, 0, 0.8))
    b.box((-1.075, -0.95, 1.50), (0.03, 0.98, 0.62), p["plate"], 0.004, (0, 0, -0.6))
    b.tube([(-1.12, -0.20, 1.0), (-1.12, -0.20, 2.86), (-1.12, -0.12, 2.98)], 0.05, p["s"], 8)
    tyre(b, 0, 0.98, axles[0], 0.56, 0.32, p)
    for k in (1, 2):
        tyre(b, k, 0.90, axles[k], 0.56, 0.27, p, True)
    for s in (1, -1):
        for y in (0.62, 3.36):
            b.box((s * 0.95, y, 0.80), (0.60, 0.02, 0.42), p["r"], 0.0)


def bed(b, p, z=1.32, y0=-0.10, y1=3.95, high=0.42, ends=True):
    """A floor of planks, and drop sides of planks between posts."""
    n = 9
    for i in range(n):
        x = -1.08 + 2.16 * i / (n - 1)
        b.box((x, (y0 + y1) / 2, z - 0.03), (0.235, y1 - y0, 0.05), p["x"], 0.006)
    for y in (y0 + 0.3, (y0 + y1) / 2, y1 - 0.3):
        b.box((0, y, z - 0.12), (2.2, 0.10, 0.13), p["s"], 0.0)
    for s in (1, -1):
        for j in range(3 if high else 0):
            b.box((s * 1.20, (y0 + y1) / 2, z + 0.07 + high / 3 * j), (0.035, y1 - y0, high / 3 - 0.015), p["x"], 0.006, (0, s * 1.5, 0))
        for i in range(5):
            b.box((s * 1.225, y0 + 0.08 + (y1 - y0 - 0.16) * i / 4, z + 0.12), (0.03, 0.07, high + 0.26), p["s"], 0.004)
    if ends:
        for j in range(3):
            b.box((0, y1, z + 0.07 + high / 3 * j), (2.36, 0.035, high / 3 - 0.015), p["x"], 0.006)
        for s in (0.7, -0.7):
            b.box((s, y1 + 0.02, z + 0.12), (0.07, 0.03, high + 0.26), p["s"], 0.004)
    b.box((0, y1 + 0.06, 0.95), (2.0, 0.10, 0.12), p["s"], 0.01)
    for s in (1, -1):
        b.box((s * 0.85, y1 + 0.13, 0.96), (0.26, 0.03, 0.10), p["lamp"], 0.01)


def gun_truck():
    b = start()
    p = rust("a9ada4")
    old_lorry(b, p)
    bed(b, p, high=0.34)
    z = 1.32
    sacks(b, -1.05, 1.05, 0.12, z, 4, p, "x", 5)
    sacks(b, 0.35, 1.25, 1.02, z, 2, p, "y", 6)
    sacks(b, 0.35, 1.25, -1.02, z, 2, p, "y", 7)
    b.box((0.72, 3.62, z + 0.17), (0.62, 0.36, 0.32), p["o"], 0.02)
    b.box((-0.10, 3.66, z + 0.14), (0.62, 0.32, 0.26), p["o"], 0.02)
    b.box((0.70, 3.60, z + 0.45), (0.58, 0.32, 0.24), p["x"], 0.01, (0, 0, 5))
    antenna(b, -0.95, -0.30, 2.62, 1.7, p)
    b.part = 1
    y0 = 2.10
    b.disc((0, y0, z + 0.07), 0.62, 0.10, p["s"], "z", 24)
    for i in range(3):
        q = i * math.tau / 3
        b.tube([(math.sin(q) * 0.5, y0 - math.cos(q) * 0.5, z + 0.08), (math.sin(q) * 0.95, y0 - math.cos(q) * 0.95, z + 0.04)], 0.045, p["o"], 6)
    g = z + 0.92
    for s in (1, -1):
        b.box((s * 0.30, y0, z + 0.52), (0.07, 0.42, 0.88), p["o"], 0.02)
        # rounds in their boxes on either side, and the wheels that turn it
        b.box((s * 0.68, y0 - 0.02, g - 0.02), (0.36, 0.46, 0.34), p["o"], 0.02)
        b.tube([(s * 0.44, y0 + 0.05, g + 0.02), (s * 0.60, y0 + 0.05, g + 0.10)], 0.05, p["s"], 6)
    b.box((0, y0 + 0.62, z + 0.40), (0.86, 0.34, 0.06), p["o"], 0.02)
    b.box((0, y0 + 0.40, z + 0.24), (0.14, 0.60, 0.10), p["o"], 0.0)
    b.box((0, y0 + 0.82, z + 0.62), (0.80, 0.05, 0.36), p["o"], 0.02)
    b.tube([(-0.36, y0 + 0.1, g + 0.10), (-0.36, y0 + 0.24, g + 0.40), (-0.20, y0 + 0.22, g + 0.46)], 0.018, p["s"], 5)
    b.disc((-0.20, y0 + 0.12, g + 0.46), 0.09, 0.02, p["b"], "y", 12)
    person(b, 0.22, y0 + 0.62, z + 0.02, p, 0, 0.10, ((0.30, y0 + 0.24, g - 0.12), (0.14, y0 + 0.24, g - 0.12)), True)
    person(b, -0.24, y0 + 0.62, z + 0.02, p, 0, 0.10, ((-0.16, y0 + 0.24, g - 0.12), (-0.32, y0 + 0.24, g - 0.12)), True, "o", "tarp")
    b.part = 2
    for s in (1, -1):
        x = s * 0.155
        b.box((x, y0 - 0.10, g), (0.17, 1.00, 0.22), p["s"], 0.02)
        b.tube([(x, y0 - 0.60, g + 0.01), (x, y0 - 1.25, g + 0.01), (x, y0 - 1.27, g + 0.01), (x, y0 - 2.45, g + 0.01)], [0.050, 0.044, 0.032, 0.028], p["s"], 8)
        b.tube([(x, y0 - 2.42, g + 0.01), (x, y0 - 2.52, g + 0.01), (x, y0 - 2.72, g + 0.01)], [0.034, 0.072, 0.052], p["s"], 9)
    b.box((0, y0 - 0.55, g - 0.02), (0.42, 0.08, 0.14), p["o"], 0.01)
    b.part = 0
    b.pivot = (0, y0, z), (0, y0, g), (0, y0 - 2.74, g + 0.01)
    return b


def rocket_truck():
    b = start()
    p = rust("8f9a8c")
    old_lorry(b, p)
    bed(b, p, high=0.0)
    z = 1.32
    # the frame that keeps the cab from the flame, spare rockets in their rack
    b.box((0, -0.16, 2.30), (2.0, 0.03, 0.80), p["plate"], 0.004)
    for s in (1, -1):
        b.tube([(s * 0.95, -0.12, z), (s * 0.95, -0.12, 2.72)], 0.03, p["s"], 6)
        for j in range(3):
            q = z + 0.13 + 0.20 * (j // 2)
            x = s * (0.72 + 0.22 * (j % 2))
            b.tube([(x, 0.32, q), (x, 0.50, q), (x, 2.05, q), (x, 2.15, q)], [0.02, 0.075, 0.075, 0.045], p["o"], 8)
        b.box((s * 0.83, 1.2, z + 0.02), (0.60, 0.08, 0.06), p["s"], 0.0)
        # legs to let down at the back, drawn up
        b.tube([(s * 1.05, 3.80, 1.28), (s * 1.10, 3.84, 0.62)], 0.045, p["s"], 7)
        b.disc((s * 1.10, 3.84, 0.60), 0.14, 0.05, p["s"], "z", 10)
    antenna(b, 0.95, -0.40, 2.62, 1.7, p)
    b.part = 1
    y0 = 2.55
    b.disc((0, y0, z + 0.07), 0.72, 0.14, p["s"], "z", 24)
    g = z + 1.02
    for s in (1, -1):
        b.prism([(y0 - 0.45, z + 0.12), (y0 + 0.45, z + 0.12), (y0 + 0.14, g + 0.10), (y0 - 0.14, g + 0.10)], "x", min(s * 0.60, s * 0.66), max(s * 0.60, s * 0.66), p["plate"], 0.008)
        b.tube([(s * 0.45, y0 - 0.55, z + 0.18), (s * 0.45, y0 - 0.95, g + 0.12)], 0.04, p["s"], 7)
    b.box((0, y0, z + 0.22), (1.2, 0.75, 0.16), p["plate"], 0.01)
    b.part = 2
    # three rows of four: 122 mm tubes made of pipe
    for j in range(3):
        for i in range(4):
            x = -0.39 + 0.26 * i
            q = g + 0.16 + 0.25 * j
            b.tube([(x, y0 + 1.05, q), (x, y0 - 1.95, q)], 0.098, p["plate"] if (i + j) % 3 else p["o"], 10)
            b.disc((x, y0 - 1.952, q), 0.078, 0.01, p["b"], "y", 10)
            b.disc((x, y0 + 1.052, q), 0.078, 0.01, p["b"], "y", 10)
            b.tube([(x, y0 - 1.965, q), (x, y0 - 1.99, q)], [0.055, 0.012], p["lamp"], 8)
    for y in (-1.55, -0.45, 0.70):
        for q in (0.02, 0.80):
            b.box((0, y0 + y, g + q), (1.12, 0.07, 0.05), p["s"], 0.0)
        for s in (1, -1):
            b.box((s * 0.54, y0 + y, g + 0.41), (0.05, 0.07, 0.82), p["s"], 0.0)
    b.box((0, y0 - 0.2, g - 0.04), (1.16, 1.4, 0.06), p["s"], 0.0)
    b.part = 0
    b.pivot = (0, y0, z), (0, y0, g), (0, y0 - 2.0, g + 0.41)
    return b


def mule():
    """The Rebels' supply lorry: the same old lorry under a tarpaulin that does not quite cover it."""
    b = start()
    p = rust("b0a58e")
    old_lorry(b, p)
    bed(b, p, high=0.60)
    z = 1.32
    import random

    q = random.Random(8)
    for y in (0.35, 1.05, 1.75, 2.45, 3.15, 3.70):
        x = -1.05
        while x < 0.85:
            w = q.uniform(0.40, 0.70)
            h = q.uniform(0.75, 1.15)
            if y > 3:
                h *= 0.7
            k = q.choice(["x", "o", "sack", "x"])
            b.box((min(x + w / 2, 1.08 - w / 2), y, z + h / 2), (w - 0.03, 0.56, h), p[k], 0.05 if k == "sack" else 0.012, (0, 0, q.uniform(-4, 4)), None, 1, k == "sack")
            x += w
    rows = []
    for j in range(12):
        yy = 0.02 + 2.75 * j / 11
        t = 0.05 * math.sin(j * 1.9)
        side = 0.30 + 0.10 * math.sin(j * 0.9)
        out = [(-1.22, z + side), (-1.20, z + 0.98 + t), (-1.02, z + 1.24 + t), (-0.4, z + 1.38 - t), (0.2, z + 1.34 + t), (0.98, z + 1.22 - t), (1.20, z + 0.94), (1.23, z + 0.42 + 0.12 * math.cos(j))]
        rows.append([(X, yy, Z) for X, Z in out])
    b.loft(rows + [[(X * 1.0, Y, Z - 0.03) for X, Y, Z in r] for r in rows[::-1]], p["tarp"], False)
    for j in range(4):
        y = 0.35 + 0.72 * j
        b.tube([(-1.25, y, z + 0.1), (-1.23, y, z + 1.0), (-1.0, y, z + 1.29), (0, y, z + 1.42), (1.0, y, z + 1.27), (1.23, y, z + 0.98), (1.25, y, z + 0.1)], 0.012, p["b"], 5)
    b.pivot = (0, 0, 0), (0, 0, 0), (0, 0, 0)
    return b


def crawler():
    b = start()
    p = rust("8f8b7c")
    x, w = 0.36, 0.17
    b.box((0, 0, 0.26), (0.52, 1.06, 0.20), p["plate"], 0.02)
    for s in (1, -1):
        b.box((s * x, 0, 0.36), (0.20, 1.02, 0.03), p["plate"], 0.005)
        track(b, s * x, w, [(-0.48, 0.23, 0.12), (0.48, 0.23, 0.12), (0.30, 0.12, 0.10), (-0.30, 0.12, 0.10)], p["t"], 0.07, 0.025)
    for k, (y, z, r) in enumerate(((-0.48, 0.23, 0.10), (0.48, 0.23, 0.10), (-0.22, 0.12, 0.085), (0.02, 0.12, 0.085), (0.26, 0.12, 0.085))):
        b.part = 10 + k
        for s in (1, -1):
            b.disc((s * (x + 0.03), y, z), r, 0.12, p["s"], "x", 12, bevel=0.01)
        b.part = 0
        b.axles.append((k, y, z, r))
    # the charge: shells and a gas bottle strapped under a plate, wires, a camera on a stalk
    for i in range(3):
        c = -0.17 + 0.17 * i
        b.tube([(c, 0.34, 0.46), (c, 0.28, 0.46), (c, -0.16, 0.46), (c, -0.38, 0.46), (c, -0.46, 0.46)], [0.05, 0.078, 0.078, 0.04, 0.02], p["o"], 10)
    b.tube([(0, 0.36, 0.63), (0, 0.30, 0.63), (0, -0.20, 0.63), (0, -0.30, 0.63), (0, -0.34, 0.63)], [0.05, 0.11, 0.11, 0.06, 0.03], p["lamp"], 12)
    for y in (-0.08, 0.20):
        b.tube([(-0.28, y, 0.38), (-0.27, y, 0.55), (-0.10, y, 0.73), (0.10, y, 0.73), (0.27, y, 0.55), (0.28, y, 0.38)], 0.012, p["b"], 5)
    b.box((0.17, 0.42, 0.52), (0.20, 0.16, 0.18), p["o"], 0.01)
    b.tube([(0.17, 0.42, 0.61), (0.10, 0.30, 0.74), (0.0, 0.14, 0.75)], 0.008, p["lamp"], 4)
    b.tube([(-0.17, -0.42, 0.36), (-0.17, -0.42, 0.72)], 0.014, p["s"], 5)
    b.box((-0.17, -0.45, 0.75), (0.10, 0.13, 0.08), p["b"], 0.01)
    b.disc((-0.17, -0.52, 0.75), 0.03, 0.02, p["g"], "y", 8)
    antenna(b, 0.24, 0.46, 0.60, 0.75, p)
    b.pivot = (0, 0, 0), (0, 0, 0), (0, 0, 0)
    return b


ALL = dict(pickup=pickup, guntruck=gun_truck, rockets=rocket_truck, mule=mule, crawler=crawler)
