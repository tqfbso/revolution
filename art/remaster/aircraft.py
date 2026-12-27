"""The gunships and transport helicopters of the remaster, at true size, in the manner of each
side's present-day types but nobody's in particular.

The origin is the middle of the fuselage. Everything that turns is a part of its own, numbered from
1; `meta` gives the hub, the axis and the speed of each. Part 0 is hull.
"""

import math

import bpy  # noqa: F401 (first: it makes mathutils importable)

from lib import Builder, Surface


def paints(base, second, third=None, scale=1.0):
    """Matt paint sprayed on thin sheet: soft-edged camouflage, soot, oil and faded panels."""
    p = {}
    a = Surface("skin", base, 0.78, 0.05)
    if second:
        a.patches(second, 0.42 * scale, 0.49, 0.535, 1, (1, 0.8, 0.9), detail=1)
    if third:
        a.patches(third, 0.5 * scale, 0.57, 0.61, 1, (1, 0.8, 0.9), 5.1, detail=1)
    a.patches("a39f8c", 1.4, 0.55, 0.95, 0.22, (1, 0.5, 1), 9.0, 5)
    a.patches("23241f", 2.6, 0.62, 0.9, 0.4, (1, 0.25, 1), 3.0, 5)  # oil drawn back by the wind
    a.dust("8b8068", 0.22).low("5a4d38", -0.2, 0.35, -1.1, 5).worn("8d8b80", 0.4, 0.012)
    a.relief(a.noise(60, 2, 0.5), 0.0008)
    # Sheets with a line of rivets' width between them.
    for axis, step in ((1, 0.74), (2, 0.52)):
        sep = a.node("ShaderNodeSeparateXYZ")
        a.t.links.new(a.co, sep.inputs[0])
        f = a.math("PINGPONG", sep.outputs[axis], step / 2)
        line = a.ramp(f, 0.009, 0.0)
        a.over("20211d", line, 0.5)
        a.relief(line, -0.004)
    p["a"] = a
    d = Surface("dark", "26282a", 0.7, 0.2)
    d.patches("4a443a", 4, 0.45, 0.8, 0.5).worn("77756d", 0.4, 0.01)
    p["d"] = d
    s = Surface("steel", "35373a", 0.45, 0.6)
    s.worn("8a8880", 0.5, 0.008).patches("4a3a2a", 9, 0.5, 0.8, 0.4)
    p["s"] = s
    h = Surface("hot", "3a322b", 0.6, 0.4)
    h.patches("15130f", 5, 0.4, 0.65, 0.9)
    p["h"] = h
    g = Surface("glass", "141d20", 0.12)
    p["g"] = g
    b = Surface("blade", "2c2e2c", 0.7)
    b.patches("4b4a42", 3, 0.5, 0.8, 0.5)
    p["b"] = b
    p["y"] = Surface("tip", "a08a3c", 0.7)
    p["r"] = Surface("rubber", "201f1d", 0.9)
    m = Surface("missile", "4b5038", 0.6)
    m.worn("8a8880", 0.3)
    p["m"] = m
    return p


def ring(y, w, h, z=0.0, sq=2.6, n=28, x=0.0, low=None):
    """A section across the body: half width, half height, how square; `low` flattens the belly."""
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        r = (abs(c) ** sq + abs(s) ** sq) ** (-1 / sq)
        zz = r * s * (h if s > 0 or low is None else low)
        out.append((x + r * c * w, y, z + zz))
    return out


def smooth(st, per=4):
    """More sections between those given, on a curve through them."""
    out = []
    for i in range(len(st) - 1):
        p0, p1, p2, p3 = st[max(i - 1, 0)], st[i], st[i + 1], st[min(i + 2, len(st) - 1)]
        for j in range(per):
            t = j / per
            out.append(
                tuple(
                    0.5
                    * (
                        2 * b
                        + (c - a) * t
                        + (2 * a - 5 * b + 4 * c - d) * t * t
                        + (3 * b - a - 3 * c + d) * t**3
                    )
                    for a, b, c, d in zip(p0, p1, p2, p3)
                )
            )
    out.append(tuple(st[-1]))
    return out


def body(b, st, surf, sq=2.8, x=0.0, per=4, n=28):
    """A skin over sections (y, half width, half height, z)."""
    b.loft([ring(y, w, h, z, sq, n, x) for y, w, h, z in smooth(st, per)], surf)
    fine = smooth(st, 40)

    def at(y, deg, out=0.0):
        """The point of the skin at y, so many degrees round from the right side over the top."""
        i = min(range(len(fine) - 1), key=lambda k: abs((fine[k][0] + fine[k + 1][0]) / 2 - y))
        q, r = fine[i], fine[i + 1]
        t = max(0, min(1, (y - q[0]) / ((r[0] - q[0]) or 1)))
        w, h, z = (q[k] + (r[k] - q[k]) * t for k in (1, 2, 3))
        c, e = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        f = lambda v: math.copysign(abs(v) ** (2 / sq), v)  # noqa: E731
        return (x + (w + out) * f(c), y - out * 0.5 * (1 if y < 0 else -1), z + (h + out) * f(e))

    return at


