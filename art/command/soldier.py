"""The infantryman, in two armies: ours in a green and tan camouflage under coyote kit with a
high-cut helmet and headset, theirs in a darker green with an older, rounder helmet. And the
rebel: a jacket and jeans, a scarf and a woollen hat, whose colours the game picks man by man.

True proportions (1.78 m, seven and a half heads) and baggy cloth. What a man carries beyond
his rifle is in parts the game can leave off, so a squad is not nine copies of one man:
  1 rifle   2 machine gun   3 launcher in hand   4 pack   5 launcher on the back   6 radio
  7 goggles pushed up   8 second pouch row
A rebel's 7 is his hood up and his 8 a chest rig; and he has two more:
  9 long rifle with a scope   10 scarf over the face
"""

import math

import bpy  # noqa: F401 (first: it makes mathutils importable)
from mathutils import Matrix, Vector

import moves
from lib import Builder, Surface

B = {b: Vector((p[0], -p[2], p[1])) for b, p in moves.BIND.items()}
C = math.cos
S = math.sin


def ring(c, rx, ry, n=16, p=2.3, ry2=None, turn=0.0):
    """A soft-cornered oval across z. ry2 is its depth behind, if not the same as in front."""
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        ca, sa = C(a), S(a)
        x = math.copysign(abs(ca) ** (2 / p), ca) * rx
        y = math.copysign(abs(sa) ** (2 / p), sa) * (ry if sa < 0 or ry2 is None else ry2)
        out.append((c[0] + x * C(turn) - y * S(turn), c[1] + x * S(turn) + y * C(turn), c[2]))
    return out


def blend(chain, soft=0.05):
    """Weights along a chain of bones: the joint's own height, softened over `soft` metres."""

    def f(p):
        for i, (b, d) in enumerate(chain):
            if i == len(chain) - 1:
                return {b: 1.0}
            s = d(p)  # positive once past this bone's far joint
            if s < -soft:
                return {b: 1.0}
            if s < soft:
                t = (s + soft) / (2 * soft)
                t = t * t * (3 - 2 * t)
                return {b: 1 - t, chain[i + 1][0]: t}
        return {}

    return f


def past(joint, along):
    d = Vector(along).normalized()
    return lambda p: (p - joint).dot(d)


def solid(b):
    return lambda p: {b: 1.0}


# Roughnesses by which the game knows the cloth it gives a colour of its own (src/command/men.ts).
JACKET, JEANS, BAND = 0.97, 0.96, 0.94


