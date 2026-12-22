"""How the soldier moves: every clip as the place and turn of each bone, thirty times a second.

There is no keyframing by eye here. The feet are planted: a foot on the ground travels back at
exactly the speed the man goes forward, rolls from heel to toe and swings through; the hips,
spine and shoulders answer it, and the arms reach for wherever the rifle is. Written in the
game's axes (x to his left, y up, z ahead), metres and radians, so `moves.bin` is what the
vertex shader reads: for each frame and bone the 3 x 4 matrix from the bind pose to the pose.
"""

import json
import math
import os

import numpy as np

FPS = 30
BONES = (
    "hips spine chest neck head uaL faL haL uaR faR haR thL shL foL toL thR shR foR toR gun"
).split()
IX = {b: i for i, b in enumerate(BONES)}
PARENT = dict(spine="hips", chest="spine", neck="chest", head="neck")
S40, C40 = math.sin(math.radians(42)), math.cos(math.radians(42))
UA, FA, TH, SH = 0.285, 0.255, 0.43, 0.41
BIND = {
    "hips": (0, 0.95, 0),
    "spine": (0, 1.08, -0.01),
    "chest": (0, 1.26, -0.015),
    "neck": (0, 1.50, -0.01),
    "head": (0, 1.58, 0.01),
    "gun": (0, 1.2, 1.5),
}
for s, k in (("L", 1), ("R", -1)):
    sh = np.array([0.185 * k, 1.445, -0.01])
    el = sh + UA * np.array([S40 * k, -C40, 0])
    BIND["ua" + s], BIND["fa" + s] = sh, el
    BIND["ha" + s] = el + FA * np.array([S40 * k, -C40, 0])
    BIND["th" + s] = (0.095 * k, 0.93, 0)
    BIND["sh" + s] = (0.095 * k, 0.93 - TH, 0)
    BIND["fo" + s] = (0.095 * k, 0.93 - TH - SH, 0)
    BIND["to" + s] = (0.095 * k, 0.025, 0.125)
BIND = {b: np.array(p, float) for b, p in BIND.items()}
BALL = BIND["toL"] - BIND["foL"]  # from the ankle to the ball of the foot, flat
HEEL = np.array([0, -0.09, -0.055])  # from the ankle to the heel's edge

# The rifle, about its pistol grip: where the left hand goes, and the butt.
GUARD = np.array([0.0, 0.035, 0.29])
BUTT = np.array([0.0, 0.055, -0.27])


def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def turn(pitch=0.0, yaw=0.0, roll=0.0):
    """Degrees: pitch leans ahead, yaw turns to his left, roll drops his right side."""
    p, y, r = (math.radians(a) for a in (pitch, yaw, roll))
    return ry(y) @ rx(p) @ rz(r)


def norm(v):
    return v / (np.linalg.norm(v) + 1e-9)


def frame(d, side):
    d = norm(d)
    side = norm(side - d * np.dot(side, d))
    return np.stack([d, side, np.cross(d, side)], 1)


def limb(a, target, l1, l2, pole):
    """Two bones from a to a target, bent toward the pole: the middle joint, the end."""
    v = target - a
    L = min(max(np.linalg.norm(v), abs(l1 - l2) + 0.01), (l1 + l2) * 0.999)
    d = norm(v)
    c = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L)
    p = norm(pole - d * np.dot(pole, d))
    return a + d * l1 * c + p * l1 * math.sqrt(max(0, 1 - c * c)), a + d * L


