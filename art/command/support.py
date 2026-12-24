"""The vehicles that support the others, at true size, with the parts vehicles.py describes: the
anti-aircraft guns and the howitzers, ours on eight wheels and theirs on tracks, and the tanks that
clear mines.
"""

import math

from vehicles import (
    Surface,
    antenna,
    carrier_theirs,
    hatch,
    hull_ours,
    hull_theirs,
    lights,
    machinegun,
    paints,
    rack,
    scopes,
    start,
    stow,
    wheel,
)


def eight(b, p):
    """The hull and running gear of our eight-wheeler: slab sides that lean in, a long flat nose."""
    a = p["a"]

    def ring(y, low, side, shin, roof, top=1.22, mid=1.47):
        half = [(0.62, low), (0.86, low + 0.16), (0.88, side - 0.03), (mid, side), (mid, shin), (top, roof)]
        return [(X, y, z) for X, z in half] + [(-X, y, z) for X, z in half[::-1]]

    b.loft(
        [
            ring(-3.94, 0.92, 1.24, 1.36, 1.44, 1.10, 1.22),
            ring(-3.60, 0.72, 1.24, 1.44, 1.62, 1.14, 1.42),
            ring(-2.10, 0.56, 1.36, 1.72, 2.12),
            ring(-1.72, 0.56, 1.36, 1.80, 2.20),
            ring(3.70, 0.56, 1.36, 1.80, 2.24),
            ring(3.92, 0.80, 1.36, 1.78, 2.20, 1.18, 1.44),
        ],
        a,
        True,
        False,
    )
    # The rear part is a box of its own, set on the chassis: a gap ahead of it, and its bolts.
    for s in (1, -1):
        b.prism([(1.485, 1.42), (1.485, 1.80), (1.25, 2.22), (1.21, 2.20), (1.44, 1.78), (1.44, 1.42)], "y", -0.62, 3.66, a, 0.012) if s > 0 else b.prism(
            [(-1.485, 1.42), (-1.485, 1.80), (-1.25, 2.22), (-1.21, 2.20), (-1.44, 1.78), (-1.44, 1.42)], "y", -0.62, 3.66, a, 0.012
        )
        for j in range(4):
            b.box((s * 1.50, -0.10 + 1.06 * j, 1.60), (0.05, 1.00, 0.34), a, 0.012)
            for q in (-0.42, 0.42):
                b.disc((s * 1.53, -0.10 + 1.06 * j + q, 1.70), 0.024, 0.02, p["s"], "x", 6)
        # wheel arches, lockers between the axles, steps
        for y in (-2.62, -1.12, 0.78, 2.28):
            pts = [(y + math.cos(t) * r, 0.68 + math.sin(t) * r * 0.98) for r, ts in ((0.76, range(0, 9)), (0.71, range(8, -1, -1))) for t in (math.pi * (0.06 + 0.88 * q / 8) for q in ts)]
            b.prism([(y_, min(z_, 1.40)) for y_, z_ in pts], "x", s * 1.00, s * 1.50, p["b"])
        b.box((s * 1.18, -0.17, 0.98), (0.56, 0.44, 0.60), a, 0.03)
        b.box((s * 1.20, -0.17, 0.60), (0.40, 0.34, 0.04), p["s"], 0.008)
        b.box((s * 1.18, 3.30, 1.02), (0.52, 0.52, 0.56), a, 0.03)
        b.box((s * 1.18, 3.60, 0.80), (0.54, 0.05, 0.34), p["b"], 0.008)
        b.box((s * 1.30, 3.95, 1.55), (0.22, 0.06, 0.40), p["b"], 0.01)
        b.box((s * 1.58, -2.18, 1.98), (0.09, 0.14, 0.30), p["b"], 0.02)  # mirrors
        b.tube([(s * 1.40, -2.12, 1.80), (s * 1.56, -2.18, 1.90)], 0.014, p["s"], 5)
        b.tube([(s * 0.85, -3.94, 0.92), (s * 0.85, -4.06, 0.92)], 0.05, p["s"], 8)
        antenna(b, s * 1.12, 3.55, 2.22, 1.8, p)
        for j in range(3):  # smoke dischargers on the corners of the nose
            b.tube([(s * (1.12 + 0.06 * j), -2.42 + 0.10 * j, 2.02), (s * (1.24 + 0.08 * j), -2.56 + 0.10 * j, 2.16)], 0.04, p["s"], 8)
    # nose: the plate over the engine, its grille, the driver's hatch with three blocks of glass
    b.box((-0.52, -2.92, 1.89), (0.98, 1.05, 0.10), a, 0.015, (-18.4, 0, 0))
    for j in range(7):
        b.box((-0.52, -3.28 + 0.12 * j, 1.835 + 0.040 * j), (0.86, 0.035, 0.03), p["b"], 0, (-18.4, 0, 0))
    b.box((0, -3.78, 1.55), (2.0, 0.26, 0.04), a, 0.01, (-28, 0, 0))
    hatch(b, 0.62, -1.48, 2.22, 0.31, p)
    for t in (-38, 0, 38):
        c, s_ = math.cos(math.radians(t - 90)), math.sin(math.radians(t - 90))
        b.box((0.62 + c * 0.44, -1.48 + s_ * 0.44, 2.27), (0.26, 0.12, 0.12), a, 0.015, (0, 0, t))
        b.box((0.62 + c * 0.505, -1.48 + s_ * 0.505, 2.28), (0.21, 0.012, 0.07), p["g"], 0, (0, 0, t))
    lights(b, 1.02, -3.88, 1.50, p)
    b.box((-1.50, -1.55, 1.62), (0.12, 0.72, 0.30), p["s"], 0.02)  # exhaust
    for j in range(5):
        b.box((-1.57, -1.82 + 0.135 * j, 1.62), (0.02, 0.05, 0.24), p["b"])
    b.box((0, 3.96, 1.42), (1.62, 0.08, 1.24), a, 0.03)  # ramp
    b.box((0.35, 4.02, 1.45), (0.62, 0.04, 0.95), a, 0.02)
    b.box((0.58, 4.05, 1.45), (0.05, 0.04, 0.22), p["s"], 0.008)
    b.box((0, 3.98, 0.70), (2.3, 0.10, 0.14), p["s"], 0.02)
    b.tube([(-1.36, 0.0, 2.02), (-1.36, 2.6, 2.04)], 0.03, p["s"], 6)
    b.box((1.36, 1.3, 2.05), (0.10, 1.4, 0.05), p["x"], 0.01)
    for i, y in enumerate((-2.62, -1.12, 0.78, 2.28)):
        tyre(b, i, 1.24, y, 0.66, 0.42, p)