def build(side, name):
    ours = side == 0
    rebel = side == 2
    b = Builder()
    # ---- cloth and kit
    if ours:
        cloth = Surface("cloth", "6d6a4e", 0.93)
        cloth.patches("4c5238", 7, 0.50, 0.56, 1, (1, 1, 0.55))
        cloth.patches("857a5c", 9, 0.55, 0.60, 1, (1, 1, 0.5), 3.1)
        cloth.patches("3a3626", 11, 0.60, 0.64, 0.9, (1, 1, 0.45), 7.7)
        gear, gear2, hat = "6b5c42", "5a4e39", "68634a"
    else:
        cloth = Surface("cloth", "4b5139", 0.93)
        cloth.patches("333a28", 26, 0.48, 0.54, 1, (1, 1, 0.8))
        cloth.patches("6b6b4c", 30, 0.60, 0.64, 0.9, (1, 1, 0.8), 3.1)
        cloth.patches("24261b", 34, 0.63, 0.66, 0.9, (1, 1, 0.8), 7.7)
        gear, gear2, hat = "434733", "3a3c2c", "474c36"
    pants = cloth
    if rebel:
        # Grey as the light falls on it: the game lays the colour over.
        cloth = Surface("jacket", "8c8b88", JACKET)
        cloth.patches("6d6c69", 9, 0.45, 0.75, 0.7).patches("a5a4a0", 14, 0.6, 0.8, 0.5, off=4)
        pants = Surface("jeans", "8a8987", JEANS)
        pants.patches("a3a2a0", 5, 0.5, 0.8, 0.8, (1, 1, 0.5)).patches("6f6e6c", 18, 0.5, 0.8, 0.5)
        pants.relief(pants.noise(9, 3, 0.55, (1, 1, 0.45)), 0.03)
        pants.low("6a5a46", 0.62, 0.8)
        gear, gear2, hat = "5c5644", "4c4637", "4a4641"
    cloth.relief(cloth.noise(9, 3, 0.55, (1, 1, 0.45)), 0.035)  # folds hang down
    cloth.relief(cloth.noise(26, 3, 0.6, (1, 1, 0.6)), 0.007)
    cloth.low("5a4a35", 0.62, 0.85)
    kit = Surface("kit", gear, 0.9)
    kit.patches("3f3a2a", 14, 0.52, 0.75, 0.45).dust("847659", 0.25)
    kit.relief(kit.noise(60, 2, 0.5), 0.003).relief(kit.noise(12, 3, 0.5), 0.01)
    web = Surface("web", gear2, 0.9)
    web.relief(web.noise(80, 1, 0.5, (0.3, 0.3, 3)), 0.003)
    lid = Surface("lid", hat, 0.88)
    lid.patches("4a4e36" if ours else "2f3525", 16, 0.50, 0.56, 1)
    lid.patches("83795c" if ours else "666a4a", 19, 0.60, 0.64, 0.8, off=5)
    lid.relief(lid.noise(30, 3, 0.6), 0.006).dust("7b6d52", 0.3)
    skin = Surface("skin", "a87c62", 0.62)
    skin.patches("7d5846", 18, 0.5, 0.8, 0.6)
    glove = skin if rebel else Surface("glove", "4a4234" if ours else "2c2b25", 0.9)
    boot = Surface("boot", "54432f" if ours else "3b3027" if rebel else "201d19", 0.8)
    boot.low("5a4a35", 0.12, 0.9, scale=20)
    black = Surface("black", "1d1e1f", 0.55, 0.3)
    black.worn("55565a", 0.6, 0.004)
    dark = Surface("dark", "2a2a28", 0.7)
    glass = Surface("glass", "15191c", 0.15)
    tan = Surface("tan", "76664a", 0.7)
    tape = Surface("tape", "a5a4a0" if rebel else "3d5f80" if ours else "8c3a30", BAND if rebel else 0.8)
    tape.patches("7c7b78" if rebel else "5a6470" if ours else "6d3a30", 14, 0.5, 0.8, 0.35)
    if not ours:
        wood = Surface("wood", "6b4326" if rebel else "4a3324", 0.6)
    if rebel:
        wood.patches("4d2e1a", 12, 0.5, 0.8, 0.6, (1, 0.2, 1))
        scarf = Surface("scarf", "7d7363", 0.92)
        scarf.patches("544c3e", 75, 0.48, 0.62, 0.7).relief(scarf.noise(24, 3, 0.6), 0.012)
        wool = Surface("wool", "3f3d3a", 0.93)
        wool.patches("57534c", 60, 0.5, 0.7, 0.5).relief(wool.noise(110, 1, 0.5, (1, 1, 0.2)), 0.004)
    olive = Surface("olive", "454a34", 0.65)
    olive.worn("7c7d72", 0.5, 0.006)

    # ---- body: trousers and smock, cut loose
    up = lambda j: past(B[j], (0, 0, 1))
    b.weigh = blend([("hips", up("spine")), ("spine", up("chest")), ("chest", up("neck")), ("neck", up("head"))], 0.07)
    rows = [  # height, half width, half depth front, back, y
        (0.86, 0.150, 0.105, 0.125, 0.012),
        (0.93, 0.172, 0.115, 0.135, 0.012),
        (1.00, 0.170, 0.118, 0.125, 0.010),
        (1.06, 0.160, 0.115, 0.115, 0.008),
        (1.14, 0.158, 0.118, 0.110, 0.006),
        (1.22, 0.165, 0.124, 0.115, 0.006),
        (1.32, 0.182, 0.128, 0.122, 0.008),
        (1.41, 0.188, 0.118, 0.120, 0.012),
        (1.47, 0.160, 0.090, 0.105, 0.014),
        (1.51, 0.100, 0.068, 0.080, 0.012),
        (1.535, 0.068, 0.060, 0.068, 0.008),
    ]
    if rebel:
        b.loft([ring((0, y, z), w, f, 20, 2.5, bk) for z, w, f, bk, y in rows[:3]], pants)
        rows = rows[2:]
    b.loft([ring((0, y, z), w, f, 20, 2.5, bk) for z, w, f, bk, y in rows], cloth)
    for s, k in (("L", 1), ("R", -1)):
        x = 0.095 * k
        # legs, bloused into the boots
        chain = [("th" + s, past(B["sh" + s], (0, 0, -1))), ("sh" + s, past(B["fo" + s], (0, 0, -1)))]
        thigh = blend(chain, 0.055)
        hipz = B["th" + s].z

        def leg(p, thigh=thigh, hipz=hipz):
            t = min(max((p.z - hipz + 0.10) / 0.16, 0), 1)
            t = t * t * (3 - 2 * t)
            w = {q: v * (1 - t) for q, v in thigh(p).items()}
            w["hips"] = w.get("hips", 0) + t
            return w

        b.weigh = leg
        rows = [
            (0.94, 0.078, 0.100, 0.115, -0.002, 0.010),
            (0.86, 0.088, 0.098, 0.108, 0, 0.004),
            (0.76, 0.086, 0.094, 0.094, 0.003 * k, 0),
            (0.65, 0.078, 0.086, 0.082, 0.002 * k, 0),
            (0.56, 0.070, 0.078, 0.070, 0, -0.004),
            (0.50, 0.068, 0.076, 0.066, 0, -0.006),
            (0.43, 0.067, 0.068, 0.076, 0, 0.004),
            (0.34, 0.068, 0.064, 0.082, 0.002 * k, 0.012),
            (0.26, 0.067, 0.062, 0.076, 0, 0.012),
            (0.205, 0.066, 0.064, 0.070, 0, 0.010),
            (0.175, 0.052, 0.054, 0.058, 0, 0.008),
        ]
        if rebel:  # jeans hang straight, over the boots
            rows[-3:] = [(0.24, 0.063, 0.062, 0.074, 0, 0.010), (0.14, 0.063, 0.068, 0.078, 0, 0.006), (0.10, 0.064, 0.074, 0.080, 0, 0.004), (0.098, 0.050, 0.056, 0.060, 0, 0.004)]
        b.loft([ring((x + dx, y, z), w, f, 14, 2.2, bk) for z, w, f, bk, dx, y in rows], pants)
        b.weigh = solid("sh" + s)
        b.loft([ring((x, y, z), w, f, 12, 2.2) for z, w, f, y in ((0.22, 0.050, 0.055, 0.006), (0.13, 0.047, 0.053, 0.004), (0.08, 0.046, 0.058, 0.0))], boot)
        b.weigh = blend([("fo" + s, past(B["to" + s], (0, -1, 0))), ("to" + s, None)], 0.03)
        foot = [(0.065, 0.034, 0.075), (0.045, 0.040, 0.098), (0.0, 0.043, 0.112), (-0.05, 0.045, 0.088), (-0.10, 0.050, 0.068), (-0.15, 0.049, 0.056), (-0.185, 0.038, 0.044), (-0.20, 0.022, 0.032)]
        b.loft([[(x + C(a) * w * (1.0 if S(a) > 0 else 1.06), y, max(0.0, 0.5 * h + S(a) * 0.5 * h)) for a in (2 * math.pi * (i + 0.5) / 12 for i in range(12))] for y, w, h in foot], boot)
        # knee pads
        b.weigh = solid("sh" + s)
        if not rebel:
            b.loft([[(x + C(a) * r * 0.88, -0.055 - d, 0.495 + S(a) * r) for a in (2 * math.pi * i / 10 for i in range(10))] for r, d in ((0.074, -0.01), (0.070, 0.022), (0.045, 0.036))], kit)
        # arms
        d = (B["fa" + s] - B["ua" + s]).normalized()
        arm = blend([("ua" + s, past(B["fa" + s], d)), ("fa" + s, past(B["ha" + s], d))], 0.045)

        def armw(p, arm=arm, s=s, d=d):
            t = min(max(((p - B["ua" + s]).dot(d) + 0.05) / 0.10, 0), 1)
            w = {q: v * t for q, v in arm(p).items()}
            w["chest"] = w.get("chest", 0) + 1 - t
            return w

        b.weigh = armw
        a0 = B["ua" + s]
        pts = [a0 + d * t for t in (-0.07, -0.02, 0.05, 0.13, 0.21, 0.285, 0.35, 0.42, 0.49, 0.525)]
        b.tube(pts, [0.050, 0.074, 0.074, 0.066, 0.060, 0.058, 0.057, 0.052, 0.044, 0.040], cloth, 12)
        b.weigh = solid("ua" + s)
        # the coloured tape by which both sides tell friend from foe
        b.tube([a0 + d * 0.125, a0 + d * 0.130, a0 + d * 0.185, a0 + d * 0.190], [0.055, 0.0705, 0.0665, 0.05], tape, 12)
        b.weigh = solid("ha" + s)
        h = B["ha" + s]
        side_ = Vector((d.z, 0, -d.x)) * k
        b.tube([h - d * 0.03, h, h + d * 0.04, h + d * 0.075, h + d * 0.10], [0.036, 0.034, 0.042, 0.040, 0.026], glove, 10, squash=0.72)
        b.tube([h + d * 0.02 + Vector((0, -0.03, 0)), h + d * 0.06 + Vector((0, -0.052, 0)), h + d * 0.085 + Vector((0, -0.05, 0))], [0.017, 0.015, 0.011], glove, 7)
        for q in range(2):  # fingers closed round the grip
            y = -0.012 + 0.024 * q
            b.tube([h + d * 0.08 + Vector((0, y, 0)), h + d * 0.115 + Vector((0, y, 0)) - side_ * 0.012, h + d * 0.105 + Vector((0, y, 0)) - side_ * 0.036], [0.017, 0.016, 0.013], glove, 6)

    (street_clothes if rebel else armour)(b, kit, web, dark, cloth, scarf if rebel else None)
    # ---- pack and radio
    b.weigh = blend([("spine", past(Vector((0, 0, 1.18)), (0, 0, 1))), ("chest", None)], 0.08)
    b.part = 4
    b.box((0, 0.232, 1.275), (0.265, 0.135, 0.340), kit, 0.035, None, (0.90, 0.80), 3, True)
    b.box((0, 0.312, 1.215), (0.200, 0.050, 0.185), web, 0.020, None, None, 2, True)
    b.tube([(-0.15, 0.235, 1.082), (0.15, 0.235, 1.082)], 0.062, olive, 10)
    for x in (-0.075, 0.075):
        b.box((x, 0.240, 1.27), (0.020, 0.150, 0.365), web, 0.004)
    b.part = 6
    b.box((0.115, 0.190, 1.37), (0.065, 0.055, 0.175), olive, 0.008)
    b.tube([(0.115, 0.195, 1.45), (0.120, 0.215, 1.75), (0.125, 0.245, 2.02)], [0.006, 0.004, 0.002], dark, 5)
    b.part = 5
    q = b.xf
    b.xf = Matrix.Translation((0.02, 0.33, 1.30)) @ Matrix.Rotation(math.radians(34), 4, "Y")
    b.weigh = solid("chest")
    launcher(b, olive, dark, tan if ours else olive, ours, slung=True)
    b.xf = q
    b.part = 0

    # ---- head
    b.weigh = blend([("neck", past(B["head"], (0, 0, 1))), ("head", None)], 0.03)
    b.loft([ring((0, y, z), r, r * 1.05, 12) for z, r, y in ((1.475, 0.070, 0.008), (1.53, 0.062, 0.002), (1.585, 0.058, -0.004))], skin)
    b.loft([ring((0, y, z), r, r * 1.1, 14) for z, r, y in ((1.485, 0.092, 0.008), (1.515, 0.090, 0.004), (1.548, 0.076, 0.0), (1.553, 0.06, 0.0))], web)
    b.weigh = solid("head")
    face = [(1.552, 0.030, 0.066, 0.02, -0.022), (1.566, 0.048, 0.080, 0.05, -0.014), (1.592, 0.062, 0.086, 0.07, -0.010), (1.625, 0.070, 0.090, 0.085, -0.006), (1.660, 0.074, 0.092, 0.095, -0.002), (1.70, 0.076, 0.093, 0.10, 0.002), (1.74, 0.074, 0.088, 0.10, 0.004), (1.78, 0.058, 0.066, 0.08, 0.006), (1.795, 0.03, 0.034, 0.04, 0.006)]
    b.loft([ring((0, y, z), w, f, 16, 2.2, bk) for z, w, f, bk, y in face], skin)
    b.prism([(-0.094, 1.680), (-0.124, 1.634), (-0.118, 1.624), (-0.090, 1.624)], "x", -0.012, 0.012, skin, 0.005)
    b.box((0, -0.090, 1.676), (0.105, 0.022, 0.016), skin, 0.006)
    b.box((0, -0.095, 1.660), (0.088, 0.012, 0.016), dark, 0.004)
    for k in (1, -1):
        b.disc((0.076 * k, 0.012, 1.655), 0.024, 0.018, skin, "x", 10)
    (woollen_hat(b, wool, cloth, scarf) if rebel else helmet(b, ours, lid, web, black, dark, tape, glass))

    # ---- weapons, in the hands: the pistol grip at the bone, the barrel ahead
    b.weigh = solid("gun")
    b.xf = Matrix.Translation(B["gun"])
    b.part = 1
    (rifle if ours else kalash)(b, black, dark, tan if ours else wood, glass)
    if rebel:
        b.part = 9
        longrifle(b, black, dark, wood, glass)
    b.part = 2
    machinegun(b, black, dark, tan if ours else wood if rebel else dark, olive)
    b.part = 3
    b.xf = Matrix.Translation(B["gun"] + Vector((0, 0.12, 0.05))) @ Matrix.Rotation(math.pi / 2 if ours else -math.pi / 2, 4, "Z")
    launcher(b, olive, dark, tan if ours else olive, ours, slung=False)
    return b, name


