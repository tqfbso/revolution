"""The buildings of a base, at true size. The front is towards -y, the origin on the ground in the
middle. Steps: ground and earth walls first, then frames, skins and roofs, then masts and stores."""

import math

import bpy  # noqa: F401 (first: it makes mathutils importable)
import numpy as np
from mathutils import Matrix, Vector, noise

from kit import TAU, Site, buckle, crumple, gone, lean, scatter, seq, sink, some, stay, topple


def bay(b, x, y, z, rot, W, H, kind="window", surf="render", step=0.3, fate=stay, char=0.7, T=0.24, shut=0):
    """One bay of a wall, its outside towards -y: blank, with a window or with a door. shut: 1 the
    window boarded up, 2 filled with sandbags half way."""
    ow, oh, sill = dict(window=(1.30, 1.45, 0.95), door=(1.15, 2.15, 0.0), blank=(0, 0, 0), slit=(1.5, 0.5, 1.75))[kind]
    with b.at(x, y, z, rot), b.piece(step=step, fate=fate, char=char):
        if not ow:
            b.box((0, 0, H / 2), (W, T, H), surf)
            return
        k = (W - ow) / 2
        for s in (-1, 1):
            b.box((s * (ow + k) / 2, 0, H / 2), (k, T, H), surf)
        if sill:
            b.box((0, 0, sill / 2), (ow, T, sill), surf)
            b.box((0, -T / 2 - 0.05, sill - 0.03), (ow + 0.24, 0.16, 0.07), "conc")
        top = sill + oh
        b.box((0, 0, (H + top) / 2), (ow, T, H - top), surf)
        b.box((0, -T / 2 - 0.02, top + 0.09), (ow + 0.36, 0.08, 0.18), "conc")
        if kind == "door":
            b.box((0, 0.02, oh / 2), (ow, 0.06, oh), "green", 0.0)
            b.box((0, -0.03, oh * 0.74), (ow * 0.5, 0.05, 0.42), "glass")
            b.box((ow * 0.36, -0.05, 1.0), (0.05, 0.07, 0.2), "zinc")
            return
        if shut == 1:
            for i in range(5):
                b.box((0, -T / 2 + 0.03, sill + oh * (i + 0.5) / 5), (ow - 0.02, 0.05, oh / 5 - 0.03), "ply", 0, (0, b.r.uniform(-2, 2), 0))
            return
        b.box((0, 0.02, sill + oh / 2), (ow, 0.04, oh), "glass")
        for s in (-1, 0, 1):
            b.box((s * (ow / 2 - 0.04), -0.02, sill + oh / 2), (0.08, 0.07, oh), "linen")
        for t in (0.04, oh * 0.66, oh - 0.04) if oh > 1 else (0.04, oh - 0.04):
            b.box((0, -0.02, sill + t), (ow, 0.07, 0.07), "linen")
        if shut == 2:
            for j in range(4):
                for i in range(3):
                    b.bag(-0.42 + 0.42 * i + 0.1 * (j % 2), -T / 2 - 0.02, sill + 0.02 + 0.15 * j, 0, 0.44)


def drop(tilt=14, floor=0.4, d=0.4):
    """A slab come straight down, and broken."""

    def f(p, r):
        c = p.mean(0)
        a = r.uniform(0, TAU)
        m = Matrix.Rotation(math.radians(r.uniform(0.4, 1) * tilt), 4, Vector((math.cos(a), math.sin(a), 0)))
        q = (p - c) @ np.array(m.to_3x3()).T + c
        q[:, 0] += r.uniform(-d, d)
        q[:, 1] += r.uniform(-d, d)
        q[:, 2] += floor * r.uniform(0.5, 1.3) - q[:, 2].min()
        return q

    return f


def digits(b, text, x, y, z, h, surf="white"):
    """Stencilled figures on a wall that looks towards -y, x their middle."""
    on = {"0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg"}
    w, t = h * 0.5, h * 0.15
    x -= (len(text) - 1) * h * 0.36
    for ch in text:
        for s in on[ch]:
            px, pz, sx, sz = dict(
                a=(0, 1, w - t * 1.3, t), g=(0, 0.5, w - t * 1.3, t), d=(0, 0, w - t * 1.3, t),
                f=(-0.5, 0.75, t, h / 2 - t * 1.2), b=(0.5, 0.75, t, h / 2 - t * 1.2),
                e=(-0.5, 0.25, t, h / 2 - t * 1.2), c=(0.5, 0.25, t, h / 2 - t * 1.2),
            )[s]  # fmt: skip
            b.box((x + px * (w - t), y, z + pz * (h - t)), (sx, 0.015, sz), surf)
        x += h * 0.72


def stairs(b, x, y0, y1, z0, z1, step, w=0.9):
    """A steel stair going up from y0 to y1, with rails."""
    n = round(abs(z1 - z0) / 0.24)
    with b.piece(step=step, fate=topple(tilt=58), char=0.6):
        for s in (-w / 2, w / 2):
            b.beam((x + s, y0, z0), (x + s, y1, z1), 0.05, 0.22, "frame")
            b.bar((x + s, y0, z0 + 1.0), (x + s, y1, z1 + 1.0), 0.026, "ochre", 4)
            for i in range(4):
                t = i / 3
                y, z = y0 + (y1 - y0) * t, z0 + (z1 - z0) * t
                b.bar((x + s, y, z), (x + s, y, z + 1.0), 0.02, "ochre", 4)
        for i in range(n):
            t = (i + 0.5) / n
            b.box((x, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t + 0.08), (w, 0.27, 0.04), "frame")


def rail(b, pts, z, step):
    """A hand rail along points."""
    with b.piece(step=step, fate=gone):
        for h in (0.52, 1.0):
            b.tube([(*p, z + h) for p in pts], 0.024, "ochre", 4, True, False)
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            n = max(1, round(math.hypot(x1 - x0, y1 - y0) / 1.3))
            for i in range(n + 1):
                x, y = x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n
                b.bar((x, y, z), (x, y, z + 1.0), 0.022, "ochre", 4)


def command():
    """A headquarters of two floors in concrete, behind earth walls, its roof full of aerials."""
    b = Site(11)
    b.pad(16.4, 24.4)
    # earth walls: a ring open to the front, the opening covered by a wall set back
    b.earthwall([(-2.6, -11.2), (-7.4, -11.2), (-7.4, 11.3), (7.4, 11.3), (7.4, -11.2), (3.0, -11.2)], 1.5, 1.15, 0.02, 0.16, 0.3)
    for i, x in enumerate((-1.5, 1.9)):
        b.barrier(x, -11.7, 8 - 14 * i)
    # the house: four bays wide, three deep, each floor its bays, posts and slab
    X0, Y0, BX, BY, H = -5.0, 1.6, 2.5, 2.8, 3.15
    X1, Y1 = X0 + 4 * BX, Y0 + 3 * BY
    r = b.r
    with b.set(step=0.12, char=0.8):
        b.box(((X0 + X1) / 2, (Y0 + Y1) / 2, 0.12), (X1 - X0 + 0.5, Y1 - Y0 + 0.5, 0.30), "conc", 0.03)
    low = lambda az: some(0.62, crumple(0.10, 0.9), seq(topple(az, 80), crumple(0.12, 1.0)))
    high = lambda az: some(0.34, seq(lambda p, q: p - [0, 0, 2.6], lean(r.uniform(8, 22), az + 180), crumple(0.12, 0.8)), seq(topple(az, 78, 0.2, 0.7), crumple(0.12, 1.0)))
    front = (("window", 2), ("door", 0), ("window", 2), ("window", 0)), (("window", 0), ("window", 0), ("window", 1), ("window", 0))
    side = (("window", 2), ("blank", 0), ("window", 1)), (("window", 0), ("window", 0), ("window", 0))
    right = (("window", 0), ("blank", 0), ("window", 2)), (("window", 0), ("door", 0), ("window", 1))
    back = (("window", 1), ("blank", 0), ("blank", 0), ("window", 0)), (("window", 0), ("window", 0), ("window", 1), ("window", 0))
    for f in (0, 1):
        z = 0.25 + f * (H + 0.22)
        st = 0.20 + 0.20 * f
        fate = high if f else low
        for i in range(4):
            k, s = front[f][i]
            bay(b, X0 + BX * (i + 0.5), Y0, z, 0, BX, H, k, "render", st + 0.02 * i, fate(-90), shut=s)
            k, s = back[f][i]
            bay(b, X1 - BX * (i + 0.5), Y1, z, 180, BX, H, k, "render", st + 0.10 + 0.02 * i, fate(90), shut=s)
        for i in range(3):
            k, s = side[f][i]
            bay(b, X0, Y1 - BY * (i + 0.5), z, -90, BY, H, k, "render", st + 0.12 - 0.02 * i, fate(180), shut=s)
            k, s = right[f][i]
            bay(b, X1, Y0 + BY * (i + 0.5), z, 90, BY, H, k, "render", st + 0.06 + 0.02 * i, fate(0), shut=s)
        # posts stand a little proud of the walls
        for i in range(5):
            for y, d in ((Y0, -1), (Y1, 1)):
                with b.set(step=st - 0.02, fate=some(0.55 if f else 0.9, seq(lambda p, q: p if p[:, 2].max() < 4 else p - [0, 0, 2.2], lean(r.uniform(2, 12))), topple(tilt=80)), char=0.7):
                    b.box((X0 + BX * i, y + d * 0.05, z + H / 2), (0.36, 0.36, H), "conc", 0.015)
        for i in (1, 2):
            for x, d in ((X0, -1), (X1, 1)):
                with b.set(step=st - 0.02, fate=some(0.5, lean(8), gone), char=0.7):
                    b.box((x + d * 0.05, Y0 + BY * i, z + H / 2), (0.36, 0.36, H), "conc", 0.015)
        # the slab above, in the pieces it breaks into
        e = 0.22 if f == 0 else 0.42
        for i in range(4):
            for j in range(3):
                x0 = X0 + BX * i - (e if i == 0 else 0)
                x1 = X0 + BX * (i + 1) + (e if i == 3 else 0)
                y0 = Y0 + BY * j - (e if j == 0 else 0)
                y1 = Y0 + BY * (j + 1) + (e if j == 2 else 0)
                with b.set(step=st + 0.14 + 0.008 * (i + j), fate=seq(drop(26, 0.45 + 0.7 * f, 0.5), crumple(0.10, 0.8)), char=0.85, tx=0.7):
                    b.box(((x0 + x1) / 2, (y0 + y1) / 2, z + H + 0.11), (x1 - x0, y1 - y0, 0.22), "conc" if f == 0 else "felt")
    T = 0.25 + 2 * (H + 0.22)  # the roof
    # the edge of the roof
    e = 0.36
    for i in range(4):
        for y, az in ((Y0 - e, -90), (Y1 + e, 90)):
            with b.set(step=0.58 + 0.01 * i, fate=some(0.6, topple(az, 60, 0.4, 0.8), scatter(1.5, 60)), char=0.7):
                w = BX + (e if i in (0, 3) else 0)
                x = X0 + BX * (i + 0.5) + (-e / 2 if i == 0 else e / 2 if i == 3 else 0)
                b.box((x, y, T + 0.10), (w, 0.20, 0.72), "render")
                b.box((x, y, T + 0.49), (w, 0.30, 0.09), "zinc")
    for i in range(3):
        for x, az in ((X0 - e, 180), (X1 + e, 0)):
            with b.set(step=0.60 + 0.01 * i, fate=some(0.6, topple(az, 60, 0.4, 0.8), scatter(1.5, 60)), char=0.7):
                b.box((x, Y0 + BY * (i + 0.5), T + 0.10), (0.20, BY, 0.72), "render")
                b.box((x, Y0 + BY * (i + 0.5), T + 0.49), (0.30, BY, 0.09), "zinc")
    # over the door: a canopy, blast walls of sandbags, a number, a lamp
    dx = X0 + 1.5 * BX
    with b.piece(step=0.44, fate=topple(-90, 60), char=0.7):
        b.box((dx, Y0 - 0.95, 2.78), (2.5, 1.7, 0.16), "conc", 0.02)
        for s in (-1.1, 1.1):
            b.bar((dx + s, Y0 - 1.65, 0.05), (dx + s, Y0 - 1.65, 2.7), 0.06, "frame", 8)
    b.bagwall([(dx - 1.35, Y0 - 0.35), (dx - 1.35, Y0 - 2.4)], 8, 0.46, 0.08, 0.5)
    b.bagwall([(dx + 1.35, Y0 - 0.35), (dx + 1.35, Y0 - 2.4)], 8, 0.48, 0.08, 0.5)
    with b.piece(step=0.62, fate=gone):
        b.box((dx, Y0 - 1.83, 2.80), (1.5, 0.05, 0.62), "green")
        digits(b, "01", dx, Y0 - 1.87, 2.56, 0.46)
    b.duckboard(dx, -3.0, 4.6, 0, 1.3, 0.24)
    # sandbags on the roof: a post for the lookout at the front corner, with a roof of its own
    with b.at(0, 0, T):
        b.bagwall([(X0 + 0.1, Y0 + 2.9), (X0 + 0.1, Y0 + 0.1), (X0 + 3.4, Y0 + 0.1)], 6, 0.68, 0.05, 2)
    aerials(b, X0, X1, Y0, Y1, T)
    # out at the side: a steel stair to the upper floor
    stairs(b, X1 + 0.95, Y0 - 1.0, Y0 + BY + 0.4, 0.1, 0.25 + H + 0.2, 0.62, 0.95)
    with b.piece(step=0.63, fate=topple(tilt=70), char=0.6):
        b.box((X1 + 0.85, Y0 + BY * 1.5 + 0.2, 0.25 + H + 0.18), (1.35, 1.9, 0.08), "frame")
        for y in (0.75, 2.2):
            b.bar((X1 + 1.42, Y0 + BY + y - 0.2, 0.05), (X1 + 1.42, Y0 + BY + y - 0.2, 0.25 + H + 0.15), 0.05, "frame", 6)
    rail(b, [(X1 + 1.47, Y0 + BY + 0.5), (X1 + 1.47, Y0 + BY + 2.5), (X1 + 0.3, Y0 + BY + 2.5)], 0.25 + H + 0.2, 0.64)
    # the coolers on the walls, the cables up to the roof, a rain pipe
    for x, y, z, a in ((X0 - 0.36, 4.4, 5.3, -90), (X0 - 0.36, 7.2, 5.3, -90), (X0 - 0.36, 6.0, 2.4, -90), (X1 + 0.36, 7.4, 5.5, 90), (3.75, Y0 - 0.36, 3.75, 0), (-3.75, Y0 - 0.36, 3.72, 0)):
        with b.piece(step=0.70, fate=scatter(1.2, 60), char=0.7):
            b.aircon(x, y, z, a)
    with b.piece(step=0.66, fate=gone):
        for x, y in ((X0 - 0.12, Y0 + 0.35), (X1 + 0.12, Y1 - 0.35)):
            b.bar((x * 1.03, y, 0.2), (x * 1.03, y, T), 0.055, "zinc", 6)
    # the net: from the roof over the front yard
    def yard(x, y):
        v = (y + 8.6) / 8.2
        p = 0.34 * abs(math.cos((x + 0.45) * math.pi / 4.6)) * (0.4 + 0.6 * math.sin(math.pi * max(0, min(1, v))))
        return 2.45 + 0.35 * v + p - 0.25 * math.sin(math.pi * v)
    for x in (0.9, 3.4, 5.9):
        for y in (-8.5, -3.6):
            with b.piece(step=0.74, fate=topple(tilt=80), char=0.8):
                b.bar((x, y, 0), (x, y, yard(x, y)), 0.045, "wood", 5)
                b.disc((x, y, yard(x, y) - 0.03), 0.28, 0.03, "wood", "z", 8)
            with b.set(step=0.76, fate=gone):
                if y < -8:
                    b.rope((x, y, 2.4), (x, y - 1.5, 0.1))
    b.net(0.4, 6.4, -8.6, -3.2, yard, 0.80, 0.46, 0.34)
    # under it: the map table, chairs, boxes
    with b.at(5.2, 0, 0):
        with b.piece(step=0.70, fate=topple(tilt=60), char=0.9):
            b.box((-2.4, -5.6, 0.80), (2.2, 1.1, 0.05), "ply", 0.008)
            b.box((-2.4, -5.6, 0.83), (1.5, 0.85, 0.012), "white")
            for sx in (-1, 1):
                b.beam((-2.4 + sx * 0.9, -6.05, 0.05), (-2.4 + sx * 0.9, -5.15, 0.78), 0.06, 0.05, "wood")
                b.beam((-2.4 + sx * 0.9, -5.15, 0.05), (-2.4 + sx * 0.9, -6.05, 0.78), 0.06, 0.05, "wood")
        for x, y, a in ((-3.0, -6.6, 10), (-1.7, -6.7, -15), (-2.2, -4.4, 170)):
            with b.at(x, y, 0.05, a), b.piece(step=0.72, fate=scatter(1.2, 80), char=0.8, near=True):
                b.box((0, 0, 0.45), (0.42, 0.42, 0.03), "tarp")
                b.box((0, -0.21, 0.72), (0.42, 0.03, 0.30), "tarp")
                for s in (-0.2, 0.2):
                    b.bar((s, -0.2, 0), (s, 0.2, 0.45), 0.012, "steel", 3)
                    b.bar((s, 0.2, 0), (s, -0.21, 0.85), 0.012, "steel", 3)
    b.load(5.9, -1.6, "wood", 0.71, 12, 0.7)
    b.load(4.4, -1.5, "ammo", 0.72, 85, 0.8)
    # the other side of the yard: power, stores, a trailer with a dish
    b.generator(-6.0, -1.2, 0, 0.78)
    b.generator(-6.0, -4.2, 0, 0.80)
    b.load(-4.3, -9.6, "water", 0.72, 90, 0.7)
    b.load(-5.9, -9.5, "tarp", 0.73, 90, 1.0)
    for x, y in ((-6.3, -6.6), (-5.7, -6.7), (-6.2, -7.2)):
        with b.set(step=0.79, fate=scatter(1.0, 70), char=0.8):
            b.drum(x, y)
    with b.at(-3.4, -7.0, 0.05, 20), b.piece(step=0.84, fate=topple(tilt=30), char=0.8):
        b.box((0, 0, 0.62), (1.5, 2.3, 0.16), "green", 0.02)
        b.box((0, 0.5, 0.95), (1.2, 1.1, 0.55), "green", 0.04)
        for s in (-1, 1):
            b.disc((s * 0.86, 0.1, 0.38), 0.38, 0.22, "rubber", "x", 14, bevel=0.03)
            b.disc((s * 0.92, 0.1, 0.38), 0.19, 0.18, "green", "x", 10)
            for y in (-0.95, 0.95):
                b.bar((s * 0.7, y, 0.6), (s * 1.15, y * 1.2, 0.02), 0.035, "steel", 5)
        b.tube([(0.4, -1.1, 0.6), (0, -2.0, 0.5), (-0.4, -1.1, 0.6)], 0.04, "steel", 5)
    with b.at(-3.4, -7.0, 0.05, 20):
        b.dish(0, 0.5, 2.0, 1.15, 200, 40, 0.92)
    with b.set(step=0.82, near=True, fate=gone):  # cables
        b.tube([(-6.0, -0.1, 0.4), (-5.8, 0.6, 0.1), (-5.5, 1.3, 0.4), (-5.2, 1.4, 3.0)], 0.03, "black", 4)
        b.tube([(-3.4, -5.7, 0.4), (-3.6, -3.4, 0.08), (-3.2, 0.2, 0.1), (-3.0, 1.35, 0.6)], 0.025, "black", 4)
    # the sentry's post at the way in
    b.bagwall([(3.0, -9.0), (3.0, -10.1), (4.9, -10.1)], 6, 0.50, 0.08, 0.45)
    b.floodlight(-6.3, -10.3, 4.8, 25)
    b.floodlight(6.4, -10.3, 4.8, -25)
    for i, (x, y) in enumerate(((6.3, 9.9), (6.25, 9.2))):
        with b.set(step=0.83, fate=scatter(1.0, 60)):
            b.crate(x, y, 0.05, 0.9, 0.6, 0.5, 8 * i, "green")
    # the ruin
    b.heap(0.0, 5.8, 5.0, 4.4, 1.5, 34, ("conc", "render", "frame", "conc"), 0.6)
    b.heap(-1.0, 0.6, 3.4, 1.8, 0.7, 14, ("conc", "render", "wood"), 0.6)
    b.crater(1.6, -3.4, 1.7)
    return b