def tyre(b, k, x, y, r, w, p):
    """A big ribbed tyre on a bolted rim."""
    b.part = 10 + k
    for s in (1, -1):
        b.disc((s * x, y, r), r, w, p["r"], "x", 26, bevel=0.07)
        for j in range(18):
            a = 2 * math.pi * j / 18
            for q in (-1, 1):
                b.box((s * x + q * w * 0.24, y + math.cos(a + q * 0.09) * (r - 0.016), r + math.sin(a + q * 0.09) * (r - 0.016)), (w * 0.42, 0.05, 0.05), p["r"], 0, (math.degrees(a + q * 0.09), 0, 0))
        b.disc((s * (x + w * 0.38), y, r), r * 0.60, w * 0.30, p["w"], "x", 20, r2=r * 0.60, bevel=0.03)
        b.disc((s * (x + w * 0.54), y, r), r * 0.42, 0.03, p["b"], "x", 16)
        b.disc((s * (x + w * 0.56), y, r), r * 0.24, 0.10, p["w"], "x", 12, bevel=0.012)
        for j in range(8):
            a = j * math.pi / 4
            b.disc((s * (x + w * 0.55), y + math.cos(a) * r * 0.34, r + math.sin(a) * r * 0.34), 0.026, 0.05, p["s"], "x", 6)
    b.part = 0
    b.axles.append((k, y, r, r))


# ---- ours: a 30 mm gun and flat radars on eight wheels ----------------------------------------