def armour(b, kit, web, dark, cloth, scarf):
    """The vest: plates, cummerbund, pouches."""
    b.weigh = blend([("spine", past(Vector((0, 0, 1.20)), (0, 0, 1))), ("chest", None)], 0.08)
    plate = [(-0.135, 1.13), (0.135, 1.13), (0.142, 1.16), (0.142, 1.36), (0.095, 1.455), (-0.095, 1.455), (-0.142, 1.36), (-0.142, 1.16)]
    b.prism(plate, "y", -0.165, -0.118, kit, 0.012, 2)
    b.prism(plate, "y", 0.122, 0.165, kit, 0.012, 2)
    b.loft([ring((0, 0.004, z), 0.186 + e, 0.137 + e, 20, 2.8) for z, e in ((1.12, -0.012), (1.13, 0.004), (1.255, 0.008), (1.265, -0.012))], web)
    for k in (1, -1):  # shoulder straps
        b.loft([[(k * (0.098 + u), y, z + v) for u, v in ((-0.028, 0), (0.028, 0), (0.028, 0.016), (-0.028, 0.016))] for y, z in ((-0.142, 1.42), (-0.10, 1.475), (-0.02, 1.507), (0.07, 1.500), (0.145, 1.43))], kit)
    for i, x in enumerate((-0.082, 0, 0.082)):  # magazines
        b.box((x, -0.186, 1.195), (0.074, 0.040, 0.128), kit, 0.007, (4, 0, 0))
        b.box((x, -0.188, 1.262), (0.062, 0.026, 0.030), dark, 0.004, (4, 0, 0))
    b.part = 8
    for x in (-0.082, 0, 0.082):
        b.box((x, -0.216, 1.185), (0.070, 0.030, 0.108), web, 0.006, (4, 0, 0))
    b.part = 0
    b.box((0.02, -0.178, 1.345), (0.165, 0.030, 0.085), web, 0.008)
    b.box((-0.168, -0.055, 1.185), (0.045, 0.085, 0.125), kit, 0.009)
    b.box((0.172, -0.045, 1.180), (0.050, 0.095, 0.130), kit, 0.010)
    b.box((0.120, -0.180, 1.315), (0.045, 0.035, 0.115), dark, 0.006)  # push to talk
    b.weigh = solid("hips")
    b.loft([ring((0, 0.008, z), 0.182 + e, 0.128 + e, 20, 2.5) for z, e in ((0.985, -0.01), (0.99, 0.004), (1.03, 0.004), (1.035, -0.01))], web)
    b.box((-0.155, 0.075, 0.985), (0.075, 0.075, 0.130), kit, 0.010, (0, 0, 40))
    b.box((0.160, 0.070, 0.975), (0.085, 0.080, 0.150), kit, 0.012, (0, 0, -40))
    b.box((0.0, 0.150, 0.985), (0.150, 0.055, 0.100), kit, 0.012)
    b.weigh = solid("thR")
    b.box((-0.187, -0.005, 0.765), (0.040, 0.085, 0.165), dark, 0.010)  # holster


