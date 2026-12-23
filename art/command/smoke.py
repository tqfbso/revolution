"""Smoke, blasts and fire as real fluid: a small gas simulation, photographed from the side.

Each frame is stored as how much light the cloud sends to the camera when lit from its left,
right, top, bottom, front and back, and how much it hides. The game mixes those six by where
the sun and sky are, so one set of pictures is right at any hour and from any side.
<name>_a.webp: right, left, top, cover. <name>_b.webp: bottom, front, back (heat in place of
back for fire and muzzle). Each is 8 x 8 frames.
"""

import os
import sys

import numpy as np
from numba import njit, prange
from scipy.fft import dctn, idctn

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "models", "command")


@njit(parallel=True, fastmath=True)
def sample(f, X, Y, Z):
    nx, ny, nz = f.shape
    out = np.empty_like(X)
    for i in prange(X.shape[0]):
        for j in range(X.shape[1]):
            for k in range(X.shape[2]):
                x = min(max(X[i, j, k], 0.0), nx - 1.001)
                y = min(max(Y[i, j, k], 0.0), ny - 1.001)
                z = min(max(Z[i, j, k], 0.0), nz - 1.001)
                a, b, c = int(x), int(y), int(z)
                u, v, w = x - a, y - b, z - c
                out[i, j, k] = (
                    (f[a, b, c] * (1 - u) + f[a + 1, b, c] * u) * (1 - v)
                    + (f[a, b + 1, c] * (1 - u) + f[a + 1, b + 1, c] * u) * v
                ) * (1 - w) + (
                    (f[a, b, c + 1] * (1 - u) + f[a + 1, b, c + 1] * u) * (1 - v)
                    + (f[a, b + 1, c + 1] * (1 - u) + f[a + 1, b + 1, c + 1] * u) * v
                ) * w
    return out


class Gas:
    """x across, y up, z toward the camera; the ground is y = 0."""

    def __init__(self, n, h, seed):
        self.s = (n, h, n)
        self.v = [np.zeros(self.s, np.float32) for _ in range(3)]
        self.d = np.zeros(self.s, np.float32)
        self.t = np.zeros(self.s, np.float32)
        self.g = np.meshgrid(*[np.arange(k, dtype=np.float32) for k in self.s], indexing="ij")
        self.rng = np.random.default_rng(seed)
        k = [2 - 2 * np.cos(np.pi * np.arange(q) / q) for q in self.s]
        self.lap = (k[0][:, None, None] + k[1][None, :, None] + k[2][None, None, :]).astype(np.float32)
        self.lap[0, 0, 0] = 1

    def noise(self, cells):
        c = self.rng.standard_normal((cells,) * 3).astype(np.float32)
        return sample(c, *[g / (q - 1) * (cells - 1) for g, q in zip(self.g, self.s)])

    def advect(self, f, dt, back=True):
        P = [g - dt * v for g, v in zip(self.g, self.v)]
        a = sample(f, *P)
        if not back:
            return a
        r = sample(a, *[g + dt * v for g, v in zip(self.g, self.v)])  # MacCormack, clamped
        b = a + 0.5 * (f - r)
        lo, hi = np.minimum(a, f.min()), np.maximum(a, f.max())
        return np.clip(b, lo, hi)

    def step(self, dt, lift, curl, cool, fade, drag=0.0, swell=None, top=260):
        v = self.v
        v[1] = v[1] + dt * lift * self.t
        if curl:
            g = np.gradient
            wx = g(v[2], axis=1) - g(v[1], axis=2)
            wy = g(v[0], axis=2) - g(v[2], axis=0)
            wz = g(v[1], axis=0) - g(v[0], axis=1)
            m = np.sqrt(wx * wx + wy * wy + wz * wz)
            nx, ny, nz = g(m)
            q = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-5
            nx, ny, nz = nx / q, ny / q, nz / q
            v[0] = v[0] + dt * curl * (ny * wz - nz * wy)
            v[1] = v[1] + dt * curl * (nz * wx - nx * wz)
            v[2] = v[2] + dt * curl * (nx * wy - ny * wx)
        nv = [self.advect(np.clip(a, -top, top).astype(np.float32), dt, False) for a in v]
        self.d = np.maximum(self.advect(self.d, dt), 0) * np.exp(-fade * dt)
        self.t = np.maximum(self.advect(self.t, dt), 0) * np.exp(-cool * dt)
        k = np.exp(-drag * dt)
        # The pressure that makes the flow fit itself: each component sits on its cell's far
        # face, and nothing crosses the walls or the ground.
        div = np.zeros(self.s, np.float32)
        for ax in range(3):
            nv[ax] = nv[ax] * k
            far = [slice(None)] * 3
            far[ax] = -1
            nv[ax][tuple(far)] = 0
            first = [slice(None)] * 3
            first[ax] = slice(0, 1)
            div += np.diff(nv[ax], axis=ax, prepend=np.zeros_like(nv[ax][tuple(first)]))
        if swell is not None:  # gas appearing: the burst itself
            div -= swell
        q = -dctn(div, workers=2) / self.lap
        q[0, 0, 0] = 0
        p = idctn(q, workers=2).astype(np.float32)
        for ax in range(3):
            last = [slice(None)] * 3
            last[ax] = slice(-1, None)
            nv[ax] -= np.diff(p, axis=ax, append=p[tuple(last)])
        self.v = nv


