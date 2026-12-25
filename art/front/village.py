"""What the Rebels fight from: not a base brought in on lorries but a village they live in. Houses
with boarded windows, a barn for a workshop, stores under straw and tarpaulins, a hole in the
ground. As in sites.py the front is towards -y, the origin on the ground in the middle."""

import math

import bpy  # noqa: F401 (first: it makes mathutils importable)
import numpy as np
from mathutils import Vector, noise

from kit import TAU, Site, buckle, crumple, gone, lean, scatter, seq, sink, some, stay, topple
from sites import bay, bench, bottles, drop, shed


def slump(k=0.55, dip=0.5, rx=1.6, ry=1.6):
    """Earth that has lost what held it up: lower, sunk in the middle, its edge still in the ground."""

    def f(p, r):
        q = p.copy()
        d = np.hypot(p[:, 0] / rx, p[:, 1] / ry)
        q[:, 2] = np.where(p[:, 2] > 0, p[:, 2] * k * (1 - dip * np.clip(1 - d**2, 0, 1)), p[:, 2])
        return q

    return f


def house(b, W, D, plan, surf, tile, eave=2.75, rise=2.5, step=0.1, chimney=(0.2, 0.3), hang=0.45):
    """A house of W by D with its ridge along y. plan: for the front, right, back and left the bays of
    each floor from the ground up, one letter a bay: w a window, b one boarded up, s one half
    filled with bags, d a door, . a blank wall."""
    r = b.r
    floors = max(len(p) for p in plan)
    H, L = W / 2, D / 2
    kinds = {"w": ("window", 0), "b": ("window", 1), "s": ("window", 2), "d": ("door", 0), ".": ("blank", 0)}
    b_ = b
    with b.set(step=step, fate=stay, char=0.5):
        b.box((0, 0, 0.10), (W + 0.3, D + 0.3, 0.32), "conc", 0.02)
    for f in range(floors):
        z = 0.22 + f * eave
        if f:
            for i in range(2):
                with b.set(step=step + 0.24 * f - 0.02, fate=drop(16, 0.5), char=0.9):
                    b.box((0, L * (i - 0.5), z - 0.08), (W - 0.4, L - 0.06, 0.16), "wood")
        for side, (rot, n, half) in enumerate(((0, W, L), (90, D, H), (180, W, L), (270, D, H))):
            row = plan[side][min(f, len(plan[side]) - 1)]
            w = n / len(row)
            a = math.radians(rot)
            for i, q in enumerate(row):
                u = -n / 2 + w * (i + 0.5)
                more = 0.10 if i in (0, len(row) - 1) and rot % 180 == 0 else 0.0  # round the corner
                u += more / 2 * (1 if i else -1)
                x, y = u * math.cos(a) + half * math.sin(a), u * math.sin(a) - half * math.cos(a)
                k = noise.noise(Vector((x * 0.31 + 3, y * 0.31, 0.7)))  # nothing stands on what has fallen
                out = rot - 90
                if f == 0:
                    fate = crumple(0.10, 0.6) if k > -0.12 else seq(topple(out, 80), crumple(0.3, 0.8))
                else:
                    fate = seq(crumple(0.14, 0.6), lean(r.uniform(2, 7), out)) if k > 0.16 else some(0.5, seq(topple(out, 82, 0.1, 1.2), crumple(0.3, 0.8)))
                kind, shut = kinds[q]
                bay(b_, x, y, z, rot, w + more, eave, kind, surf, step + 0.04 + 0.24 * f + 0.012 * (side * 3 + i), fate, 0.75, 0.24, shut)
    top = 0.22 + floors * eave
    R = top + rise
    up = step + 0.10 + 0.24 * floors
    for s in (-1, 1):  # gables
        with b.piece(step=up, fate=some(0.4, crumple(0.1, 0.6), seq(topple(90 * s, 84, 0.2, 1.0), crumple(0.3, 0.8))), char=0.8):
            b.prism([(-H - 0.12, top), (H + 0.12, top), (0, R - 0.05)], "y", s * L - 0.12, s * L + 0.12, surf)
            b.box((0, s * (L + 0.13), top + rise * 0.36), (0.62, 0.05, 0.74), "black")
            for i in range(3):
                b.box((0, s * (L + 0.15), top + rise * 0.36 - 0.25 + 0.25 * i), (0.70, 0.04, 0.17), "ply", 0, (0, r.uniform(-4, 4), 0))
    n = max(3, round(D / 1.3))
    for i in range(n + 1):  # rafters
        y = -L + D * i / n
        with b.piece(step=up + 0.02 + 0.03 * i / n, fate=some(0.45, seq(topple(tilt=50, floor=0.5), scatter(0.7, 30))), char=1.0):
            for s in (-1, 1):
                b.beam((s * (H + 0.25), y, top - 0.12), (0, y, R - 0.06), 0.08, 0.16, "wood")
    m = max(4, round((D + 2 * hang) / 1.0))
    for s in (-1, 1):  # tiles, a strip at a time, some of them gone before anybody shot at them
        e = H + hang
        z0 = R - rise * e / H
        for i in range(m):
            y0, y1 = -L - hang + (D + 2 * hang) * i / m, -L - hang + (D + 2 * hang) * (i + 1) / m + 0.02
            lift = 0.02 * (i % 2)
            g = noise.noise(Vector((s * 4.0, y0 * 0.42, 2.0))) + r.uniform(-0.12, 0.12)
            f = seq(sink(0.30, 0.8, 0.33, 0.45, 3.0), crumple(0.15, 0.9)) if g < 0.05 else seq(topple(tilt=20, floor=0.15), crumple(0.4, 0.7))
            with b.set(step=up + 0.08 + 0.10 * (i + (0.5 if s > 0 else 0)) / m, fate=f, char=0.8):
                q = [(s * e, y0, z0 + lift + 0.06), (s * e, y1, z0 + lift + 0.06), (0, y1, R + lift + 0.06), (0, y0, R + lift + 0.06)]
                b.sheet(*(q if s > 0 else [q[1], q[0], q[3], q[2]]), tile, 1, 5, True, 0.07)
    with b.set(step=up + 0.19, fate=gone):
        b.tube([(0, -L - hang, R + 0.07), (0, L + hang, R + 0.07)], 0.13, tile, 6)
    if chimney:
        x, y = chimney[0] * W, chimney[1] * D
        with b.piece(step=up + 0.05, fate=topple(tilt=75), char=0.6):
            z0 = R - rise * abs(x) / H
            b.box((x, y, (z0 + R) / 2 + 0.25), (0.62, 0.62, R - z0 + 1.3), "brick")
            b.box((x, y, R + 0.92), (0.74, 0.74, 0.12), "conc", 0.01)
            for s in (-0.13, 0.13):
                b.bar((x + s, y, R + 0.95), (x + s, y, R + 1.22), 0.09, "tile_x", 7)
    return top, R