def flak_ours():
    b = start()
    p = paints("4d5540", "2c2c27", "5f4a35")
    eight(b, p)
    b.box((0, 0.9, 2.26), (2.0, 2.5, 0.06), p["a"], 0.02)
    b.part = 1
    z0, y = 2.28, 0.75
    a = p["a"]
    b.disc((0, y, z0 + 0.04), 0.92, 0.12, a, "z", 28)
    # Two cheeks with the gun in the slot between them, joined behind.
    for s in (1, -1):
        plan = [(0.24, -1.05), (0.72, -1.05), (1.14, -0.55), (1.16, 0.95), (0.80, 1.35), (0.24, 1.35)]
        rows = [(1.0, 0.10), (1.03, 0.40), (0.86, 0.92)]
        b.loft([[(s * (0.24 + (X - 0.24) * k), Y * (0.96 if z > 0.9 else 1) + y, z0 + z) for X, Y in plan] for k, z in rows], a, True, False)
        # The flat radars: dark plates on the front and rear corners.
        for q, (cx, cy, turn) in enumerate(((0.96, -0.80, 42), (1.00, 1.14, 137))):
            b.box((s * cx, cy + y, z0 + 0.50), (0.50, 0.07, 0.46), a, 0.02, (-9, 0, s * turn))
            n = math.radians(s * turn - 90)
            b.box((s * cx + math.cos(n) * 0.045, cy + y + math.sin(n) * 0.045, z0 + 0.50), (0.43, 0.02, 0.39), p["b"], 0.008, (-9, 0, s * turn))
        for j in range(4):
            b.tube([(s * 1.12, 0.05 + 0.15 * j + y, z0 + 0.30), (s * 1.29, -0.05 + 0.15 * j + y, z0 + 0.44)], 0.04, p["s"], 8)
        b.box((s * 0.62, 0.35 + y, z0 + 0.95), (0.42, 0.55, 0.05), a, 0.015)
    b.box((0, 1.0 + y, z0 + 0.50), (0.60, 0.66, 0.74), a, 0.03)
    # The seeing head behind the gun, and two short missiles in their box on the right.
    b.disc((0.0, 1.02 + y, z0 + 1.00), 0.20, 0.24, a, "z", 16, bevel=0.02)
    b.box((0.0, 1.0 + y, z0 + 1.26), (0.52, 0.36, 0.34), a, 0.05)
    b.box((-0.12, 0.81 + y, z0 + 1.28), (0.19, 0.02, 0.19), p["g"], 0.008)
    b.box((0.13, 0.81 + y, z0 + 1.28), (0.14, 0.02, 0.14), p["g"], 0.008)
    b.box((1.33, 0.20 + y, z0 + 0.66), (0.22, 1.42, 0.40), a, 0.025)
    for z in (0.57, 0.75):
        b.disc((1.33, -0.52 + y, z0 + z), 0.075, 0.03, p["b"], "y", 12)
    b.box((1.20, 0.20 + y, z0 + 0.62), (0.10, 0.50, 0.24), p["s"], 0.01)
    antenna(b, -0.72, 1.18 + y, z0 + 0.92, 1.5, p)
    b.box((-0.72, 0.85 + y, z0 + 1.00), (0.22, 0.22, 0.12), p["b"], 0.02)
    b.part = 2
    g = z0 + 0.62
    b.box((0, 0.10 + y, g), (0.34, 1.10, 0.36), p["s"], 0.03)
    b.box((0, -0.72 + y, g), (0.36, 0.72, 0.42), a, 0.05)
    b.box((0, -0.30 + y, g + 0.22), (0.26, 0.70, 0.10), a, 0.02)
    b.tube([(0, -1.05 + y, g), (0, -1.45 + y, g), (0, -1.46 + y, g), (0, -2.10 + y, g), (0, -2.11 + y, g), (0, -3.42 + y, g)], [0.105, 0.095, 0.066, 0.060, 0.043, 0.038], p["s"], 12)
    # the ring at the end that times each round
    b.tube([(0, -3.40 + y, g), (0, -3.42 + y, g), (0, -3.72 + y, g), (0, -3.74 + y, g)], [0.05, 0.088, 0.088, 0.06], p["s"], 12)
    b.part = 0
    b.pivot = (0, y, z0), (0, 0.0 + y, g), (0, -3.76 + y, g)
    return b


# ---- theirs: twin guns either side of a tall turret with a dish and a turning radar -----------