def glaze(b, p, at, corners, n=6):
    """A pane that follows the skin, from its four corners (y, degrees), with a frame round it."""
    import bmesh

    def put(u, v, out):
        c = [[(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v][k] for k in range(4)]
        return at(sum(k * q[0] for k, q in zip(c, corners)), sum(k * q[1] for k, q in zip(c, corners)), out)

    t = bmesh.new()
    g = [[t.verts.new(put(i / n, j / n, 0.018)) for i in range(n + 1)] for j in range(n + 1)]
    for j in range(n):
        for i in range(n):
            t.faces.new([g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]])
    # the glass faces out whichever way round the corners were given
    f = t.faces[:] if hasattr(t.faces, "ensure_lookup_table") else []
    t.normal_update()
    m = g[n // 2][n // 2].co
    k = at(sum(q[0] for q in corners) / 4, sum(q[1] for q in corners) / 4, 1.0)
    if sum(a * (c - d) for a, c, d in zip(g[n // 2][n // 2].normal, k, m)) < 0:
        for q in f:
            q.normal_flip()
    b._add(t, p["g"], True)
    edge = [(i / n, 0) for i in range(n)] + [(1, i / n) for i in range(n)]
    edge += [(1 - i / n, 1) for i in range(n)] + [(0, 1 - i / n) for i in range(n + 1)]
    b.tube([put(u, v, 0.02) for u, v in edge], 0.026, p["a"], 5, smooth=False)


def rotor(b, p, at, r, chord, n, part, droop=0.25, tip="y"):
    """Blades with a twist, a swept tip and a droop at rest speed, and the head that holds them."""
    x0, y0, z0 = at
    b.part = part
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)

        def put(along, across, up):
            return (x0 + along * c - across * s, y0 + along * s + across * c, z0 + up)

        rows = []
        for t in (0.14, 0.2, 0.5, 0.8, 0.93, 1.0):
            w = chord * (1 if t > 0.16 else 0.45) * (0.72 if t == 1 else 1)
            back = 0.16 if t == 1 else 0
            z = -droop * t * t + 0.02
            tw = math.radians(9 - 10 * t)
            row = []
            for u, th in ((-0.5, 0), (-0.25, 0.055), (0.1, 0.05), (0.5, 0.006), (0.1, -0.02), (-0.25, -0.025)):
                q, e = u * w, th * chord
                row.append(put(t * r, q * math.cos(tw) + back, z - q * math.sin(tw) + e))
            rows.append(row)
        b.loft(rows[:5], p["b"])
        b.loft(rows[4:], p[tip])
        b.tube([put(0.12, 0, 0.02), put(0.15 * r, 0, 0.0)], [0.10, 0.07], p["s"], 8)
        b.box(put(0.5, 0.14, -0.05), (0.06, 0.06, 0.30), p["s"], 0.01)
        b.tube([put(0.3, 0.2, -0.32), put(0.55, 0.14, 0.0)], 0.022, p["s"], 6)
    b.disc((x0, y0, z0 + 0.03), 0.27, 0.16, p["s"], "z", 20, bevel=0.03)
    b.disc((x0, y0, z0 + 0.16), 0.17, 0.12, p["d"], "z", 16, 0.10, bevel=0.02)
    b.disc((x0, y0, z0 - 0.34), 0.24, 0.06, p["s"], "z", 20, bevel=0.01)
    b.part = 0


def tailrotor(b, p, at, r, chord, n, cross=None):
    """Turns about the sideways axis. `cross` sets the blades in two pairs, like scissors."""
    x0, y0, z0 = at
    b.part = 3
    angles = cross or [2 * math.pi * k / n for k in range(n)]
    for a in angles:
        c, s = math.cos(a), math.sin(a)
        put = lambda l, w, x: (x0 + x, y0 + l * c - w * s, z0 + l * s + w * c)  # noqa: E731
        rows = []
        for t in (0.12, 0.25, 0.9, 1.0):
            w = chord * (0.5 if t < 0.2 else 1)
            rows.append([put(t * r, -w / 2, 0.02), put(t * r, 0, 0.03), put(t * r, w / 2, 0), put(t * r, 0, -0.015)])
        b.loft(rows[:3], p["b"], smooth=False)
        b.loft(rows[2:], p["y"], smooth=False)
    b.disc((x0, y0, z0), 0.13, 0.2, p["s"], "x", 14, bevel=0.02)
    b.part = 0


def pane(b, p, pts, inward=0.0):
    """A flat pane of glass (3 or 4 corners) with a frame round it."""
    import bmesh

    t = bmesh.new()
    t.faces.new([t.verts.new(q) for q in pts])
    b._add(t, p["g"], False)
    for i, q in enumerate(pts):
        b.tube([q, pts[(i + 1) % len(pts)]], 0.028, p["a"], 6, smooth=False)


def pod(b, p, x, y, z, r=0.2, l=1.55, tubes=19):
    """A rocket pod: a drum with its tubes open ahead."""
    b.disc((x, y, z), r, l, p["a"], "y", 20, bevel=0.02)
    b.disc((x, y - l / 2 - 0.004, z), r * 0.93, 0.01, p["d"], "y", 20)
    spots = [(0, 0)] + [(0.40 * r, k * math.pi / 3) for k in range(6)] + [(0.76 * r, k * math.pi / 6 + 0.2) for k in range(12)]
    for d, a in spots[:tubes]:
        b.disc((x + d * math.cos(a), y - l / 2 - 0.01, z + d * math.sin(a)), r * 0.15, 0.012, p["r"], "y", 8)
    b.disc((x, y + l / 2 + 0.06, z), r * 0.92, 0.12, p["d"], "y", 20, r * 0.6)


def quad(b, p, x, y, z, l=1.7, gap=0.2):
    """Four guided missiles on a rail launcher."""
    b.box((x, y + 0.05, z + 0.02), (0.07, 1.2, 0.36), p["d"], 0.01)
    for sx in (-1, 1):
        for sz in (-1, 1):
            c = (x + sx * gap, z + sz * gap * 0.85)
            b.box((x + sx * gap / 2, y, c[1]), (gap, 0.7, 0.05), p["d"], 0.005)
            b.tube([(c[0], y - l / 2, c[1]), (c[0], y - l / 2 + 0.1, c[1]), (c[0], y + l / 2, c[1])], [0.045, 0.085, 0.085], p["m"], 12)
            b.disc((c[0], y - l / 2 - 0.01, c[1]), 0.045, 0.04, p["g"], "y", 10)
            for k in range(4):
                a = math.pi / 4 + k * math.pi / 2
                b.box((c[0] + 0.12 * math.cos(a), y + l / 2 - 0.16, c[1] + 0.12 * math.sin(a)), (0.13, 0.22, 0.008), p["m"], 0, (0, -math.degrees(a), 0))


def pylon(b, p, x, y, z0, z1, l=0.8):
    b.box((x, y, (z0 + z1) / 2), (0.09, l, abs(z1 - z0)), p["a"], 0.015)


def wheel(b, p, x, y, z, r, w, leg):
    b.disc((x, y, z), r, w, p["r"], "x", 22, bevel=0.05)
    b.disc((x, y, z), r * 0.5, w + 0.03, p["d"], "x", 14, bevel=0.015)
    b.tube([(x, y, z), leg], 0.055, p["s"], 8)


def fin(b, pts, x, thick, surf, bevel=0.02):
    b.prism(pts, "x", x - thick / 2, x + thick / 2, surf, bevel)


def ours():
    """A lean tandem two-seater: engines out on its shoulders, sight in the nose, chin gun."""
    b = Builder()
    p = paints("4a4f3d", "3a3d33")
    # nose to tail
    body(
        b,
        [
            (-5.35, 0.16, 0.18, -0.30),
            (-5.05, 0.36, 0.36, -0.26),
            (-4.2, 0.46, 0.50, -0.22),
            (-3.0, 0.52, 0.62, -0.18),
            (-1.6, 0.56, 0.78, -0.06),
            (0.2, 0.58, 0.84, 0.02),
            (1.7, 0.50, 0.70, 0.12),
            (3.0, 0.36, 0.46, 0.26),
            (5.2, 0.25, 0.32, 0.40),
            (7.6, 0.17, 0.24, 0.52),
            (8.3, 0.12, 0.18, 0.56),
        ],
        p["a"],
        3.4,
    )
    # the boxes along the forward sides
    for s in (1, -1):
        body(b, [(-4.55, 0.10, 0.10, -0.50), (-4.1, 0.24, 0.24, -0.48), (-2.0, 0.30, 0.30, -0.46), (0.6, 0.28, 0.28, -0.42), (1.3, 0.10, 0.12, -0.36)], p["a"], 4, s * 0.52, 3, 16)
        for y in (-3.4, -2.5, -1.5, -0.6):
            b.box((s * 0.825, y, -0.46), (0.016, 0.62, 0.36), p["a"], 0.006)
            b.box((s * 0.836, y + 0.24, -0.46), (0.012, 0.05, 0.10), p["d"], 0.003)
    # cockpits: the gunner ahead and low, the pilot behind and a step up
    H = 0.40
    for y0, y1, y2, y3, z0, z1, zb in ((-4.35, -3.75, -2.75, -2.62, 0.26, 0.80, 0.24), (-2.62, -2.15, -1.05, -0.75, 0.62, 1.22, 0.50)):
        pane(b, p, [(-H, y0, z0), (H, y0, z0), (H * 0.82, y1, z1), (-H * 0.82, y1, z1)])
        pane(b, p, [(-H * 0.82, y1, z1), (H * 0.82, y1, z1), (H * 0.82, y2, z1 + 0.04), (-H * 0.82, y2, z1 + 0.04)])
        for s in (1, -1):
            o = [(s * H, y0, z0), (s * H * 0.82, y1, z1), (s * H * 0.82, y2, z1 + 0.04), (s * (H + 0.05), y3, zb), (s * (H + 0.04), y0 + 0.2, zb - 0.02)]
            pane(b, p, o if s > 0 else o[::-1])
            b.tube([(s * H * 0.82, (y1 + y2) / 2, z1 + 0.02), (s * (H + 0.05), (y1 + y2) / 2, zb)], 0.022, p["a"], 6)
        b.box((0, (y0 + y3) / 2 + 0.2, zb + 0.08), (0.7, abs(y3 - y0) - 0.5, 0.34), p["d"], 0.03)
    b.box((0, -2.55, 0.62), (0.74, 0.12, 0.42), p["a"], 0.02)
    # behind the cockpits: the gearbox under its fairing, up to the mast
    body(b, [(-1.0, 0.30, 0.10, 1.02), (-0.7, 0.40, 0.34, 1.02), (0.3, 0.44, 0.52, 1.0), (1.5, 0.36, 0.42, 0.92), (2.9, 0.16, 0.20, 0.70)], p["a"], 3, 0, 4, 20)
    b.tube([(0, 0, 1.4), (0, 0, 2.05)], [0.22, 0.15], p["s"], 14)
    # sights: a big one that turns, and the pilot's above it
    b.disc((0, -5.28, -0.42), 0.29, 0.46, p["d"], "z", 20, bevel=0.03)
    b.box((0.13, -5.53, -0.42), (0.17, 0.10, 0.26), p["g"], 0.01)
    b.box((-0.13, -5.53, -0.42), (0.15, 0.10, 0.26), p["d"], 0.01)
    b.disc((0, -5.22, -0.05), 0.15, 0.24, p["d"], "z", 16, bevel=0.02)
    b.box((0, -5.37, -0.04), (0.14, 0.06, 0.12), p["g"], 0.01)
    # chin gun
    b.box((0, -3.55, -0.92), (0.24, 0.62, 0.22), p["s"], 0.02)
    b.tube([(0, -3.8, -0.95), (0, -4.95, -0.98)], 0.035, p["s"], 10)
    b.tube([(0, -4.9, -0.98), (0, -5.05, -0.98)], 0.05, p["s"], 10)
    b.box((0, -3.4, -0.75), (0.30, 0.40, 0.20), p["d"], 0.02)
    # engines
    for s in (1, -1):
        x = s * 0.96
        body(b, [(-1.15, 0.24, 0.26, 0.58), (-0.95, 0.33, 0.34, 0.58), (0.2, 0.37, 0.38, 0.60), (1.5, 0.34, 0.34, 0.62), (2.0, 0.27, 0.27, 0.64)], p["a"], 3, x, 3, 20)
        b.disc((x, -1.155, 0.58), 0.21, 0.03, p["r"], "y", 18)
        b.disc((x, -1.22, 0.58), 0.10, 0.12, p["d"], "y", 14, 0.03)
        for j in range(3):  # three flat nozzles, turned out and up
            yy = 1.72 + 0.27 * j
            b.box((x + s * 0.14, yy, 0.74), (0.42, 0.17, 0.34), p["h"], 0.02, (0, -s * 28, s * 18))
            b.box((x + s * 0.33, yy + 0.05, 0.84), (0.03, 0.12, 0.26), p["r"], 0, (0, -s * 28, s * 18))
        b.box((s * 0.62, 0.2, 0.62), (0.4, 1.7, 0.42), p["a"], 0.05)
        b.box((x, 0.1, 0.965), (0.40, 0.8, 0.02), p["d"], 0.005)
    # stub wings and what hangs from them
    for s in (1, -1):
        b.loft([[(s * X, y, z) for y, z in ((-0.75 + d, 0.02), (-0.45 + d, 0.09), (0.35, 0.03), (-0.45 + d, -0.05))] for X, d in ((0.4, 0), (1.5, 0.08), (2.62, 0.18))], p["a"])
        b.tube([(s * 2.62, -0.6, 0.02), (s * 2.64, 0.4, 0.02)], [0.05, 0.03], p["d"], 8)
        pylon(b, p, s * 1.45, -0.2, 0.0, -0.24)
        pylon(b, p, s * 2.25, -0.2, 0.0, -0.24)
        pod(b, p, s * 1.45, -0.25, -0.46)
        quad(b, p, s * 2.25, -0.25, -0.48)
        wheel(b, p, s * 1.02, -2.05, -1.42, 0.33, 0.24, (s * 0.62, -1.15, -0.55))
        b.tube([(s * 0.95, -2.0, -1.36), (s * 0.60, -2.0, -0.60)], 0.04, p["s"], 8)
        # chaff boxes and aerials on the boom
        b.box((s * 0.27, 5.2, 0.42), (0.10, 0.36, 0.26), p["d"], 0.01)
    # tail: swept fin, the moving tailplane, the wheel
    fin(b, [(7.1, 0.55), (8.0, 0.40), (8.55, 0.42), (9.25, 2.62), (8.75, 2.70), (8.25, 1.7)], 0, 0.20, p["a"], 0.05)
    b.prism([(-1.62, 8.05), (1.62, 8.05), (1.62, 8.72), (0.3, 8.85), (-0.3, 8.85), (-1.62, 8.72)], "z", 0.40, 0.47, p["a"], 0.02)
    wheel(b, p, 0, 8.35, -0.95, 0.2, 0.14, (0, 7.7, 0.35))
    tailrotor(b, p, (0.26, 8.95, 2.35), 1.4, 0.24, 4, [0.5, 0.5 + math.pi, 1.55, 1.55 + math.pi])
    b.tube([(0, 8.95, 2.35), (0.26, 8.95, 2.35)], 0.07, p["s"], 10)
    b.box((0, 3.6, 0.86), (0.03, 0.45, 0.26), p["d"], 0.005)
    b.tube([(0, 4.6, 0.72), (0, 4.75, 1.25)], [0.015, 0.006], p["d"], 5)
    rotor(b, p, (0, 0, 2.12), 7.3, 0.53, 4, 1)
    b.turns = [("y", (0, 0, 2.12), 19, 7.3), None, ("x", (0.26, 8.95, 2.35), 37, 1.4)]
    b.muzzle = (0, -5.0, -0.98)
    return b


def theirs():
    """Broad in the shoulder, two seats abreast, two rotors one above the other, no tail rotor."""
    b = Builder()
    p = paints("4d523a", "3b3a2c", "5f5a41", 0.9)
    body(
        b,
        [
            (-5.2, 0.30, 0.22, -0.42),
            (-4.9, 0.56, 0.42, -0.36),
            (-4.0, 0.80, 0.66, -0.24),
            (-2.8, 0.90, 0.86, -0.10),
            (-1.0, 0.92, 0.98, 0.0),
            (1.2, 0.86, 0.94, 0.06),
            (2.8, 0.62, 0.72, 0.20),
            (4.2, 0.36, 0.46, 0.36),
            (6.4, 0.18, 0.28, 0.52),
        ],
        p["a"],
        3.4,
    )
    # one wide cockpit of flat armoured panes
    W, w = 0.76, 0.60
    pane(b, p, [(-0.05, -4.25, 0.24), (-W, -4.1, 0.24), (-w, -3.35, 1.0), (-0.05, -3.45, 1.02)])
    pane(b, p, [(W, -4.1, 0.24), (0.05, -4.25, 0.24), (0.05, -3.45, 1.02), (w, -3.35, 1.0)])
    b.box((0, -2.75, 1.03), (1.24, 1.3, 0.09), p["a"], 0.03)
    for s in (1, -1):
        o = [(s * W, -4.08, 0.24), (s * w, -3.33, 1.0), (s * w, -2.75, 1.02), (s * (W + 0.1), -2.75, 0.26)]
        pane(b, p, o if s < 0 else o[::-1])
        o = [(s * (W + 0.1), -2.7, 0.26), (s * w, -2.7, 1.02), (s * w, -2.15, 1.02), (s * (W + 0.1), -2.05, 0.30)]
        pane(b, p, o if s < 0 else o[::-1])
        b.box((s * 0.905, -2.72, -0.12), (0.03, 1.15, 0.72), p["a"], 0.02)
        b.box((s * 0.925, -2.35, 0.05), (0.02, 0.14, 0.05), p["d"], 0.005)
    b.box((0, -2.75, 0.40), (1.2, 1.1, 0.55), p["d"], 0.05)
    # nose: sight ball below, radar cover ahead
    b.disc((0, -4.75, -0.82), 0.30, 0.42, p["d"], "z", 20, 0.24, bevel=0.04)
    b.box((0, -5.02, -0.80), (0.26, 0.08, 0.2), p["g"], 0.01)
    b.tube([(0.35, -5.0, -0.1), (0.38, -6.1, -0.08)], [0.03, 0.012], p["s"], 6)
    # gearbox, tall mast, both rotors
    body(b, [(-1.9, 0.46, 0.14, 1.02), (-1.5, 0.62, 0.40, 1.04), (0.0, 0.66, 0.62, 1.04), (1.6, 0.50, 0.46, 0.98), (3.0, 0.2, 0.2, 0.80)], p["a"], 3, 0, 4, 20)
    b.tube([(0, -0.2, 1.5), (0, -0.2, 2.2)], [0.30, 0.20], p["s"], 14)
    b.tube([(0, -0.2, 2.2), (0, -0.2, 3.5)], 0.13, p["s"], 14)
    for s in (1, -1):
        x = s * 1.12
        body(b, [(-1.75, 0.27, 0.28, 0.80), (-1.5, 0.38, 0.40, 0.80), (0.0, 0.43, 0.43, 0.80), (1.4, 0.38, 0.38, 0.80), (2.0, 0.28, 0.28, 0.80)], p["a"], 2.8, x, 3, 20)
        # dust filters: a dome in each intake
        b.disc((x, -1.80, 0.80), 0.27, 0.10, p["d"], "y", 20, bevel=0.02)
        b.disc((x, -1.95, 0.80), 0.20, 0.24, p["a"], "y", 18, 0.05, bevel=0.0)
        b.tube([(x, 1.7, 0.80), (x + s * 0.14, 2.2, 0.86), (x + s * 0.32, 2.5, 0.92)], [0.25, 0.24, 0.22], p["h"], 16)
        b.disc((x + s * 0.325, 2.505, 0.92), 0.18, 0.02, p["r"], "y", 14)
        b.box((s * 0.75, -0.1, 0.80), (0.5, 2.0, 0.5), p["a"], 0.06)
        # wings: rockets inboard, missile tubes out, jammer at the tip
        b.loft([[(s * X, y, z) for y, z in ((-0.70 + d, 0.10), (-0.35 + d, 0.18), (0.55, 0.12), (-0.35 + d, 0.02))] for X, d in ((0.7, 0), (2.0, 0.08), (3.35, 0.18))], p["a"])
        b.tube([(s * 3.4, -0.95, 0.10), (s * 3.4, -0.7, 0.10), (s * 3.4, 0.6, 0.10), (s * 3.4, 0.85, 0.10)], [0.04, 0.11, 0.11, 0.05], p["d"], 12)
        for X in (1.75, 2.75):
            pylon(b, p, s * X, 0.0, 0.06, -0.20)
        pod(b, p, s * 1.75, -0.05, -0.44, 0.22, 1.7)
        for i in range(3):
            for j in range(2):
                q = (s * (2.75 + (i - 1) * 0.19), -0.30 - 0.18 * j)
                b.disc((q[0], 0.0, q[1]), 0.085, 2.1, p["m"], "y", 12, bevel=0.008)
                b.disc((q[0], -1.055, q[1]), 0.07, 0.01, p["d"], "y", 10)
        wheel(b, p, s * 1.30, 1.15, -1.42, 0.36, 0.26, (s * 0.78, 1.0, -0.55))
        b.box((s * 0.62, 3.0, 0.35), (0.10, 0.5, 0.34), p["d"], 0.01)
    # cannon on the right cheek (their right is -x)
    b.box((-1.05, -1.55, -0.45), (0.26, 1.2, 0.30), p["d"], 0.03)
    b.tube([(-1.08, -2.0, -0.45), (-1.08, -4.1, -0.46)], 0.04, p["s"], 10)
    b.tube([(-1.08, -4.0, -0.46), (-1.08, -4.25, -0.46)], 0.06, p["s"], 10)
    for x in (0.14, -0.14):
        b.disc((x, -3.35, -1.52), 0.25, 0.13, p["r"], "x", 20, bevel=0.03)
    b.tube([(0, -3.35, -1.52), (0, -3.2, -0.75)], 0.06, p["s"], 8)
    # tail: a tall fin, tailplane with a fin at each tip
    fin(b, [(5.0, 0.62), (6.9, 0.40), (7.25, 0.60), (7.5, 2.75), (6.75, 2.85), (6.1, 1.5)], 0, 0.22, p["a"], 0.06)
    b.prism([(-1.75, 5.35), (1.75, 5.35), (1.75, 6.1), (-1.75, 6.1)], "z", 0.72, 0.81, p["a"], 0.025)
    for s in (1, -1):
        fin(b, [(5.15, 0.55), (6.15, 0.25), (6.45, 0.35), (6.45, 1.35), (6.0, 1.5)], s * 1.77, 0.08, p["a"], 0.02)
    rotor(b, p, (0, -0.2, 2.32), 7.2, 0.53, 3, 1)
    rotor(b, p, (0, -0.2, 3.5), 7.2, 0.53, 3, 2)
    b.turns = [("y", (0, -0.2, 2.32), 17, 7.2), ("y", (0, -0.2, 3.5), -17, 7.2)]
    b.muzzle = (-1.08, -4.25, -0.46)
    return b


def wing(b, p, plan, z, thick, dihedral=0.0, surf="a", rows=2):
    """A pair of wings from the left one's plan, [(x, leading y, trailing y)], as proper sections."""
    for s in (1, -1):
        rings = []
        for x, y0, y1 in plan:
            c, t = y1 - y0, thick * (y1 - y0) / (plan[0][2] - plan[0][1])
            zz = z + (x - plan[0][0]) * dihedral
            rings.append([(s * x, y0 + c * u, zz + t * v) for u, v in ((0, 0), (0.08, 0.30), (0.35, 0.55), (0.7, 0.32), (1, 0.0), (0.7, -0.18), (0.35, -0.40), (0.08, -0.24))])
        b.loft(rings, p[surf])


def windows(b, p, x, ys, z, r=0.2):
    for s in (1, -1):
        for y in ys:
            b.disc((s * x, y, z), r, 0.05, p["d"], "x", 16)
            b.disc((s * (x + 0.012), y, z), r * 0.82, 0.05, p["g"], "x", 16)


def lift_ours():
    """The big carrier with a rotor at each end, fuel along its sides and a ramp at the back."""
    b = Builder()
    p = paints("474c3a", "393c31")
    at = body(
        b,
        [
            (-7.3, 0.55, 0.50, -0.45),
            (-7.0, 0.90, 0.80, -0.28),
            (-6.2, 1.16, 1.08, -0.05),
            (-5.0, 1.25, 1.25, 0.05),
            (-1.0, 1.25, 1.25, 0.05),
            (3.4, 1.25, 1.25, 0.05),
            (5.4, 1.22, 1.08, 0.24),
            (7.0, 1.10, 0.82, 0.50),
            (7.5, 0.95, 0.62, 0.62),
        ],
        p["a"],
        5,
        per=3,
        n=32,
    )
    # cockpit: a band of panes round the nose
    for q in ([(-6.95, 93), (-6.95, 128), (-6.2, 122), (-6.2, 93)], [(-6.95, 135), (-6.85, 168), (-5.85, 160), (-6.05, 130)]):
        glaze(b, p, at, q)
        glaze(b, p, at, [(y, 180 - a) for y, a in q])
    for x in (-0.55, 0.0, 0.55):
        b.box((x, -7.28, -0.42), (0.42, 0.08, 0.30), p["g"], 0.03, (-12, 0, 0))
    for s in (1, -1):
        # fuel blister and wheels
        body(b, [(-4.7, 0.08, 0.18, -0.78), (-4.2, 0.36, 0.44, -0.78), (-3.2, 0.44, 0.52, -0.76), (3.4, 0.44, 0.52, -0.76), (4.2, 0.30, 0.40, -0.70), (4.7, 0.08, 0.18, -0.60)], p["a"], 4, s * 1.34, 3, 20)
        for y in (-3.3, 3.5):
            for q in ((1.22, 1.52) if y < 0 else (1.4,)):
                b.disc((s * q, y, -1.62), 0.34, 0.2, p["r"], "x", 20, bevel=0.05)
                b.disc((s * q, y, -1.62), 0.16, 0.22, p["d"], "x", 12)
            b.tube([(s * 1.36, y, -1.62), (s * 1.3, y, -1.0)], 0.07, p["s"], 8)
        # engines beside the foot of the rear pylon
        body(b, [(3.6, 0.26, 0.26, 1.42), (3.9, 0.38, 0.38, 1.42), (5.4, 0.40, 0.40, 1.44), (6.2, 0.30, 0.30, 1.46)], p["a"], 2.4, s * 1.02, 3, 20)
        b.disc((s * 1.02, 3.58, 1.42), 0.30, 0.10, p["d"], "y", 18, bevel=0.02)
        b.disc((s * 1.02, 6.30, 1.46), 0.29, 0.30, p["h"], "y", 18, 0.26)
        b.disc((s * 1.02, 6.46, 1.46), 0.23, 0.02, p["r"], "y", 16)
        b.box((s * 1.255, -4.2, 0.0), (0.03, 0.95, 1.45), p["a"], 0.03)
        b.tube([(s * 0.5, -3.0, 1.33), (s * 0.5, 2.6, 1.33)], 0.03, p["d"], 6)
    windows(b, p, 1.235, (-2.6, -1.3, 0.0, 1.3, 2.6), 0.46, 0.21)
    # pylons
    body(b, [(-6.5, 0.18, 0.10, 1.22), (-6.0, 0.48, 0.44, 1.30), (-5.0, 0.56, 0.72, 1.32), (-4.0, 0.46, 0.55, 1.28), (-2.6, 0.24, 0.16, 1.24)], p["a"], 3, 0, 4, 20)
    rows = []
    for z, y0, y1, w in ((1.0, 2.7, 7.35, 0.62), (1.7, 3.5, 7.45, 0.52), (2.5, 4.1, 7.35, 0.44), (3.2, 4.45, 7.1, 0.42), (3.45, 4.75, 6.6, 0.30)):
        c, l = (y0 + y1) / 2, (y1 - y0) / 2
        rows.append([(w * math.copysign(abs(math.cos(a)) ** 0.7, math.cos(a)), c + l * math.sin(a), z) for a in (2 * math.pi * k / 24 for k in range(24))])
    b.loft(rows, p["a"])
    b.tube([(0, -5.0, 1.9), (0, -5.0, 2.5)], [0.26, 0.16], p["s"], 14)
    b.tube([(0, 5.4, 3.3), (0, 5.4, 3.8)], [0.26, 0.16], p["s"], 14)
    b.box((0, 7.35, -0.28), (2.1, 0.12, 1.6), p["a"], 0.03, (32, 0, 0))
    for x in (-0.6, 0, 0.6):
        b.box((x, 7.44, -0.30), (0.06, 0.06, 1.4), p["d"], 0.01, (32, 0, 0))
    b.tube([(0, -7.2, -0.75), (0, -7.5, -0.78)], 0.05, p["s"], 8)
    rotor(b, p, (0, -5.0, 2.55), 8.6, 0.76, 3, 1, 0.35)
    rotor(b, p, (0, 5.4, 3.85), 8.6, 0.76, 3, 2, 0.35)
    b.turns = [("y", (0, -5.0, 2.55), 15, 8.6), ("y", (0, 5.4, 3.85), -15, 8.6)]
    b.muzzle = (0, -2.0, -2.0)
    return b


def lift_theirs():
    """Round glazed nose, engines over the cabin, fuel drums on its sides, a long boom."""
    b = Builder()
    p = paints("4d523a", "3b3a2c", "5f5a41", 0.9)
    at = body(
        b,
        [
            (-5.25, 0.42, 0.42, -0.30),
            (-5.0, 0.74, 0.74, -0.24),
            (-4.4, 1.06, 1.04, -0.10),
            (-3.4, 1.22, 1.20, 0.0),
            (-1.0, 1.25, 1.24, 0.0),
            (2.4, 1.25, 1.24, 0.0),
            (3.8, 1.02, 1.04, 0.16),
            (5.0, 0.60, 0.68, 0.52),
            (6.6, 0.34, 0.40, 0.86),
            (9.4, 0.20, 0.25, 1.04),
            (10.2, 0.14, 0.2, 1.08),
        ],
        p["a"],
        2.4,
        per=4,
        n=32,
    )
    # the greenhouse: panes let into the round nose
    for q in (
        [(-4.95, 94), (-4.95, 140), (-4.2, 128), (-4.2, 93)],
        [(-4.95, 147), (-4.85, 178), (-3.95, 170), (-4.1, 132)],
        [(-3.98, 133), (-3.82, 172), (-3.15, 168), (-3.15, 138)],
        [(-4.85, 183), (-4.95, 222), (-4.25, 212), (-4.1, 184)],
        [(-5.12, 230), (-5.12, 266), (-4.45, 266), (-4.45, 226)],
    ):
        glaze(b, p, at, q)
        glaze(b, p, at, [(y, 180 - a) for y, a in q])
    for s in (1, -1):
        # drum of fuel on its straps
        b.tube([(s * 1.52, -1.9, -0.60), (s * 1.52, -1.7, -0.60), (s * 1.52, 1.5, -0.60), (s * 1.52, 1.7, -0.60)], [0.22, 0.37, 0.37, 0.22], p["a"], 20)
        for y in (-1.1, 0.0, 1.0):
            b.disc((s * 1.52, y, -0.60), 0.385, 0.06, p["d"], "y", 20)
            b.box((s * 1.28, y, -0.50), (0.4, 0.07, 0.10), p["s"], 0.01)
        # wheels on struts, stores wings
        wheel(b, p, s * 2.0, 0.9, -1.75, 0.42, 0.28, (s * 1.2, 0.75, -0.85))
        b.tube([(s * 1.95, 0.9, -1.6), (s * 1.24, 0.8, -0.10)], 0.055, p["s"], 8)
        b.tube([(s * 1.2, -1.35, -0.05), (s * 2.9, -1.35, -0.25)], 0.07, p["s"], 8)
        b.tube([(s * 1.2, -0.75, -0.05), (s * 2.9, -0.75, -0.25)], 0.07, p["s"], 8)
        for X in (2.2, 2.8):
            pod(b, p, s * X, -1.05, -0.52, 0.2, 1.5)
        # intakes with their domes, exhausts to the sides
        b.disc((s * 0.42, -2.92, 1.44), 0.31, 0.5, p["a"], "y", 20, bevel=0.03)
        b.disc((s * 0.42, -3.28, 1.44), 0.20, 0.30, p["a"], "y", 18, 0.05)
        b.tube([(s * 0.6, 0.3, 1.52), (s * 0.95, 0.45, 1.55), (s * 1.12, 0.6, 1.56)], [0.24, 0.23, 0.22], p["h"], 16)
        b.box((s * 1.25, -2.2, 0.0), (0.03, 0.95, 1.4), p["a"], 0.03)
    windows(b, p, 1.215, (-1.5, -0.6, 0.3, 1.2, 2.1), 0.40, 0.2)
    body(b, [(-2.9, 0.62, 0.20, 1.34), (-2.4, 0.80, 0.42, 1.40), (-0.4, 0.82, 0.55, 1.42), (1.4, 0.62, 0.48, 1.36), (3.0, 0.30, 0.24, 1.18), (3.9, 0.12, 0.10, 1.10)], p["a"], 3, 0, 4, 22)
    b.tube([(0, -0.6, 1.85), (0, -0.6, 2.55)], [0.30, 0.18], p["s"], 14)
    for x in (0.16, -0.16):
        b.disc((x, -4.0, -1.85), 0.30, 0.16, p["r"], "x", 20, bevel=0.04)
    b.tube([(0, -4.0, -1.85), (0, -3.9, -1.0)], 0.07, p["s"], 8)
    # fin, tailplane, tail bumper; the rotor on the left
    fin(b, [(9.2, 1.05), (10.1, 0.95), (10.6, 1.1), (11.5, 3.05), (10.8, 3.2), (10.1, 1.75)], 0, 0.22, p["a"], 0.06)
    b.prism([(-1.35, 9.1), (1.35, 9.1), (1.35, 9.75), (-1.35, 9.75)], "z", 0.98, 1.05, p["a"], 0.02)
    b.tube([(0, 9.6, 0.9), (0, 10.4, 0.25)], 0.035, p["s"], 6)
    b.box((0, 7.2, 0.42), (0.34, 0.9, 0.14), p["d"], 0.02)
    tailrotor(b, p, (0.30, 11.1, 2.95), 1.9, 0.30, 3)
    b.tube([(0, 11.1, 2.95), (0.30, 11.1, 2.95)], 0.08, p["s"], 10)
    rotor(b, p, (0, -0.6, 2.62), 10.2, 0.55, 5, 1, 0.45)
    b.turns = [("y", (0, -0.6, 2.62), 15, 10.2), None, ("x", (0.30, 11.1, 2.95), 33, 1.9)]
    b.muzzle = (0, -2.0, -2.0)
    return b


def bomb(b, p, x, y, z, r=0.2, l=2.4):
    b.tube([(x, y - l / 2, z), (x, y - l / 2 + 0.22, z), (x, y - l * 0.2, z), (x, y + l * 0.2, z), (x, y + l / 2, z)], [0.03, r * 0.7, r, r, r * 0.45], p["m"], 14)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        b.box((x + r * 1.05 * math.cos(a), y + l / 2 - 0.16, z + r * 1.05 * math.sin(a)), (r * 1.3, 0.34, 0.012), p["m"], 0, (0, -math.degrees(a), 0))


def jet_ours():
    """One engine, a chined nose, cropped wings and two fins leaning out."""
    b = Builder()
    p = paints("62676c", "565b61")
    body(b, [(-8.2, 0.03, 0.03, -0.12), (-7.6, 0.24, 0.17, -0.10), (-6.4, 0.56, 0.40, -0.04), (-4.6, 0.86, 0.62, 0.02), (-2.0, 1.32, 0.74, 0.02), (1.0, 1.45, 0.78, 0.0), (4.0, 1.22, 0.74, 0.0), (6.2, 0.78, 0.66, 0.02)], p["a"], 2.6, per=4, n=32)
    body(b, [(-6.3, 0.10, 0.05, 0.36), (-5.7, 0.36, 0.30, 0.46), (-4.8, 0.44, 0.46, 0.52), (-3.8, 0.40, 0.42, 0.56), (-2.9, 0.26, 0.16, 0.62)], p["g"], 2.2, per=4, n=20)
    b.tube([(-0.42, -5.0, 0.55), (-0.3, -4.98, 0.88), (0, -4.96, 1.0), (0.3, -4.98, 0.88), (0.42, -5.0, 0.55)], 0.03, p["a"], 6)
    body(b, [(-3.6, 0.30, 0.16, 0.62), (-2.2, 0.50, 0.36, 0.58), (1.6, 0.52, 0.34, 0.56), (4.6, 0.30, 0.2, 0.5)], p["a"], 2.6, per=3, n=20)
    for s in (1, -1):
        b.prism([(-3.9, -0.52), (-3.4, 0.42), (-0.6, 0.45), (-0.6, -0.60)], "x", s * 0.95, s * 1.55, p["a"], 0.06, 2)
        b.prism([(-3.93, -0.42), (-3.50, 0.34), (-3.4, 0.34), (-3.4, -0.46)], "x", s * 1.02, s * 1.48, p["r"])
        rows = []
        for t in (0, 0.5, 1):
            x, z = s * (0.95 + 1.0 * t), 0.55 + 2.35 * t
            y0, c = 3.3 + 2.9 * t, 3.0 - 1.7 * t
            rows.append([(x + s * 0.09 * v * (1 - 0.5 * t), y0 + c * u, z) for u, v in ((0, 0), (0.3, 1), (0.8, 0.6), (1, 0), (0.8, -0.6), (0.3, -1))])
        b.loft(rows, p["a"])
        for X in (2.5, 3.7):
            pylon(b, p, s * X, 0.7, 0.0, -0.22, 0.9)
            bomb(b, p, s * X, 0.6, -0.42)
        b.tube([(s * 5.32, -0.4, 0.02), (s * 5.32, 0.1, 0.02), (s * 5.32, 2.6, 0.02), (s * 5.32, 2.8, 0.02)], [0.02, 0.07, 0.07, 0.05], p["m"], 10)
        for y in (-0.1, 2.4):
            b.box((s * 5.32, y + 0.2, 0.02), (0.42, 0.24, 0.012), p["m"], 0)
    wing(b, p, [(1.2, -2.2, 3.6), (5.3, 1.3, 2.9)], 0.0, 0.42)
    wing(b, p, [(1.0, 4.6, 7.0), (3.3, 6.5, 7.6)], 0.02, 0.22)
    b.disc((0, 6.65, 0.02), 0.66, 0.9, p["h"], "y", 28, 0.54)
    b.disc((0, 7.08, 0.02), 0.47, 0.06, p["r"], "y", 24)
    b.turns = []
    b.muzzle = (0, -6.0, -0.4)
    return b


def jet_theirs():
    """Built to work low over the front: straight wings, an engine along each side, one tall fin."""
    b = Builder()
    p = paints("5c6045", "4a4632", "6f6a50", 0.7)
    body(b, [(-7.4, 0.16, 0.14, -0.16), (-7.0, 0.36, 0.36, -0.14), (-5.8, 0.52, 0.62, -0.04), (-4.0, 0.58, 0.78, 0.06), (-1.0, 0.60, 0.84, 0.08), (2.4, 0.56, 0.74, 0.10), (5.4, 0.36, 0.48, 0.20), (7.4, 0.14, 0.2, 0.30)], p["a"], 3, per=4, n=28)
    body(b, [(-5.9, 0.12, 0.06, 0.48), (-5.3, 0.36, 0.32, 0.56), (-4.4, 0.42, 0.46, 0.64), (-3.6, 0.38, 0.36, 0.70), (-2.6, 0.22, 0.14, 0.78)], p["g"], 2.6, per=3, n=18)
    for y in (-5.0, -4.0):
        b.tube([(-0.40, y, 0.62), (-0.30, y, 0.98), (0, y, 1.09), (0.30, y, 0.98), (0.40, y, 0.62)], 0.035, p["a"], 6)
    body(b, [(-3.2, 0.24, 0.14, 0.82), (-1.5, 0.30, 0.26, 0.80), (3.5, 0.26, 0.24, 0.74), (6.2, 0.12, 0.1, 0.6)], p["a"], 3, per=3, n=16)
    b.tube([(0.22, -7.3, -0.2), (0.24, -8.5, -0.2)], [0.03, 0.012], p["s"], 6)
    for s in (1, -1):
        x = s * 0.98
        body(b, [(-3.4, 0.36, 0.42, 0.06), (-3.0, 0.44, 0.50, 0.04), (0.0, 0.50, 0.56, 0.02), (3.0, 0.44, 0.48, 0.04), (4.4, 0.30, 0.32, 0.08)], p["a"], 2.6, x, 3, 22)
        b.disc((x, -3.42, 0.06), 0.34, 0.04, p["r"], "y", 20)
        b.disc((x, 4.55, 0.08), 0.30, 0.5, p["h"], "y", 20, 0.25)
        b.disc((x, 4.81, 0.08), 0.21, 0.02, p["r"], "y", 18)
        b.tube([(s * 7.2, -0.8, 0.0), (s * 7.2, -0.5, 0.0), (s * 7.2, 2.0, 0.0), (s * 7.2, 2.5, 0.0)], [0.05, 0.17, 0.17, 0.06], p["d"], 14)
        for X, k in ((2.4, 0), (3.5, 1), (4.6, 0), (5.7, 1)):
            pylon(b, p, s * X, 0.4, 0.0, -0.26, 0.8)
            if k:
                pod(b, p, s * X, 0.3, -0.48, 0.21, 1.7)
            else:
                bomb(b, p, s * X, 0.3, -0.46, 0.19, 2.2)
    wing(b, p, [(1.2, -1.6, 1.9), (7.1, -0.1, 1.5)], 0.0, 0.42, -0.02)
    wing(b, p, [(0.25, 5.4, 7.0), (2.4, 6.1, 7.1)], 0.42, 0.16, 0.06)
    rows = []
    for t in (0, 0.5, 1):
        y0, c = 4.1 + 2.0 * t, 3.0 - 1.4 * t
        rows.append([(0.12 * v * (1 - 0.5 * t), y0 + c * u, 0.5 + 2.6 * t) for u, v in ((0, 0), (0.3, 1), (0.8, 0.6), (1, 0), (0.8, -0.6), (0.3, -1))])
    b.loft(rows, p["a"])
    b.turns = []
    b.muzzle = (0, -6.0, -0.5)
    return b


def propeller(b, p, at, r, chord, n, part):
    x0, y0, z0 = at
    b.part = part
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        rows = []
        for t, w in ((0.1, 0.5), (0.4, 1), (0.85, 1), (1.0, 0.6)):
            d = chord * w / 2
            rows.append([(x0 + t * r * c - q * s, y0 + e, z0 + t * r * s + q * c) for q, e in ((-d, 0.05), (0, -0.03), (d, -0.05), (0, 0.03))])
        b.loft(rows[:3], p["b"], smooth=False)
        b.loft(rows[2:], p["y"], smooth=False)
    b.disc((x0, y0 - 0.18, z0), 0.24, 0.44, p["d"], "y", 18, 0.08)
    b.part = 0


def plane_ours():
    """High straight wing, four propellers, a tall fin and a ramp."""
    b = Builder()
    p = paints("565c50", "4a4f45")
    at = body(b, [(-14.6, 0.40, 0.40, -0.75), (-14.0, 0.95, 0.90, -0.60), (-12.6, 1.65, 1.55, -0.20), (-10.8, 2.05, 2.02, 0.0), (-8.0, 2.12, 2.10, 0.0), (5.0, 2.12, 2.10, 0.0), (8.0, 1.75, 1.62, 0.55), (11.6, 0.95, 0.95, 1.35), (14.6, 0.32, 0.42, 2.0)], p["a"], 2.4, per=4, n=36)
    for q in (
        [(-13.5, 82), (-13.5, 98), (-12.75, 98), (-12.75, 82)],
        [(-13.5, 101), (-13.4, 124), (-12.6, 119), (-12.75, 101)],
        [(-13.3, 127), (-12.95, 152), (-12.0, 146), (-12.5, 121)],
        [(-12.85, 154), (-12.5, 164), (-11.6, 160), (-11.9, 148)],
    ):
        glaze(b, p, at, q)
        if q[0][1] > 90:
            glaze(b, p, at, [(y, 180 - a) for y, a in q])
    for s in (1, -1):
        body(b, [(-4.6, 0.12, 0.4, -1.45), (-3.6, 0.62, 0.85, -1.42), (3.0, 0.62, 0.85, -1.42), (4.6, 0.12, 0.4, -1.3)], p["a"], 4, s * 2.0, 3, 20)
        for i, x in enumerate((5.4, 11.2)):
            body(b, [(-5.55, 0.26, 0.28, 1.62), (-5.1, 0.48, 0.56, 1.58), (-3.0, 0.52, 0.66, 1.58), (-0.6, 0.42, 0.50, 1.72), (1.2, 0.14, 0.2, 1.95)], p["a"], 2.6, s * x, 3, 20)
            b.disc((s * x, -5.30, 1.05), 0.24, 0.3, p["r"], "y", 16, bevel=0.02)
            b.disc((s * x, 0.2, 1.42), 0.20, 0.5, p["h"], "y", 14)
            propeller(b, p, (s * x, -5.75, 1.62), 2.05, 0.42, 6, 1 + i + (2 if s < 0 else 0))
        b.tube([(s * 8.3, -2.8, 1.35), (s * 8.3, -2.2, 1.35), (s * 8.3, 2.2, 1.35), (s * 8.3, 3.4, 1.35)], [0.08, 0.42, 0.42, 0.08], p["a"], 18)
        pylon(b, p, s * 8.3, -0.3, 1.6, 2.0, 1.6)
    windows(b, p, 2.06, (-9.0, -6.0, 6.0), 0.55, 0.2)
    b.box((0, -0.6, 2.0), (4.0, 5.4, 0.7), p["a"], 0.25, segs=2)
    wing(b, p, [(0.0, -3.4, 1.5), (7.0, -3.2, 1.3), (20.0, -2.4, 0.0)], 2.28, 0.62, 0.02)
    wing(b, p, [(0.0, 10.6, 14.4), (7.6, 12.3, 14.2)], 2.35, 0.36, 0.0)
    rows = []
    for t in (0, 0.12, 0.5, 1):
        y0, c = (7.4 + 3.6 * min(1, t / 0.12)) + 1.6 * t, (7.0 - 3.0 * min(1, t / 0.12)) - 1.4 * t
        rows.append([(0.24 * v * (1 - 0.4 * t), y0 + c * u, 2.0 + 7.2 * t) for u, v in ((0, 0), (0.3, 1), (0.8, 0.6), (1, 0), (0.8, -0.6), (0.3, -1))])
    b.loft(rows, p["a"])
    b.turns = [("z", (s * x, -5.75, 1.62), 33 * -s, 2.05) for s in (1, -1) for x in (5.4, 11.2)]
    b.muzzle = (0, -2.0, -2.0)
    return b


def plane_theirs():
    """Swept wings that droop, four jets on pylons, the tailplane on top of the fin, a glazed nose."""
    b = Builder()
    p = paints("6a6f70", "5d6263")
    at = body(b, [(-16.4, 0.45, 0.45, -0.70), (-15.8, 1.00, 0.95, -0.52), (-14.2, 1.75, 1.75, -0.15), (-12.0, 2.22, 2.25, 0.0), (-8.0, 2.35, 2.40, 0.0), (6.0, 2.35, 2.40, 0.0), (10.0, 1.85, 1.75, 0.62), (14.0, 0.95, 0.95, 1.35), (16.6, 0.4, 0.45, 1.75)], p["a"], 2.2, per=4, n=36)
    for q in (
        [(-15.0, 82), (-15.0, 98), (-14.25, 98), (-14.25, 82)],
        [(-15.0, 101), (-14.9, 124), (-14.05, 119), (-14.25, 101)],
        [(-14.8, 127), (-14.45, 152), (-13.5, 146), (-13.95, 121)],
        # where the navigator sits, below
        [(-16.1, 205), (-15.9, 240), (-15.1, 232), (-15.3, 203)],
        [(-16.1, 244), (-16.1, 296), (-15.2, 296), (-15.2, 244)],
    ):
        glaze(b, p, at, q)
        if abs(q[0][1] + q[1][1] - 180) > 9 and q[0][1] != 244:
            glaze(b, p, at, [(y, 180 - a) for y, a in q])
    for s in (1, -1):
        body(b, [(-3.4, 0.15, 0.4, -1.65), (-2.0, 0.85, 0.85, -1.60), (4.0, 0.85, 0.85, -1.60), (6.0, 0.12, 0.4, -1.4)], p["a"], 3.4, s * 2.0, 3, 20)
        for x, y, z in ((6.2, -3.4, 0.92), (10.6, -1.0, 0.66)):
            body(b, [(y - 2.1, 0.68, 0.68, z), (y - 1.6, 0.80, 0.80, z), (y + 0.6, 0.78, 0.78, z), (y + 2.2, 0.50, 0.50, z)], p["a"], 2, s * x, 3, 24)
            b.disc((s * x, y - 2.11, z), 0.62, 0.04, p["r"], "y", 24)
            b.disc((s * x, y - 2.16, z), 0.20, 0.2, p["s"], "y", 14, 0.03)
            b.disc((s * x, y + 2.4, z), 0.44, 0.6, p["h"], "y", 20, 0.32)
            b.box((s * x, y + 0.9, z + 0.95), (0.2, 3.0, 0.75), p["a"], 0.05)
    windows(b, p, 2.30, (-11.0, -7.5, 7.0), 0.6, 0.2)
    b.box((0, -0.6, 2.25), (4.4, 6.6, 0.75), p["a"], 0.28, segs=2)
    wing(b, p, [(0.0, -4.6, 3.2), (8.0, -1.5, 3.6), (22.0, 5.2, 7.2)], 2.62, 0.95, -0.05)
    rows = []
    for t in (0, 0.5, 1):
        y0, c = 9.0 + 4.6 * t, 7.0 - 2.6 * t
        rows.append([(0.30 * v * (1 - 0.3 * t), y0 + c * u, 1.9 + 6.2 * t) for u, v in ((0, 0), (0.3, 1), (0.8, 0.6), (1, 0), (0.8, -0.6), (0.3, -1))])
    b.loft(rows, p["a"])
    wing(b, p, [(0.0, 13.2, 17.6), (7.6, 17.0, 19.0)], 8.1, 0.45, -0.03)
    b.tube([(0, 12.8, 8.1), (0, 13.5, 8.1), (0, 17.2, 8.1), (0, 18.2, 8.1)], [0.05, 0.3, 0.28, 0.05], p["a"], 16)
    b.turns = []
    b.muzzle = (0, -2.0, -2.0)
    return b


ALL = dict(
    gunship=ours,
    gunship_e=theirs,
    lift=lift_ours,
    lift_e=lift_theirs,
    jet=jet_ours,
    jet_e=jet_theirs,
    plane=plane_ours,
    plane_e=plane_theirs,
)


def meta(b):
    """In the game's axes: y up, z ahead. A turn is its part, axis, hub, radians a second, reach."""
    f = lambda v: [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]  # noqa: E731
    return dict(
        turns=[[i + 1, t[0], *f(t[1]), t[2], t[3]] for i, t in enumerate(b.turns) if t],
        muzzle=f(b.muzzle),
    )


if __name__ == "__main__":
    import sys

    import lib

    for n in sys.argv[2:]:
        lib.reset()
        b = ALL[n]()
        ob = b.mesh(n)
        print(n, len(ob.data.vertices), sum(len(q.vertices) - 2 for q in ob.data.polygons), meta(b))
        k = 2.4 if n.startswith("plane") else 1.25 if n.startswith("lift") else 1
        lib.picture(f"{sys.argv[1]}/{n}.png", (9 * k, -11.5 * k, 6.5 * k), (0, 0.6, 0.2), (900, 600), 40, 16, (40, 0, 60))