def wall(b, pts, h=1.5, step=0.1, surf="brick", hit=0.35):
    """A garden wall in lengths, with a coping."""
    i = 0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        a = math.degrees(math.atan2(y1 - y0, x1 - x0))
        n = max(1, round(L / 1.8))
        for j in range(n):
            t = (j + 0.5) / n
            f = seq(topple(a + 90, 80), crumple(0.25, 1.0)) if b.r.random() < hit else crumple(0.08, 0.8)
            with b.at(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0, a), b.piece(step=step + 0.008 * i, fate=f, char=0.45):
                b.box((0, 0, h / 2), (L / n + 0.01, 0.22, h), surf)
                b.box((0, 0, h + 0.03 + 0.006 * (i % 5)), (L / n + 0.01 + (0.16 if j in (0, n - 1) else 0), 0.32, 0.07), "conc")
            i += 1


def bales(b, x, y, rot, nx, ny, nz, step):
    """Straw, stacked: it hides what is behind it and stops a bullet or two."""
    with b.at(x, y, 0.05, rot):
        for k in range(nz):
            for j in range(ny):
                for i in range(nx - (k % 2)):
                    if k == nz - 1 and b.r.random() < 0.3:
                        continue
                    f = some(0.55, scatter(1.0, 25), gone)
                    with b.set(step=step + 0.01 * k, fate=f, char=1.0):
                        c = ((i - (nx - 1 - (k % 2)) / 2) * 1.02 + b.r.uniform(-0.03, 0.03), (j - (ny - 1) / 2) * 0.52, 0.21 + 0.42 * k)
                        b.box(c, (0.99, 0.50, 0.41), "straw", 0.05, (0, 0, b.r.uniform(-3, 3)), None, 1, False)


def straw(b):
    from kit import Paint

    s = b.p["straw"] = Paint("straw", "6b6045", 0.97, vary=0.2)
    s.patches("544a33", 5, 0.45, 0.7, 0.7, (0.3, 1, 1), detail=5).patches("7d7152", 18, 0.5, 0.75, 0.5, (0.2, 1, 1))
    s.over("40372a", s.line("x", 0.51, 0.018, 0.25), 0.6)
    s.relief(s.noise(30, 3, 0.6, (0.3, 1, 1)), 0.02)


def firewood(b, x, y, rot, L, h, step):
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=scatter(0.8, 40), char=1.0):
        nz = round(h / 0.15)
        for k in range(nz):
            for i in range(round(L / 0.16)):
                b.bar((-L / 2 + 0.16 * i + 0.08 * (k % 2), -0.24 + b.r.uniform(-0.03, 0.03), 0.08 + 0.145 * k), (-L / 2 + 0.16 * i + 0.08 * (k % 2), 0.24, 0.08 + 0.145 * k), 0.076, "log", 5)


def table(b, x, y, rot, step, things=True):
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=topple(tilt=75), char=0.8):
        b.box((0, 0, 0.76), (1.7, 0.85, 0.05), "ply")
        for sx in (-0.75, 0.75):
            for sy in (-0.35, 0.35):
                b.box((sx, sy, 0.37), (0.06, 0.06, 0.74), "wood")
        if things:
            b.box((-0.45, 0.12, 0.93), (0.42, 0.30, 0.28), "green", 0.02)
            b.box((0.1, 0.18, 0.89), (0.30, 0.26, 0.20), "black", 0.02)
            b.box((0.42, -0.12, 0.795), (0.70, 0.52, 0.012), "linen", 0, (0, 0, 8))
            b.bar((-0.60, 0.2, 1.05), (-0.62, 0.22, 1.75), 0.008, "black", 3)