def photo(d, heat, k, size, pad):
    """Six lights and the cover, looking along -z."""
    d = np.pad(d, ((pad, pad), (0, 0), (0, 0)))
    heat = np.pad(heat, ((pad, pad), (0, 0), (0, 0)))
    tau = d * k

    def shade(axis, flip, s):  # light left after coming in along an axis
        a = np.flip(tau, axis) if flip else tau
        c = np.cumsum(a, axis) - 0.5 * a
        c = np.flip(c, axis) if flip else c
        return 0.75 * np.exp(-c * s) + 0.25 * np.exp(-c * s * 0.22)  # and some scattered on

    s = 0.5
    front = np.flip(np.cumsum(np.flip(tau, 2), 2), 2) - 0.5 * tau
    see = np.exp(-front) * (1 - np.exp(-tau))
    al = 1 - np.exp(-tau.sum(2))
    L = [shade(0, True, s), shade(0, False, s), shade(1, True, s), shade(1, False, s * 1.3), shade(2, True, s), shade(2, False, s)]
    ims = [(see * q).sum(2) / np.maximum(al, 1e-4) for q in L]
    hot = (see * np.minimum(heat, 1)).sum(2) / np.maximum(al, 1e-4)
    from scipy.ndimage import zoom

    out = []
    for im in ims + [al, hot]:
        z = zoom(im, (size / im.shape[0], size / im.shape[1]), order=1)
        out.append(np.clip(z.T[::-1], 0, 1))
    return out


def sheet(name, frames, fire=False):
    from PIL import Image

    n = 8
    s = frames[0][0].shape[0]
    A = np.zeros((n * s, n * s, 4))
    B = np.zeros((n * s, n * s, 3))
    e = np.linspace(0, 1, s)
    edge = np.minimum(np.minimum(e, 1 - e) * 14, 1)
    mask = edge[None, :] * np.minimum((1 - e) * 1.0 + 1, 1)[:, None] * np.minimum(e * 14, 1)[:, None]
    for i, f in enumerate(frames[: n * n]):
        r, c = divmod(i, n)
        w = (slice(r * s, r * s + s), slice(c * s, c * s + s))
        r_, l_, t_, b_, f_, k_, al, hot = f
        A[w] = np.stack([r_, l_, t_, al * mask], -1)
        B[w] = np.stack([b_, f_, hot if fire else k_], -1)
    q = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(q(A)).save(f"{OUT}/{name}_a.webp", quality=84, method=6, exact=True)
    Image.fromarray(q(B)).save(f"{OUT}/{name}_b.webp", quality=84, method=6)
    return A, B