def flak_theirs():
    b = start()
    p = paints("474c36", None, None)
    carrier_theirs(b, p)
    a = p["a"]
    b.part = 1
    z0, y = 1.58, 0.30
    b.disc((0, y, z0 + 0.02), 1.05, 0.12, a, "z", 28)
    plan = [(-0.55, -1.30), (0.55, -1.30), (0.78, -0.85), (0.80, 1.25), (0.62, 1.50), (-0.62, 1.50), (-0.80, 1.25), (-0.78, -0.85)]
    b.loft(
        [
            [(X, Y + y, z0 + 0.06) for X, Y in plan],
            [(X * 1.03, Y * 1.02 + y, z0 + 0.45) for X, Y in plan],
            [(X * 0.90, Y * 0.92 + 0.04 + y, z0 + 0.98) for X, Y in plan],
        ],
        a,
        True,
        False,
    )
    hatch(b, 0.32, 0.32 + y, z0 + 1.02, 0.27, p)
    scopes(b, 0.32, 0.32 + y, z0 + 1.01, 0.34, 6, p)
    b.box((-0.34, 0.10 + y, z0 + 1.12), (0.34, 0.42, 0.26), a, 0.03)
    b.box((-0.34, -0.12 + y, z0 + 1.13), (0.24, 0.02, 0.15), p["g"])
    # the dish that follows, on the brow
    b.disc((0, -1.12 + y, z0 + 0.72), 0.12, 0.34, p["s"], "y", 12)
    b.tube([(0, -1.28 + y, z0 + 0.72), (0, -1.36 + y, z0 + 0.72), (0, -1.46 + y, z0 + 0.72), (0, -1.50 + y, z0 + 0.72)], [0.16, 0.34, 0.42, 0.42], p["o"], 20)
    b.tube([(0, -1.505 + y, z0 + 0.72), (0, -1.58 + y, z0 + 0.72)], [0.39, 0.10], p["b"], 20)
    # the radar that searches, on its mast behind
    b.disc((0, 1.12 + y, z0 + 1.10), 0.16, 0.32, a, "z", 14, bevel=0.02)
    rows = []
    for j in range(9):
        t = (j / 8 - 0.5) * 2
        bend = 0.16 * t * t
        rows.append([(t * 0.92, 1.12 + y - bend + dy, z0 + z) for dy, z in ((0.0, 1.28), (0.06, 1.28), (-0.02, 1.52), (0.0, 1.78), (-0.06, 1.78), (-0.08, 1.52))])
    b.loft(rows, p["o"], True, False)
    for s in (1, -1):
        b.tube([(s * 0.45, 1.05 + y, z0 + 1.26), (s * 0.45, 1.20 + y, z0 + 1.62)], 0.02, p["s"], 5)
        # the guns' cradles and the tubes for four missiles
        b.box((s * 0.95, -0.05 + y, z0 + 0.55), (0.34, 0.62, 0.52), a, 0.03)
        for j, z in enumerate((0.05, 0.27)):
            b.tube([(s * 1.24, 0.95 + y, z0 + z + 0.02), (s * 1.24, -1.30 + y, z0 + z + 0.02)], 0.095, p["o"], 10)
            b.disc((s * 1.24, -1.31 + y, z0 + z + 0.02), 0.07, 0.02, p["b"], "y", 10)
        b.box((s * 1.10, -0.20 + y, z0 + 0.18), (0.14, 0.34, 0.30), p["s"], 0.01)
        for j in range(3):
            b.tube([(s * 0.80, 0.70 + 0.15 * j + y, z0 + 0.62), (s * 0.97, 0.60 + 0.15 * j + y, z0 + 0.76)], 0.038, p["s"], 8)
    antenna(b, -0.62, 1.32 + y, z0 + 0.95, 1.7, p)
    rack(b, (-0.60, 1.52 + y, z0 + 0.12), (0.60, 1.86 + y, z0 + 0.50), p)
    stow(b, ((-0.55, 1.55 + y, z0 + 0.14), (0.55, 1.82 + y, z0 + 0.46)), p, 5)
    b.part = 2
    g = z0 + 0.60
    for s in (1, -1):
        b.box((s * 1.18, -0.10 + y, g), (0.26, 1.05, 0.34), p["s"], 0.03)
        b.box((s * 1.18, -0.70 + y, g), (0.22, 0.34, 0.26), a, 0.03)
        for q in (-0.055, 0.055):
            b.tube([(s * 1.18 + q, -0.80 + y, g), (s * 1.18 + q, -1.60 + y, g), (s * 1.18 + q, -1.61 + y, g), (s * 1.18 + q, -2.85 + y, g)], [0.044, 0.042, 0.030, 0.027], p["s"], 8)
            b.tube([(s * 1.18 + q, -2.83 + y, g), (s * 1.18 + q, -3.05 + y, g)], [0.036, 0.048], p["s"], 8)
        b.box((s * 1.18, -1.95 + y, g), (0.20, 0.06, 0.10), p["s"], 0.01)
    b.part = 0
    b.pivot = (0, y, z0), (0, -0.05 + y, g), (0, -3.05 + y, g)
    b.wide = 1.18
    return b


# ---- ours: a long 155 mm gun in a tower with nobody in it, on eight wheels ---------------------


def brake(b, y, g, r, p):
    """The slotted block at the end of a howitzer's barrel."""
    b.tube([(0, y, g), (0, y - 0.06, g), (0, y - 0.62, g), (0, y - 0.70, g)], [r, r * 1.62, r * 1.62, r * 1.15], p["a"], 14)
    for s in (1, -1):
        for j in range(3):
            b.box((s * r * 1.50, y - 0.18 - 0.17 * j, g), (r * 0.5, 0.09, r * 1.5), p["b"], 0.008)
    b.disc((0, y - 0.705, g), r * 0.8, 0.02, p["b"], "y", 14)