def command():
    """Their command post: a farmhouse, its cellar dug out and roofed with logs, a net over the yard."""
    b = Site(31)
    straw(b)
    b.pad(16.4, 24.2)
    with b.at(1.1, 5.2):
        top, R = house(b, 8.6, 9.6, (("bsb.", "wbbw"), ("sb.b", "bw.w"), (".bd.", "b..b"), ("b.sb", "w.bw")), "render", "tile_y", 2.75, 2.9, 0.06, (0.22, 0.28))
        # the way in: a door they made themselves, with bags round it
        with b.piece(step=0.30, fate=gone):
            b.box((3.1, -4.95, 1.25), (1.1, 0.10, 2.05), "wood", 0.01)
            b.box((3.1, -5.02, 1.25), (0.9, 0.05, 0.12), "steel")
        for s in (-1, 1):
            b.bagwall([(3.1 + s * 1.0, -5.05), (3.1 + s * 1.05, -6.7)], 9, 0.40, 0.08, 0.4)
        # wires and masts from the ridge
        b.lattice(-1.2, -3.6, 5.2, 0.86, R - 1.0, 0.26)
        b.whip(1.6, 1.6, R - 0.6, 3.4, 0.92)
        b.dish(-3.4, -4.2, top + 0.9, 0.5, 210, 30, 0.93)
        b.rope((-1.2, -3.6, R + 3.6), (-3.9, 4.4, top), 0.012, 0.6)
        b.rope((-1.2, -3.6, R + 3.6), (4.0, -4.4, top), 0.012, 0.5)
    # the cellar: a roof of logs under earth and bags, steps down beside the house
    with b.at(-5.7, 5.6):
        for i in range(12):
            with b.set(step=0.30 + 0.008 * i, fate=some(0.5, scatter(0.6, 24, 0.2), topple(tilt=30, floor=0.2)), char=0.9):
                b.bar((-1.7, -2.5 + 0.44 * i, 1.08), (1.5, -2.5 + 0.44 * i, 1.14), 0.15, "log", 7)
        for s in (-1.45, 1.35):
            for j in range(4):
                with b.set(step=0.24 + 0.01 * j, fate=crumple(0.1), char=0.7):
                    b.bar((s, -2.7, 0.12 + 0.25 * j), (s, 2.7, 0.12 + 0.25 * j), 0.125, "log", 7)
        with b.piece(step=0.26, fate=gone):
            b.box((-0.05, 0.1, 0.5), (2.5, 4.9, 0.94), "black")
        with b.piece(step=0.44, fate=slump(0.45, 0.0), char=0.7):
            b.cloth(lambda u, v: ((2 * u - 1) * 2.25, -2.6 + 5.8 * v, 1.20 + 0.52 * (1 - abs(2 * u - 1) ** 3.0) * (1 - abs(2 * v - 1) ** 4) + 0.10 * noise.noise(Vector((u * 5, v * 9, 0))) - 1.5 * max(0, abs(2 * u - 1) - 0.80) * 5 * 0.95), 14, 14, "earth")
        b.bagwall([(-1.7, -2.75), (1.6, -2.75)], 3, 0.52, 0.05, 0.6)
        with b.at(0, 0, 1.18):
            b.bagwall([(-1.6, -2.55), (1.5, -2.55)], 3, 0.56, 0.05, 0.6)
    # the yard: a net on poles over the table where the war is run
    hang = lambda x, y: 2.55 + 0.35 * math.sin(x * 0.9 + 1) * math.cos(y * 0.8) - 0.03 * abs(x + 2.0)
    for x, y in ((-6.9, -6.6), (-2.6, -7.1), (1.6, -6.4), (-6.9, -1.6), (1.6, -1.9)):
        with b.piece(step=0.62, fate=topple(tilt=80), char=0.8):
            b.bar((x, y, 0), (x, y, hang(x, y) + 0.1), 0.05, "log", 6)
    b.net(-7.3, 2.0, -7.5, -1.2, hang, 0.90, 0.42, 0.24)
    table(b, -3.6, -4.4, 6, 0.70)
    table(b, -1.2, -4.0, 80, 0.71)
    for x, y, a in ((-3.9, -5.4, 0), (-2.9, -5.3, 30), (-0.3, -4.6, 100), (-4.0, -3.3, 170)):
        with b.set(step=0.72, fate=scatter(0.8, 60), char=0.9):
            b.crate(x, y, 0.05, 0.5, 0.36, 0.42, a, "green")
    wall(b, [(-7.8, -11.4), (-7.8, 1.9)], 1.7, 0.12)
    wall(b, [(-7.8, -11.4), (-1.6, -11.4)], 1.7, 0.18)
    wall(b, [(2.4, -11.4), (7.8, -11.4), (7.8, -1.2)], 1.7, 0.20)
    b.bagwall([(-1.2, -10.4), (-1.2, -8.6)], 7, 0.60, 0.06, 0.4, 2)
    b.generator(6.4, -3.0, 0, 0.80)
    for i in range(4):
        with b.set(step=0.78 + 0.01 * i, fate=scatter(1.4, 85), char=0.9):
            b.drum(6.8 - 0.62 * (i % 2), -5.2 - 0.62 * (i // 2), 0.05, "blue" if i % 3 else "oxide")
    bales(b, 5.2, -9.8, 4, 3, 2, 3, 0.66)
    b.load(3.0, -9.9, "ammo", 0.82, 6, 0.9)
    b.load(-6.3, -9.9, "tarp", 0.84, 3, 1.0)
    b.load(-4.7, -10.1, "bags", 0.85, -5, 0.6)
    b.heap(1.1, 5.0, 3.4, 3.8, 0.9, 26, ("wood", "log", "brick"), 0.85)
    b.heap(-5.6, 5.4, 1.4, 2.2, 0.4, 8, ("log",), 0.9)
    b.crater(-3.4, -4.4, 1.7)
    return b


def barracks():
    """A safe house: two floors of brick, every window shut, and a yard with a wall round it."""
    b = Site(32)
    b.pad(12.4, 18.4)
    with b.at(0.4, 4.0):
        top, R = house(b, 7.8, 9.0, (("bdb", "wbw"), ("b.sb", "b.wb"), (".b.", "b.b"), ("sb.", "wb.")), "brick", "tile_y", 2.75, 2.5, 0.06, (-0.24, 0.2))
        with b.piece(step=0.62, fate=topple(-90, 60), char=0.8):  # a porch with a tin roof
            for s in (-1.0, 1.0):
                b.beam((s, -5.9, 0.05), (s, -5.9, 2.45), 0.10, 0.10, "wood")
            b.sheet((-1.3, -6.15, 2.42), (1.3, -6.15, 2.42), (1.3, -4.55, 2.92), (-1.3, -4.55, 2.92), "rust_y", 2, 2)
        for s in (-1, 1):
            b.bagwall([(s * 1.25, -4.85), (s * 1.3, -6.3)], 7, 0.64, 0.06, 0.4)
        # a lean-to at the side where they cook
        with b.piece(step=0.66, fate=seq(crumple(0.3, 0.6), topple(0, 20, 0.0)), char=0.8):
            b.sheet((5.5, -2.6, 2.05), (5.5, 1.8, 2.05), (3.95, 1.8, 2.65), (3.95, -2.6, 2.65), "rust_y", 3, 2)
            for y in (-2.5, -0.4, 1.7):
                b.beam((5.4, y, 0.05), (5.4, y, 2.02), 0.09, 0.09, "wood")
        firewood(b, 4.85, 1.0, 90, 1.5, 1.2, 0.72)
        with b.piece(step=0.74, fate=topple(), char=1.0):  # half a drum for a stove
            b.disc((4.8, -1.4, 0.45), 0.30, 0.80, "oxide", "z", 12)
            b.bar((4.8, -1.2, 0.8), (4.8, -1.2, 2.9), 0.06, "zinc", 6)
    wall(b, [(-5.8, -1.0), (-5.8, -8.8), (-1.5, -8.8)], 1.8, 0.12)
    wall(b, [(1.7, -8.8), (5.8, -8.8), (5.8, -0.8)], 1.8, 0.16)
    with b.piece(step=0.34, fate=topple(-90, 82), char=0.6):  # a gate of welded sheet, half open
        b.box((-1.45, -8.85, 1.05), (0.12, 0.12, 2.1), "steel")
        b.box((1.65, -8.85, 1.05), (0.12, 0.12, 2.1), "steel")
        b.box((-0.75, -8.75, 1.0), (1.35, 0.05, 1.75), "blue", 0, (0, 0, 10))
        b.box((1.95, -7.95, 1.0), (1.35, 0.05, 1.75), "blue", 0, (0, 0, 100))
    with b.piece(step=0.80, fate=gone):  # washing
        b.bar((-5.0, -2.2, 0), (-5.0, -2.2, 2.3), 0.04, "wood", 5)
        b.bar((-5.0, -7.2, 0), (-5.0, -7.2, 2.3), 0.04, "wood", 5)
        b.tube([(-5.0, -2.2, 2.2), (-5.0, -4.7, 2.08), (-5.0, -7.2, 2.2)], 0.008, "rope", 3, False)
        for i, (k, L) in enumerate((("linen", 0.9), ("grey", 0.7), ("blue", 0.8), ("linen", 1.0), ("tarp", 0.8), ("red", 0.6))):
            y = -2.9 - 0.68 * i
            b.sheet((-5.0, y, 2.12 - L), (-5.0, y - 0.5, 2.12 - L), (-5.0, y - 0.5, 2.12), (-5.0, y, 2.12), k, 1, 2)
    table(b, 3.7, -5.0, 8, 0.78, False)
    for x, y, a in ((2.9, -6.0, 0), (4.1, -6.1, 12), (3.8, -4.0, 170)):
        with b.set(step=0.79, fate=scatter(0.8, 60), char=0.9):
            b.crate(x, y, 0.05, 0.55, 0.36, 0.42, a, "wood")
    b.load(-3.9, -8.0 + 0.4, "ammo", 0.82, 4, 0.8)
    with b.piece(step=0.84, fate=scatter(1.0, 50), char=0.9):  # a cart of water cans
        b.box((2.6, -7.7, 0.55), (1.0, 1.4, 0.06), "wood")
        for s in (-0.55, 0.55):
            b.disc((2.6 + s, -7.7, 0.36), 0.34, 0.08, "rubber", "x", 14)
        for i in range(3):
            for j in range(2):
                b.jerry(2.32 + 0.26 * i, -8.0 + 0.5 * j, 0.58, 0, "blue")
    b.whip(-2.6, 7.0, R - 0.9, 2.6, 0.92)
    b.heap(0.4, 4.0, 3.2, 3.6, 0.9, 26, ("wood", "brick", "brick"), 0.85)
    b.crater(1.0, -5.6, 1.5)
    return b


def wreck(b, x, y, z, rot, step, body="white", wheels=3):
    """A car being made into something else: cab and bed, no bonnet, up on blocks."""
    with b.at(x, y, z, rot), b.piece(step=step, fate=seq(crumple(0.2, 0.6), lean(8)), char=1.0):
        for s in (-0.5, 0.5):
            b.beam((s, -2.4, 0.62), (s, 2.5, 0.62), 0.08, 0.14, "steel")
        b.box((0, -1.7, 0.86), (0.6, 0.9, 0.5), "steel", 0.05)
        b.box((0, -2.35, 0.86), (1.2, 0.10, 0.5), "black")
        b.prism([(-1.05, 0.60), (-1.0, 1.12), (-0.45, 1.72), (0.75, 1.74), (0.85, 0.60)], "x", -0.84, 0.84, body, 0.04, 2)
        b.prism([(-0.90, 1.16), (-0.42, 1.64), (0.65, 1.65), (0.70, 1.16)], "x", -0.85, 0.85, "black")
        b.box((0, 1.75, 0.74), (1.6, 1.75, 0.06), "steel")
        for s in (-0.80, 0.80):
            b.box((s, 1.75, 0.96), (0.07, 1.75, 0.44), body, 0.01)
            for i, yy in enumerate((-1.55, 1.75)):
                if i + (s > 0) * 2 < wheels:
                    b.disc((s, yy, 0.40), 0.38, 0.24, "rubber", "x", 16, bevel=0.04)
                    b.disc((s * 1.08, yy, 0.40), 0.20, 0.16, "zinc", "x", 10)
                else:
                    b.box((s * 0.8, yy, 0.28), (0.3, 0.4, 0.55), "wood")


def motors():
    """The workshop: a barn where cars are cut up and welded into something that can fight."""
    b = Site(33)
    straw(b)
    b.pad(18.4, 20.4)
    with b.set(step=0.08, tx=0.6, char=0.7):
        for i in range(3):
            for j in range(3):
                b.box((-6.0 + 3.7 * i, 0.4 + 3.8 * j, 0.04), (3.67, 3.77, 0.14), "oilfloor", 0.01)
    with b.at(-2.3, 4.1):
        door = lambda x0, x1: None if -3.0 < x0 and x1 < 3.0 else 0.25
        shed(b, 11.4, 11.4, 3.7, 6.4, 4, 0.14, 0.42, 0.56, 0, "rust_y", "wood", "wood", True, (1.0, 1.0), door, 0.45, (4,))
        for s in (-1, 1):  # the barn doors, folded back
            with b.piece(step=0.74, fate=topple(-90, 78), char=0.8):
                b.box((s * 4.45, -6.02, 1.85), (2.6, 0.08, 3.3), "wood")
                b.beam((s * 5.65, -6.08, 0.35), (s * 3.25, -6.08, 3.35), 0.05, 0.18, "ply")
                for z in (0.5, 3.2):
                    b.box((s * 4.45, -6.08, z), (2.6, 0.05, 0.18), "ply")
    wreck(b, -4.3, 2.2, 0.12, 0, 0.76, "white", 2)
    # a gantry of pipe with a gun shield on its chain
    with b.at(0.1, 1.2, 0.12), b.piece(step=0.79, fate=topple(tilt=70), char=0.9):
        for s in (-1.3, 1.3):
            b.beam((s, -0.7, 0), (s, 0, 2.8), 0.08, 0.08, "oxide")
            b.beam((s, 0.7, 0), (s, 0, 2.8), 0.08, 0.08, "oxide")
        b.beam((-1.45, 0, 2.82), (1.45, 0, 2.82), 0.10, 0.16, "oxide")
        b.bar((0, 0, 1.9), (0, 0, 2.8), 0.016, "steel", 4)
        b.prism([(-0.6, 0.95), (0.6, 0.95), (0.5, 1.9), (-0.5, 1.9)], "y", -0.02, 0.02, "steel", 0.004)
    bench(b, -5.6, 9.05, 0, 3.0, 0.72)
    bench(b, -2.0, 9.05, 0, 2.6, 0.73)
    bottles(b, 0.4, 8.7, 20, 0.80)
    bales(b, 2.0, 8.6, 90, 3, 2, 3, 0.70)
    # the yard: a car in parts, one that is done but for its paint, scrap, tubes for rockets
    wreck(b, 6.2, 3.2, 0.05, 8, 0.66, "oxide", 1)
    with b.at(6.4, -3.4, 0.05, 90), b.piece(step=0.70, fate=scatter(1.4, 40), char=0.8):
        for i in range(9):
            q = i if i < 4 else i - 3.5 if i < 7 else i - 6
            b.bar((-1.5, -0.40 + 0.25 * q, 0.42 + 0.22 * ((i > 3) + (i > 6))), (1.5, -0.40 + 0.25 * q, 0.42 + 0.22 * ((i > 3) + (i > 6))), 0.11, "steel" if i % 3 else "oxide", 8)
        for s in (-0.9, 0.9):
            b.box((s, 0, 0.16), (0.14, 1.3, 0.28), "wood")
    with b.piece(step=0.68, fate=scatter(1.2, 50), char=0.9):  # doors and bonnets against the wall
        for i, k in enumerate(("white", "blue", "red", "white")):
            b.box((4.05 + 0.10 * i, 7.0 + 0.3 * i, 0.62), (0.05, 1.05, 1.0), k, 0.02, (0, -14, 4 * i))
    b.tyres(5.6, 7.6, 5, 0.60, 0.42)
    b.tyres(6.7, 7.9, 4, 0.62, 0.42)
    b.tyres(6.1, 8.7, 3, 0.64, 0.42)
    for i in range(5):
        with b.set(step=0.72 + 0.01 * i, fate=scatter(1.6, 85), char=0.9):
            b.drum(7.7, 6.2 + 0.62 * i, 0.05, ("blue", "oxide", "green")[i % 3])
    wall(b, [(-8.8, -9.6), (-3.2, -9.6)], 1.6, 0.14)
    wall(b, [(-8.8, -9.6), (-8.8, -3.0)], 1.6, 0.12)
    wall(b, [(4.6, -9.6), (8.8, -9.6), (8.8, -5.4)], 1.6, 0.16)
    b.load(-7.4, -8.0, "tarp", 0.82, 5, 1.0)
    b.load(-5.9, -8.2, "wood", 0.83, -4, 0.7)
    b.load(-7.5, -6.4, "bags", 0.84, 90, 0.6)
    b.generator(-7.6, -3.6, 4, 0.84)
    b.floodlight(4.4, -8.4, 3.8, 25)
    b.net(5.0, 8.8, -5.6, -1.2, lambda x, y: 1.5 + 0.25 * math.sin(x * 2) * math.cos(y), 0.90, 0.36, 0.34, gone)
    b.heap(-2.3, 4.2, 4.4, 4.4, 0.8, 26, ("wood", "wood", "steel"), 0.95)
    b.crater(0.6, -5.0, 1.8)
    return b


def depot():
    """A cache: what was carried in by night, under straw, sheets and nets along an old barn wall."""
    b = Site(34)
    straw(b)
    b.pad(18.4, 16.4)
    # a pole barn with straw in it, crates behind the straw
    W, D = 9.6, 6.6
    with b.at(-3.4, 3.6):
        ys = (-3.2, 0.0, 3.2)
        for i in range(4):
            x = -4.6 + 3.07 * i
            for j, y in enumerate(ys):
                h = 3.6 - 0.35 * j
                with b.piece(step=0.10 + 0.02 * i, fate=some(0.5, lean(20), topple(tilt=80)), char=0.9):
                    b.bar((x, y, 0), (x, y, h), 0.11, "log", 7)
            with b.piece(step=0.20 + 0.01 * i, fate=some(0.4, topple(tilt=40, floor=0.3)), char=0.9):
                b.beam((x, -3.7, 3.72), (x, 3.7, 2.92), 0.10, 0.18, "wood")
        for i in range(10):
            x0, x1 = -5.2 + 1.04 * i, -5.2 + 1.04 * (i + 1) + 0.04
            f = seq(sink(0.30, 0.6, 0.4, 0.4), crumple(0.2, 0.8)) if b.r.random() < 0.6 else seq(topple(tilt=25), scatter(1.2, 20))
            with b.set(step=0.28 + 0.012 * i, fate=f, char=0.8):
                z = 0.012 * (i % 2)
                b.sheet((x0, -3.9, 3.88 + z), (x1, -3.9, 3.88 + z), (x1, 3.9, 3.02 + z), (x0, 3.9, 3.02 + z), "rust_x" if "rust_x" in b.p else "sheet_x", 1, 5)
        for i in range(9):
            x0 = -4.7 + 1.04 * i
            with b.set(step=0.40 + 0.01 * i, fate=topple(90, 82) if i % 3 else crumple(0.1), char=0.8):
                b.sheet((x0 + 1.03, 3.35, 0.15), (x0, 3.35, 0.15), (x0, 3.35, 3.0), (x0 + 1.03, 3.35, 3.0), "wood", 1, 3)
        bales(b, -3.0, -2.0, 0, 3, 2, 4, 0.52)
        bales(b, -3.9, 0.9, 90, 4, 1, 5, 0.50)
        for i in range(3):
            b.load(0.0 + 1.35 * i, 1.9, ("ammo", "wood", "ammo")[i], 0.58 + 0.01 * i, b.r.uniform(-4, 4), 1.35)
            b.load(0.0 + 1.35 * i, 0.5, ("wood", "bags", "tarp")[i], 0.60 + 0.01 * i, b.r.uniform(-4, 4), 1.0)
        b.load(1.2, -1.2, "cans", 0.64, 5)
    # an old sea container dug in under earth, its doors to the front
    with b.at(4.9, 3.0):
        b.container(0, 0.6, 0.0, 0, 6.06, "blue", 0.14, False)
        with b.piece(step=0.44, fate=slump(0.62, 0.0), char=0.5):
            def cover(u, v):
                x, y = (2 * u - 1) * 3.2, -2.3 + v * 7.2
                dx, dy = max(0, abs(x) - 1.25), max(0, y - 3.5)
                d = math.hypot(dx, dy) / 1.85
                n = noise.noise(Vector((x * 0.9, y * 0.9, 5)))
                z = 2.95 * max(0.0, 1 - d**1.5) + 0.14 * n * (d < 1)
                return x, y, z if z > 0.03 else -0.15

            b.cloth(cover, 20, 18, "earth", True)
        with b.at(0, 0, 2.72):
            b.bagwall([(-1.3, -2.25), (1.3, -2.25)], 3, 0.60, 0.04, 0.6)
        for s in (-1, 1):
            b.bagwall([(s * 1.45, -2.4), (s * 2.7, -2.7)], 8, 0.58, 0.06, 0.4)
        b.net(-2.6, 2.6, -2.9, 4.0, lambda x, y: cover((x / 3.2 + 1) / 2, (max(y, -2.2) + 2.3) / 7.2)[2] + 0.16, 0.90, 0.40, 0.38, gone)
    # drums of diesel half under a sheet, and what the lorries left in the yard
    for i in range(8):
        with b.set(step=0.66 + 0.01 * i, fate=scatter(1.6, 85), char=1.0):
            b.drum(-8.0 + 0.62 * (i % 4), -4.4 - 0.62 * (i // 4), 0.05, ("oxide", "blue", "green")[i % 3])
    b.fly(-7.0, -4.8, 3.2, 2.2, 1.5, 1.9, 0.72)
    b.load(-3.6, -5.2, "tarp", 0.76, 3, 1.2)
    b.load(-2.1, -5.3, "bags", 0.77, -4, 0.8)
    b.load(-0.6, -5.1, "ammo", 0.78, 5, 0.8)
    b.load(2.2, -3.2, "wood", 0.79, 8, 0.8)
    b.load(7.6, -4.6, "water", 0.80, 0, 0.6)
    with b.at(3.0, -5.8, 0.05, 70), b.piece(step=0.82, fate=topple(tilt=40), char=0.9):  # a farm cart
        b.box((0, 0, 0.78), (1.7, 3.0, 0.08), "wood")
        for s in (-0.85, 0.85):
            b.box((s, 0, 1.0), (0.05, 3.0, 0.40), "wood")
            for y in (-0.9, 0.9):
                b.disc((s * 1.12, y, 0.42), 0.40, 0.14, "rubber", "x", 16, bevel=0.03)
        b.bar((0, -1.5, 0.6), (0, -2.8, 0.35), 0.05, "steel", 6)
        b.shrouded(0, 0.1, 0.82, 1.4, 2.4, 0.75)
    bales(b, 6.6, -6.4, 10, 2, 2, 2, 0.70)
    wall(b, [(-8.8, -7.6), (-4.4, -7.6)], 1.3, 0.12)
    b.heap(-3.6, 3.4, 3.8, 2.6, 0.7, 20, ("wood", "log", "steel"), 1.0)
    b.heap(4.9, 3.4, 1.4, 2.2, 0.4, 6, ("steel",), 0.9)
    b.crater(-1.0, -2.2, 1.5)
    return b


def forward():
    """The mouth of a tunnel: a frame of timber in a bank of the earth that came out of it, a net and
    cut branches over it, and what is needed to dig on."""
    b = Site(35)
    b.pad(10.4, 10.4, cell=1.2)
    r = b.r
    F = -0.55  # the face of the frame
    n = lambda x, y: noise.noise(Vector((x * 0.8 + 4, y * 0.8, 6.7)))

    def bank(x, y):
        dx, dy = max(0, abs(x) - 1.0), max(0, y - 1.9, F - 0.1 - y)
        d = math.hypot(dx / 3.2, dy / 2.4)
        z = 2.75 * max(0.0, 1 - d**1.25) + 0.22 * n(x, y) * (d < 1)
        if y < F + 0.25 and abs(x) < 1.35:  # the cut that leads in
            z = min(z, 0.02)
        return z if z > 0.03 else -0.15

    with b.piece(step=0.10, fate=slump(0.6, 0.75), char=0.45):
        b.cloth(lambda u, v: ((2 * u - 1) * 4.5, -3.2 + 8.0 * v, bank((2 * u - 1) * 4.5, -3.2 + 8.0 * v)), 32, 28, "earth", False)
    with b.piece(step=0.12, fate=gone):
        b.box((0, F + 1.0, 1.02), (1.9, 1.9, 2.05), "black")
    # the frame, doubled, with boards behind it
    for k in range(3):
        y = F - 0.55 * k
        for s in (-1, 1):
            with b.set(step=0.20 + 0.03 * k, fate=some(0.5, lean(24), topple(tilt=70)), char=0.9):
                b.box((s * 1.06, y, 1.08), (0.22, 0.22, 2.2), "log", 0.03, (0, s * 3, 0))
        with b.set(step=0.24 + 0.03 * k, fate=some(0.3, topple(tilt=20, floor=0.3), scatter(0.8, 30)), char=0.9):
            b.bar((-1.45, y, 2.26), (1.45, y, 2.30), 0.14, "log", 8)
    for i in range(7):  # the lid of the way in
        with b.set(step=0.34 + 0.01 * i, fate=some(0.5, scatter(0.7, 30, 0.1)), char=0.9):
            b.bar((-1.3 + 0.43 * i, F - 1.35 + r.uniform(-0.1, 0.1), 2.44), (-1.3 + 0.43 * i, F + 0.6, 2.50), 0.10, "log", 6)
    for s in (-1, 1):  # planks that hold the sides of the cut
        for j in range(8):
            h = 0.12 + 0.24 * j
            L = 2.2 - 0.18 * j
            with b.set(step=0.28 + 0.01 * j, fate=some(0.6, crumple(0.1), scatter(0.6, 40)), char=0.8):
                b.box((s * 1.24, F - 0.05 - L / 2, h), (0.06, L, 0.22), "wood", 0, (0, s * 3, r.uniform(-1, 1)))
    # steps down, a lamp, and the pipe that lets air in
    with b.piece(step=0.44, fate=crumple(0.15), char=0.7):
        for i in range(4):
            b.box((0, F - 1.75 + 0.42 * i, 0.10 - 0.012 * i), (1.7, 0.36, 0.05), "wood")
    with b.piece(step=0.70, fate=gone):
        b.bar((0.55, F - 0.02, 2.12), (0.55, F - 0.02, 1.92), 0.008, "black", 3)
        b.disc((0.55, F - 0.02, 1.88), 0.06, 0.10, "white", "z", 8)
    with b.piece(step=0.66, fate=lean(30), char=0.6):
        b.tube([(1.0, 2.3, 1.8), (1.0, 2.3, 3.5), (1.0, 2.05, 3.7), (1.0, 1.8, 3.6)], 0.13, "zinc", 8)
    # bags either side, and over the lintel
    with b.at(0, 0, 2.52):
        b.bagwall([(-1.7, F - 1.25), (1.7, F - 1.25)], 3, 0.54, 0.05, 0.6)
    for s in (-1, 1):
        b.bagwall([(s * 1.55, -1.95), (s * 2.6, -2.5)], 7, 0.52, 0.06, 0.4, 2)
    b.duckboard(0, -3.3, 2.6, 0, 1.1, 0.60)
    # a truck on rails full of earth, spoil, tools
    with b.piece(step=0.62, fate=some(0.6, crumple(0.2)), char=0.6):
        for s in (-0.35, 0.35):
            b.beam((s + 0.0, F - 0.1, 0.17), (s - 1.0, -4.9, 0.17), 0.05, 0.06, "steel")
    with b.at(-0.9, -4.1, 0.2, -12), b.piece(step=0.74, fate=topple(tilt=60), char=0.7):
        b.box((0, 0, 0.52), (0.85, 1.25, 0.60), "oxide", 0.02, None, (0.78, 0.86))
        b.mound(0, 0, 0.36, 0.55, 0.26, "earth", 9, 3, 0.80)
        for s in (-0.38, 0.38):
            for y in (-0.4, 0.4):
                b.disc((s, y, 0.13), 0.14, 0.06, "steel", "x", 10)
    b.mound(3.4, -3.3, 1.35, 1.15, 0.85, "earth", 12, 4)
    b.mound(-3.7, -3.0, 1.0, 0.9, 0.55, "pit", 11, 3)
    with b.piece(step=0.76, fate=scatter(0.9, 70), char=0.8):
        for i in range(4):
            x = 2.35 + 0.16 * i
            b.bar((x, -2.9, 0.05), (x + 0.12, -2.45, 1.35), 0.018, "wood", 4)
            b.box((x, -2.93, 0.18), (0.18, 0.03, 0.28), "steel", 0, (-18, 0, 0))
        for i in range(3):
            b.disc((1.75 + 0.36 * i, -4.2 + 0.1 * i, 0.20), 0.16, 0.30, "zinc", "z", 10, r2=0.12)
    with b.piece(step=0.72, fate=scatter(0.9, 30), char=0.9):  # pit props waiting to go down
        for i in range(9):
            q = i if i < 5 else i - 4.5
            b.bar((-4.5 + 0.21 * q, -1.6, 0.14 + 0.18 * (i > 4)), (-4.5 + 0.21 * q + 0.05, 0.6, 0.14 + 0.18 * (i > 4)), 0.10, "log", 6)
    b.load(3.6, -0.6, "ammo", 0.80, 12, 0.7)
    for i in range(3):
        with b.set(step=0.82, fate=scatter(1.0, 80), char=0.9):
            b.jerry(2.7 + 0.22 * i, -1.35, 0.05, 90, "blue")
    # a net over it, and branches, dead by now
    top = lambda x, y: max(bank(x, y), 2.62 - 1.1 * max(0, abs(x) - 1.5) - 0.8 * max(0, y - 0.3)) + 0.22
    b.net(-3.6, 3.6, -2.0, 3.6, top, 0.92, 0.34, 0.42, gone)
    with b.piece(step=0.95, fate=gone, near=True):
        for i in range(26):
            a = r.uniform(0, TAU)
            k = 1.0 + 2.0 * r.random()
            x, y = math.cos(a) * k * 1.15, 0.9 + math.sin(a) * k
            z = top(x, y)
            c = (x + r.uniform(-0.7, 0.7), y + r.uniform(-0.7, 0.7), z + r.uniform(0.1, 0.45))
            b.bar((x, y, z - 0.05), c, 0.022, "log", 3)
            for j in range(3):
                q = Vector((x, y, z)).lerp(Vector(c), 0.4 + 0.3 * j)
                b.box(q, (0.34, 0.20, 0.02), "net1" if j % 2 else "net2", 0, (r.uniform(-40, 40), r.uniform(-40, 40), r.uniform(0, 180)))
    b.heap(0, 0.2, 1.4, 1.3, 0.4, 12, ("log", "wood"), 0.9)
    b.crater(1.6, -3.6, 1.1)
    return b


def bunker():
    """A gun nest: tyres full of earth, bags and pavement slabs, a tin roof with bags on it, and the
    gun looking out between."""
    b = Site(36)
    r = b.r
    F = -1.75
    with b.piece(step=0.12, fate=gone):
        b.box((0, 0.15, 0.80), (2.7, 2.6, 1.5), "black")
    ring = [(-1.95, 1.7), (-2.05, 0.6), (-2.05, -0.5), (-1.85, -1.55), (-0.95, -1.95), (0.0, -2.05), (0.95, -1.95), (1.85, -1.55), (2.05, -0.5), (2.05, 0.6), (1.95, 1.7)]
    for i, (x, y) in enumerate(ring):  # tyres, three or five high
        high = 3 if 3 < i < 7 else 5
        for j in range(high):
            f = scatter(1.4, 25) if j > 1 and r.random() < 0.7 else crumple(0.06)
            with b.piece(step=0.08 + 0.05 * j + 0.003 * i, fate=f, char=0.8):
                b.tyre(x + r.uniform(-0.06, 0.06), y + r.uniform(-0.06, 0.06), 0.02 + 0.30 * j, 0.54, 0.31)
                if j == high - 1:
                    b.disc((x, y, 0.02 + 0.30 * j + 0.24), 0.36, 0.10, "earth", "z", 9)
    b.bagwall([(-1.6, -2.80), (0, -2.84), (1.6, -2.80)], 4, 0.40, 0.08, 0.4)
    for s in (-1, 1):
        b.bagwall([(s * 1.55, -2.6), (s * 2.65, -1.5), (s * 2.72, 0.7)], 4, 0.42, 0.08, 0.4)
        with b.set(step=0.36, fate=lean(20), char=0.8):
            b.box((s * 1.45, F + 0.1, 0.95), (0.18, 0.18, 1.9), "log", 0.02)
            b.box((s * 1.45, 1.65, 1.05), (0.18, 0.18, 2.1), "log", 0.02)
        with b.piece(step=0.30, fate=topple(-90, 60), char=0.5):  # slabs from the pavement
            b.box((s * 1.0, -2.60, 0.60), (0.9, 0.09, 1.15), "conc", 0.01, (-5, 0, s * 5))
    with b.set(step=0.42, fate=scatter(0.8, 30), char=0.8):
        b.bar((-1.9, F + 0.1, 1.92), (1.9, F + 0.1, 1.92), 0.10, "log", 7)
        b.bar((-1.9, 1.65, 2.14), (1.9, 1.65, 2.14), 0.10, "log", 7)
    for i in range(4):  # a tin roof
        x0 = -2.15 + 1.08 * i
        with b.set(step=0.48 + 0.02 * i, fate=seq(topple(tilt=24, floor=0.4), crumple(0.4, 0.8)), char=0.8):
            b.sheet((x0, -2.25, 1.99 + 0.01 * (i % 2)), (x0 + 1.12, -2.25, 1.99 + 0.01 * (i % 2)), (x0 + 1.12, 2.1, 2.27), (x0, 2.1, 2.27), "sheet_x", 1, 4)
    with b.at(0, 0, 2.05):
        b.bagwall([(-1.9, -1.9), (1.9, -1.9)], 2, 0.62, 0.05, 0.7)
        b.bagwall([(-1.6, 0.0), (1.7, 0.1)], 1, 0.64, 0.05, 0.7)
    with b.piece(step=0.66, fate=scatter(0.8, 40), char=0.6):
        b.tyre(-0.9, 0.9, 2.18, 0.42, 0.24)
        b.tyre(1.1, 1.0, 2.20, 0.42, 0.24)
    # the gun, on its legs, on a plank
    with b.piece(step=0.74, fate=topple(tilt=50), char=0.8):
        b.box((0, -1.72, 1.12), (1.9, 0.42, 0.06), "wood")
        b.box((0, -1.65, 1.36), (0.13, 0.75, 0.16), "steel", 0.015)
        b.tube([(0, -2.0, 1.38), (0, -2.95, 1.38), (0, -2.97, 1.38), (0, -3.08, 1.38)], [0.028, 0.022, 0.04, 0.034], "steel", 7)
        for s in (-1, 1):
            b.bar((0, -1.75, 1.30), (s * 0.28, -1.95, 1.15), 0.018, "steel", 4)
        b.box((0.16, -1.65, 1.30), (0.18, 0.26, 0.18), "green", 0.015)
    b.load(1.0, 2.3, "ammo", 0.80, 5, 0.5)
    with b.set(near=False):
        b.net(-2.4, 2.4, -2.1, 2.2, lambda x, y: 2.30 + 0.03 * y + 0.10 * math.sin(x * 3), 0.92, 0.26, 0.50, gone)
    b.heap(0.1, 0.0, 1.5, 1.5, 0.45, 9, ("log", "steel", "rubber"), 0.95)
    b.marks = dict(slot=(0, F - 0.3, 1.38))
    return b


ALL = {
    "rebel_command": (command, 2048),
    "rebel_barracks": (barracks, 2048),
    "rebel_depot": (depot, 2048),
    "rebel_motors": (motors, 2048),
    "rebel_forward": (forward, 1536),
    "rebel_bunker": (bunker, 1024),
}