def blast(n=88, seed=3):
    """A shell bursting on wet ground: a crown of earth thrown up and out, then dust rolling."""
    g = Gas(n, n, seed)
    x, y, z = g.g
    c = n / 2
    dx, dz = x - c, z - c
    k = 1 + 0.28 * g.noise(8) + 0.40 * g.noise(18) + 0.3 * g.noise(30)
    r = np.sqrt(dx * dx + dz * dz + (y * 0.8) ** 2) / np.clip(k, 0.45, 1.9)
    core = np.clip(1.6 - r / (n * 0.075), 0, 1).astype(np.float32)
    ang = np.arctan2(dz, dx)
    lobes = np.zeros_like(ang)
    for i in range(2, 9):
        lobes += np.sin(ang * i + g.rng.uniform(0, 6.3)) * g.rng.uniform(0.3, 0.8)
    push = np.exp(-((r / (n * 0.10)) ** 2)) * np.clip(1 + 0.9 * lobes, 0.0, 3)
    rh = np.sqrt(dx * dx + dz * dz) + 1e-3
    g.v = [(110 * push * dx / rh).astype(np.float32), (230 * push * np.clip(1.3 - rh / (n * 0.12), 0.1, 1.3)).astype(np.float32), (110 * push * dz / rh).astype(np.float32)]
    g.d = core * 2.4
    g.t = core * 1.0
    swell = (np.exp(-((r / (n * 0.075)) ** 2)) * np.clip(1 + 0.8 * g.noise(10), 0.1, 3)).astype(np.float32)
    out, t = [], 0.0
    for f in range(64):
        # Fast at first, then slower: the frames are spread as t^1.6 over about 4.5 seconds.
        a, b = (4.5 * (q / 64) ** 1.6 for q in (f, f + 1))
        m = max(1, int(np.ceil((b - a) / (0.012 if a < 0.3 else 0.04))))
        for _ in range(m):
            q = (b - a) / m
            t += q
            g.step(q, 22.0, 5.0, 0.5, 0.10, 0.8, swell * 110 * np.exp(-t * 6))
        fade = 1 - max(0, (f - 36) / 28) ** 1.4
        out.append(photo(g.d * fade, g.t, 0.30, 128, 0))
    return out


def puff(n=80, seed=8):
    """A billow that unrolls and thins: the piece every other smoke in the game is made of."""
    g = Gas(n, n, seed)
    x, y, z = g.g
    c = n / 2
    r = np.sqrt((x - c) ** 2 + (z - c) ** 2 + (y - c * 0.72) ** 2)
    k = 1 + 0.18 * g.noise(6) + 0.28 * g.noise(15) + 0.25 * g.noise(28)
    g.d = np.clip(1.4 - r / (n * 0.15 * np.clip(k, 0.45, 1.6)), 0, 1).astype(np.float32) * 1.5
    g.t = g.d * 0.8
    g.v = [(a * 9).astype(np.float32) for a in (g.noise(13), g.noise(13), g.noise(13))]
    spread = np.exp(-((r / (n * 0.25)) ** 2))
    for i, q in enumerate((x - c, y - c * 0.72, z - c)):
        g.v[i] = (g.v[i] + spread * q * 0.10).astype(np.float32)
    sw = (np.exp(-((r / (n * 0.13)) ** 2)) * 1.1).astype(np.float32)
    out = []
    for f in range(64):
        for _ in range(2):
            g.step(0.07, 4.0, 2.6, 0.25, 0.05, 0.15, sw * np.exp(-f / 24))
        d = g.d
        # keep it in the frame: the billow is followed as it climbs
        cy = (d.sum((0, 2)) * np.arange(n)).sum() / max(d.sum(), 1e-3)
        roll = int(round(cy - n * 0.48))
        e = np.zeros_like(d)
        if roll >= 0:
            e[:, : n - roll] = d[:, roll:]
        else:
            e[:, -roll:] = d[:, : n + roll]
        out.append(photo(e, g.t, 0.24, 128, 0))
    return out