def pose(p):
    """All bone matrices for a posture given by a few numbers (see STAND)."""
    R, T = {}, {}
    R["hips"], T["hips"] = turn(*p["hips_r"]), np.array(p["hips"], float)
    for b in ("spine", "chest", "neck", "head"):
        q = PARENT[b]
        R[b] = R[q] @ turn(*p[b])
        T[b] = T[q] + R[q] @ (BIND[b] - BIND[q])
    g = p["gun"]
    if g[2] == "chest":
        R["gun"] = R["chest"] @ turn(*g[1])
        T["gun"] = T["chest"] + R["chest"] @ np.array(g[0], float)
    elif g[2] == "sight":  # shouldered: level with the world, the butt in the right shoulder
        R["gun"] = turn(*g[1])
        sh = T["chest"] + R["chest"] @ (np.array([-0.115, 1.435, 0.075]) - BIND["chest"])
        T["gun"] = sh + np.array(g[0], float) - R["gun"] @ BUTT
    else:
        R["gun"], T["gun"] = turn(*g[1]), np.array(g[0], float)
    for s, k in (("L", 1), ("R", -1)):
        # legs
        hip = T["hips"] + R["hips"] @ (BIND["th" + s] - BIND["hips"])
        f = p["foot" + s]  # ball x, y, z, pitch (toes down), yaw
        Rf = turn(f[3], f[4])
        ankle = np.array(f[:3], float) - Rf @ BALL
        pole = np.array(p.get("knee" + s, (0.12 * k, 0.05, 1.0)), float)
        kn, an = limb(hip, ankle, TH, SH, pole)
        ax = np.cross(pole, an - hip)
        for b, a, e in (("th", hip, kn), ("sh", kn, an)):
            R[b + s] = frame(e - a, ax) @ frame(np.array([0, -1.0, 0]), np.array([-1.0, 0, 0])).T
            T[b + s] = a
        R["fo" + s], T["fo" + s] = Rf, an
        R["to" + s] = turn(f[3] * (1 - f[5]) if len(f) > 5 else f[3], f[4])
        T["to" + s] = an + Rf @ BALL
        # arms: the hand on the rifle, or where it is told to be
        sho = T["chest"] + R["chest"] @ (BIND["ua" + s] - BIND["chest"])
        h = p.get("hand" + s)
        if h is None:
            at = T["gun"] + R["gun"] @ (GUARD if k > 0 else np.zeros(3))
            fwd = R["gun"] @ np.array([-0.25, 0.15, 1.0]) if k > 0 else R["gun"] @ np.array([0.25, -0.35, 1.0])
            at = at - norm(fwd) * 0.075 + R["gun"] @ np.array([0.02 * k, -0.02, 0])
        else:
            at, fwd = np.array(h[:3], float), np.array(h[3:6], float)
            if len(h) > 6:
                at = T["chest"] + R["chest"] @ at
                fwd = R["chest"] @ fwd
        pole = R["chest"] @ np.array(p.get("elbow" + s, (0.55 * k, -1.0, -0.25)), float)
        el, wr = limb(sho, at, UA, FA, pole)
        ax = np.cross(pole, wr - sho)
        d0 = np.array([S40 * k, -C40, 0])
        for b, a, e in (("ua", sho, el), ("fa", el, wr)):
            R[b + s] = frame(e - a, ax) @ frame(d0, np.array([-C40, -S40 * k, 0]) * 0 + np.array([-1.0, 0, 0]) - 0).T
            T[b + s] = a
        R["ha" + s] = frame(fwd, ax) @ frame(d0, np.array([-1.0, 0, 0])).T
        T["ha" + s] = wr
    out = np.zeros((len(BONES), 3, 4))
    for b, i in IX.items():
        out[i, :, :3] = R[b]
        out[i, :, 3] = T[b] - R[b] @ BIND[b]
    return out


FLAT = 0.025
STAND = dict(
    hips=(0, 0.925, 0),
    hips_r=(0, 0, 0),
    spine=(3, 0, 0),
    chest=(5, 0, 0),
    neck=(2, 0, 0),
    head=(-6, 0, 0),
    footL=(0.13, FLAT, 0.17, 0, 12),
    footR=(-0.13, FLAT, 0.03, 0, -18),
    gun=((-0.10, -0.06, 0.25), (38, 32, 8), "chest"),
)


def mix(a, b, t):
    """Between two postures. Both must hold the rifle the same way."""
    out = {}
    for k in set(a) | set(b):
        x, y = a.get(k, b.get(k)), b.get(k, a.get(k))
        if k == "gun":
            out[k] = tuple(
                tuple(np.array(x[i], float) * (1 - t) + np.array(y[i], float) * t) for i in (0, 1)
            ) + (x[2],)
        else:
            out[k] = tuple(np.array(x, float) * (1 - t) + np.array(y, float) * t)
    return out


def ease(t):
    t = min(max(t, 0), 1)
    return t * t * (3 - 2 * t)


def keys(ks, t):
    """Through postures at given seconds."""
    for (a, p), (b, q) in zip(ks, ks[1:]):
        if t <= b:
            return mix(p, q, ease((t - a) / (b - a)))
    return ks[-1][1]


def but(p, **k):
    return {**p, **k}


# ---- on the move ---------------------------------------------------------------------------