def aerials(b, X0, X1, Y0, Y1, T):
    """What stands on the roof of the headquarters."""
    off = scatter(1.5, 70, 0.5)
    # the stairhead, with a dish on it
    with b.piece(step=0.66, fate=drop(38, 0.8, 0.8), char=0.8):
        x, y = 1.1, Y1 - 1.6
        b.box((x, y, T + 1.15), (2.7, 2.3, 2.3), "render", 0.01)
        b.box((x, y, T + 2.36), (3.0, 2.6, 0.14), "conc", 0.01)
        b.box((x - 0.5, y - 1.17, T + 1.05), (0.95, 0.06, 2.0), "green")
        b.box((x + 0.75, y - 1.17, T + 1.5), (0.7, 0.05, 0.6), "glass")
    b.dish(1.1, Y1 - 1.5, T + 3.3, 1.0, 215, 36, 0.93)
    # the lookout's roof
    for x, y in ((X0 + 0.3, Y0 + 0.3), (X0 + 3.1, Y0 + 0.3), (X0 + 0.3, Y0 + 2.7), (X0 + 3.1, Y0 + 2.7)):
        with b.piece(step=0.75, fate=gone):
            b.bar((x, y, T), (x, y, T + 2.05), 0.05, "wood", 5)
    b.net(X0 - 0.5, X0 + 3.8, Y0 - 0.5, Y0 + 3.4, lambda x, y: T + 2.1 + 0.12 * math.sin(x * 2.1) - 0.10 * math.cos(y * 1.9), 0.82, 0.46, 0.34, gone)
    # the mast, well above the roofs of the town
    mx, my, mh = X0 + 1.3, Y1 - 1.2, 10.5
    b.lattice(mx, my, mh, 0.86, T, 0.5, topple(140, 66, 0.6))
    for i, (x, y) in enumerate(((X0 - 0.2, Y1 + 0.2), (X0 - 0.2, Y0 + 3.6), (mx + 4.2, Y1 + 0.2))):
        for h in (0.55, 0.92):
            with b.piece(step=0.9, fate=gone):
                b.rope((mx, my, T + mh * h), (x, y, T + 0.5), 0.016)
    for k, h in enumerate((0.62, 0.80, 0.94)):
        with b.piece(step=0.90 + 0.01 * k, fate=off):
            for a in range(3):
                c, s = math.cos(a * TAU / 3 + 0.5), math.sin(a * TAU / 3 + 0.5)
                b.box((mx + c * 0.42, my + s * 0.42, T + mh * h), (0.16, 0.36, 1.15), "white", 0.02, (0, 0, math.degrees(math.atan2(s, c))))
    b.whip(mx, my, T + mh - 0.1, 2.6, 0.95)
    b.whip(X1 - 0.4, Y0 + 0.5, T, 4.2, 0.93)
    b.whip(X1 - 0.4, Y1 - 0.6, T, 3.6, 0.94)
    b.whip(3.4, Y0 + 0.4, T, 3.0, 0.94)
    # two big coolers and their ducts, a water tank
    for y in (4.6, 6.7):
        with b.piece(step=0.76, fate=off, char=0.8):
            b.box((3.7, y, T + 0.62), (1.5, 1.1, 0.95), "grey", 0.03)
            b.disc((3.7, y, T + 1.12), 0.40, 0.08, "black", "z", 14)
            for s in (-1, 1):
                b.box((3.7 + s * 0.5, y, T + 0.08), (0.12, 1.1, 0.16), "steel")
            b.box((2.55, y, T + 0.45), (0.9, 0.45, 0.4), "zinc", 0.01)
    with b.piece(step=0.77, fate=off, char=0.8):
        b.disc((0.0, 4.3, T + 0.85), 0.75, 1.5, "tan", "z", 18, bevel=0.06)
        b.box((0.0, 4.3, T + 0.05), (1.7, 1.7, 0.1), "steel")


def cabin(b, x, y, z, step, fate, face="door", left=False, right=False):
    """A living container, its door towards -y. left, right: that side can be seen."""
    W, L, H = 2.44, 6.06, 2.72
    with b.at(x, y, z), b.piece(step=step, fate=fate, char=0.75):
        w, l = W / 2, L / 2
        for sx in (-1, 1):
            for sy in (-1, 1):
                b.box((sx * (w - 0.08), sy * (l - 0.08), H / 2), (0.16, 0.16, H), "grey")
        for sy in (-1, 1):
            for zz in (0.09, H - 0.09):
                b.box((0, sy * (l - 0.07), zz), (W - 0.3, 0.14, 0.18), "grey")
        b.box((0, 0, H - 0.05), (W, L, 0.08), "felt")
        b.box((0, l - 0.10, H / 2), (W - 0.3, 0.06, H - 0.3), "cabin")
        for s, on in ((-1, left), (1, right)):
            if on:
                for zz in (0.09, H - 0.09):
                    b.box((s * (w - 0.07), 0, zz), (0.14, L - 0.3, 0.18), "grey")
                b.box((s * (w - 0.10), 0, H / 2), (0.06, L - 0.3, H - 0.3), "cabin")
                for yy in (-1.6, 1.6):
                    b.box((s * (w - 0.06), yy, 1.62), (0.08, 1.0, 0.95), "linen", 0.01)
                    b.box((s * (w - 0.04), yy, 1.62), (0.07, 0.84, 0.78), "glass")
                    b.box((s * (w - 0.02), yy, 2.0), (0.09, 0.9, 0.22), "linen")
        f = -l + 0.10
        b.box((0, f, H / 2), (W - 0.3, 0.06, H - 0.3), "cabin")
        if face == "door":
            b.box((-0.52, f - 0.04, 1.16), (0.92, 0.05, 2.02), "green")
            b.box((-0.52, f - 0.07, 1.62), (0.46, 0.03, 0.55), "glass")
            b.box((0.60, f - 0.04, 1.62), (0.86, 0.06, 0.92), "linen", 0.01)
            b.box((0.60, f - 0.06, 1.62), (0.70, 0.05, 0.76), "glass")
            b.box((0.60, f - 0.08, 1.92), (0.74, 0.06, 0.26), "linen")


def barracks():
    """Living containers stacked in two floors under one roof, a gallery and a stair before them,
    a mess tent and the cook's shelter in the yard."""
    b = Site(12)
    b.pad(12.4, 18.4)
    CY, F1 = 4.55, 2.98
    # what they stand on, then the containers
    with b.set(step=0.08, char=0.6):
        for y in (2.2, 4.55, 6.9):
            b.box((0, y, 0.09), (10.0, 0.5, 0.26), "conc", 0.01)
    r = b.r
    for f in (0, 1):
        for i in range(4):
            x = -3.66 + 2.44 * i
            fate = crumple(0.35, 0.4) if f == 0 else seq(crumple(0.5, 0.4), lean(r.uniform(5, 16), r.choice((-90, 90, 250))), lambda p, q: p - [0, 0, 0.9])
            if f and i == 2:
                fate = seq(topple(-90, 58, 0.3, 1.0), crumple(0.4, 0.5))
            cabin(b, x, CY, 0.22 + f * 2.76, 0.18 + 0.04 * i + 0.20 * f, fate, "door", i == 0, i == 3)
    # the gallery
    y0, y1 = 0.25, 1.55
    for i in range(4):
        x = -3.66 + 2.44 * i
        with b.piece(step=0.52 + 0.01 * i, fate=some(0.5, topple(-90, 50), seq(topple(-90, 80), crumple(0.2, 0.7))), char=0.6):
            b.box((x, (y0 + y1) / 2, F1), (2.42, y1 - y0, 0.09), "frame")
    for i in range(5):
        x = -4.88 + 2.44 * i
        with b.piece(step=0.50, fate=some(0.5, lean(12), topple(tilt=80)), char=0.6):
            b.beam((x, y0 + 0.05, 0.05), (x, y0 + 0.05, 5.85), 0.11, 0.11, "frame")
    rail(b, [(-4.9, y1), (-4.9, y0), (4.2, y0)], F1 + 0.04, 0.56)
    stairs(b, 5.35, -3.6, 0.35, 0.05, F1, 0.55, 0.9)
    with b.piece(step=0.54, fate=topple(tilt=60), char=0.6):
        b.box((5.3, 0.95, F1), (1.1, 1.2, 0.09), "frame")
        for y in (0.45, 1.5):
            b.beam((5.75, y, 0.05), (5.75, y, F1), 0.09, 0.09, "frame")
    rail(b, [(5.82, 0.4), (5.82, 1.52), (4.95, 1.52)], F1 + 0.04, 0.57)
    # the roof over it all: sheets on rafters, its ridge along x
    E, R, ya, yb = 5.95, 7.35, -0.15, 7.95
    ym = (ya + yb) / 2
    for i in range(5):
        x = -5.1 + 2.55 * i
        with b.piece(step=0.60 + 0.01 * i, fate=some(0.5, topple(tilt=70), scatter(0.8, 40)), char=0.9):
            b.beam((x, ya + 0.1, E - 0.08), (x, ym, R - 0.08), 0.07, 0.16, "wood")
            b.beam((x, yb - 0.1, E - 0.08), (x, ym, R - 0.08), 0.07, 0.16, "wood")
            b.beam((x, 1.6, E - 0.05), (x, yb - 0.4, E - 0.05), 0.07, 0.16, "wood")
    n = 10
    for i in range(n):
        x0, x1 = -5.45 + 10.9 * i / n, -5.45 + 10.9 * (i + 1) / n + 0.03
        lift = 0.014 * (i % 2)
        for s in (0, 1):
            f = seq(crumple(0.12, 0.8), sink(0.45, 0.5, 0.33, 0.4)) if r.random() < 0.55 else seq(topple(tilt=22, floor=0.2), crumple(0.4, 0.7), scatter(1.4, 12, 0.2))
            with b.set(step=0.66 + 0.012 * i, fate=f, char=0.8):
                a, c = (ya, E + lift), (ym, R + lift)
                surf = "sheet_x"
                if s == 0:
                    b.sheet((x0, a[0], a[1]), (x1, a[0], a[1]), (x1, c[0], c[1]), (x0, c[0], c[1]), surf, 1, 4)
                else:
                    b.sheet((x1, yb, a[1]), (x0, yb, a[1]), (x0, c[0], c[1]), (x1, c[0], c[1]), surf, 1, 4)
    with b.set(step=0.79, fate=gone):
        b.prism([(ym - 0.3, R - 0.06), (ym, R + 0.09), (ym + 0.3, R - 0.06), (ym, R + 0.04)], "x", -5.47, 5.5, "zinc")
    for s in (-1, 1):  # boarded gables, stove pipes through the roof
        with b.piece(step=0.64, fate=gone):
            pts = [(ya + 0.5, E + 0.02), (yb - 0.5, E + 0.02), (ym, R - 0.14)]
            b.prism(pts, "x", s * 5.12 - 0.02, s * 5.12 + 0.02, "wood")
        with b.piece(step=0.82, fate=topple(tilt=75), char=0.7):
            x = s * 2.44
            b.bar((x, 5.6, E), (x, 5.6, R + 0.75), 0.10, "zinc", 8)
            b.disc((x, 5.6, R + 0.85), 0.20, 0.14, "zinc", "z", 8, r2=0.04)
    for x in (-3.0, 4.2):
        for z in (0.55, 3.35):
            with b.piece(step=0.80, fate=scatter(1.0, 60), char=0.7):
                b.aircon(x if z > 1 else x, 7.75, z, 180)
    # washing on the gallery, packs and boots under it
    with b.piece(step=0.86, fate=gone):
        for k in range(8):
            x = -4.5 + 0.62 * k + (0.9 if k > 3 else 0)
            w, h = r.uniform(0.35, 0.5), r.uniform(0.5, 0.85)
            s = r.choice(("linen", "canvas", "linen", "tarp"))
            b.cloth(lambda u, v: (x + (u - 0.5) * w, y0 - 0.05 - 0.05 * math.sin(u * 7 + k) * (1 - v), F1 + 1.05 - h + h * v), 3, 2, s, True)
    # the mess tent
    with b.piece(step=0.12, fate=stay, char=0.8):
        for k in range(4):
            b.box((-3.2, -7.1 + 1.86 * k + 0.55, 0.09), (4.3, 1.82, 0.08), "ply")
    b.tent(-3.2, -4.3, 7.6, 4.4, 1.75, 2.85, 0.30, 0.58, 4)
    with b.piece(step=0.74, fate=topple(tilt=75), char=0.7):
        b.bar((-4.1, -2.2, 2.2), (-4.1, -2.2, 3.5), 0.065, "zinc", 8)
        b.disc((-4.1, -2.2, 3.57), 0.13, 0.10, "zinc", "z", 8, r2=0.03)
    b.bagwall([(-5.75, -0.6), (-5.75, -8.2)], 4, 0.14, 0.08, 0.25)
    b.bagwall([(-5.5, -8.6), (-4.1, -8.6)], 5, 0.18, 0.05, 0.3)
    b.bagwall([(-2.2, -8.6), (-0.8, -8.6)], 5, 0.18, 0.05, 0.3)
    # walks
    for k in range(4):
        b.duckboard(0.1, -7.2 + 2.3 * k, 2.2, 0, 1.0, 0.16 + 0.015 * k)
    b.duckboard(-3.0, -0.2, 3.6, 90, 0.8, 0.2)
    # cooking
    b.fly(2.75, -2.1, 3.9, 2.6, 2.2, 2.55, 0.64)
    with b.at(5.3, -9.7, 0), b.piece(step=0.72, fate=topple(tilt=35), char=0.8):  # field kitchen on wheels
        b.box((-3.5, 7.6, 0.85), (1.7, 1.05, 0.65), "green", 0.04)
        b.box((-3.5, 7.6, 1.20), (1.75, 1.10, 0.05), "zinc", 0.01)
        for x in (-3.95, -3.45, -2.98):
            b.disc((x, 7.6, 1.27), 0.21, 0.10, "zinc", "z", 12)
            b.disc((x, 7.6, 1.33), 0.05, 0.05, "black", "z", 6)
        for s in (-1, 1):
            b.disc((-3.5, 7.6 + s * 0.62, 0.38), 0.36, 0.18, "rubber", "y", 14, bevel=0.03)
            b.disc((-3.5, 7.6 + s * 0.67, 0.38), 0.18, 0.14, "green", "y", 10)
        b.bar((-4.2, 7.95, 1.2), (-4.2, 7.95, 3.1), 0.06, "zinc", 7)
        b.bar((-2.65, 7.6, 0.62), (-1.7, 7.6, 0.5), 0.035, "steel", 5)
    # tables and benches
    for k, y in enumerate((-5.2, -7.0)):
        with b.piece(step=0.80 + 0.02 * k, fate=scatter(0.8, 40), char=0.8):
            b.box((3.1, y, 0.76), (2.4, 0.8, 0.05), "wood")
            for s in (-0.95, 0.95):
                b.beam((3.1 + s, y - 0.35, 0.05), (3.1 + s, y + 0.35, 0.75), 0.07, 0.05, "wood")
                b.beam((3.1 + s, y + 0.35, 0.05), (3.1 + s, y - 0.35, 0.75), 0.07, 0.05, "wood")
            for q in (-0.68, 0.68):
                b.box((3.1, y + q, 0.46), (2.3, 0.28, 0.05), "wood")
                for s in (-0.9, 0.9):
                    b.box((3.1 + s, y + q, 0.23), (0.06, 0.24, 0.42), "wood")
            with b.set(near=True):
                for i in range(5):
                    b.disc((2.2 + 0.42 * i, y + r.uniform(-0.25, 0.25), 0.84), 0.07, 0.12, r.choice(("zinc", "green")), "z", 8)
    with b.piece(step=0.70, fate=topple(tilt=25), char=0.6):  # water tank on a stand, at the back
        x, y = 0.6, 8.45
        for sx in (-0.5, 0.5):
            for sy in (-0.45, 0.45):
                b.beam((x + sx, y + sy, 0.0), (x + sx * 0.9, y + sy * 0.9, 0.9), 0.10, 0.10, "wood")
        b.box((x, y, 0.93), (1.3, 1.15, 0.08), "wood")
        b.disc((x, y, 1.55), 0.56, 1.15, "tan", "z", 18, bevel=0.05)
    b.generator(3.6, 8.5, 90, 0.78)
    b.load(-3.6, 8.5, "bags", 0.76, 0, 0.7)
    b.load(-2.0, 8.5, "water", 0.77, 0, 0.7)
    for x, y, a in ((1.2, -0.9, 5), (1.3, -8.0, -8), (5.2, -5.6, 80), (5.3, -6.7, 95)):
        with b.set(step=0.84, fate=scatter(0.9, 60), char=0.8):
            b.crate(x, y, 0.05, 0.85, 0.5, 0.42, a, "green")
    for i in range(7):  # packs
        with b.piece(step=0.86, fate=some(0.5, scatter(0.8, 60)), char=0.8, near=True):
            b.box((-3.9 + 0.5 * i, 1.25, 0.36), (0.40, 0.30, 0.55), "tarp" if i % 3 else "canvas", 0.09, (r.uniform(-14, -4), 0, r.uniform(-9, 9)), None, 2, True)
    b.floodlight(5.6, -8.4, 4.4, -20)
    b.barrier(3.4, -8.7, 0, 2.0, 0.12)
    # the ruin
    b.heap(0.0, 4.4, 4.6, 3.0, 0.9, 24, ("wood", "sheet_x", "steel", "cabin"), 0.8)
    b.heap(-3.0, -4.0, 1.9, 3.0, 0.35, 10, ("wood", "zinc", "steel"))
    b.crater(2.0, -3.8, 1.6)
    return b