def howitzer_ours():
    b = start()
    p = paints("4d5540", "2c2c27", "5f4a35")
    a = p["a"]
    eight(b, p)
    b.box((0, 1.35, 2.27), (2.2, 3.6, 0.08), a, 0.02)
    # the fork on the nose that holds the barrel on a march
    for s in (1, -1):
        b.tube([(s * 0.42, -2.45, 2.02), (s * 0.17, -2.62, 2.98)], 0.035, p["s"], 6)
    b.part = 1
    z0, y = 2.31, 1.15
    b.disc((0, y, z0 + 0.04), 1.08, 0.12, a, "z", 30)
    # Two tall cheeks with the gun in the slot between them, joined behind.
    for s in (1, -1):
        plan = [(0.36, -1.45), (0.88, -1.45), (1.40, -0.95), (1.46, 1.90), (1.22, 2.30), (0.36, 2.30)]
        rows = [(0.97, 0.10, 0), (1.0, 0.55, 0), (0.80, 1.28, 0.14)]
        b.loft([[(s * (0.36 + (X - 0.36) * k), Y + (d if Y < 0 else -d) + y, z0 + z) for X, Y in plan] for k, z, d in rows], a, True, False)
        # panels, their bolts, and grips along the side
        for j in range(3):
            b.box((s * 1.445, -0.35 + 0.92 * j + y, z0 + 0.36), (0.05, 0.86, 0.40), a, 0.012)
            for q in (-0.36, 0.36):
                b.disc((s * 1.475, -0.35 + 0.92 * j + q + y, z0 + 0.48), 0.022, 0.02, p["s"], "x", 6)
        b.tube([(s * 1.33, -0.2 + y, z0 + 0.86), (s * 1.33, 1.6 + y, z0 + 0.86)], 0.02, p["s"], 5)
        for j in range(4):
            b.tube([(s * 1.20, -1.02 + 0.13 * j + y, z0 + 0.66), (s * 1.36, -1.14 + 0.13 * j + y, z0 + 0.80)], 0.04, p["s"], 8)
        b.box((s * 0.72, 0.85 + y, z0 + 1.30), (0.52, 1.30, 0.06), a, 0.015)
        b.box((s * 0.72, -0.35 + y, z0 + 1.29), (0.46, 0.62, 0.05), a, 0.012)
        antenna(b, s * 1.02, 2.0 + y, z0 + 1.26, 1.7, p)
    b.box((0, 1.75 + y, z0 + 0.58), (0.80, 1.05, 1.00), a, 0.03)
    b.box((0, 2.33 + y, z0 + 0.55), (1.70, 0.06, 0.72), a, 0.02)
    for s in (1, -1):
        b.box((s * 0.42, 2.37 + y, z0 + 0.55), (0.70, 0.03, 0.60), p["b"], 0.008)
    b.disc((-0.72, -0.95 + y, z0 + 1.28), 0.15, 0.14, a, "z", 14, bevel=0.02)
    b.box((-0.72, -0.95 + y, z0 + 1.47), (0.36, 0.32, 0.26), a, 0.04)
    b.box((-0.72, -1.12 + y, z0 + 1.48), (0.24, 0.02, 0.15), p["g"], 0.006)
    b.box((0.80, -1.02 + y, z0 + 1.32), (0.30, 0.26, 0.20), p["b"], 0.03)  # measures each shell's speed
    b.part = 2
    g = z0 + 0.80
    b.box((0, -0.35 + y, g), (0.56, 2.30, 0.56), a, 0.05)
    b.box((0, -1.62 + y, g + 0.02), (0.48, 0.50, 0.50), a, 0.06)
    for s in (1, -1):  # what takes up the kick
        b.tube([(s * 0.17, -0.6 + y, g + 0.32), (s * 0.17, -2.30 + y, g + 0.30)], 0.075, p["s"], 10)
    b.tube([(0, -1.80 + y, g), (0, -2.60 + y, g), (0, -2.62 + y, g), (0, -4.10 + y, g), (0, -4.12 + y, g), (0, -4.95 + y, g), (0, -4.97 + y, g), (0, -7.05 + y, g)], [0.185, 0.175, 0.145, 0.135, 0.185, 0.185, 0.125, 0.105], a, 16)
    brake(b, -7.02 + y, g, 0.115, p)
    b.part = 0
    b.pivot = (0, y, z0), (0, 0.45 + y, g), (0, -7.74 + y, g)
    return b


# ---- theirs: a great box of a turret on the hull of their tank --------------------------------