def step(ph, v, T, duty, lift, kick, strike, push, side, out, crouch=0.0):
    """One foot through its cycle: the ball's place, the foot's pitch, the toes' bend."""
    L = v * T * duty
    if ph < duty:
        u = ph / duty
        z = L * (0.5 - u)
        pitch = -strike * (1 - ease(u / 0.22)) + push * ease((u - 0.52) / 0.48) ** 1.2
        a = math.radians(-pitch) if pitch < 0 else 0
        y = FLAT + math.sin(a) * 0.18
        bend = 1.0 if pitch > 0 else 0.0
    else:
        u = (ph - duty) / (1 - duty)
        slope = -v * T * (1 - duty)  # leaves and meets the ground at the ground's own speed
        z0, z1 = -L / 2, L / 2
        h00, h10 = 2 * u**3 - 3 * u**2 + 1, u**3 - 2 * u**2 + u
        h01, h11 = -2 * u**3 + 3 * u**2, u**3 - u**2
        z = h00 * z0 + h10 * slope * 0.55 + h01 * z1 + h11 * slope * 0.55
        y = FLAT + math.sin(math.radians(strike)) * 0.18 * ease((u - 0.6) / 0.4)
        y += lift * math.sin(math.pi * u) ** 1.3 + kick * math.sin(math.pi * min(1, u * 1.45)) ** 2
        pitch = push * (1 - ease(u / 0.75)) - strike * ease((u - 0.5) / 0.5)
        bend = max(0.0, 1 - u * 4)
    return (side, y, z + 0.02, pitch, out, bend)


def gait(t, v, T, duty, hip, bob, bobph, sway, lean, lift, kick, strike, push, twist, gun, narrow=0.075, head=0.0):
    ph = (t / T) % 1
    w = 2 * math.pi * ph
    L = step(ph, v, T, duty, lift, kick, strike, push, narrow, 6)
    R = step((ph + 0.5) % 1, v, T, duty, lift, kick, strike, push, -narrow, -6)
    y = hip + bob * math.cos(2 * w - bobph)
    yaw = -twist * math.cos(w)  # the hip of the leg ahead comes ahead
    roll = -2.6 * math.cos(w - duty * math.pi)
    g = np.array(gun[0], float), np.array(gun[1], float)
    g[0][0] += 0.012 * math.cos(w)
    g[0][1] += 0.014 * math.cos(2 * w - bobph - 0.7)
    g[1][1] += 2.5 * math.cos(w)
    return dict(
        hips=(sway * math.cos(w - duty * math.pi), y, 0),
        hips_r=(lean * 0.45, yaw, roll),
        spine=(lean * 0.35 + 2, -yaw * 0.8, -roll * 0.7),
        chest=(lean * 0.3 + 3, -yaw * 1.1, -roll * 0.5),
        neck=(-lean * 0.3 + head, yaw * 0.5, 0),
        head=(-lean * 0.6 - 4, yaw * 0.4, 0),
        footL=L,
        footR=R,
        gun=(tuple(g[0]), tuple(g[1]), "chest"),
    )


LOW = ((-0.10, -0.07, 0.24), (40, 36, 10))
PORT = ((-0.12, -0.10, 0.23), (-22, 48, 14))
READY = ((-0.09, 0.02, 0.24), (16, 12, 4))


def walk(t):
    return gait(t, 1.45, 1.08, 0.61, 0.868, 0.014, 2.6, 0.022, 7, 0.035, 0.03, 20, 48, 5, LOW)


def run(t):
    return gait(t, 3.5, 0.72, 0.37, 0.865, 0.032, 1.9, 0.012, 20, 0.09, 0.20, 8, 55, 8, PORT, 0.055)


def jog(t):
    """The pace of an attack: a loaded man covering ground, not sprinting."""
    return gait(t, 2.6, 0.80, 0.43, 0.862, 0.024, 2.1, 0.015, 14, 0.06, 0.12, 14, 52, 7, PORT, 0.065)


def shift(t):
    """Turning on the spot: small steps under him, rifle low."""
    return gait(t, 0.12, 0.84, 0.60, 0.885, 0.008, 2.0, 0.020, 6, 0.045, 0.02, 4, 14, 2, READY, 0.12)