def street_clothes(b, kit, web, dark, cloth, scarf):
    """The skirt of the jacket, a scarf, a belt, and for some a chest rig over it all."""
    b.weigh = blend([("hips", past(Vector((0, 0, 1.06)), (0, 0, 1))), ("spine", None)], 0.06)
    b.loft([ring((0, y, z), w, f, 20, 2.4, bk) for z, w, f, bk, y in ((0.885, 0.170, 0.118, 0.135, 0.012), (0.88, 0.188, 0.136, 0.150, 0.012), (0.91, 0.192, 0.140, 0.152, 0.012), (0.99, 0.188, 0.136, 0.142, 0.010), (1.06, 0.176, 0.128, 0.128, 0.008), (1.10, 0.150, 0.110, 0.105, 0.006))], cloth)
    for k in (1, -1):  # pockets
        b.box((0.105 * k, -0.126, 0.955), (0.110, 0.026, 0.095), cloth, 0.010, (4, 0, 14 * k))
    b.weigh = blend([("spine", past(Vector((0, 0, 1.20)), (0, 0, 1))), ("chest", None)], 0.08)
    b.box((0, -0.128, 1.21), (0.022, 0.016, 0.40), dark, 0.004)  # zip
    b.weigh = blend([("chest", past(B["neck"], (0, 0, 1))), ("neck", None)], 0.05)
    b.loft([ring((0.004 * S(z * 90), y, z), r, r * 1.08, 14) for z, r, y in ((1.455, 0.095, 0.006), (1.462, 0.128, 0.0), (1.490, 0.134, -0.004), (1.512, 0.118, -0.002), (1.528, 0.119, -0.004), (1.556, 0.104, -0.004), (1.562, 0.07, 0.0))], scarf)
    b.weigh = solid("chest")
    b.prism([(-0.075, 1.500), (0.085, 1.500), (0.035, 1.365), (-0.005, 1.330), (-0.030, 1.370)], "y", -0.172, -0.120, scarf, 0.012, 2)
    b.part = 8
    b.weigh = blend([("spine", past(Vector((0, 0, 1.20)), (0, 0, 1))), ("chest", None)], 0.08)
    b.loft([ring((0, 0.004, z), 0.182 + e, 0.134 + e, 20, 2.8) for z, e in ((1.115, -0.012), (1.12, 0.002), (1.265, 0.006), (1.27, -0.012))], web)
    for x in (-0.108, -0.036, 0.036, 0.108):
        b.box((x, -0.160 + abs(x) * 0.12, 1.190), (0.066, 0.046, 0.150), kit, 0.009, (4, 0, 0))
        b.box((x, -0.186 + abs(x) * 0.12, 1.245), (0.060, 0.012, 0.050), web, 0.004, (4, 0, 0))
    for k in (1, -1):
        b.loft([[(k * (0.092 + u + 0.02 * q), y, z + v) for u, v in ((-0.018, 0), (0.018, 0), (0.018, 0.010), (-0.018, 0.010))] for q, y, z in ((0.0, -0.136, 1.27), (0.0, -0.130, 1.42), (0.3, -0.07, 1.490), (0.5, 0.02, 1.512), (0.2, 0.10, 1.478), (0.0, 0.134, 1.40), (0.0, 0.132, 1.27))], web)
    b.part = 0
    b.weigh = solid("hips")
    b.box((0.182, 0.020, 0.975), (0.055, 0.110, 0.130), kit, 0.012, (0, 0, -6))