def howitzer_theirs():
    b = start()
    p = paints("474c36", None, None)
    a = p["a"]
    hull_theirs(b, p)
    b.part = 1
    z0, y = 1.46, 0.35
    b.disc((0, y, z0 + 0.02), 1.30, 0.14, a, "z", 30)
    plan = [(-0.62, -1.95), (0.62, -1.95), (1.42, -1.20), (1.50, 1.95), (1.30, 2.25), (-1.30, 2.25), (-1.50, 1.95), (-1.42, -1.20)]
    b.loft(
        [
            [(X * 0.96, Y * 0.98 + y, z0 + 0.10) for X, Y in plan],
            [(X, Y + y, z0 + 0.55) for X, Y in plan],
            [(X * 0.86, Y * 0.92 + 0.10 + y, z0 + 1.36) for X, Y in plan],
        ],
        a,
        True,
        False,
    )
    for s in (1, -1):
        for j in range(3):  # lockers along the side
            b.box((s * 1.52, -0.55 + 0.92 * j + y, z0 + 0.42), (0.14, 0.86, 0.46), a, 0.02)
            b.box((s * 1.60, -0.55 + 0.92 * j + y, z0 + 0.52), (0.02, 0.16, 0.05), p["s"], 0.005)
        for j in range(3):
            b.tube([(s * 1.18, -1.40 + 0.15 * j + y, z0 + 0.72), (s * 1.34, -1.54 + 0.15 * j + y, z0 + 0.86)], 0.045, p["s"], 8)
        b.box((s * 0.72, 2.28 + y, z0 + 0.62), (0.72, 0.08, 0.80), a, 0.02)
    # the pipe it breathes through under water, along the left, and a roll of canvas behind
    b.tube([(-1.36, -0.75 + y, z0 + 1.10), (-1.36, 1.85 + y, z0 + 1.10)], 0.10, p["o"], 10)
    b.tube([(-0.95, 2.50 + y, z0 + 0.98), (0.95, 2.50 + y, z0 + 0.98)], 0.13, p["c"], 10)
    rack(b, (-1.0, 2.32 + y, z0 + 0.14), (1.0, 2.66 + y, z0 + 0.46), p)
    stow(b, ((-0.95, 2.34 + y, z0 + 0.16), (0.95, 2.62 + y, z0 + 0.42)), p, 11)
    b.disc((0.62, 0.35 + y, z0 + 1.38), 0.42, 0.18, a, "z", 20, bevel=0.03)
    hatch(b, 0.62, 0.36 + y, z0 + 1.49, 0.32, p)
    scopes(b, 0.62, 0.36 + y, z0 + 1.48, 0.42, 7, p)
    machinegun(b, 0.62, -0.10 + y, z0 + 1.68, p)
    hatch(b, -0.62, 0.55 + y, z0 + 1.38, 0.33, p)
    b.box((-0.62, -0.55 + y, z0 + 1.46), (0.40, 0.46, 0.28), a, 0.03)
    b.box((-0.62, -0.79 + y, z0 + 1.47), (0.28, 0.02, 0.16), p["g"])
    b.box((0, 1.45 + y, z0 + 1.38), (1.30, 0.70, 0.08), a, 0.02)
    antenna(b, -0.98, 1.75 + y, z0 + 1.30, 2.0, p)
    b.part = 2
    g = z0 + 0.70
    # A canvas sleeve in folds where the barrel leaves the turret.
    b.tube([(0, -1.55 + y - 0.07 * j, g) for j in range(12)], [0.40 - 0.013 * j + (0.03 if j % 2 else 0) for j in range(12)], p["c"], 16)
    b.tube([(0.0, -1.6 + y, g + 0.34), (0.0, -2.75 + y, g + 0.30)], 0.085, p["s"], 10)
    b.tube([(0, -2.2 + y, g), (0, -3.00 + y, g), (0, -3.02 + y, g), (0, -4.60 + y, g), (0, -4.62 + y, g), (0, -5.40 + y, g), (0, -5.42 + y, g), (0, -7.10 + y, g)], [0.190, 0.175, 0.140, 0.132, 0.190, 0.190, 0.122, 0.105], a, 16)
    brake(b, -7.08 + y, g, 0.115, p)
    b.part = 0
    b.pivot = (0, y, z0), (0, -1.45 + y, g), (0, -7.80 + y, g)
    return b


# ---- the mine-clearing tanks ------------------------------------------------------------------