def fire(n=56, h=84, seed=5):
    """Flames from a burning thing, a repeating second and a half."""
    g = Gas(n, h, seed)
    x, y, z = g.g
    c = n / 2
    base = np.clip(1.3 - np.sqrt((x - c) ** 2 + (z - c) ** 2) / (n * 0.20), 0, 1) * (y < 5)
    frames = []
    for f in range(100):
        jig = 0.55 + 0.6 * (g.noise(6) > 0.1)
        g.t = np.maximum(g.t, (base * jig).astype(np.float32) * 1.5)
        g.d = np.maximum(g.d, (base * jig).astype(np.float32))
        for _ in range(2):
            g.step(0.05, 62, 4.5, 2.3, 2.6, 0.4)
        if f >= 28:
            frames.append((g.d.copy(), g.t.copy()))
    out = []
    for i in range(64):  # the end runs into the beginning
        d, t = frames[i]
        if i >= 56:
            k = (i - 56) / 8
            d, t = d * (1 - k) + frames[i - 56][0] * k, t * (1 - k) + frames[i - 56][1] * k
        out.append(photo(d, t * 1.3, 0.55, 128, (h - n) // 2))
    return out


def muzzle(n=104, h=80, seed=11):
    """A tank gun going off, the barrel pointing right from the left edge: a ball of burning
    powder gas driven out in a jet, which cools to smoke, stalls in the air and rolls up."""
    g = Gas(n, h, seed)
    x, y, z = g.g
    c, m, w = n / 2, n * 0.13, h / 2
    rr = np.sqrt((y - w) ** 2 + (z - c) ** 2)
    rough = np.clip(1 + 0.55 * g.noise(9) + 0.65 * g.noise(22), 0.0, 2.6)
    # The gas leaves in a cone, ragged at the rim, and spreads as fast sideways as the air lets it.
    ax = np.clip((x - m) / 12, 0, 1)
    cone = np.exp(-((rr / (3 + 7 * ax)) ** 2)) * np.clip((x - m) / 3, 0, 1) * np.clip((m + 15 - x) / 6, 0, 1)
    ball = np.exp(-(((x - m - 7) ** 2 + rr * rr) / 8.0**2))
    # Eddies of two sizes that tear the jet apart, so its head is not one clean mushroom.
    eddy = [[(0.8 * g.noise(9) + g.noise(19)).astype(np.float32) for _ in range(3)] for _ in range(3)]
    out, t = [], 0.0
    for f in range(64):
        a, b = (3.6 * (q / 64) ** 2.0 for q in (f, f + 1))
        k = max(1, int(np.ceil((b - a) / (0.005 if a < 0.12 else 0.04))))
        for _ in range(k):
            dt = (b - a) / k
            t += dt
            on = np.exp(-t / 0.035)
            puffed = None
            if on > 0.02:
                e = min(1, dt * 60) * on
                g.v[0] += ((cone * rough * 620 - g.v[0]) * cone * e).astype(np.float32)
                g.v[1] += ((y - w) / 9 * 130 * cone * ax * rough * e).astype(np.float32)
                g.v[2] += ((z - c) / 9 * 130 * cone * ax * rough * e).astype(np.float32)
                g.d += (dt * on * 95 * (cone + ball * 0.5) * rough).astype(np.float32)
                g.t += (dt * on * 130 * (cone + ball * 0.6) * rough).astype(np.float32)
                puffed = (ball * rough * 125 * on).astype(np.float32)
            if 0.008 < t < 0.7:
                q = eddy[int(t * 14) % 3]
                k_ = dt * 5200 * np.exp(-t / 0.11) * np.minimum(g.d * 1.2, 1)
                for i in range(3):
                    g.v[i] += (k_ * q[i]).astype(np.float32)
            g.step(dt, 5.0, 6.0 if t > 0.03 else 2.0, 9.0 if t < 0.5 else 2.0, 0.12, 1.5, puffed, 900)
        fade = 1 - max(0, (f - 38) / 26) ** 1.3
        pad = ((0, 0), ((n - h) // 2,) * 2, (0, 0))
        out.append(photo(np.pad(g.d * fade, pad), np.pad(g.t, pad), 0.17, 128, 0))
    return out


def skirt(n=112, h=26, seed=4):
    """What the same shot does to the ground: the blast slaps down ahead of the hull and drives a
    low sheet of dust outward. Seen from straight above, the barrel pointing right."""
    from scipy.ndimage import gaussian_filter

    g = Gas(n, h, seed)
    x, y, z = g.g
    c, m = n / 2, n * 0.42
    dx, dz = x - m, z - c
    r = np.sqrt(dx * dx + dz * dz) + 1e-3
    ang = np.arctan2(dz, dx)
    lobes = np.ones_like(ang)
    for i in range(5, 40):  # many fine rays, not a few fat ones
        lobes += np.sin(ang * i + g.rng.uniform(0, 6.3)) * g.rng.uniform(0.03, 0.15)
    lobes = np.clip(lobes * (1 + 0.3 * np.cos(ang)), 0.2, 2.2)
    push = np.exp(-((r / 17) ** 2)) * np.exp(-y / 6) * lobes * np.clip(1 + 0.5 * g.noise(30), 0.1, 2.2)
    g.v = [(360 * push * q / r).astype(np.float32) for q in (dx, dx * 0, dz)]
    loose = np.clip(0.7 + 0.5 * g.noise(9) + 0.6 * g.noise(34), 0.03, 2.2) * np.exp(-y / 2.4)
    eddy = [[(0.7 * g.noise(11) + g.noise(24)).astype(np.float32) for _ in range(3)] for _ in range(3)]
    out, t = [], 0.0
    for f in range(64):
        a, b = (4.2 * (q / 64) ** 1.7 for q in (f, f + 1))
        k = max(1, int(np.ceil((b - a) / (0.006 if a < 0.25 else 0.04))))
        for _ in range(k):
            dt = (b - a) / k
            t += dt
            wind = np.sqrt(g.v[0] ** 2 + g.v[2] ** 2)
            g.d += (dt * 0.55 * np.clip(wind - 5, 0, 60) * loose * np.exp(-t * 2.5)).astype(np.float32)
            g.t = np.maximum(g.t, g.d * 0.6)
            q = eddy[int(t * 9) % 3]
            k_ = dt * 620 * np.exp(-t / 0.4) * np.minimum(g.d, 1)
            for i in range(3):
                g.v[i] += (k_ * q[i]).astype(np.float32)
            g.step(dt, 9.0, 7.0, 0.6, 0.16, 1.5, None, 420)
        fade = 1 - max(0, (f - 26) / 38) ** 1.2
        soft = gaussian_filter(g.d, 0.5 + f / 64 * 1.6)
        out.append(photo((soft * fade).transpose(0, 2, 1), g.t.transpose(0, 2, 1), 0.13, 128, 0))
    return out


ALL = dict(blast=blast, puff=puff, fire=fire, muzzle=muzzle, skirt=skirt)
HOT = ("fire", "muzzle")


def main(names):
    os.makedirs(OUT, exist_ok=True)
    for q in names or ALL:
        A, B = sheet(q, ALL[q](), q in HOT)
        print("smoke", q, round(os.path.getsize(f"{OUT}/{q}_a.webp") / 1024), round(os.path.getsize(f"{OUT}/{q}_b.webp") / 1024), "KB")
        if os.environ.get("PROOF"):
            from PIL import Image

            sun = np.array([1.0, 0.93, 0.82])
            sky = np.array([0.45, 0.52, 0.62])
            tint = dict(blast=[0.36, 0.30, 0.24], puff=[0.75, 0.75, 0.76], fire=[0.2, 0.2, 0.2], muzzle=[0.6, 0.6, 0.6], skirt=[0.42, 0.37, 0.3])[q]
            lit = A[..., 0:1] * sun * 1.3 + A[..., 2:3] * sky * 0.9 + B[..., 1:2] * sky * 0.35 + 0.1
            c = lit * np.array(tint)
            if q in HOT:
                h = B[..., 2:3]
                hot = np.concatenate([h * 3.2, h**2 * 2.2, h**4 * 1.2], -1) + 0.05
                k = np.clip((h - 0.04) / 0.36, 0, 1)
                c = c * (1 - k) + hot * k
            bg = np.array([0.55, 0.58, 0.60])
            im = c * A[..., 3:4] + bg * (1 - A[..., 3:4])
            Image.fromarray((np.clip(im, 0, 1) ** (1 / 1.3) * 255).astype(np.uint8)).save(f"/tmp/{q}.png")


if __name__ == "__main__":
    main(sys.argv[1:])