def forklift(b, x, y, rot, step):
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=topple(tilt=68), char=0.85):
        b.box((0, 0.35, 0.72), (1.10, 1.75, 0.62), "ochre", 0.06)
        b.box((0, 1.12, 0.86), (1.12, 0.55, 0.95), "ochre", 0.14)
        b.box((0, 0.15, 1.08), (0.95, 0.55, 0.14), "black", 0.04)
        b.box((0, 0.48, 1.36), (0.5, 0.12, 0.55), "black", 0.04)
        for sx in (-1, 1):
            b.tube([(sx * 0.5, -0.45, 0.95), (sx * 0.47, -0.25, 2.05), (sx * 0.47, 0.95, 2.1), (sx * 0.5, 1.15, 1.25)], 0.035, "steel", 5, True, False)
            b.disc((sx * 0.50, -0.55, 0.36), 0.36, 0.26, "rubber", "x", 16, bevel=0.03)
            b.disc((sx * 0.56, -0.55, 0.36), 0.19, 0.18, "ochre", "x", 10)
            b.disc((sx * 0.48, 0.95, 0.30), 0.30, 0.22, "rubber", "x", 14, bevel=0.03)
            b.box((sx * 0.30, -1.02, 1.12), (0.10, 0.14, 2.05), "steel", 0.01)
            b.box((sx * 0.26, -1.65, 0.14), (0.13, 1.1, 0.05), "steel", 0.01)
            b.box((sx * 0.26, -1.12, 0.40), (0.13, 0.05, 0.55), "steel")
        for z in (0.25, 1.1, 2.1):
            b.box((0, -1.02, z), (0.7, 0.08, 0.10), "steel")
        for i in range(5):
            b.box((-0.36 + 0.18 * i, 0.35, 2.10), (0.035, 1.2, 0.03), "steel")
        b.bar((0.0, -0.05, 1.28), (0, -0.28, 1.05), 0.02, "black", 4)
        b.disc((0.0, -0.02, 1.31), 0.17, 0.03, "black", "z", 10)