def plough_ours():
    """On our tank's hull: a box of armour for a turret, a digger's arm along it, a plough ahead."""
    b = start()
    p = paints("4d5540", "2c2c27", "5f4a35")
    p["m"] = Surface("lip", "8c3a2c", 0.8)
    p["k"] = Surface("lip2", "b9b3a2", 0.8)
    a = p["a"]
    hull_ours(b, p)
    b.prism([(-1.85, 1.66), (-1.05, 2.52), (1.55, 2.62), (1.85, 2.45), (1.85, 1.70)], "x", -1.30, 1.30, a, 0.03)
    for s in (1, -1):
        b.box((s * 1.36, 0.25, 2.06), (0.12, 2.5, 0.56), a, 0.02)
        for j in range(3):
            b.box((s * 1.43, -0.55 + 0.82 * j, 2.16), (0.03, 0.12, 0.05), p["s"], 0.005)
        for j in range(4):
            b.tube([(s * (0.62 + 0.13 * j), -1.36, 2.28), (s * (0.68 + 0.15 * j), -1.56, 2.42)], 0.042, p["s"], 8)
        # what drops the poles that mark the lane, one on each side at the back
        b.box((s * 1.62, 2.35, 1.98), (0.34, 1.05, 0.52), a, 0.03)
        for j in range(5):
            b.tube([(s * 1.62, 1.95 + 0.2 * j, 2.2), (s * 1.62, 1.95 + 0.2 * j, 2.62)], 0.022, p["x"], 6)
    hatch(b, -0.55, 0.0, 2.60, 0.34, p)
    scopes(b, -0.55, 0.0, 2.60, 0.43, 8, p)
    hatch(b, -0.55, 0.95, 2.63, 0.33, p)
    machinegun(b, -0.55, -0.55, 2.86, p)
    b.box((-0.1, -0.85, 2.68), (0.30, 0.34, 0.24), a, 0.03)
    b.box((-0.1, -1.03, 2.69), (0.20, 0.02, 0.13), p["g"], 0.006)
    antenna(b, -1.05, 1.55, 2.55, 1.9, p)
    # the arm, folded: a boom forward from the back corner, the stick back along it, the bucket
    x = 0.78
    b.disc((x, 1.85, 2.02), 0.40, 0.62, a, "z", 18, bevel=0.03)
    b.box((x, 1.85, 2.55), (0.46, 0.50, 0.50), a, 0.04)
    b.prism([(1.95, 2.62), (1.70, 2.98), (-1.10, 3.02), (-1.42, 2.86), (-1.10, 2.74), (1.60, 2.62)], "x", x - 0.15, x + 0.15, a, 0.02)
    b.prism([(-1.45, 2.92), (-1.20, 3.10), (0.95, 3.26), (1.00, 3.10), (-1.20, 2.90)], "x", x - 0.11, x + 0.11, a, 0.02)
    b.tube([(x, 0.9, 3.06), (x, -0.9, 3.10)], 0.055, p["s"], 8)
    b.tube([(x - 0.21, 1.6, 2.72), (x - 0.21, 0.0, 2.80)], 0.06, p["s"], 8)
    b.prism([(0.95, 3.30), (1.55, 3.34), (1.82, 3.05), (1.62, 2.98), (1.25, 3.08), (0.98, 3.06)], "x", x - 0.42, x + 0.42, p["s"], 0.015)
    rack(b, (-1.15, 1.9, 1.86), (0.3, 2.35, 2.36), p)
    stow(b, ((-1.10, 1.93, 1.88), (0.25, 2.30, 2.32)), p, 21)
    # the plough: two wings that meet in a point, teeth under them, skids, and the arms they hang on
    b.part = 2
    g = 1.02
    for s in (1, -1):
        rows = []
        for x_, y_ in ((0.0, -6.05), (0.75, -5.62), (1.55, -5.12), (2.28, -4.62)):
            # curved like a ploughshare: the foot ahead, the middle back, the lip ahead again
            rows.append([(s * x_, y_ + d, z) for d, z in ((-0.16, 0.10), (0.06, 0.34), (0.10, 0.62), (0.0, 0.92), (-0.16, 1.10), (0.02, 1.12), (0.18, 0.92), (0.26, 0.60), (0.20, 0.30), (0.0, 0.08))])
        b.loft(rows, p["s"], True, False)
        for j in range(6):
            x_ = 0.22 + 0.38 * j
            y_ = -6.05 + 0.635 * x_
            b.prism([(y_ - 0.55, -0.06), (y_ - 0.05, 0.36), (y_ + 0.10, 0.34), (y_ - 0.12, 0.06)], "x", s * x_ - 0.045, s * x_ + 0.045, p["s"], 0.008)
        b.prism([(-3.45, 0.92), (-3.45, 1.14), (-4.95, 0.86), (-5.35, 0.62), (-5.25, 0.46), (-4.75, 0.62)], "x", s * 0.92 - 0.11, s * 0.92 + 0.11, a, 0.02)
        b.tube([(s * 0.62, -3.35, 1.30), (s * 0.62, -4.85, 0.98)], 0.065, p["s"], 8)
        b.tube([(s * 2.0, -4.62, 0.62), (s * 0.95, -4.10, 0.95)], 0.06, a, 8)
        b.disc((s * 1.62, -4.45, 0.24), 0.24, 0.16, p["r"], "x", 16, bevel=0.02)
        b.box((s * 1.62, -4.68, 0.46), (0.10, 0.50, 0.12), a, 0.015)
        for j in range(3):  # the lip is marked so that the crew sees its ends
            b.box((s * (1.98 + 0.10 * j), -4.94 + 0.065 * j, 1.16), (0.07, 0.05, 0.16), p["k"] if j % 2 else p["m"], 0.004)
    b.box((0, -4.55, 0.86), (1.95, 0.16, 0.16), a, 0.02)
    b.part = 0
    for s in (1, -1):
        b.box((s * 0.92, -3.52, 1.02), (0.40, 0.36, 0.40), a, 0.03)
    b.pivot = (0, 0, 1.66), (0, -3.50, g), (0, -6.6, 0.4)
    return b