def woollen_hat(b, wool, cloth, scarf):
    """A hat, over which some pull the hood; and the scarf up to the eyes."""
    b.weigh = solid("head")
    hz = 1.700
    shell = [ring((0, 0.010, hz + z), 0.092 * r, 0.110 * r, 18, 2.1, 0.116 * r) for z, r in ((-0.010, 0.90), (-0.012, 1.0), (0.022, 1.02), (0.026, 0.97), (0.055, 0.95), (0.082, 0.82), (0.102, 0.58), (0.112, 0.28), (0.114, 0.08))]
    b.loft(shell, wool)
    b.part = 7
    # Open at the face: rings from the brow back, each an arch over the head.
    hood = []
    for y, w, h, z0 in ((-0.090, 0.090, 0.118, 1.560), (-0.102, 0.098, 0.130, 1.550), (-0.05, 0.107, 0.142, 1.530), (0.02, 0.109, 0.142, 1.515), (0.08, 0.100, 0.126, 1.505), (0.122, 0.078, 0.090, 1.505), (0.146, 0.040, 0.035, 1.540)):
        hood.append([(C(math.pi * q / 14) * w * (0.70 if q in (0, 14) else 0.94 if q in (1, 13) else 1), y, (z0 if q in (0, 14) else 1.680 + S(math.pi * q / 14) * h if q not in (1, 13) else 1.615)) for q in range(15)])
    b.loft(hood, cloth, caps=False)
    b.part = 10
    b.loft([ring((0, y, z), w, f, 16, 2.2, bk) for z, w, f, bk, y in ((1.540, 0.070, 0.078, 0.085, -0.004), (1.550, 0.084, 0.096, 0.098, -0.008), (1.600, 0.086, 0.104, 0.104, -0.008), (1.640, 0.086, 0.106, 0.106, -0.004), (1.652, 0.082, 0.104, 0.104, -0.002), (1.655, 0.070, 0.080, 0.08, 0.0))], scarf)
    b.part = 0