def depot():
    """Where the lorries unload: stores in rows, fuel behind earth walls."""
    b = Site(13)
    b.pad(18.4, 16.4)
    # fuel in the back left corner, each bladder in its own bay
    b.earthwall([(-8.4, 7.3), (-0.6, 7.3)], 1.35, 1.1, 0.02, 0.06, 0.3)
    b.earthwall([(-8.4, 6.2), (-8.4, -0.6)], 1.35, 1.1, 0.05, 0.06, 0.3)
    b.earthwall([(-0.6, 6.2), (-0.6, 0.6)], 1.35, 1.1, 0.08, 0.06, 0.6)
    b.earthwall([(-7.3, -0.6), (-4.0, -0.6)], 1.35, 1.1, 0.10, 0.04, 0.5)
    with b.piece(step=0.18, tx=0.6, char=0.9):
        b.cloth(lambda u, v: (-7.8 + 6.6 * u, 0.2 + 6.4 * v, 0.10 + 0.10 * (max(abs(2 * u - 1), abs(2 * v - 1)) ** 8)), 8, 8, "tarp")
    for i, y in enumerate((1.75, 4.95)):
        with b.piece(step=0.40 + 0.06 * i, fate=sink(0.22, 0.18), char=1.0, holes=0.25):
            rows = []
            for zz, k in ((0.0, 0.93), (0.22, 1.0), (0.52, 0.97), (0.74, 0.86), (0.86, 0.62), (0.90, 0.25)):
                ring = []
                for q in range(20):
                    a = TAU * q / 20
                    c, s = math.cos(a), math.sin(a)
                    e = (abs(c) ** 5 + abs(s) ** 5) ** -0.2
                    ring.append((-4.5 + c * e * 2.75 * k, y + s * e * 1.30 * k, 0.12 + zz + 0.03 * math.sin(q * 2.2 + zz * 5)))
                rows.append(ring)
            b.loft(rows, "blad", True, True)
            b.disc((-4.5, y, 1.03), 0.16, 0.08, "steel", "z", 10)
            b.disc((-2.1, y, 0.42), 0.09, 0.4, "steel", "x", 8)
        with b.set(step=0.50 + 0.03 * i, near=True, fate=gone):
            b.tube([(-1.9, y, 0.42), (-1.55, y, 0.16), (-1.5, y - 1.2, 0.14), (-1.7, 0.4, 0.14), (-2.4, -0.7, 0.12), (-3.0, -1.6, 0.12)], 0.05, "black", 5)
    with b.piece(step=0.56, fate=topple(tilt=60), char=0.9):  # the pump
        b.box((-3.1, -1.9, 0.32), (1.0, 0.65, 0.08), "steel")
        b.box((-3.3, -1.9, 0.62), (0.5, 0.5, 0.5), "ochre", 0.04)
        b.disc((-2.85, -1.9, 0.60), 0.22, 0.28, "steel", "x", 12)
        for s in (-1, 1):
            b.disc((-3.1 + 0.0, -1.9 + s * 0.4, 0.24), 0.22, 0.10, "rubber", "y", 12)
        b.bar((-2.85, -1.9, 0.8), (-2.85, -1.9, 1.15), 0.035, "steel", 5)
    for i in range(7):
        with b.set(step=0.58 + 0.01 * i, fate=scatter(2.4, 85) if i % 2 else topple(), char=0.95):
            b.drum(-7.6 + 0.64 * (i % 4), -2.0 - 0.64 * (i // 4))
    with b.set(step=0.66, fate=scatter(2.0, 85), char=0.9):
        b.drum(-5.0, -2.75, 0.05, "tan", True, 20)
    # the stores: a container, rows of pallets, a stack under a net
    b.container(6.9, 3.9, 0.12, 0, step=0.32, surf="oxide", fate=crumple(0.5, 0.5))
    b.container(7.0, 4.15, 2.73, 4, step=0.44, surf="blue", fate=seq(crumple(0.4, 0.5), topple(-90, 28, 0.6, 1.2)))
    with b.set(step=0.30):
        for y in (1.6, 6.2):
            b.beam((5.6, y, 0.10), (8.2, y, 0.10), 0.22, 0.14, "wood")
    with b.set(step=0.66, fate=gone):
        b.shrouded(7.0, 4.9, 5.33, 1.8, 3.0, 0.5)
    kinds = ["ammo", "tarp", "wood", "ammo", "tarp", "wood", "water", "ammo", "bags", "tarp", "cans", "wood"]
    k = 0
    for gx in range(3):
        for gy in range(4):
            x, y = 1.35 + 1.55 * gx, 6.5 - 1.42 * gy
            if gx == 2 and gy > 2:
                continue
            kind = kinds[k % len(kinds)]
            h = b.r.choice((0.8, 1.05, 1.1, 1.3))
            b.load(x, y, kind, 0.36 + 0.03 * k, b.r.uniform(-4, 4), h)
            if kind in ("ammo", "wood") and b.r.random() < 0.65:
                with b.at(0, 0, h + 0.14):
                    b.load(x, y, "ammo" if kind == "wood" else "tarp", 0.60 + 0.02 * k, b.r.uniform(-5, 5), 0.8)
            k += 1
    # the net over them
    def h(x, y):
        u, v = (x - 0.2) / 5.2, (y - 0.4) / 7.4
        return 2.95 + 0.42 * abs(math.cos(u * TAU)) * 1.0 - 0.25 * math.sin(math.pi * v) + 0.25 * v
    for x in (0.35, 2.8, 5.2):
        for y in (0.5, 7.6):
            with b.piece(step=0.74, fate=topple(tilt=80), char=0.8):
                b.bar((x, y, 0), (x, y, h(x, y)), 0.05, "wood", 5)
                b.disc((x, y, h(x, y) - 0.03), 0.25, 0.03, "wood", "z", 8)
            with b.set(step=0.76, fate=gone):
                b.rope((x, y, 2.9), (x, y + (0.9 if y > 5 else -1.3), 0.08))
    b.net(0.2, 5.4, 0.4, 7.7, h, 0.88, 0.38, 0.34)
    # the front: where lorries stand, a ramp, the forklift at work
    for s, x in enumerate((-0.6, 3.6)):
        b.barrier(x, -7.4, 0, 2.0, 0.14)
    with b.piece(step=0.26, fate=crumple(0.1), char=0.4):  # unloading stage of sleepers
        for i in range(10):
            b.box((3.1 + 0.29 * i, -3.6, 0.62), (0.27, 3.0, 0.14), "wood", 0.01)
        for i in range(3):
            for j in range(3):
                b.box((3.3 + 1.2 * i, -4.8 + 1.2 * j, 0.30), (0.26, 0.9, 0.5), "wood", 0.01)
    with b.piece(step=0.28, fate=crumple(0.1), char=0.3):
        b.prism([(5.95, 0.0), (8.4, 0.0), (5.95, 0.69)], "y", -4.7, -2.5, "earth")
        for i in range(8):
            b.box((6.1 + 0.29 * i, -3.6, 0.68 - 0.082 * i), (0.26, 2.1, 0.06), "wood", 0, (0, 15.5, 0))
    with b.at(4.4, -3.5, 0.64):
        b.load(-0.6, 0.3, "ammo", 0.80, 5, 0.8)
        b.load(0.75, 0.0, "tarp", 0.82, -8, 0.95)
    forklift(b, -0.6, -4.2, -62, 0.84)
    with b.at(-2.45, -5.2, 0.12, -62):
        b.load(0, 0, "wood", 0.86, 0, 0.8)
    b.load(-6.7, -5.2, "tarp", 0.70, 6, 1.1)
    b.load(-5.2, -5.4, "ammo", 0.72, -4, 1.0)
    b.load(-6.6, -6.8, "cans", 0.74, 3)
    b.load(-5.1, -6.9, "bags", 0.75, 90, 0.8)
    for i in range(5):
        with b.set(step=0.9, fate=scatter(1.5, 60), char=0.7):
            b.pallet(8.0, -6.6, 0.05 + 0.14 * i, b.r.uniform(-6, 6))
    b.tyres(6.6, -6.6, 3, 0.86)
    with b.piece(step=0.88, fate=topple(tilt=70), char=0.8):  # the fire point
        b.box((-0.0, -0.75, 0.95), (0.9, 0.06, 0.9), "red", 0.01)
        for s in (-0.38, 0.38):
            b.beam((s, -0.71, 0.0), (s, -0.71, 1.45), 0.06, 0.06, "wood")
        for s in (-0.2, 0.2):
            b.disc((s, -0.9, 0.95), 0.12, 0.24, "red", "z", 9, r2=0.15)
    b.floodlight(8.2, -1.4, 4.0, -30)
    b.floodlight(-8.2, -7.2, 4.0, 40)
    b.heap(-4.4, 3.2, 3.0, 2.8, 0.45, 8, ("steel",), 1.0)
    b.heap(2.8, 4.2, 2.6, 3.2, 0.6, 18, ("wood", "green", "wood"), 0.8)
    b.crater(-2.4, 0.2, 1.7)
    b.crater(5.4, 0.2, 1.2)
    return b


def shed(b, W, D, eave, ridge, bays, frame, roof, clad, floor_step, surf_roof, surf_cladx, surf_clady, back=True, sides=(1.0, 1.0), front=None, fall=0.5, light=()):
    """A steel portal-framed building, long way along y. sides: how much of each bay's wall is clad.
    light: which strips of the roof let the day in."""
    H = W / 2
    ys = [-D / 2 + D * i / bays for i in range(bays + 1)]
    r = b.r
    down = lambda i: seq(crumple(0.25, 0.35), lean(r.uniform(10, 34), r.choice((80, 100, -80))))
    for i, y in enumerate(ys):
        st = frame + 0.10 * i / bays
        for s in (-1, 1):
            with b.set(step=st, fate=some(0.65, seq(crumple(0.12, 0.5), lean(r.uniform(3, 16))), topple(tilt=78)), char=0.7):
                with b.piece():
                    b.section((s * H, y, 0.0), (s * H, y, eave), 0.22, 0.28, "frame", 0.03, (1, 0, 0))
                    b.box((s * H, y, 0.09), (0.42, 0.42, 0.10), "conc", 0.01)
            with b.set(step=st + 0.03, fate=seq(topple(90 if s > 0 else -90, 30, 0.4), crumple(0.35, 0.4)), char=0.8):
                with b.piece():
                    b.section((s * H, y, eave - 0.10), (0, y, ridge - 0.10), 0.18, 0.30, "frame", 0.03)
                    b.prism([(s * H, eave - 0.85), (s * H, eave - 0.2), (s * (H - 1.1), eave - 0.2 + 1.1 * (ridge - eave) / H)], "y", y - 0.02, y + 0.02, "frame")
    n = 4
    for s in (-1, 1):  # purlins and rails
        for j in range(n + 1):
            t = j / n
            x, z = s * H * (1 - t), eave + (ridge - eave) * t + 0.10
            with b.set(step=frame + 0.12 + 0.01 * j, fate=some(0.5, seq(topple(tilt=20), crumple(0.6, 0.3))), char=0.8, near=j not in (0, n)):
                b.beam((x, -D / 2 - 0.15, z), (x, D / 2 + 0.15, z), 0.07, 0.14, "frame")
        for z in (1.2, eave - 0.5):
            with b.set(step=frame + 0.12, fate=gone, near=True):
                b.beam((s * (H + 0.12), -D / 2, z), (s * (H + 0.12), D / 2, z), 0.06, 0.12, "frame")
    # roof sheets, each its own piece
    m = round(D / 1.05)
    for s in (-1, 1):
        for i in range(m):
            y0, y1 = -D / 2 - 0.25 + (D + 0.5) * i / m, -D / 2 - 0.25 + (D + 0.5) * (i + 1) / m
            e = 0.35
            z0 = eave + 0.19 - e * (ridge - eave) / H
            lift = 0.012 * (i % 2)
            skin = "light_y" if i in light else surf_roof
            a, c = (s * (H + e), z0 + lift), (0, ridge + 0.19 + lift)
            g = noise.noise(Vector((s * 4.0, y0 * 0.42, 2.0))) + r.uniform(-0.12, 0.12)
            f = seq(sink(0.34, 0.75, 0.33, 0.35, 3.0), crumple(0.12, 0.9)) if g < 0.55 - fall else seq(topple(tilt=20, floor=0.15), crumple(0.4, 0.7))
            with b.set(step=roof + 0.13 * (i + (0.5 if s > 0 else 0)) / m, fate=f, char=0.75):
                if s > 0:
                    b.sheet((a[0], y0, a[1]), (a[0], y1 + 0.03, a[1]), (c[0], y1 + 0.03, c[1]), (c[0], y0, c[1]), skin, 1, 4)
                else:
                    b.sheet((a[0], y1 + 0.03, a[1]), (a[0], y0, a[1]), (c[0], y0, c[1]), (c[0], y1 + 0.03, c[1]), skin, 1, 4)
    with b.set(step=roof + 0.14, fate=gone):
        b.prism([(-0.32, ridge + 0.12), (0, ridge + 0.27), (0.32, ridge + 0.12), (0, ridge + 0.22)], "y", -D / 2 - 0.26, D / 2 + 0.26, "zinc")
    # walls

    def wf(az, at):  # stretches of wall stand together, others are down or gone
        g = noise.noise(Vector((at * 0.36, az * 0.1, 9.0))) + r.uniform(-0.1, 0.1)
        if g < 0.02:
            return seq(buckle(1.1, 0.3, 5.0, eave), crumple(0.05, 1.5))
        return seq(topple(az, 83), crumple(0.25, 0.8)) if g < 0.2 else seq(topple(az + 180, 66, 0.3), crumple(0.4, 0.6))

    for s, k in ((-1, sides[0]), (1, sides[1])):
        for i in range(m):
            if (i + 0.5) / m < 1 - k:
                continue
            y0, y1 = -D / 2 + D * i / m, -D / 2 + D * (i + 1) / m
            x = s * (H + 0.17 + 0.01 * (i % 2))
            q = [(x, y0, 0.25), (x, y1 + 0.03, 0.25), (x, y1 + 0.03, eave + 0.05), (x, y0, eave + 0.05)]
            if s < 0:
                q = [q[1], q[0], q[3], q[2]]
            with b.set(step=clad + 0.12 * i / m, fate=wf(0 if s > 0 else 180, y0), char=0.7):
                b.sheet(*q, surf_clady, 1, 3)
    top = lambda x: ridge - (ridge - eave) * abs(x) / H + 0.08
    mx = round(W / 1.05)
    for yy, on, az in ((D / 2 + 0.17, back, 90), (-D / 2 - 0.17, front is not None, -90)):
        if not on:
            continue
        for i in range(mx):
            x0, x1 = -H + W * i / mx, -H + W * (i + 1) / mx
            lo = 0.25
            if yy < 0:
                lo = front(x0, x1)
                if lo is None:
                    continue
            q = [(x0, yy, lo), (x1 + 0.03, yy, lo), (x1 + 0.03, yy, top(x1)), (x0, yy, top(x0))]
            if yy > 0:
                q = [q[1], q[0], q[3], q[2]]
            with b.set(step=clad + 0.10 * i / mx, fate=wf(az, x0), char=0.7):
                b.sheet(*q, surf_cladx, 1, 3)


def bench(b, x, y, rot, L, step):
    """A workbench with a vice and things left on it."""
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=topple(tilt=70), char=0.8):
        b.box((0, 0, 0.88), (L, 0.7, 0.07), "wood", 0.01)
        for sx in (-1, 1):
            for sy in (-0.28, 0.28):
                b.box((sx * (L / 2 - 0.1), sy, 0.43), (0.08, 0.08, 0.86), "frame")
        b.box((0, 0.02, 0.28), (L - 0.2, 0.6, 0.04), "wood")
        with b.set(near=True):
            b.box((-L * 0.36, -0.22, 1.0), (0.16, 0.30, 0.16), "steel", 0.02)
            for i in range(5):
                b.box((-L * 0.2 + L * 0.14 * i, b.r.uniform(-0.15, 0.2), 0.98), (b.r.uniform(0.12, 0.35), b.r.uniform(0.1, 0.25), b.r.uniform(0.06, 0.2)), b.r.choice(("steel", "green", "red", "zinc")), 0.01, (0, 0, b.r.uniform(-30, 30)))
            b.box((0.1, 0.1, 0.4), (0.5, 0.35, 0.22), "green", 0.02)


def cabinet(b, x, y, rot, step, surf="red"):
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=topple(), char=0.8):
        b.box((0, 0, 0.60), (0.85, 0.5, 1.0), surf, 0.02)
        for i in range(5):
            b.box((0, -0.26, 0.22 + 0.19 * i), (0.78, 0.02, 0.165), surf, 0.006)
            b.box((0, -0.28, 0.27 + 0.19 * i), (0.4, 0.02, 0.02), "zinc")
        for s in (-0.35, 0.35):
            b.disc((s, 0, 0.06), 0.06, 0.05, "rubber", "x", 8)


def bottles(b, x, y, rot, step):
    """Welding gas on a trolley."""
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=topple(), char=0.8):
        for s, c in ((-0.13, "grey"), (0.13, "ochre")):
            b.tube([(s, 0, 0.10), (s, 0, 1.25), (s, 0, 1.38), (s, 0, 1.40), (s, 0, 1.52)], [0.11, 0.11, 0.05, 0.035, 0.035], c, 10)
        b.box((0, 0, 0.07), (0.55, 0.32, 0.03), "steel")
        for s in (-0.27, 0.27):
            b.bar((s, 0.14, 0.07), (s, 0.2, 1.2), 0.016, "steel", 4)
            b.disc((s, 0.16, 0.12), 0.12, 0.05, "rubber", "x", 10)