def plough_theirs():
    """On their tank's hull: a low box of armour under bricks, and rollers pushed ahead of it."""
    b = start()
    p = paints("474c36", None, None)
    a = p["a"]
    hull_theirs(b, p)
    b.prism([(-1.35, 1.40), (-0.95, 1.92), (1.35, 1.98), (1.62, 1.44)], "x", -1.25, 1.25, a, 0.03)
    for i in range(5):
        for j in range(2):
            b.box((-0.92 + 0.46 * i, -1.20 + 0.19 * j, 1.58 + 0.23 * j), (0.42, 0.10, 0.24), a, 0.015, (-38, 0, 0))
    for s in (1, -1):
        for j in range(4):
            b.box((s * 1.31, -0.70 + 0.56 * j, 1.70), (0.12, 0.52, 0.36), a, 0.018)
        b.box((s * 0.75, 1.15, 2.06), (0.80, 0.70, 0.20), p["o"], 0.03)
    b.disc((0.45, -0.15, 1.98), 0.44, 0.18, a, "z", 20, bevel=0.03)
    hatch(b, 0.45, -0.14, 2.09, 0.32, p)
    scopes(b, 0.45, -0.14, 2.08, 0.42, 7, p)
    machinegun(b, 0.45, -0.58, 2.28, p)
    hatch(b, -0.50, 0.05, 1.96, 0.33, p)
    b.box((-0.50, -0.62, 1.98), (0.32, 0.36, 0.22), a, 0.03)
    b.box((-0.50, -0.81, 1.99), (0.22, 0.02, 0.12), p["g"], 0.006)
    antenna(b, -0.95, 1.05, 1.98, 2.0, p)
    b.tube([(-0.95, 1.72, 1.62), (0.95, 1.72, 1.62)], 0.13, p["c"], 10)
    # the frame that pushes the rollers
    for s in (1, -1):
        b.box((s * 0.80, -3.15, 0.86), (0.34, 0.30, 0.42), a, 0.03)
        b.prism([(-3.15, 0.72), (-3.15, 1.00), (-4.35, 1.10), (-5.15, 0.74), (-5.10, 0.52), (-4.25, 0.80)], "x", s * 0.80 - 0.10, s * 0.80 + 0.10, a, 0.02)
        b.box((s * 1.22, -4.55, 1.02), (1.25, 0.20, 0.20), a, 0.02)
        for x_ in (0.62, 1.84):
            b.prism([(-4.45, 0.92), (-4.45, 1.12), (-5.30, 0.62), (-5.30, 0.42)], "x", s * x_ - 0.04, s * x_ + 0.04, a, 0.01)
        b.box((s * 1.22, -4.62, 1.22), (0.90, 0.34, 0.22), p["s"], 0.03)  # weights
        b.tube([(s * 0.45, -3.05, 1.20), (s * 0.55, -4.45, 1.12)], 0.03, p["s"], 6)
    b.tube([(-0.62, -5.25, 0.36), (0, -5.32, 0.16), (0.62, -5.25, 0.36)], 0.035, p["s"], 6)  # the chain between
    # the rollers: heavy ribbed discs, side by side
    b.part = 10 + 8
    for s in (1, -1):
        for j in range(4):
            c = s * (0.80 + 0.28 * j)
            b.disc((c, -5.25, 0.46), 0.46, 0.20, p["s"], "x", 20, bevel=0.02)
            b.disc((c, -5.25, 0.46), 0.20, 0.27, p["w"], "x", 12, bevel=0.01)
            for q in range(10):
                w = q * math.pi / 5 + j * 0.3
                b.box((c, -5.25 + math.cos(w) * 0.46, 0.46 + math.sin(w) * 0.46), (0.19, 0.07, 0.07), p["s"], 0.006, (math.degrees(w), 0, 0))
    b.part = 0
    b.axles.append((8, -5.25, 0.46, 0.46))
    b.pivot = (0, 0, 1.4), (0, -3.15, 0.86), (0, -5.7, 0.46)
    return b


ALL = dict(
    flak=flak_ours,
    flak_e=flak_theirs,
    howitzer=howitzer_ours,
    howitzer_e=howitzer_theirs,
    plough=plough_ours,
    plough_e=plough_theirs,
)


if __name__ == "__main__":
    import sys

    import vehicles

    vehicles.ALL.update(ALL)
    vehicles.look(sys.argv[1], sys.argv[2:])