def stalk(t):
    """Bent low, rifle up, moving in a fight."""
    return gait(t, 1.7, 0.92, 0.58, 0.76, 0.013, 2.4, 0.018, 34, 0.05, 0.04, 14, 42, 5, READY, 0.10, -4)


def crawl(t):
    T = 1.7
    w = 2 * math.pi * t / T
    s, c = math.sin(w), math.cos(w)
    p = but(
        PRONE,
        hips=(0.02 * s, 0.15, 0),
        hips_r=(80, 7 * s, 0),
        chest=(-6, -9 * s, 0),
        footL=(0.27 + 0.05 * c, 0.05, -0.72 + 0.17 * c, 80, 50),
        footR=(-0.27 + 0.05 * c, 0.05, -0.72 - 0.17 * c, 80, -50),
        kneeL=(1, 0.15, 0.4),
        kneeR=(-1, 0.15, 0.4),
        gun=((0.0, 0.13, 0.84 - 0.03 * c), (0, 62, 80), "world"),
        handL=(0.24, 0.05, 0.86 + 0.13 * c, 0, 0, 1),
    )
    return p


# ---- standing, kneeling, lying -------------------------------------------------------------

KNEEL = dict(
    hips=(0, 0.50, -0.02),
    hips_r=(6, -14, 0),
    spine=(7, 5, 0),
    chest=(9, 5, 0),
    neck=(0, 3, 0),
    head=(-12, 2, 0),
    footL=(0.13, FLAT, 0.44, 0, 6),
    footR=(-0.12, 0.03, -0.33, 62, -12, 1),
    kneeL=(0.15, 1, 0.6),
    kneeR=(-0.25, -0.5, 1),
    gun=((-0.09, -0.05, 0.25), (30, 26, 8), "chest"),
)
PRONE = dict(
    hips=(0, 0.14, 0),
    hips_r=(82, 0, 0),
    spine=(-9, 0, 0),
    chest=(-14, 0, 0),
    neck=(-20, 0, 0),
    head=(-30, 0, 0),
    footL=(0.30, 0.05, -0.90, 85, 40),
    footR=(-0.27, 0.05, -0.93, 85, -40),
    kneeL=(0.6, -0.3, 0.2),
    kneeR=(-0.6, -0.3, 0.2),
    gun=((-0.06, 0.20, 0.80), (0, 3, 0), "world"),
    elbowL=(0.9, 0.2, 0.9),
    elbowR=(-1.0, 0.2, 0.7),
)
COCK = (12, -10, -14)  # the cheek on the stock


def shoulder(p, **k):
    return but(p, gun=((0, 0, 0), (0, 0, 0), "sight"), head=COCK, elbowR=(-0.9, -0.8, 0), **k)


AIM = shoulder(
    but(
        STAND,
        hips=(0, 0.90, 0),
        hips_r=(4, -24, 0),
        spine=(6, 8, 0),
        chest=(9, 9, 0),
        footL=(0.15, FLAT, 0.28, 0, 4),
        footR=(-0.15, FLAT, -0.14, 0, -34),
    )
)
AIMK = shoulder(but(KNEEL, spine=(9, 6, 0), chest=(12, 6, 0)))
AIMP = but(PRONE, head=(-30, -8, -10))


def breathe(p, t, T, k=1.0):
    s = math.sin(2 * math.pi * t / T)
    h = p["hips"]
    g = p["gun"]
    q = but(
        p,
        chest=tuple(np.array(p["chest"]) + (0.9 * k * s, 0, 0)),
        head=tuple(np.array(p["head"]) + (-0.6 * k * s, 0, 0)),
        hips=(h[0], h[1] + 0.002 * k * s, h[2]),
    )
    if g[2] == "sight":
        q["gun"] = (g[0], (0.25 * k * s, 0.2 * k * math.cos(2 * math.pi * t / T), 0), "sight")
    return q


def idle(t):
    w = 2 * math.pi * t / 5
    p = breathe(STAND, t, 2.5)
    p["hips"] = (0.018 * math.sin(w), 0.925, 0)
    p["head"] = (-6, 26 * math.sin(w) * abs(math.sin(w)), 0)
    p["chest"] = (5, 5 * math.sin(w), 0)
    return p


def kneel(t):
    w = 2 * math.pi * t / 5
    p = breathe(KNEEL, t, 2.5)
    p["head"] = (-12, 2 + 24 * math.sin(w) * abs(math.sin(w)), 0)
    return p