def motors():
    """An open shed where lorries and carriers are put together and sent out."""
    b = Site(14)
    b.pad(18.4, 20.4)
    with b.set(step=0.10, tx=0.8, char=0.7):
        for i in range(3):
            for j in range(3):
                b.box((-5.7 + 4.2 * i, -0.9 + 4.2 * j, 0.04), (4.17, 4.17, 0.14), "oilfloor", 0.01)
    with b.at(-1.5, 3.3):
        shed(b, 12.6, 12.6, 4.3, 5.9, 3, 0.20, 0.44, 0.58, 0, "rust_y", "pale_x", "pale_y", True, (1.0, 0.36), None, 0.45, (3, 8))
        # a board across the front, its number on it, and lamps over the way in
        with b.piece(step=0.72, fate=topple(-90, 70), char=0.7):
            b.box((0, -6.62, 4.72), (12.9, 0.10, 0.62), "green", 0.01)
            digits(b, "14", 0, -6.68, 4.50, 0.44)
            for x in (-4.6, 4.6):
                for i in range(6):
                    b.box((x - 0.75 + 0.3 * i, -6.68, 4.72), (0.15, 0.015, 0.60), "white" if i % 2 else "red")
        for x in (-6.3, 0, 6.3):
            with b.piece(step=0.74, fate=gone):
                b.tube([(x, -6.6, 5.1), (x, -7.2, 5.35), (x, -7.5, 5.2)], 0.03, "steel", 5)
                b.disc((x, -7.5, 5.08), 0.20, 0.14, "green", "z", 10, r2=0.08)
        # an office leaning on the closed side, its stove pipe up past the eaves
        with b.piece(step=0.70, fate=seq(crumple(0.35, 0.5), topple(180, 24, 0.0, 0.3)), char=0.8):
            b.box((-6.98, 2.2, 1.35), (1.1, 4.4, 2.6), "render")
            b.prism([(-7.75, 2.62), (-6.4, 3.05), (-6.4, 3.13), (-7.75, 2.70)], "y", -0.2, 4.6, "rust_y")
            for y in (1.0, 3.2):
                b.box((-7.55, y, 1.55), (0.06, 1.1, 0.95), "linen", 0.01)
                b.box((-7.58, y, 1.55), (0.05, 0.94, 0.78), "glass")
        with b.piece(step=0.76, fate=topple(tilt=75), char=0.7):
            b.bar((-7.2, 3.9, 2.7), (-7.2, 3.9, 5.9), 0.10, "zinc", 8)
            b.disc((-7.2, 3.9, 6.0), 0.19, 0.13, "zinc", "z", 8, r2=0.04)
    # a lorry's frame on stands, engine out
    with b.at(-3.6, 1.6, 0.12), b.piece(step=0.78, fate=seq(crumple(0.25, 0.5), lean(9)), char=1.0):
        for s in (-0.42, 0.42):
            b.section((s, -3.2, 0.95), (s, 3.4, 0.95), 0.10, 0.24, "steel", 0.025)
        for y in (-3.1, -1.4, 0.3, 1.9, 3.3):
            b.box((0, y, 0.95), (0.8, 0.10, 0.16), "steel")
        b.prism([(-3.5, 1.10), (-3.55, 1.75), (-3.3, 2.70), (-3.1, 2.82), (-1.95, 2.82), (-1.85, 2.6), (-1.85, 1.10)], "x", -1.2, 1.2, "green", 0.05, 2)
        b.prism([(-3.57, 1.82), (-3.36, 2.62), (-3.33, 2.62), (-3.54, 1.82)], "x", -1.06, 1.06, "glass")
        for s in (-1, 1):
            b.prism([(-3.25, 1.90), (-3.1, 2.58), (-2.3, 2.58), (-2.3, 1.90)], "x", s * 1.195, s * 1.212, "glass")
            b.disc((s * 1.0, -2.6, 0.62), 0.55, 0.34, "rubber", "x", 18, bevel=0.05)
            b.disc((s * 1.08, -2.6, 0.62), 0.28, 0.26, "green", "x", 12)
            b.disc((s * 0.85, 1.6, 0.62), 0.18, 0.4, "steel", "x", 10)
            b.box((s * 0.6, 2.4, 0.42), (0.28, 0.28, 0.80), "wood", 0.01, None, (0.6, 0.6))
        b.bar((-0.9, 1.6, 0.62), (0.9, 1.6, 0.62), 0.09, "steel", 8)
        b.box((0, -1.2, 1.0), (0.6, 1.0, 0.5), "steel", 0.05)
    # an engine on the hoist
    with b.at(1.6, 0.6, 0.12), b.piece(step=0.80, fate=topple(tilt=70), char=0.9):
        for s in (-1, 1):
            b.beam((s * 1.0, -0.7, 0), (s * 1.0, 0, 2.7), 0.09, 0.09, "ochre")
            b.beam((s * 1.0, 0.7, 0), (s * 1.0, 0, 2.7), 0.09, 0.09, "ochre")
            b.beam((s * 1.0, -0.5, 0.75), (s * 1.0, 0.5, 0.75), 0.05, 0.05, "ochre")
        b.beam((-1.15, 0, 2.72), (1.15, 0, 2.72), 0.12, 0.18, "ochre")
        b.box((0, 0, 2.48), (0.25, 0.22, 0.30), "steel", 0.03)
        b.bar((0, 0, 1.6), (0, 0, 2.4), 0.018, "steel", 4)
        b.box((0, 0, 1.15), (0.62, 1.05, 0.52), "steel", 0.06)
        b.box((0, 0, 1.48), (0.36, 0.95, 0.20), "grey", 0.04)
        b.disc((0, -0.60, 1.10), 0.24, 0.10, "steel", "y", 12)
        for i in range(4):
            b.disc((0.36, -0.36 + 0.24 * i, 1.32), 0.05, 0.14, "zinc", "x", 6)
    bench(b, -4.6, 8.75, 0, 3.2, 0.74)
    bench(b, -0.9, 8.75, 0, 2.6, 0.75)
    cabinet(b, 1.4, 8.8, 0, 0.76)
    cabinet(b, 2.35, 8.8, 0, 0.76, "grey")
    bottles(b, 3.4, 8.4, 20, 0.82)
    b.load(-6.6, 5.6, "tarp", 0.77, 90, 0.9)
    b.load(-6.6, 7.2, "wood", 0.77, 90, 0.8)
    # out in front: the ramp to work under things
    with b.at(6.7, -3.6, 0.05), b.set(step=0.28, fate=crumple(0.10, 0.7), char=0.4):
        for s in (-1.0, 1.0):
            b.prism([(-4.4, 0.0), (-2.1, 0.95), (3.2, 0.95), (3.2, 0.0)], "x", s - 0.42, s + 0.42, "conc", 0.02)
            with b.set(near=True):
                b.box((s + (0.40 if s > 0 else -0.40), 0.55, 0.99), (0.06, 5.2, 0.12), "ochre")
            b.box((s, 3.1, 1.06), (0.80, 0.16, 0.20), "wood", 0.01)
        b.box((0, -0.4, 0.05), (1.1, 5.0, 0.05), "oilfloor")
    # tyres, drums, wheels, scrap
    b.tyres(6.2, 2.0, 5, 0.60)
    b.tyres(7.35, 2.2, 4, 0.62)
    b.tyres(6.7, 3.1, 5, 0.64)
    b.tyres(7.8, 3.2, 3, 0.66)
    with b.piece(step=0.68, fate=scatter(1.2, 40), char=0.8):
        b.tyre(6.0, 4.3, 0.05, 0.52, 0.32, True)
    for i in range(6):
        with b.set(step=0.70 + 0.01 * i, fate=scatter(1.8, 85) if i % 2 else topple(), char=0.9):
            b.drum(6.0 + 0.62 * (i % 3), 5.7 + 0.62 * (i // 3), 0.05, "green" if i % 4 else "ochre")
    b.load(6.7, 8.2, "cans", 0.74, 0)
    with b.piece(step=0.72, fate=scatter(1.0, 40), char=0.8):  # axles and springs on trestles
        for i in range(3):
            b.bar((7.6 + 0.3 * i, 6.4, 0.32), (7.7 + 0.3 * i, 8.6, 0.32), 0.07, "steel", 7)
            b.disc((7.6 + 0.3 * i, 6.45, 0.32), 0.22, 0.10, "steel", "y", 10)
        for y in (6.9, 8.1):
            b.box((7.95, y, 0.15), (1.1, 0.14, 0.2), "wood")
    # the way out: posts, a barrier wall, wheel chocks, a light
    b.earthwall([(-8.3, -5.4), (-8.3, -9.2), (-4.6, -9.2)], 1.35, 1.1, 0.03, 0.12, 0.35)
    for i, x in enumerate((3.6, 6.2)):
        b.barrier(x, -9.4, 0, 2.0, 0.14)
    b.load(-6.6, -7.2, "ammo", 0.84, 4, 1.0)
    b.load(-5.2, -7.4, "tarp", 0.85, -6, 0.9)
    forklift(b, -5.6, -5.3, 200, 0.88)
    b.generator(-8.4, -2.6, 0, 0.86)
    b.floodlight(4.9, -8.6, 4.4, 30)
    with b.set(step=0.9, near=True, fate=gone):  # lamps under the roof
        for y in (-0.5, 4.5):
            for x in (-4.4, 1.4):
                b.box((x, y, 4.62), (0.16, 1.3, 0.09), "white")
    # the ruin
    b.heap(-2.0, 3.0, 5.0, 4.6, 0.7, 22, ("frame", "steel", "sheet_y"), 0.85)
    b.heap(6.7, 3.0, 1.6, 1.8, 0.3, 4, ("steel",), 1.0)
    b.crater(1.4, -5.4, 1.8)
    return b


def hull(b, x, y, z, rot, step):
    """A tank with its turret off, up on stands, one track gone."""
    with b.at(x, y, z, rot), b.piece(step=step, fate=crumple(0.12, 0.5), char=1.0):
        b.prism([(-3.4, 1.35), (-1.7, 1.72), (3.3, 1.78), (3.4, 1.15), (2.9, 0.75), (-2.9, 0.75)], "x", -1.05, 1.05, "green", 0.02)
        for s in (-1, 1):
            b.prism([(-3.2, 1.38), (-1.7, 1.72), (3.35, 1.78), (3.35, 1.42)], "x", s * 1.05, s * 1.75, "green", 0.02)
            for i in range(7):
                b.disc((s * 1.4, -2.4 + 0.8 * i, 0.66), 0.34, 0.42, "rubber", "x", 14, bevel=0.02)
                b.disc((s * 1.5, -2.4 + 0.8 * i, 0.66), 0.22, 0.36, "green", "x", 10)
            b.disc((s * 1.4, 3.15, 0.98), 0.31, 0.40, "steel", "x", 12)
            b.disc((s * 1.4, -3.1, 0.98), 0.28, 0.40, "green", "x", 12)
        b.tube([(1.4, -3.45, 0.98), (1.4, -2.7, 1.42), (1.4, 2.8, 1.42), (1.4, 3.5, 0.98), (1.4, 2.6, 0.30), (1.4, -2.6, 0.30), (1.4, -3.45, 0.98)], [0.10] * 7, "steel", 4, False, False)
        b.disc((0, 0.1, 1.79), 1.02, 0.06, "steel", "z", 24)
        b.disc((0, 0.1, 1.80), 0.88, 0.06, "black", "z", 24)
        b.box((0, 2.5, 1.79), (1.9, 1.3, 0.05), "steel")
        for q in range(5):
            b.box((0, 2.05 + 0.22 * q, 1.83), (1.8, 0.06, 0.04), "green")
        for sx in (-0.7, 0.7):
            for sy in (-2.2, 2.2):
                b.box((sx, sy, 0.37), (0.4, 0.4, 0.76), "wood", 0.01)


def armour():
    """A sheet steel hall for tanks, with a travelling gantry in the yard before it."""
    b = Site(15)
    b.pad(20.4, 26.4)
    W, D, cy = 14.6, 15.6, 4.6
    with b.set(step=0.08, tx=0.6, char=0.6):
        for i in range(3):
            for j in range(4):
                b.box((-4.9 + 4.9 * i, cy - 8.0 + 4.55 * j, 0.03), (4.87, 4.52, 0.16), "oilfloor", 0.01)
        b.box((0, -8.1, 0.02), (9.0, 6.6, 0.12), "conc", 0.01)
    half = 3.55  # half the doorway

    def front(x0, x1):
        x = (x0 + x1) / 2
        return 5.05 if abs(x) < half else 0.25

    with b.at(0, cy):
        shed(b, W, D, 6.0, 7.75, 4, 0.16, 0.42, 0.56, 0, "sheet_y", "clad_x", "clad_y", True, (1.0, 1.0), front, 0.5, (2, 5, 9, 12))
        f = -D / 2 - 0.30
        with b.set(step=0.36, fate=seq(topple(-90, 40), crumple(0.3, 0.5))):
            b.section((-half * 2 + 0.2, f, 5.12), (half * 2 - 0.2, f, 5.12), 0.16, 0.24, "frame")
        for s in (-1, 1):  # sliding leaves, one of them shut a little way
            x0 = s * (half + 1.62) - (0.0 if s < 0 else 0.9)
            for i in range(4):
                a = x0 - 1.7 + 0.85 * i
                with b.set(step=0.70 + 0.02 * i, fate=some(0.5, seq(crumple(0.4, 0.5), lean(14, -90)), seq(topple(-90, 82), crumple(0.25, 0.6))), char=0.7):
                    b.sheet((a, f - 0.12, 0.12), (a + 0.86, f - 0.12, 0.12), (a + 0.86, f - 0.12, 5.0), (a, f - 0.12, 5.0), "clad_x", 1, 3)
            with b.piece(step=0.79, fate=gone):
                for z in (0.25, 2.5, 4.85):
                    b.box((x0, f - 0.15, z), (3.4, 0.05, 0.14), "frame")
                for q in (-1.68, 0, 1.68):
                    b.box((x0 + q, f - 0.15, 2.55), (0.12, 0.05, 4.8), "frame")
        # numbers on the doors, warning stripes at the sides of the way in, a board over it
        for s, t in ((-1, "15"), (1, "21")):
            x0 = s * (half + 1.62) - (0.0 if s < 0 else 0.9)
            with b.piece(step=0.80, fate=gone):
                digits(b, t, x0, f - 0.19, 2.75, 1.15)
        for s in (-1, 1):
            with b.piece(step=0.70, fate=topple(tilt=70), char=0.7):
                x0 = s * (half + 0.02)
                b.box((x0, f + 0.05, 1.3), (0.24, 0.40, 2.6), "ochre", 0.01)
                for i in range(5):
                    b.box((x0, f + 0.05, 0.25 + 0.52 * i), (0.26, 0.42, 0.24), "black")
        with b.piece(step=0.78, fate=topple(-90, 80), char=0.8):
            b.prism([(f - 0.02, 5.62), (f - 1.5, 5.30), (f - 1.5, 5.38), (f - 0.02, 5.72)], "x", -4.4, 4.4, "oxide")
            for x in (-4.2, 0, 4.2):
                b.bar((x, f - 1.4, 5.30), (x, f, 4.75), 0.035, "frame", 4)
        # a lean-to for stores down one side, with a roof of its own
        with b.piece(step=0.64, fate=seq(crumple(0.35, 0.5), topple(0, 30, 0.0, 0.4)), char=0.8):
            b.prism([(W / 2 + 0.15, 3.35), (W / 2 + 2.35, 2.62), (W / 2 + 2.35, 2.70), (W / 2 + 0.15, 3.43)], "y", -2.6, 3.4, "oxide")
            for y in (-2.45, 0.4, 3.25):
                b.beam((W / 2 + 2.2, y, 0.05), (W / 2 + 2.2, y, 2.65), 0.10, 0.10, "frame")
        # windows high in the walls, ventilators on the ridge
        for s in (-1, 1):
            for i in range(4):
                y = -5.85 + 3.9 * i
                with b.piece(step=0.73 + 0.01 * i, fate=gone):
                    b.box((s * (W / 2 + 0.21), y, 4.6), (0.08, 2.4, 0.9), "frame")
                    b.box((s * (W / 2 + 0.24), y, 4.6), (0.05, 2.28, 0.78), "glass")
                    for q in (-0.57, 0, 0.57):
                        b.box((s * (W / 2 + 0.26), y + q, 4.6), (0.04, 0.05, 0.78), "frame")
        for y in (-4.5, 0.0, 4.5):
            with b.piece(step=0.80, fate=scatter(3.0, 80, 0.5), char=0.8):
                b.disc((0, y, 8.15), 0.36, 0.55, "zinc", "z", 14)
                b.disc((0, y, 8.52), 0.52, 0.22, "zinc", "z", 14, r2=0.12)
        with b.piece(step=0.75, fate=topple(tilt=80), char=0.8):  # stove pipe up the side
            b.tube([(W / 2 + 0.25, 5.6, 2.0), (W / 2 + 0.55, 5.6, 2.0), (W / 2 + 0.55, 5.6, 7.6)], 0.11, "zinc", 8)
            b.disc((W / 2 + 0.55, 5.6, 7.72), 0.2, 0.14, "zinc", "z", 8, r2=0.04)
    hull(b, 0.3, 3.4, 0.10, 0, 0.72)
    # inside, seen through the door
    bench(b, -6.2, 0.5, 90, 3.0, 0.66)
    bench(b, 6.3, 1.5, -90, 3.0, 0.67)
    cabinet(b, 6.4, -1.0, -90, 0.68)
    cabinet(b, -6.3, -1.9, 90, 0.68, "grey")
    # the gantry, with an engine pack on the hook
    with b.at(-3.6, -8.8, 0.08):
        H = 5.2
        for s in (-1, 1):
            with b.piece(step=0.80, fate=topple(200, 62), char=0.6):
                x = s * 3.0
                b.beam((x, -1.5, 0.42), (x, 1.5, 0.42), 0.18, 0.24, "ochre")
                b.beam((x, -1.25, 0.5), (x, -0.22, H), 0.16, 0.16, "ochre")
                b.beam((x, 1.25, 0.5), (x, 0.22, H), 0.16, 0.16, "ochre")
                b.beam((x, -0.85, 2.3), (x, 0.85, 2.3), 0.10, 0.10, "ochre")
                for y in (-1.3, 1.3):
                    b.disc((x, y, 0.20), 0.19, 0.10, "steel", "x", 12)
                    b.box((x, y, 0.26), (0.20, 0.44, 0.22), "ochre", 0.01)
        with b.piece(step=0.84, fate=seq(topple(-90, 8), lambda p, r: p + [0.6, 0.4, 0.0]), char=0.6):
            b.section((-3.6, 0, H + 0.2), (3.6, 0, H + 0.2), 0.28, 0.46, "ochre", 0.05)
        with b.piece(step=0.86, fate=scatter(1.2, 40), char=0.8):
            b.box((-0.5, 0, H - 0.18), (0.6, 0.42, 0.36), "steel", 0.04)
            for s in (-0.12, 0.12):
                b.bar((-0.5 + s, 0, 2.7), (-0.5 + s, 0, H - 0.3), 0.016, "steel", 4)
            b.box((-0.5, 0, 2.62), (0.34, 0.16, 0.26), "ochre", 0.03)
        with b.piece(step=0.88, fate=topple(tilt=35), char=0.9):
            for sx in (-0.5, 0.5):
                for sy in (-0.7, 0.7):
                    b.rope((-0.5, 0, 2.5), (-0.5 + sx, sy, 1.75), 0.018)
            b.box((-0.5, 0, 1.15), (1.25, 1.75, 0.80), "steel", 0.05)
            b.box((-0.5, 0.1, 1.62), (0.9, 1.3, 0.18), "grey", 0.04)
            b.disc((-0.15, -0.5, 1.75), 0.25, 0.14, "zinc", "z", 14)
            b.disc((-0.85, -0.5, 1.75), 0.25, 0.14, "zinc", "z", 14)
            for s in (-1, 1):
                b.disc((-0.5 + s * 0.68, 0.55, 0.98), 0.2, 0.22, "steel", "x", 12)
    # a turret waiting on trestles
    with b.at(5.6, -8.3, 0.08, 25):
        with b.set(step=0.70, char=0.7):
            for y in (-0.9, 0.9):
                b.box((0, y, 0.45), (2.4, 0.26, 0.26), "wood", 0.01)
                for s in (-0.9, 0.9):
                    b.box((s, y, 0.16), (0.3, 0.3, 0.32), "wood", 0.01)
        with b.piece(step=0.82, fate=topple(tilt=24), char=0.9):
            plan = [(-0.62, -1.62), (0.62, -1.62), (1.40, -1.15), (1.42, 1.55), (1.15, 2.05), (-1.15, 2.05), (-1.42, 1.55), (-1.40, -1.15)]
            top = [(-0.60, -1.40), (0.60, -1.40), (1.24, -0.98), (1.24, 1.50), (1.02, 2.00), (-1.02, 2.00), (-1.24, 1.50), (-1.24, -0.98)]
            b.loft([[(X, Y, 0.62) for X, Y in plan], [(X, Y, 1.04) for X, Y in plan], [(X, Y, 1.42) for X, Y in top]], "green", True, False)
            b.box((0, -1.75, 0.98), (0.6, 0.5, 0.5), "green", 0.05)
            b.tube([(0, -1.9, 0.98), (0, -3.6, 0.98), (0, -3.62, 0.98), (0, -4.2, 0.98), (0, -4.22, 0.98), (0, -6.0, 0.98)], [0.11, 0.10, 0.135, 0.135, 0.092, 0.085], "green", 10)
            for s in (-0.5, 0.5):
                b.disc((s, 0.4, 1.44), 0.34, 0.06, "green", "z", 14, bevel=0.012)
            b.box((0.55, -0.5, 1.54), (0.42, 0.5, 0.24), "green", 0.03)
    # stores along the sides
    for i in range(5):
        with b.piece(step=0.76 + 0.01 * i, fate=scatter(1.2, 50), char=0.7):
            b.tyre(-8.7 + 0.03 * i, 1.2, 0.05 + 0.2 * i, 0.36, 0.19, True)
    for k in range(3):
        with b.piece(step=0.78, fate=some(0.7, crumple(0.2, 0.6)), char=0.6):  # rolled-up track
            for i in range(9):
                b.box((-8.6 + 0.02 * k, 2.6 + 0.17 * i, 0.10 + 0.12 * k), (0.62, 0.15, 0.10), "steel", 0.01)
    b.load(-8.7, 5.6, "wood", 0.80, 90, 1.0)
    b.load(-8.7, 7.0, "tarp", 0.81, 90, 1.1)
    for i in range(4):
        with b.set(step=0.79 + 0.01 * i, fate=scatter(1.6, 85), char=0.9):
            b.drum(8.5, 2.0 + 0.62 * i, 0.05, "green" if i != 2 else "ochre")
    bottles(b, 8.4, 0.9, 80, 0.83)
    with b.piece(step=0.80, fate=scatter(0.8, 20), char=0.6):  # plates leaning by the wall
        for i in range(4):
            b.box((8.05 + 0.10 * i, 6.6, 0.75), (0.05, 2.4 - 0.2 * i, 1.5), "frame", 0, (0, 12 + 2 * i, 0))
    b.load(8.7, 9.0, "ammo", 0.82, 90, 1.0)
    b.generator(8.7, 11.0, 0, 0.84)
    b.earthwall([(-9.3, -6.4), (-9.3, -12.4), (-7.0, -12.4)], 1.35, 1.1, 0.02, 0.10, 0.35)
    b.earthwall([(9.3, -11.0), (9.3, -5.0)], 1.35, 1.1, 0.04, 0.10, 0.35)
    for i, x in enumerate((-5.2, 7.2)):
        b.barrier(x, -12.4, 0, 2.0, 0.14)
    b.floodlight(8.3, -12.2, 5.0, 30)
    b.floodlight(-6.5, -5.0, 5.0, -20)
    b.heap(0.0, 5.0, 5.8, 6.4, 0.7, 26, ("frame", "steel", "clad_x"), 0.85)
    b.crater(2.4, -9.6, 1.9)
    b.crater(-6.6, 0.0, 1.5)
    return b


def bunker():
    """Logs, earth and sandbags, half dug in, with a slot to the front and the way in behind."""
    b = Site(16)
    r = b.r
    X, F, B = 1.75, -1.75, 1.6
    n = lambda x, y: noise.noise(Vector((x * 0.9 + 4, y * 0.9, 1.7)))

    def cover(u, v):
        x, y = (2 * u - 1) * 3.0, -3.0 + v * 6.0
        dx, dy = max(0, abs(x) - 1.75), max(0, y - 1.35, -1.75 - y)
        d = math.hypot(dx, dy) / 1.25
        z = 2.32 * max(0.0, 1 - d**1.35) + 0.16 * n(x, y) * (1 if d < 1 else 0)
        if abs(x - 0.7) < 0.62 and y > 1.5:  # the way in
            z = min(z, 0.02)
        if abs(x) < 2.01 and -2.01 < y < -1.8:
            z = 2.26
        return x, y, z if z > 0.03 else -0.15

    def bank(u, v):
        x, y = (2 * u - 1) * 2.5, -1.80 - v * 1.2
        z = (1.02 + 0.9 * min(1, max(0, abs(x) - 1.6) / 0.45)) * (1 - v**1.4) + 0.10 * n(x, y) * (1 - v)
        return x, y, z if v < 0.99 and v < 1 else -0.15

    with b.set(step=0.02, char=0.4):
        with b.piece():
            b.cloth(lambda u, v: bank(1 - u, v), 14, 5, "earth")
    # log walls
    for j in range(7):
        z = 0.10 + 0.245 * j
        slot = 1.10 < z < 1.45
        with b.set(step=0.10 + 0.04 * j, fate=some(0.45, crumple(0.1), scatter(1.0, 30)), char=0.8):
            for s in (-1, 1):
                b.bar((s * X, F - 0.25, z), (s * X, B + 0.2, z), 0.125, "log", 7)
            if not slot:
                b.bar((-X - 0.3, F, z + 0.02), (X + 0.3, F, z + 0.02), 0.13, "log", 8)
            b.bar((-X - 0.2, B, z + 0.02), (0.15, B, z + 0.02), 0.125, "log", 7)
            b.bar((1.25, B, z + 0.02), (X + 0.2, B, z + 0.02), 0.125, "log", 7)
    for x in (-1.6, 0.0, 1.6):
        with b.set(step=0.34, fate=lean(18), char=0.8):
            b.box((x, F, 0.75), (0.26, 0.30, 1.75), "log", 0.03)
    for x in (0.13, 1.27):
        with b.set(step=0.36, fate=lean(25), char=0.8):
            b.box((x, B + 0.12, 0.92), (0.20, 0.24, 1.85), "wood", 0.02)
    with b.piece(step=0.12, fate=gone):  # the dark inside
        b.box((0, 0, 0.9), (2 * X - 0.35, B - F - 0.5, 1.72), "black")
        b.box((0.7, B - 0.05, 0.85), (0.98, 0.3, 1.7), "black")
    with b.set(step=0.42, fate=scatter(0.8, 30), char=0.8):
        b.bar((-2.3, F - 0.12, 1.76), (2.3, F - 0.12, 1.76), 0.15, "log", 8)
        b.box((0.7, B + 0.14, 1.86), (1.6, 0.26, 0.18), "wood", 0.02)
    for i in range(15):  # the roof
        x = -2.05 + 4.1 * i / 14
        f = some(0.4, scatter(0.5, 26, 0.2), seq(topple(90, 24, 0.35), lambda p, r: p + [0, 0, 0.1]))
        with b.set(step=0.46 + 0.012 * i, fate=f, char=0.9):
            b.bar((x, F - 0.42 + r.uniform(-0.09, 0.06), 1.96), (x, B + 0.35, 1.96), 0.135, "log", 7)
    # the earth over it: lowered on as one
    def pit(p, r):
        q = p.copy()
        d = ((p[:, 0] - 0.2) ** 2 + (p[:, 1] + 0.1) ** 2) ** 0.5
        k = (1 - (d / 2.1) ** 2).clip(0, 1)
        q[:, 2] -= 1.75 * k * (p[:, 2] > 0.1)
        return q

    with b.piece(step=0.66, fate=pit, char=lambda p: (0.95 - ((p[:, 0] ** 2 + p[:, 1] ** 2) ** 0.5) * 0.28).clip(0.1, 0.9)):
        b.cloth(cover, 24, 24, "earth", False, lambda u, v: abs(u - 0.5) < 1 / 3 and v < 1 / 6)  # the slot looks out there
    # bags: along the roof's edge, either side of the slot, by the way in
    with b.at(0, 0, 2.05):
        b.bagwall([(-2.25, F - 0.22), (2.25, F - 0.22)], 3, 0.78, 0.06, 0.9)
    for s in (-1, 1):
        b.bagwall([(s * 2.35, -2.12), (s * 1.72, -2.10)], 11, 0.70, 0.06, 0.5)
        b.bagwall([(0.7 + s * 0.78, 1.95), (0.7 + s * 0.85, 2.9)], 6, 0.72, 0.06, 0.4)
    b.duckboard(0.7, 2.35, 1.3, 0, 0.8, 0.74)
    # scraps of net and cut branches to break its outline
    with b.set(near=False):
        b.net(-2.3, 2.3, -1.2, 1.5, lambda x, y: cover((x / 3 + 1) / 2, (y + 3) / 6)[2] + 0.10, 0.92, 0.22, 0.42, gone)
    b.whip(-1.5, 1.2, 2.2, 1.3, 0.97)
    b.heap(0.1, 0.0, 1.5, 1.4, 0.5, 9, ("log", "log", "steel"), 0.95)
    b.marks = dict(slot=(0, F - 0.3, 1.3))
    return b


def sandbags():
    """A length of wall. Lengths join end to end along x."""
    b = Site(17)
    r = b.r
    for j in range(6):
        for q in (-1, 1) if j < 3 else (0,):
            short = j % 2
            xs = [-0.875, -0.5, 0.0, 0.5, 0.875] if short else [-0.75, -0.25, 0.25, 0.75]
            for i, x in enumerate(xs):
                L = 0.26 if short and i in (0, 4) else 0.51
                away = scatter(0.75, 30, 0.0)
                f = some(0.8, away) if j > 2 else some(0.45, stay, away)
                y = q * (0.19 - 0.015 * j)
                with b.set(step=(j + i / 5) / 6.2, fate=f, char=0.4):
                    b.bag(x + r.uniform(-0.01, 0.01), y + r.uniform(-0.02, 0.02), 0.158 * j - 0.01, r.uniform(-4, 4), L, 0.36 if q else 0.42, 0.185)
    with b.set(only="ruin", char=0.35, fate=stay):
        b.mound(0.1, 0, 0.8, 0.42, 0.24, "earth", 9, 3)
    return b


def mines():
    """Two metres of a mine belt: turned earth with the plates just showing, tape on stakes before and
    behind it. Lengths join end to end along x."""
    b = Site(23)
    r = b.r

    def low(p, r):
        """Blown flat, with its edge still in the ground."""
        q = p.copy()
        q[:, 2] = np.where(p[:, 2] > 0, p[:, 2] * 0.45, p[:, 2])
        return q

    for j, (x, y) in enumerate(((-0.62, -1.55), (0.42, -0.62), (-0.40, 0.42), (0.66, 1.42))):
        x, y = x + r.uniform(-0.1, 0.1), y + r.uniform(-0.12, 0.12)
        with b.set(step=0.15 + 0.12 * j, fate=some(0.5, low), char=0.5):
            b.mound(x, y, 0.46, 0.42, 0.09, "earth", 11, 3)
        with b.set(step=0.2 + 0.12 * j, fate=gone, char=0.5):
            z = 0.085
            b.disc((x, y, z), 0.19, 0.05, "green", "z", 16, bevel=0.012)
            b.disc((x, y, z + 0.032), 0.105, 0.025, "steel", "z", 12, bevel=0.006)
    for y in (-2.25, 2.25):
        with b.set(step=0.72, fate=some(0.4, lean(50), scatter(1.2)), char=0.6):
            b.box((-0.98, y, 0.33), (0.045, 0.045, 0.74), "wood", 0, (r.uniform(-5, 5), r.uniform(-5, 5), 12))
        with b.piece(step=0.86, fate=gone):
            pts = [(-1.0, y, 0.62), (-0.5, y, 0.575), (0, y, 0.555), (0.5, y, 0.575), (1.02, y, 0.62)]
            for i in range(4):
                (x0, _, z0), (x1, _, z1) = pts[i], pts[i + 1]
                b.sheet((x0, y, z0), (x1, y, z1), (x1, y, z1 + 0.05), (x0, y, z0 + 0.05), "red" if i % 2 else "white", 1, 1, True, 0.006)
    # a sign that hangs on the tape on our own side
    with b.piece(step=0.95, fate=topple(floor=0.02, push=0.6), char=0.5):
        b.prism([(-0.15, 0.60), (0.15, 0.60), (0.0, 0.33)], "y", 2.235, 2.265, "red", 0.004)
    return b


def wire():
    """A length of coiled wire on stakes. Lengths join end to end along x."""
    b = Site(18)
    r = b.r

    def coil(R, turns, seg, w, phase, way, wob):
        pts = []
        for i in range(turns * seg + 1):
            a = TAU * i / seg * way + phase
            x = -1.0 + 2.0 * i / (turns * seg)
            q = R * (1 + wob * math.sin(i * 1.7) * (0 < i < turns * seg))
            pts.append((x + 0.10 * math.cos(a * 0.5) * (0 < i < turns * seg), math.cos(a) * q, R + 0.03 + math.sin(a) * q))
        b.tube(pts, w, "barb", 3, False, False)
        return pts

    fall = seq(sink(0.35, 0.25, 1.2, 0.03), crumple(0.12, 1.5))
    with b.piece(step=0.6, fate=fall, char=0.5, near=True):
        p = coil(0.45, 5, 13, 0.011, 0.0, 1, 0.03)
        for i, (x, y, z) in enumerate(p[1:-1]):
            if i % 2:
                b.box((x, y, z), (0.09, 0.014, 0.022), "barb", 0, (r.uniform(0, 180), r.uniform(-60, 60), r.uniform(0, 180)))
    with b.piece(step=0.8, fate=fall, char=0.5, near=True):
        coil(0.42, 4, 12, 0.010, 1.4, -1, 0.04)
    with b.piece(only="far", tx=0.5):
        coil(0.44, 4, 6, 0.016, 0.0, 1, 0.0)
    for x in (-0.9, 0.05, 0.92):
        with b.set(step=0.1 + 0.1 * (x + 0.9), fate=some(0.5, lean(35), topple()), char=0.5):
            b.box((x, 0.02, 0.44), (0.045, 0.045, 1.12), "barb", 0, (4, r.uniform(-5, 5), 20))
    for z in (0.32, 0.88):
        with b.set(step=0.45, fate=gone, near=True):
            b.tube([(-1, 0, z), (-0.9, 0.0, z), (0.05, 0, z - 0.03), (0.92, 0, z), (1, 0, z)], 0.008, "barb", 3, False, False)
    return b


def forward():
    """A forward post: a dressing station, tools, fuel, and room to pull a vehicle up beside it."""
    b = Site(19)
    b.pad(10.4, 10.4, cell=1.2)
    with b.piece(step=0.08, char=0.8):
        for i in range(3):
            b.box((-2.1, 0.1 + 1.75 * i, 0.09), (4.0, 1.72, 0.08), "ply")
    b.tent(-2.1, 1.85, 5.4, 4.2, 1.65, 2.7, 0.2, 0.42, 3, "canvas")
    # a white cross on green, on the roof's slope and by the door. Not a red one: the red cross is a
    # protected emblem that a game may not use
    for s in (-1, 1):
        with b.piece(step=0.42, fate=sink(0.2, 0.5), char=0.8):
            a = math.atan2(2.7 - 1.65, 2.1)
            m = lambda u, v, l, s=s: (-2.1 + s * (1.05 + u * math.cos(a)) , 1.85 + v, 2.225 - u * math.sin(a) + l)
            q = lambda x0, x1, y0, y1, l: [m(x0, y0, l), m(x1, y0, l), m(x1, y1, l), m(x0, y1, l)][:: s]
            for (x0, x1, y0, y1, l), k in (((-0.72, 0.72, -0.72, 0.72, 0.09), "medic"), ((-0.17, 0.17, -0.55, 0.55, 0.105), "white"), ((-0.55, -0.17, -0.17, 0.17, 0.105), "white"), ((0.17, 0.55, -0.17, 0.17, 0.105), "white")):
                b.sheet(*q(x0, x1, y0, y1, l), k, 1, 1, False)
    with b.piece(step=0.62, fate=topple(-90, 80), char=0.6):
        for s in (-0.5, 0.5):
            b.bar((-4.35 + s, -1.6, 0), (-4.35 + s, -1.6, 1.75), 0.03, "wood", 5)
        b.box((-4.35, -1.63, 1.25), (1.0, 0.03, 0.95), "medic")
        b.box((-4.35, -1.655, 1.25), (0.22, 0.02, 0.74), "white")
        for s in (-0.24, 0.24):
            b.box((-4.35 + s, -1.655, 1.25), (0.26, 0.02, 0.22), "white")
    # stretchers on trestles by the door
    for i, (x, y) in enumerate(((-0.6, -2.4), (-0.75, -3.6))):
        with b.at(x, y, 0.05, 90 + 6 * i), b.piece(step=0.70 + 0.02 * i, fate=scatter(0.8, 30), char=0.7):
            b.box((0, 0, 0.52), (0.52, 1.85, 0.03), "tarp")
            for s in (-0.27, 0.27):
                b.bar((s, -1.15, 0.53), (s, 1.15, 0.53), 0.022, "wood", 5)
            for y2 in (-0.6, 0.6):
                b.beam((-0.27, y2 - 0.15, 0.0), (-0.27, y2 + 0.15, 0.5), 0.035, 0.035, "steel")
                b.beam((0.27, y2 + 0.15, 0.0), (0.27, y2 - 0.15, 0.5), 0.035, 0.035, "steel")
    b.bagwall([(-4.6, -0.6), (-4.6, 4.7), (0.3, 4.7)], 4, 0.14, 0.08, 0.35, L=0.56)
    # mending: racks, a jack, spare wheels, an engine crane
    with b.piece(step=0.64, fate=topple(200, 78), char=0.8):
        for s in (-0.8, 0.8):
            b.box((4.25, 1.9 + s, 0.95), (0.55, 0.06, 1.8), "frame")
        for z in (0.25, 0.75, 1.25, 1.75):
            b.box((4.25, 1.9, z), (0.52, 1.6, 0.04), "frame")
            for i in range(4):
                w = b.r.uniform(0.18, 0.34)
                b.box((4.22, 1.35 + 0.37 * i, z + 0.02 + w * 0.35), (0.36, w, w * 0.7), b.r.choice(("green", "steel", "red", "grey", "tan")), 0.015)
    with b.piece(step=0.67, fate=topple(200, 70), char=0.8):  # tool board
        b.box((4.35, 3.6, 1.15), (0.05, 1.4, 0.95), "ply")
        for s in (-0.6, 0.6):
            b.beam((4.4, 3.6 + s, 0), (4.4, 3.6 + s, 1.7), 0.07, 0.07, "wood")
        with b.set(near=True):
            for i in range(8):
                b.box((4.30, 3.05 + 0.155 * i, 1.2 + 0.05 * (i % 3)), (0.03, 0.045, 0.32 + 0.09 * (i % 4)), "steel")
    bench(b, 2.6, 4.45, 0, 2.2, 0.68)
    b.tyres(1.0, 4.4, 3, 0.70, 0.46)
    with b.set(step=0.16, fate=crumple(0.12, 0.9), char=0.4):  # planks a vehicle stands on
        for s in (1.45, 3.05):
            for i in range(9):
                b.box((s, -4.0 + 0.58 * i, 0.08), (0.95, 0.5, 0.09), "wood", 0.01, (0, 0, b.r.uniform(-3, 3)))
    b.generator(-3.6, -3.6, 90, 0.74)
    for i in range(4):
        with b.set(step=0.80, fate=scatter(1.0, 80), char=0.9):
            b.jerry(4.35, -0.9 - 0.21 * i, 0.05, 90)
    for i in range(3):
        with b.set(step=0.78 + 0.01 * i, fate=scatter(1.4, 85), char=0.9):
            b.drum(4.4, -2.2 - 0.62 * i, 0.05, "green" if i else "tan")
    bottles(b, 4.35, 0.6, -90, 0.82)
    b.load(-0.2, -1.1, "water", 0.76, 0, 0.6)
    b.whip(-4.0, 4.3, 0.4, 3.2, 0.95)
    b.floodlight(1.2, 3.4, 3.4, -20, 0.88)
    b.heap(-2.1, 1.9, 1.7, 2.2, 0.35, 10, ("wood", "zinc", "steel"))
    b.crater(1.8, -1.6, 1.3)
    return b


def mortar(b, x, y, rot, step):
    """A heavy mortar on its plate, laid towards -y. Returns where the round comes out."""
    el = math.radians(62)
    L = 1.85
    d = (0, -math.cos(el), math.sin(el))
    o = (0, 0.55, 0.16)
    at = lambda t, dx=0.0, dz=0.0: (dx, o[1] + d[1] * t, o[2] + d[2] * t + dz)
    with b.at(x, y, 0.05, rot), b.piece(step=step, fate=topple(tilt=58), char=0.8):
        b.disc((0, 0.62, 0.06), 0.48, 0.07, "green", "z", 18, bevel=0.015)
        for i in range(6):
            a = TAU * i / 6
            b.box((math.cos(a) * 0.24, 0.62 + math.sin(a) * 0.24, 0.11), (0.42, 0.03, 0.06), "green", 0, (0, 0, math.degrees(a)))
        b.tube([at(0), at(0.1), at(0.12), at(0.5), at(0.52), at(L - 0.12), at(L - 0.1), at(L)], [0.07, 0.10, 0.092, 0.088, 0.08, 0.076, 0.086, 0.086], "green", 12)
        b.disc(at(L + 0.002), 0.06, 0.01, "black", "z", 10)
        b.disc(at(1.12), 0.115, 0.10, "steel", "z", 12)
        for s in (-1, 1):
            b.bar(at(1.15, 0, -0.03), (s * 0.52, -0.92, 0.03), 0.026, "green", 6)
            b.disc((s * 0.52, -0.92, 0.03), 0.09, 0.03, "green", "z", 8)
        b.bar((-0.30, -0.56, 0.58), (0.30, -0.56, 0.58), 0.018, "steel", 5)
        b.tube([at(1.12, 0.10), at(1.12, 0.26)], 0.028, "steel", 6)
        b.box(at(1.2, 0.17), (0.07, 0.12, 0.13), "black", 0.01)
        b.tube([at(1.0, 0, 0.05), at(1.0, -0.22, 0.02)], 0.018, "steel", 5)
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    px, py, pz = at(L)
    return x + px * c - py * s, y + px * s + py * c, pz + 0.05


def bomb(b, x, y, z, rot=0, up=False):
    with b.at(x, y, z, rot), b.set(near=True):
        pts = [(0, 0.02), (0.09, 0.03), (0.12, 0.018), (0.20, 0.03), (0.32, 0.058), (0.42, 0.058), (0.52, 0.03), (0.56, 0.008)]
        b.tube([(0, 0, t) if up else (0, t, 0.06) for t, _ in pts], [r for _, r in pts], "green", 7)
        b.disc((0, 0, 0.05) if up else (0, 0.05, 0.06), 0.055, 0.09, "steel", "z" if up else "y", 6)


def mortars():
    """Two heavy mortars in a ring of earth walls, their rounds laid out."""
    b = Site(20)
    b.pad(10.4, 10.4, cell=1.2)
    R = 4.35
    ring = [(math.cos(a) * R, math.sin(a) * R) for a in (math.radians(66 + 24 * 0.98 * (i + 1)) for i in range(13))]
    b.earthwall(ring, 1.35, 1.12, 0.02, 0.24, 0.35)
    out = [mortar(b, -1.75, -0.7, 6, 0.55), mortar(b, 1.75, -0.7, -6, 0.62)]
    b.marks = dict(muzzles=out)
    for x in (-1.75, 1.75):  # what each stands on
        with b.piece(step=0.26, fate=crumple(0.15, 1.2), char=0.5):
            for i in range(6):
                b.box((x, -1.7 + 0.42 * i, 0.07), (1.9, 0.36, 0.07), "wood", 0.01, (0, 0, b.r.uniform(-2, 2)))
    b.duckboard(0.0, 3.0, 2.8, 0, 0.9, 0.28)
    b.bagwall([(-0.02, -2.9), (-0.02, 0.5)], 4, 0.34, 0.08, 0.4, L=0.56)
    # ready rounds: a boarded niche each side, open boxes, charges
    for s in (-1, 1):
        with b.at(s * 3.0, 1.7, 0.05, 90 * s + 6), b.piece(step=0.44, fate=topple(tilt=50), char=0.95):
            b.box((0, 0.42, 0.55), (1.9, 0.05, 1.05), "wood")
            for q in (-0.93, 0, 0.93):
                b.box((q, 0.1, 0.55), (0.05, 0.6, 1.05), "wood")
            for z in (0.06, 0.55):
                b.box((0, 0.1, z), (1.86, 0.62, 0.04), "wood")
            b.box((0, 0.08, 1.12), (2.05, 0.85, 0.06), "wood", 0.01)
            b.shrouded(0, 0.08, 1.14, 1.9, 0.8, 0.16)
            for z in (0.08, 0.57):
                for i in range(6):
                    if b.r.random() < 0.85:
                        bomb(b, -0.72 + 0.29 * i, -0.25, z)
        with b.at(s * 1.75, 1.15, 0.05, 0), b.piece(step=0.72, fate=scatter(0.9, 50), char=0.9):  # an open box
            b.box((0, 0, 0.06), (0.95, 0.62, 0.04), "wood")
            for q in (-1, 1):
                b.box((0, q * 0.3, 0.17), (0.95, 0.03, 0.24), "green")
                b.box((q * 0.46, 0, 0.17), (0.03, 0.6, 0.24), "green")
            b.box((0, 0.42, 0.36), (0.95, 0.04, 0.55), "green", 0, (-22, 0, 0))
            for i in range(4):
                bomb(b, -0.33 + 0.22 * i, -0.27, 0.10)
    with b.piece(step=0.76, fate=scatter(1.0, 60), char=0.9, near=True):
        for i in range(5):
            bomb(b, 0.55 + 0.16 * i, 0.75 + 0.03 * (i % 2), 0.05, 0, True)
    for i, (x, y, a) in enumerate(((-0.75, 2.2, 10), (0.95, 2.3, -14), (0.9, 3.0, 80), (-1.0, 3.3, 5))):
        with b.set(step=0.74 + 0.02 * i, fate=scatter(1.2, 60), char=0.9):
            b.crate(x, y, 0.05, 0.92, 0.6, 0.32, a, "green")
            if i == 1:
                b.crate(x + 0.04, y + 0.02, 0.38, 0.92, 0.6, 0.32, a + 7, "green")
    b.load(2.3, 3.0, "tarp", 0.80, 30, 0.75)
    with b.piece(step=0.84, fate=topple(tilt=70), char=0.8):  # the plotting table
        b.box((-2.3, 3.0, 0.76), (1.1, 0.7, 0.04), "ply")
        b.box((-2.35, 3.0, 0.79), (0.6, 0.45, 0.012), "white")
        b.box((-1.95, 3.1, 0.87), (0.22, 0.16, 0.18), "green", 0.02)
        for sx in (-0.45, 0.45):
            b.beam((-2.3 + sx, 2.7, 0.05), (-2.3 + sx, 3.3, 0.75), 0.05, 0.04, "wood")
            b.beam((-2.3 + sx, 3.3, 0.05), (-2.3 + sx, 2.7, 0.75), 0.05, 0.04, "wood")
    b.whip(-2.9, 3.3, 0.5, 2.6, 0.95)
    with b.piece(step=0.9, fate=gone, near=True):  # aiming posts out in front
        for x in (-1.9, 1.75):
            b.bar((x, -3.3, 0), (x, -3.3, 1.5), 0.018, "white", 4)
            b.bar((x, -3.3, 0.6), (x, -3.3, 0.95), 0.021, "red", 4)
    b.crater(-1.6, 0.2, 1.5)
    b.crater(2.0, -1.2, 1.1)
    b.heap(2.9, 1.7, 0.9, 1.0, 0.35, 6, ("wood", "green"), 1.0)
    return b


def copter(b, x, y, z, s, step, rot=0):
    """A quadcopter, folded out, a little bomb under it."""
    with b.at(x, y, z, rot), b.piece(step=step, fate=scatter(1.2, 85), char=0.8):
        b.box((0, 0, 0.17 * s), (0.20 * s, 0.34 * s, 0.10 * s), "black", 0.02 * s)
        b.box((0, 0.02 * s, 0.24 * s), (0.13 * s, 0.22 * s, 0.06 * s), "grey", 0.01 * s)
        for sx in (-1, 1):
            for sy in (-1, 1):
                b.bar((0, sy * 0.06 * s, 0.17 * s), (sx * 0.34 * s, sy * 0.34 * s, 0.21 * s), 0.016 * s, "black", 4)
                b.disc((sx * 0.34 * s, sy * 0.34 * s, 0.24 * s), 0.035 * s, 0.07 * s, "steel", "z", 6)
                b.box((sx * 0.34 * s, sy * 0.34 * s, 0.285 * s), (0.36 * s, 0.028 * s, 0.008), "black", 0, (0, 0, 40 * sx + 25 * sy))
            b.tube([(sx * 0.06 * s, -0.16 * s, 0.12 * s), (sx * 0.17 * s, -0.16 * s, 0), (sx * 0.17 * s, 0.16 * s, 0), (sx * 0.06 * s, 0.16 * s, 0.12 * s)], 0.010 * s, "black", 3, False, False)


def drones():
    """A container with aerials, pads to fly from, a workbench under a net."""
    b = Site(21)
    b.pad(8.4, 8.4, cell=1.05)
    with b.set(step=0.14):
        for x in (-2.6, 1.6):
            b.beam((x, 1.3, 0.10), (x, 3.9, 0.10), 0.2, 0.14, "wood")
    b.container(-0.5, 2.6, 0.12, 90, 6.06, "tan", 0.22, True, crumple(0.5, 0.5), 0.9)
    with b.at(-0.5, 1.38, 0.12):  # a door and a window cut in its long side
        with b.piece(step=0.34, fate=topple(-90, 80), char=0.9):
            b.box((-1.5, -0.02, 1.12), (0.92, 0.07, 2.0), "grey", 0.015)
            b.box((-1.5, -0.06, 1.62), (0.42, 0.03, 0.40), "glass")
            b.box((0.9, -0.01, 1.60), (1.25, 0.07, 0.72), "grey", 0.012)
            b.box((0.9, -0.04, 1.60), (1.08, 0.05, 0.56), "glass")
            b.box((0.9, -0.22, 2.06), (1.4, 0.45, 0.03), "tan", 0, (18, 0, 0))
    b.box((-2.0, 1.05, 0.16), (1.0, 0.5, 0.14), "wood", 0.01)
    b.aircon(2.72, 2.6, 1.9, 90)
    b.bagwall([(-3.5, 0.9), (-3.5, 3.9)], 5, 0.18, 0.08, 0.4, L=0.56)
    with b.at(0, 0, 2.70):
        b.bagwall([(-3.3, 1.55), (0.0, 1.55)], 2, 0.50, 0.04, 0.9, L=0.56)
    # aerials
    b.lattice(3.35, 3.35, 5.0, 0.80, 0.05, 0.30)
    with b.piece(step=0.88, fate=gone):
        for z, a in ((4.7, 20), (4.1, -30)):
            with b.at(3.35, 3.35, z, a):  # flat panels and a ladder aerial
                b.box((0, -0.26, 0), (0.42, 0.07, 0.42), "white", 0.02)
        b.bar((3.35, 3.0, 5.0), (3.35, 1.7, 5.0), 0.018, "zinc", 4)
        for i in range(6):
            b.bar((3.35 - 0.36 + 0.03 * i, 2.95 - 0.23 * i, 5.0), (3.35 + 0.36 - 0.03 * i, 2.95 - 0.23 * i, 5.0), 0.009, "zinc", 3)
    b.whip(3.35, 3.35, 5.0, 1.3, 0.90)
    b.whip(-3.1, 3.4, 2.74, 2.4, 0.86)
    b.whip(-2.2, 3.5, 2.74, 1.8, 0.87)
    with b.piece(step=0.84, fate=scatter(1.0, 60), char=0.8):
        b.bar((1.7, 3.1, 2.72), (1.7, 3.1, 3.7), 0.03, "zinc", 5)
        b.box((1.7, 3.0, 3.75), (0.5, 0.08, 0.5), "white", 0.02, (-20, 0, 25))
    # pads
    pads = [(-2.55, -2.75), (0.0, -2.95), (2.55, -2.75)]
    for i, (x, y) in enumerate(pads):
        with b.piece(step=0.30 + 0.03 * i, fate=crumple(0.15, 1.2), char=0.5):
            for k in range(6):
                b.box((x, y - 0.83 + 0.33 * k, 0.09), (1.95, 0.31, 0.07), "wood", 0.0, (0, 0, b.r.uniform(-1, 1)))
            b.box((x, y, 0.135), (1.7, 1.7, 0.02), "black")
            b.box((x, y, 0.149), (0.68, 0.12, 0.01), "white")
            for s in (-0.4, 0.4):
                b.box((x + s, y, 0.149), (0.12, 0.8, 0.01), "white")
        copter(b, x, y, 0.15, 1.55 if i != 1 else 1.9, 0.92 + 0.02 * i, 12 * i - 10)
    b.marks = dict(pads=[(x, y, 0.15) for x, y in pads])
    # the bench under its net
    h = lambda x, y: 2.35 + 0.28 * abs(math.cos((x - 0.2) * math.pi / 3.4)) - 0.10 * (y + 1.6) * (y > 0) + 0.10 * math.sin(y * 2)
    for x in (0.2, 3.6):
        for y in (-1.5, 0.9):
            with b.piece(step=0.62, fate=topple(tilt=80), char=0.8):
                b.bar((x, y, 0), (x, y, h(x, y)), 0.04, "wood", 5)
    b.net(0.0, 3.8, -1.65, 1.15, h, 0.76, 0.30, 0.30)
    bench(b, 2.2, 0.55, 0, 2.4, 0.66)
    copter(b, 1.6, 0.5, 0.97, 1.0, 0.70, 30)
    for i, (x, y) in enumerate(((3.4, -0.6), (3.35, 0.1), (0.75, 0.75))):
        with b.set(step=0.72 + 0.01 * i, fate=scatter(1.0, 60), char=0.8):
            b.crate(x, y, 0.05, 0.62, 0.55, 0.42, 5 * i, "black" if i == 1 else "green")
    b.load(-2.9, -0.4, "ammo", 0.78, 90, 0.7)
    with b.at(-1.5, -0.45), b.piece(step=0.80, fate=topple(tilt=70), char=0.8):  # a small generator
        b.box((0, 0, 0.38), (0.8, 0.5, 0.42), "ochre", 0.05)
        b.box((0, 0, 0.62), (0.6, 0.4, 0.12), "black", 0.03)
        for s in (-1, 1):
            b.tube([(-0.42, s * 0.27, 0.05), (-0.42, s * 0.27, 0.72), (0.42, s * 0.27, 0.72), (0.42, s * 0.27, 0.05)], 0.02, "steel", 4, True, False)
    b.heap(-0.4, 2.4, 2.4, 1.0, 0.5, 9, ("steel", "ply"), 0.95)
    b.crater(1.3, -1.7, 1.3)
    return b


def jammer():
    """A mast with flat aerials that drown out every drone about it, its cabinets and a generator."""
    b = Site(24)
    b.pad(5.6, 5.6, cell=1.0)
    # the mast, on a plinth, with stays to three corners
    b.box((0, 0.5, 0.14), (1.5, 1.5, 0.22), "conc", 0.02)
    b.lattice(0, 0.5, 6.4, 0.55, 0.22, 0.44)
    for x, y in ((-2.4, 2.4), (2.4, 2.4), (0.0, -2.4)):
        with b.piece(step=0.62, fate=gone):
            b.bar((0, 0.5, 5.2), (x, y, 0.08), 0.012, "zinc", 3)
            b.box((x, y, 0.09), (0.26, 0.26, 0.12), "steel", 0.02)
    # three rings of panels, a quarter turn from one another
    for k, (z, w, h) in enumerate(((6.15, 0.62, 0.95), (5.0, 0.5, 0.66), (4.1, 0.4, 0.5))):
        for i in range(4):
            with b.at(0, 0.5, z, 90 * i + 45 * (k % 2)), b.piece(step=0.72 + 0.05 * k, fate=scatter(1.6, 75), char=0.8):
                b.box((0, -0.52, 0), (w, 0.10, h), "white", 0.025, (-6, 0, 0))
                b.box((0, -0.40, 0), (0.10, 0.22, 0.10), "steel", 0.01)
    b.whip(0.16, 0.6, 6.6, 1.7, 0.90)
    b.whip(-0.16, 0.4, 6.6, 1.2, 0.91)
    # the cabinets that feed it, under a small roof
    for i, x in enumerate((-1.75, -1.0)):
        with b.at(x, -0.9, 0.10), b.piece(step=0.34 + 0.05 * i, fate=topple(200 + 60 * i, 80), char=0.9):
            b.box((0, 0, 0.72), (0.68, 0.62, 1.40), "tan", 0.03)
            b.box((0, -0.32, 0.86), (0.54, 0.03, 0.92), "grey", 0.01)
            for q in range(4):
                b.box((0, -0.345, 0.56 + 0.17 * q), (0.42, 0.02, 0.05), "black")
    b.fly(-1.4, -0.95, 2.3, 1.9, 1.95, 2.25, 0.60, "tarp")
    b.generator(1.55, -0.85, 90, 0.48)
    b.tube([(-1.0, -0.6, 0.12), (-0.5, -0.1, 0.10), (0.0, 0.2, 0.26)], 0.035, "black", 4, True, True)
    b.tube([(1.2, -0.6, 0.12), (0.6, -0.2, 0.10), (0.1, 0.2, 0.26)], 0.035, "black", 4, True, True)
    b.jerry(2.3, 0.35, 0.06, 20)
    b.jerry(2.28, 0.72, 0.06, 5)
    b.bagwall([(-2.6, 1.7), (-2.6, -1.9), (-0.7, -2.55)], 5, 0.18, 0.12, 0.4, L=0.56)
    b.bagwall([(0.9, -2.55), (2.65, -1.9), (2.65, 1.5)], 4, 0.20, 0.12, 0.4, L=0.56)
    b.heap(0.2, 0.6, 1.8, 1.4, 0.45, 8, ("steel", "ply"), 0.95)
    b.crater(0.4, -0.9, 1.1)
    return b


def gunpit():
    """A towed anti-tank gun, dug in behind a bank with sandbags on it."""
    b = Site(22)
    b.pad(8.0, 8.0, cell=1.0)
    r = b.r
    n = lambda a, k: noise.noise(Vector((math.cos(a) * 2, math.sin(a) * 2, k)))
    N = 30
    A = [math.radians(118 + 304 * i / N) for i in range(N + 1)]  # open behind
    low = lambda a: 0.60 + 0.34 * (0.5 + 0.5 * math.sin(a))  # lowest in front of the barrel

    def bank(u, v):
        a = A[0] + (A[-1] - A[0]) * u
        k = v
        z = low(a) * math.sin(math.pi * min(1, max(0, k * 0.93 + 0.035))) ** 0.75
        end = min(1, 8 * u, 8 * (1 - u))
        q = 2.55 + 1.40 * k + 0.08 * n(a, 3)
        z = z * end + 0.06 * n(a, k * 3) - (0.15 if k in (0, 1) else 0)
        return math.cos(a) * q, math.sin(a) * q, z if end else -0.15

    with b.piece(step=0.06, fate=crumple(0.22, 0.9), char=0.4):
        b.cloth(lambda u, v: bank(1 - u, v), 40, 7, "earth")
    # bags along the crest and down the inside
    for j, (q, extra) in enumerate(((2.72, -0.42), (2.78, -0.22), (3.0, 0.0), (3.05, 0.15), (3.05, 0.30))):
        m = 24
        for i in range(m):
            a = A[0] + (A[-1] - A[0]) * (i + (0.5 if j % 2 else 0) + 0.3) / m
            if j == 4 and math.sin(a) < 0.1:
                continue
            u = (i + 0.5) / m
            z = low(a) * min(1, 6 * u, 6 * (1 - u)) + extra - 0.02
            if z < 0:
                continue
            f = some(0.5, scatter(1.0, 30)) if noise.noise(Vector((a * 1.3, 0, 5))) > -0.08 else stay
            with b.set(step=0.20 + 0.05 * j + 0.04 * i / m, fate=f, char=0.35):
                b.bag(math.cos(a) * q, math.sin(a) * q, z, math.degrees(a) + 90 + r.uniform(-5, 5), 0.66, 0.36, 0.19)
    # the gun: trails, axle, wheels stay; shield (1) and barrel (2) swing
    G = (0.0, -0.75)
    wreck = lean(16, 200)
    with b.piece(step=0.62, fate=wreck, char=0.9):
        with b.at(G[0], G[1]):
            b.box((0, 0.05, 0.62), (0.9, 0.32, 0.24), "green", 0.03)
            for s in (-1, 1):
                b.bar((s * 0.35, 0.05, 0.60), (s * 0.95, 0.05, 0.56), 0.055, "green", 8)
                b.disc((s * 0.98, 0.05, 0.50), 0.50, 0.24, "rubber", "x", 22, bevel=0.05)
                b.disc((s * 1.04, 0.05, 0.50), 0.27, 0.20, "green", "x", 14, bevel=0.02)
                b.disc((s * 1.14, 0.05, 0.50), 0.09, 0.05, "steel", "x", 8)
                b.beam((s * 0.28, 0.20, 0.58), (s * 1.25, 2.55, 0.28), 0.14, 0.17, "green", 0.02)
                b.box((s * 1.30, 2.66, 0.16), (0.46, 0.09, 0.42), "steel", 0.01, (0, 0, -s * 22))
                with b.set(near=True):
                    b.bar((s * 0.98, 1.75, 0.50), (s * 1.12, 2.15, 0.46), 0.022, "steel", 5)
            b.part = 1
            b.disc((0, 0.0, 0.80), 0.30, 0.16, "green", "z", 16, bevel=0.02)
            for s in (-1, 1):
                b.box((s * 0.22, 0.05, 1.02), (0.07, 0.55, 0.42), "green", 0.02)
                # the shield, folded back at the sides, with a port for the sight
                b.sheet((s * 0.16, -0.32, 0.55), (s * 0.72, -0.30, 0.55), (s * 0.70, -0.14, 1.52), (s * 0.16, -0.16, 1.56), "green", 1, 1, True, 0.025) if s > 0 else b.sheet((-0.72, -0.30, 0.55), (-0.16, -0.32, 0.55), (-0.16, -0.16, 1.56), (-0.70, -0.14, 1.52), "green", 1, 1, True, 0.025)
                q = [(s * 0.72, -0.30, 0.55), (s * 1.02, -0.10, 0.62), (s * 0.98, 0.02, 1.34), (s * 0.70, -0.14, 1.52)]
                b.sheet(*(q if s > 0 else [q[1], q[0], q[3], q[2]]), "green", 1, 1, True, 0.025)
            b.sheet((-0.16, -0.18, 1.36), (0.16, -0.18, 1.36), (0.16, -0.16, 1.56), (-0.16, -0.16, 1.56), "green", 1, 1, True, 0.025)
            b.box((-0.36, 0.12, 1.36), (0.12, 0.30, 0.16), "black", 0.02)
            b.tube([(-0.36, 0.28, 1.36), (-0.36, 0.42, 1.36)], 0.04, "rubber", 8)
            b.disc((-0.42, 0.22, 1.02), 0.11, 0.03, "steel", "x", 10)
            b.part = 2
            z = 1.10
            b.box((0, 0.42, z), (0.26, 0.52, 0.28), "steel", 0.03)
            b.box((0, 0.05, z - 0.16), (0.24, 1.15, 0.12), "green", 0.02)
            b.tube([(0, 0.2, z), (0, -0.9, z), (0, -0.92, z), (0, -3.35, z), (0, -3.36, z), (0, -3.78, z)], [0.095, 0.088, 0.070, 0.055, 0.092, 0.092], "green", 12)
            with b.set(near=True):
                for i in range(4):
                    for s in (-1, 1):
                        b.box((s * 0.088, -3.43 - 0.09 * i, z), (0.02, 0.045, 0.09), "black")
            b.disc((0, -3.785, z), 0.055, 0.01, "black", "y", 10)
            b.part = 0
    b.marks = dict(turret=(G[0], G[1], 0.80), gun=(G[0], G[1] + 0.05, 1.10), muzzle=(G[0], G[1] - 3.80, 1.10))
    # rounds and stores
    for i, (x, y, a) in enumerate(((1.65, 1.2, 70), (1.75, 0.35, 95), (-1.7, 1.1, 110))):
        with b.set(step=0.80 + 0.02 * i, fate=scatter(0.9, 60), char=0.9):
            b.crate(x, y, 0.05, 1.15, 0.42, 0.30, a, "green")
            if i == 0:
                b.crate(x + 0.03, y, 0.36, 1.15, 0.42, 0.30, a + 5, "green")
    with b.piece(step=0.88, fate=scatter(1.0, 60), char=0.9, near=True):
        for i in range(5):
            x = -1.72 + 0.03 * i
            b.tube([(x - 0.4, 0.05 + 0.13 * i, 0.12), (x + 0.12, 0.05 + 0.13 * i, 0.12), (x + 0.16, 0.05 + 0.13 * i, 0.12), (x + 0.5, 0.05 + 0.13 * i, 0.12)], [0.055, 0.055, 0.045, 0.006], "brass", 8)
    b.duckboard(0.0, 3.1, 1.5, 0, 1.0, 0.16)
    b.crater(0.3, 0.6, 1.3)
    b.heap(-0.4, 0.2, 0.9, 0.8, 0.25, 6, ("steel", "green"), 1.0)
    return b


def pontoon():
    """One bay of a ribbon bridge. The water is at z = 0; bays join along y, and the road runs
    along y too."""
    b = Site(23)
    L = 8.0
    sunk = seq(crumple(0.35, 0.5, 2.0), _tilt(13, 7, -0.45))

    def shell(x0, x1, outer, step):
        """One float: flat on the inside, raked up on the outside."""
        s = 1 if x1 > x0 else -1
        pts = [(x0, -0.48), (x1 - s * (0.55 if outer else 0.0), -0.48), (x1, -0.05 if outer else -0.48), (x1, 0.56), (x0, 0.56)]
        with b.piece(step=step, fate=sunk, char=0.7):
            b.prism(pts, "y", -L / 2 + 0.03, L / 2 - 0.03, "green", 0.03)
            lo, hi = min(x0, x1), max(x0, x1)
            with b.set(near=True):
                for i in range(5):  # ribs down the side
                    if outer:
                        b.box((x1 + s * 0.015, -3.2 + 1.6 * i, 0.26), (0.05, 0.10, 0.56), "green")
                for y in (-L / 2 + 0.02, L / 2 - 0.02):  # the hooks that join bay to bay
                    for k in (0.25, 0.75):
                        b.box((lo + (hi - lo) * k, y, 0.02), (0.26, 0.07, 0.18), "steel", 0.01)
                        b.box((lo + (hi - lo) * k, y, 0.40), (0.18, 0.07, 0.14), "steel", 0.01)

    shell(0.02, 1.55, False, 0.05)
    shell(-0.02, -1.55, False, 0.15)
    shell(1.58, 2.98, True, 0.28)
    shell(-1.58, -2.98, True, 0.38)
    # the roadway: two wide treads with cross bars, a well between, kerbs at the edge
    for i in range(4):
        y = -L / 2 + L * (i + 0.5) / 4
        for s in (-1, 1):
            with b.piece(step=0.50 + 0.05 * i + 0.02 * (s > 0), fate=sunk, char=0.7):
                b.box((s * 1.10, y, 0.60), (2.05, L / 4 - 0.03, 0.08), "frame")  # no bevel: the far version would smear it over the deck
                with b.set(near=True):
                    for k in range(7):
                        b.box((s * 1.10, y - 0.85 + 0.28 * k, 0.650), (1.9, 0.045, 0.022), "steel")
    for s in (-1, 1):
        with b.piece(step=0.74, fate=sunk, char=0.7):
            b.box((s * 2.22, 0, 0.66), (0.14, L - 0.1, 0.17), "frame", 0.02)
            for i in range(4):
                b.box((s * 2.22, -3 + 2 * i, 0.67), (0.15, 0.5, 0.175), "white")
        with b.piece(step=0.80, fate=sunk, char=0.6):
            b.box((s * 2.60, 0, 0.575), (0.56, L - 0.3, 0.03), "frame")
            for y in (-3.3, 0.0, 3.3):
                for q in (-0.10, 0.10):
                    b.bar((s * 2.76, y + q, 0.56), (s * 2.76, y + q, 0.72), 0.03, "steel", 6)
                b.bar((s * 2.76, y - 0.22, 0.71), (s * 2.76, y + 0.22, 0.71), 0.032, "steel", 6)
        with b.piece(step=0.88, fate=gone, near=True):
            b.tube([(s * 2.76, -3.3, 0.66), (s * 2.70, -2.0, 0.60), (s * 2.78, -0.9, 0.61), (s * 2.76, 0.0, 0.66)], 0.022, "rope", 4)
            b.tyre(s * 2.60, 1.6, 0.59, 0.26, 0.12)
    for s in (-1, 1):  # tyres for fenders
        for y in (-2.4, 2.4):
            with b.piece(step=0.92, fate=gone, near=True):
                old = b.xf
                b.xf = Matrix.Translation(Vector((s * 3.0, y, 0.18))) @ Matrix.Rotation(math.pi / 2, 4, "Y") @ Matrix.Translation(Vector((0, 0, -0.09 - 0.0)))
                b.tyre(0, 0, 0, 0.30, 0.13)
                b.xf = old
    return b


def _tilt(ax, ay, dz):
    """The whole of it over and down by the same amount."""
    m = np.array((Matrix.Rotation(math.radians(ay), 3, "Y") @ Matrix.Rotation(math.radians(ax), 3, "X")))
    return lambda p, r: p @ m.T + [0, 0, dz]


ALL = {
    "command": (command, 2048),
    "barracks": (barracks, 2048),
    "depot": (depot, 2048),
    "motors": (motors, 2048),
    "armour": (armour, 2048),
    "bunker": (bunker, 1024),
    "sandbags": (sandbags, 512),
    "wire": (wire, 256),
    "mines": (mines, 512),
    "forward": (forward, 1536),
    "mortars": (mortars, 1536),
    "drones": (drones, 1536),
    "gunpit": (gunpit, 1536),
    "jammer": (jammer, 1024),
    "pontoon": (pontoon, 1024),
}
