"""Fits the numbers in src/command/skylight.ts to the sky over the river.

    python3 tools/front/skylight.py

One set for bare earth, one for snow. It blurs the sky as a surface of each roughness would, and finds the sums that come nearest.
Needs numpy.
"""

import numpy as np

SUN = np.array([0.74, 0.43, 0.52])  # as in src/command/light.ts
SUN /= np.linalg.norm(SUN)
ZENITH, RIM = np.array([0.5, 0.58, 0.68]), np.array([0.78, 0.8, 0.82])
GROUNDS = {"bare": np.array([0.11, 0.1, 0.085]), "snow": np.array([0.25, 0.27, 0.3])}
GLOW = np.array([1.5, 1.2, 0.85])


def sky(d, earth):
    y = d[..., 1]
    above = RIM + (ZENITH - RIM) * np.sqrt(np.maximum(y, 0))[..., None]
    below = RIM / 2 + (earth - RIM / 2) * np.minimum(1, -y * 6)[..., None]
    return np.where((y > 0)[..., None], above, below) + np.maximum(0, d @ SUN)[..., None] ** 6 * GLOW


def seen(normals, rough, earth, n=6000):
    a2 = rough**4
    u, v = (np.arange(n) + 0.5) / n, (np.arange(n) * 0.61803398875) % 1
    ct = np.sqrt((1 - u) / (1 + (a2 - 1) * u))
    st, ph = np.sqrt(1 - ct * ct), 2 * np.pi * v
    h = np.stack([st * np.cos(ph), st * np.sin(ph), ct], -1)
    l = 2 * h[:, 2:3] * h - np.array([0, 0, 1])
    w = np.maximum(l[:, 2], 0)
    out = []
    for nn in normals:
        t = np.cross([0, 0, 1] if abs(nn[2]) < 0.9 else [1, 0, 0], nn)
        t /= np.linalg.norm(t)
        d = l[:, :1] * t + l[:, 1:2] * np.cross(nn, t) + l[:, 2:] * nn
        out.append((sky(d, earth) * w[:, None]).sum(0) / w.sum())
    return np.array(out)


normals = np.random.default_rng(1).normal(size=(500, 3))
normals /= np.linalg.norm(normals, axis=1, keepdims=True)
y, s = normals[:, 1], normals @ SUN
sums = np.stack([np.ones_like(y), y, y * y, s, s * s, np.maximum(s, 0) ** 4, y**3], -1)
for ground, earth in GROUNDS.items():
    for name, rough, k in (("matt", 1.0, 5), ("dull", 0.5, 7)):
        want = seen(normals, rough, earth)
        got, *_ = np.linalg.lstsq(sums[:, :k], want, rcond=None)
        off = np.sqrt(((sums[:, :k] @ got - want) ** 2).mean())
        print(ground, name, f"off by {off:.4f}")
        print(np.array2string(got.round(4), separator=", "))