def recoil(p, t, k=1.0):
    """One round: back into the shoulder at once, home again in a fifth of a second."""
    a = k * (t / 0.02 if t < 0.02 else math.exp(-(t - 0.02) * 15))
    b = k * (t / 0.05 if t < 0.05 else math.exp(-(t - 0.05) * 9))
    q = dict(p)
    g = p["gun"]
    c = np.array(p["chest"], float)
    q["chest"] = (c[0] - 2.4 * b, c[1] - 2.0 * b, c[2])
    q["gun"] = (
        tuple(np.array(g[0], float) + (0, 0.004 * a, -0.028 * a)),
        tuple(np.array(g[1], float) + (-2.6 * b, 0.5 * b, 0)),
        g[2],
    )
    return q


def reload_(t):
    """The empty magazine out, a fresh one from the vest, the bolt sent home."""
    down = but(KNEEL, gun=((-0.10, 0.02, 0.27), (-18, 24, 22), "chest"), head=(8, 6, 0))
    mag = (-0.02, -0.03, 0.30, -0.3, 0.6, 0.6, 1)
    vest = (0.08, -0.17, 0.17, -0.3, -0.7, 0.3, 1)
    bolt = (-0.02, 0.09, 0.27, -0.7, 0.2, 0.6, 1)
    fore = (0.03, 0.10, 0.42, -0.25, 0.2, 1, 1)
    ks = [
        (0, but(down, handL=fore)),
        (0.35, but(down, handL=mag)),
        (0.75, but(down, handL=vest)),
        (1.05, but(down, handL=vest)),
        (1.5, but(down, handL=mag)),
        (1.75, but(down, handL=mag)),
        (2.1, but(down, handL=bolt)),
        (2.35, but(down, handL=bolt)),
        (2.7, but(down, handL=fore)),
    ]
    return keys(ks, t)


def tube(t):
    """A launcher shouldered on one knee, fired at a second and a half."""
    p = shoulder(but(KNEEL, spine=(4, 4, 0), chest=(6, 4, 0)))
    r = 0 if t < 1.5 else math.exp(-(t - 1.5) * 5)
    p["gun"] = ((0, 0.09, 0.02 - 0.05 * r), (-3 - 6 * r, 0, 0), "sight")
    return p


FREE = dict(gun=((-0.35, 0.05, 0.35), (0, 60, 85), "world"))


def fall(kind):
    """Hit and going down. The rifle drops; the weight goes first and the limbs follow."""
    st = but(STAND, gun=((-0.12, 1.12, 0.28), (38, 32, 8), "world"))
    hang = lambda x, y, z: (x, y, z, 0, -0.6, 0.6)
    if kind == 0:  # knees go, then on to his face and side
        a = but(
            st,
            hips=(0.02, 0.62, 0.10),
            hips_r=(18, 10, 4),
            spine=(16, 0, 0),
            chest=(14, 6, 0),
            head=(24, 10, 0),
            footL=(0.14, 0.03, 0.02, 40, 8),
            footR=(-0.12, 0.03, -0.12, 45, -12),
            gun=((-0.25, 0.5, 0.45), (30, 50, 50), "world"),
            handL=hang(0.22, 0.75, 0.42),
            handR=hang(-0.25, 0.70, 0.40),
        )
        b = but(
            a,
            hips=(0.04, 0.14, 0.30),
            hips_r=(80, 14, 14),
            spine=(4, 0, 4),
            chest=(2, 6, 4),
            neck=(-8, 0, 0),
            head=(-4, 46, 0),
            footL=(0.20, 0.06, -0.42, 85, 30),
            footR=(-0.16, 0.05, -0.56, 85, -25),
            kneeL=(0.9, -0.1, 0.5),
            kneeR=(-0.5, -0.6, 0.2),
            gun=((-0.42, 0.04, 0.75), (0, 62, 84), "world"),
            handL=(0.42, 0.05, 1.05, 0.2, 0, 1),
            handR=(-0.32, 0.05, 0.55, -0.4, 0, 0.7),
        )
        ks = [(0, st | dict(handL=a["handL"], handR=a["handR"])), (0.42, a), (0.95, b), (1.3, b)]
        ks[0] = (0, but(ks[0][1], handL=hang(0.12, 1.13, 0.42), handR=hang(-0.14, 1.12, 0.22)))
    else:  # thrown back: sits, then flat on his back
        a = but(
            st,
            hips=(0, 0.45, -0.28),
            hips_r=(-24, -10, 0),
            spine=(16, 0, 0),
            chest=(18, 0, 0),
            head=(20, 0, 0),
            footL=(0.18, 0.05, 0.36, -12, 14),
            footR=(-0.16, 0.05, 0.22, -8, -20),
            kneeL=(0.3, 1, 0.5),
            kneeR=(-0.3, 1, 0.5),
            gun=((-0.35, 0.55, 0.10), (20, 70, 60), "world"),
            handL=hang(0.35, 0.72, 0.05),
            handR=hang(-0.38, 0.60, -0.10),
        )
        b = but(
            a,
            hips=(0, 0.13, -0.42),
            hips_r=(-88, 0, 8),
            spine=(2, 0, 0),
            chest=(0, 4, 0),
            neck=(4, 0, 0),
            head=(4, 34, 0),
            footL=(0.24, 0.13, 0.34, -62, 35),
            footR=(-0.17, 0.20, 0.10, -20, -30),
            kneeL=(0.4, 1, 0),
            kneeR=(-0.7, 1, 0),
            gun=((-0.62, 0.04, -0.35), (0, 100, 84), "world"),
            handL=(0.55, 0.05, -0.75, 0.6, 0, -0.6),
            handR=(-0.40, 0.05, -0.45, -0.5, 0, 0.8),
        )
        ks = [
            (0, but(st, handL=hang(0.12, 1.13, 0.42), handR=hang(-0.14, 1.12, 0.22))),
            (0.36, a),
            (0.80, b),
            (1.2, b),
        ]
    return lambda t: keys(ks, t)