def helmet(b, ours, lid, web, black, dark, tape, glass):
    hz = 1.700
    cut = 0.010 if ours else -0.030
    shell = []
    for z, r in ((cut, 1.0), (0.03, 1.01), (0.055, 0.985), (0.080, 0.91), (0.100, 0.78), (0.116, 0.58), (0.126, 0.33), (0.129, 0.10)):
        shell.append(ring((0, 0.012, hz + z), 0.110 * r, 0.128 * r, 22, 2.1, 0.136 * r))
    b.loft(shell, lid)
    b.loft([ring((0, 0.012, hz + z), 0.110 + e, 0.128 + e, 22, 2.1, 0.136 + e) for z, e in ((cut - 0.004, -0.01), (cut - 0.006, 0.005), (cut + 0.014, 0.004), (cut + 0.016, -0.01))], web)
    if ours:
        for k in (1, -1):
            b.box((0.112 * k, 0.020, hz + 0.028), (0.014, 0.105, 0.022), black, 0.003)
            b.disc((0.092 * k, 0.012, 1.650), 0.040, 0.044, dark, "x", 12, bevel=0.008)
        b.tube([(0.10, -0.01, 1.63), (0.085, -0.07, 1.605), (0.040, -0.105, 1.602)], 0.005, dark, 5)
        b.box((0, -0.122, hz + 0.050), (0.050, 0.022, 0.044), black, 0.005)
    else:
        for k in (1, -1):
            b.box((0.082 * k, 0.015, 1.650), (0.018, 0.070, 0.090), web, 0.006)
    b.box((0, 0.140, hz + 0.045), (0.070, 0.020, 0.040), web, 0.006)
    b.loft([ring((0, 0.012, hz + z), 0.110 + e, 0.128 + e, 22, 2.1, 0.136 + e) for z, e in ((0.030, -0.006), (0.032, 0.0055), (0.050, 0.0035), (0.052, -0.01))], tape)
    b.part = 7
    b.box((0, -0.116, hz + 0.078), (0.150, 0.040, 0.050), glass, 0.014, (-30, 0, 0), None, 2, True)
    b.part = 0


def rifle(b, black, dark, tan, glass):
    b.box((0, -0.045, 0.050), (0.040, 0.215, 0.062), black, 0.006)
    b.box((0, 0.010, -0.010), (0.030, 0.042, 0.095), dark, 0.008, (-18, 0, 0))
    b.box((0, -0.090, -0.030), (0.026, 0.060, 0.130), tan, 0.006, (12, 0, 0))
    b.box((0, -0.118, -0.108), (0.025, 0.058, 0.070), tan, 0.006, (22, 0, 0))
    b.tube([(0, 0.055, 0.060), (0, 0.18, 0.060)], 0.016, black, 8)
    b.box((0, 0.215, 0.045), (0.036, 0.120, 0.100), tan, 0.012, None, (0.8, 1))
    b.box((0, -0.285, 0.058), (0.046, 0.270, 0.052), tan, 0.008)
    b.box((0, -0.200, 0.090), (0.022, 0.420, 0.010), black, 0.002)
    b.tube([(0, -0.41, 0.060), (0, -0.50, 0.060)], 0.010, black, 8)
    b.tube([(0, -0.49, 0.060), (0, -0.50, 0.060), (0, -0.655, 0.060), (0, -0.66, 0.060)], [0.012, 0.020, 0.020, 0.012], black, 10)
    b.box((0, -0.06, 0.128), (0.040, 0.095, 0.058), black, 0.010)
    b.disc((0, -0.110, 0.130), 0.019, 0.008, glass, "y", 10)
    b.box((0.030, -0.32, 0.075), (0.026, 0.070, 0.030), dark, 0.005)
    b.box((0, -0.27, 0.010), (0.026, 0.032, 0.070), dark, 0.008)


def kalash(b, black, dark, wood, glass):
    b.box((0, -0.060, 0.050), (0.036, 0.250, 0.056), black, 0.006, None, (0.8, 1))
    b.box((0, 0.010, -0.010), (0.028, 0.040, 0.095), dark, 0.008, (-18, 0, 0))
    for i in range(4):  # the curved magazine
        b.box((0, -0.105 - 0.013 * i - 0.004 * i * i, -0.005 - 0.040 * i), (0.026, 0.066 - 0.003 * i, 0.050), wood, 0.004, (8 + 9 * i, 0, 0))
    b.box((0, 0.180, 0.040), (0.032, 0.230, 0.070), dark, 0.010, (4, 0, 0))
    b.box((0, -0.255, 0.052), (0.042, 0.165, 0.050), dark, 0.010)
    b.tube([(0, -0.18, 0.084), (0, -0.345, 0.082)], 0.012, dark, 8)
    b.tube([(0, -0.33, 0.056), (0, -0.55, 0.056)], 0.009, black, 8)
    b.tube([(0, -0.55, 0.056), (0, -0.62, 0.056)], 0.014, black, 8)
    b.box((0, -0.50, 0.080), (0.010, 0.020, 0.050), black, 0.002)
    b.box((0.012, -0.050, 0.115), (0.038, 0.120, 0.048), black, 0.008)