# ---- from one to the other -----------------------------------------------------------------


def chain(p):
    """How the trunk and the rifle lie in the world in a posture."""
    m = pose(p)
    return {b: (m[i, :, :3], m[i, :, 3] + m[i, :, :3] @ BIND[b]) for b, i in IX.items()}


def full(p):
    """The same posture with nothing left unsaid, the rifle and hands placed in the world, so
    that any two can be blended."""
    q = dict(p)
    m = chain(p)
    R, T = m["gun"]
    e = [math.asin(-R[1, 2]), math.atan2(R[0, 2], R[2, 2]), math.atan2(R[1, 0], R[1, 1])]
    q["gun"] = (tuple(T), tuple(math.degrees(a) for a in e), "world")
    for s, k in (("L", 1), ("R", -1)):
        q["foot" + s] = (tuple(p["foot" + s]) + (0.0,))[:6]
        q.setdefault("knee" + s, (0.12 * k, 0.05, 1.0))
        q.setdefault("elbow" + s, (0.55 * k, -1.0, -0.25))
        h = p.get("hand" + s)
        if h is None or len(h) > 6:
            hand, at = m["ha" + s]
            d = hand @ np.array([S40 * k, -C40, 0])
            q["hand" + s] = tuple(at) + tuple(d)
    return q


# Down on both knees and the left hand, the rifle held clear in the right.
FOURS = but(
    PRONE,
    hips=(0.01, 0.48, -0.12),
    hips_r=(58, -6, 0),
    spine=(8, 0, 0),
    chest=(4, 0, 0),
    neck=(-14, 0, 0),
    head=(-24, 0, 0),
    footL=(0.17, 0.04, -0.50, 72, 8, 0),
    footR=(-0.17, 0.04, -0.46, 72, -8, 0),
    kneeL=(0.15, -0.5, 1),
    kneeR=(-0.15, -0.5, 1),
    gun=((-0.20, 0.30, 0.52), (-6, 14, 40), "world"),
    handL=(0.24, 0.07, 0.62, 0.1, -0.5, 0.9),
    elbowL=(0.9, -0.2, 0.2),
    elbowR=(-0.9, -0.3, 0.2),
)
CROUCH = but(
    STAND,
    hips=(0, 0.60, -0.10),
    hips_r=(34, -6, 0),
    spine=(12, 0, 0),
    chest=(8, 0, 0),
    head=(-26, 0, 0),
    footL=(0.14, FLAT, 0.24, 0, 8),
    footR=(-0.14, 0.04, -0.12, 34, -10, 1),
    gun=((-0.10, -0.04, 0.27), (24, 22, 8), "chest"),
)


def through(*ks):
    ks = [(t, full(p)) for t, p in ks]
    return lambda t: keys(ks, t)