def longrifle(b, black, dark, wood, glass):
    """A hunter's rifle with a scope, or an army marksman's old one."""
    b.box((0, -0.060, 0.050), (0.034, 0.270, 0.052), black, 0.006, None, (0.8, 1))
    b.box((0, -0.115, -0.010), (0.026, 0.075, 0.070), black, 0.005)
    b.prism([(0.06, 0.066), (0.30, 0.050), (0.31, -0.075), (0.27, -0.080), (0.12, 0.000), (0.02, -0.050), (-0.01, -0.045), (0.00, 0.030)], "x", -0.017, 0.017, wood, 0.008)
    b.box((0, -0.320, 0.044), (0.040, 0.260, 0.042), wood, 0.010)
    b.tube([(0, -0.20, 0.060), (0, -0.80, 0.060)], 0.010, black, 8)
    b.tube([(0, -0.80, 0.060), (0, -0.88, 0.060)], 0.014, black, 8)
    b.tube([(0, 0.075, 0.122), (0, 0.030, 0.122), (0, 0.010, 0.122), (0, -0.150, 0.122), (0, -0.190, 0.122), (0, -0.245, 0.122)], [0.020, 0.020, 0.014, 0.014, 0.024, 0.024], black, 10)
    b.disc((0, -0.246, 0.122), 0.020, 0.004, glass, "y", 10)
    for y in (-0.02, -0.12):
        b.box((0, y, 0.096), (0.018, 0.022, 0.030), dark, 0.003)


def machinegun(b, black, dark, stock, olive):
    b.box((0, -0.075, 0.055), (0.060, 0.330, 0.090), black, 0.008)
    b.box((0, 0.010, -0.020), (0.032, 0.045, 0.100), dark, 0.008, (-15, 0, 0))
    b.box((0, 0.190, 0.045), (0.044, 0.200, 0.100), stock, 0.014, None, (0.8, 1))
    b.box((0, -0.300, 0.055), (0.052, 0.150, 0.060), dark, 0.010)
    b.tube([(0, -0.36, 0.066), (0, -0.74, 0.066)], 0.014, black, 8)
    b.tube([(0, -0.74, 0.066), (0, -0.80, 0.066)], 0.019, black, 8)
    b.tube([(0, -0.30, 0.030), (0, -0.60, 0.034)], 0.010, black, 6)
    b.box((0.055, -0.100, -0.010), (0.110, 0.130, 0.120), olive, 0.016)
    b.box((0, -0.060, 0.125), (0.040, 0.120, 0.050), black, 0.008)
    for k in (1, -1):
        b.tube([(0.01 * k, -0.62, 0.050), (0.035 * k, -0.46, 0.015)], 0.006, black, 5)


def launcher(b, olive, dark, tan, ours, slung):
    """Along x, its middle at the origin."""
    if ours:
        b.tube([(-0.48, 0, 0), (-0.46, 0, 0), (0.44, 0, 0), (0.46, 0, 0)], [0.050, 0.056, 0.056, 0.050], olive, 12)
        b.tube([(0.42, 0, 0), (0.50, 0, 0)], 0.072, dark, 12)
        b.tube([(-0.50, 0, 0), (-0.42, 0, 0)], 0.070, dark, 12)
        b.box((-0.05, -0.085 if slung else 0.02, 0 if slung else 0.09), (0.22, 0.07, 0.10), tan, 0.012)
    else:
        b.tube([(-0.46, 0, 0), (-0.10, 0, 0), (0.12, 0, 0), (0.36, 0, 0)], [0.022, 0.022, 0.030, 0.022], olive, 10)
        b.tube([(-0.60, 0, 0), (-0.46, 0, 0)], [0.045, 0.022], olive, 10)
        b.tube([(0.36, 0, 0), (0.47, 0, 0), (0.62, 0, 0), (0.72, 0, 0)], [0.018, 0.045, 0.030, 0.004], olive, 10)
        b.box((0.02, 0, -0.07), (0.03, 0.03, 0.10), dark, 0.006)