READYUP = but(STAND, gun=(*READY, "chest"))


def signal(t):
    """The leader waves his men on: the arm up, over and ahead."""
    p = but(STAND, gun=((-0.12, -0.10, 0.20), (44, 40, 12), "chest"), head=(-4, 18, 0))
    up = (0.36, 1.86, 0.10, 0.15, 1, 0.05)
    on = (0.30, 1.50, 0.52, 0.05, 0.12, 1)
    a, b, c = full(p), but(full(p), handL=up), but(full(p), handL=on)
    for q in (b, c):
        q["elbowL"] = (1.0, -0.35, -0.1)
        q["chest"] = (4, 10, 0)
    return keys([(0, a), (0.35, b), (0.62, c), (0.90, b), (1.17, c), (1.35, c), (1.8, a)], t)


# name: (posture at a time, seconds, does it repeat, ground speed in m/s)
CLIPS = {
    "idle": (idle, 5.0, True, 0),
    "walk": (walk, 1.08, True, 1.45),
    "run": (run, 0.72, True, 3.5),
    "stalk": (stalk, 0.92, True, 1.7),
    "crawl": (crawl, 1.7, True, 0.42),
    "kneel": (kneel, 5.0, True, 0),
    "aim": (lambda t: breathe(AIM, t, 3.0), 3.0, True, 0),
    "aimk": (lambda t: breathe(AIMK, t, 3.0), 3.0, True, 0),
    "prone": (lambda t: breathe(AIMP, t, 3.0), 3.0, True, 0),
    "fire": (lambda t: recoil(AIM, t), 0.4, False, 0),
    "firek": (lambda t: recoil(AIMK, t), 0.4, False, 0),
    "firep": (lambda t: recoil(AIMP, t), 0.4, False, 0),
    "reload": (reload_, 2.7, False, 0),
    "tube": (tube, 2.4, False, 0),
    "fall": (fall(0), 1.3, False, 0),
    "back": (fall(1), 1.2, False, 0),
    "jog": (jog, 0.80, True, 2.6),
    "shift": (shift, 0.84, True, 0),
    "drop": (through((0, READYUP), (0.26, CROUCH), (0.54, FOURS), (0.92, AIMP)), 0.92, False, 0),
    "getup": (
        through((0, AIMP), (0.40, FOURS), (0.72, CROUCH), (1.05, READYUP)),
        1.05,
        False,
        0,
    ),
    "kdrop": (through((0, AIMK), (0.32, FOURS), (0.68, AIMP)), 0.68, False, 0),
    "kget": (through((0, AIMP), (0.38, FOURS), (0.78, AIMK)), 0.78, False, 0),
    "signal": (signal, 1.8, False, 0),
}


def build(folder):
    meta, rows = {}, []
    for name, (f, secs, loop, speed) in CLIPS.items():
        n = max(2, round(secs * FPS))
        # A repeating clip's last frame is one short of its first; the others include the end.
        ts = [secs * i / (n if loop else n - 1) for i in range(n)]
        meta[name] = dict(at=len(rows), n=n, fps=round(n / secs, 3), loop=loop, speed=speed)
        rows += [pose(f(t)) for t in ts]
    a = np.array(rows, np.float32).reshape(-1)
    half = a.astype(np.float16)
    half.tofile(os.path.join(folder, "moves.bin"))
    with open(os.path.join(folder, "moves.json"), "w") as o:
        json.dump(dict(bones=len(BONES), frames=len(rows), clips=meta), o)
    print("moves", len(rows), "frames", half.nbytes // 1024, "KB")


if __name__ == "__main__":
    # The stance foot must not slide: its drift against the ground, worst of all frames.
    for name in ("walk", "run", "stalk", "jog"):
        f, T, _, v = CLIPS[name]
        i = IX["toL"]
        w = 0
        for k in range(1, 60):
            t0, t1 = T * (k - 1) / 60, T * k / 60
            duty = {"walk": 0.61, "run": 0.37, "stalk": 0.58, "jog": 0.43}[name]
            if t1 / T >= duty:
                break
            a, b = (pose(f(t))[i] @ np.append(BIND["toL"], 1) for t in (t0, t1))
            w = max(w, abs((b - a)[2] / (t1 - t0) + v), abs(a[0] - b[0]) / (t1 - t0))
        print(name, "worst slide", round(w, 3), "m/s")
