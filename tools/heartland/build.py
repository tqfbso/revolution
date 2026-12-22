#!/usr/bin/env python3
"""
Turns the survey of a real place into the Heartland battlefield (src/sim/heartland-data.ts
for the simulation, src/client/heartland-view.ts for what is only drawn).

The place is Tyn nad Vltavou in South Bohemia and the country round it, 4,096 m square,
centred on 49.223 N 14.420 E, north up, at true scale: the game's unit is two metres, so the
map is 2,048 units and a terrain cell (4 units) is 8 m.

Map data (c) OpenStreetMap contributors, Open Database Licence, through Overture Maps
(release 2026-12-16.0; see pull.py). Heights: Terrain Tiles on AWS (Mapzen terrarium).

Usage: build.py <pull.py's folder> <folder of a pull with half = 9000> <repository> [preview.png]
"""
import base64, collections, io, json, math, pickle, random, sys, os
from concurrent.futures import ThreadPoolExecutor
import numpy as np, requests, shapely, shapely.wkb
from shapely.affinity import rotate, translate
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import split, unary_union
from PIL import Image, ImageDraw
from scipy import ndimage as nd

SRC, FAR, REPO = sys.argv[1:4]
PREVIEW = sys.argv[4] if len(sys.argv) > 4 else None
LAT, LON = 49.223, 14.42
KX, KY = 111320 * math.cos(math.radians(LAT)), 111320
S = 2048            # units a side
N = 512             # cells a side
CELL = 4
WATER_M = 353.0     # the reservoir's level, metres
WATER = -0.4        # the same in the game (WATER_LEVEL)
rng = random.Random(7)

def load(folder, t): return pickle.load(open(f'{folder}/{t}.pkl', 'rb'))['tyn']
def U(g, k=1.0):
    """Degrees to units."""
    return shapely.transform(g, lambda a: np.c_[(a[:, 0] - LON) * KX / 2 + S / 2, S / 2 - (a[:, 1] - LAT) * KY / 2])
def geo(r): return U(shapely.make_valid(shapely.force_2d(shapely.wkb.loads(r['geometry']))))
def polys(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [p for q in getattr(g, 'geoms', []) for p in polys(q)]
AREA = box(0, 0, S, S)
def px(x, y): return x * S / 1500, y * S / 1500   # from the brief's picture

# ------------------------------------------------------------------ heights
def tile(lat, lon, z):
    n = 2 ** z; r = math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(r)) / math.pi) / 2 * n
def dem(half, n, z):
    cache = f'{SRC}/dem_{half}_{n}.npy'
    if os.path.exists(cache): return np.load(cache)
    dx, dy = half / KX, half / KY
    x0, y0 = tile(LAT + dy, LON - dx, z); x1, y1 = tile(LAT - dy, LON + dx, z)
    T = {}
    def g(t):
        r = requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{t[0]}/{t[1]}.png', timeout=60)
        a = np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB')).astype(float)
        T[t] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    X, Y = range(int(x0), int(x1) + 1), range(int(y0), int(y1) + 1)
    with ThreadPoolExecutor(8) as ex: list(ex.map(g, [(x, y) for x in X for y in Y]))
    W = np.block([[T[(x, y)] for x in X] for y in Y])
    u = (np.linspace(x0, x1, n) - X[0]) * 256 - .5; v = (np.linspace(y0, y1, n) - Y[0]) * 256 - .5
    e = nd.map_coordinates(W, np.meshgrid(v, u, indexing='ij'), order=1, mode='nearest')
    np.save(cache, e); return e
raw = dem(2048, N + 1, 14)
H = nd.gaussian_filter(raw, 1.6)
H = (H - WATER_M) / 2 + WATER

# ------------------------------------------------------------------ water
water = [r for r in load(SRC, 'water')]
river = unary_union([geo(r) for r in water if r['class'] == 'reservoir']).intersection(AREA.buffer(60))
ponds = [p for r in water if r['class'] in ('pond',) for p in polys(geo(r)) if p.area > 150 and AREA.contains(p)
         and p.distance(Point(*px(338, 508))) > 25]   # not the lock chamber: the bridge road runs over it
streams = [g.intersection(AREA) for g in (geo(r) for r in water if r['class'] == 'stream') if g.intersects(AREA)]
vx, vy = np.meshgrid(np.arange(N + 1) * CELL, np.arange(N + 1) * CELL)
pts = shapely.points(vx.ravel(), vy.ravel())
def sdf(g, reach):
    """Distance to the edge of g at every vertex: positive outside, negative inside."""
    near = shapely.dwithin(pts, g, reach) if hasattr(shapely, 'dwithin') else np.ones(len(pts), bool)
    d = np.full(len(pts), float(reach))
    d[near] = shapely.distance(pts[near], g)
    ins = shapely.contains(g, pts)
    d[ins] = -shapely.distance(pts[ins], g.boundary)
    return d.reshape(N + 1, N + 1)
def carve(H, d, level, depth, bank):
    """A smooth shore along the outline: the ground crosses the water's level exactly on it."""
    shore = level + np.clip(d * 0.42, -depth, bank)
    k = np.clip((d - 2) / (bank * 2.6), 0, 1); k = k * k * (3 - 2 * k)
    land = np.maximum(H, level + 0.35 + 0.05 * np.clip(d, 0, 20))
    return np.where(d < 0, shore, shore * (1 - k) + np.maximum(land, shore * 0 + level + .35) * k)
dr = sdf(river, 40)
H = carve(H, dr, WATER, 2.6, 3.2)
pond_out = []
for p in ponds:
    p = p.simplify(0.6)
    d = sdf(p, 24)
    rim = H[(d > 0) & (d < 7)]
    if len(rim) == 0: continue
    lv = float(np.percentile(rim, 12)) - 0.35
    if lv < 0.5: continue
    H = np.where(d < 24, carve(H, d, lv, 1.6, 1.4), H)
    pond_out.append((p, lv))
print('ponds', len(pond_out), 'height', H.min().round(2), H.max().round(2))

def frac(g, sub=4):
    """Share of every cell that g covers, by sampling."""
    out = np.zeros((N, N)); k = N * sub
    im = Image.new('1', (k, k), 0); dd = ImageDraw.Draw(im)
    f = lambda c: [(x * k / S, y * k / S) for x, y in c]
    for p in polys(g):
        dd.polygon(f(p.exterior.coords), fill=1)
        for i in p.interiors: dd.polygon(f(i.coords), fill=0)
    a = np.array(im).astype(float)
    return a.reshape(N, sub, N, sub).mean((1, 3))
wet = frac(river) > 0.5
pondc = frac(unary_union([p for p, _ in pond_out])) > 0.45

# ------------------------------------------------------------------ what grows and lies where
K = dict(river=0, pond=1, street=2, track=3, yard=4, field=5, meadow=6, wood=7, works=8, park=9, rail=10, grove=11)
land = []   # (kind, variant, turn 0..63, polygon) in the order they are painted
def put(kind, g, var=0, turn=0):
    for p in polys(g.intersection(AREA)):
        p = p.simplify(0.8)
        if p.is_valid and p.area > 25: land.append((K[kind], var, turn, p))
cover = collections.defaultdict(list)
for r in load(SRC, 'land_cover'): cover[r['subtype']].append(geo(r))
use = collections.defaultdict(list)
for t in ('land_use', 'land'):
    for r in load(SRC, t):
        g = geo(r)
        if g.area > 0 and g.intersects(AREA): use[r['class']].append(g)
trees_real = [geo(r) for r in load(SRC, 'land') if r['class'] == 'tree']
rows = [geo(r) for r in load(SRC, 'land') if r['class'] == 'tree_row']
def axis(p):
    """Length, width and turn (radians, of the long side) of the smallest box round p."""
    c = list(p.minimum_rotated_rectangle.exterior.coords)
    a = (c[1][0] - c[0][0], c[1][1] - c[0][1]); b = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    la, lb = math.hypot(*a), math.hypot(*b)
    if la < lb: a, la, lb = b, lb, la
    return la, lb, math.atan2(a[1], a[0]) % math.pi
def strips(p, most=52000):
    if p.area < most: return [p]
    l, w, t = axis(p); c = p.centroid
    k = rng.uniform(-0.12, 0.12) * l
    q = (c.x + math.cos(t) * k, c.y + math.sin(t) * k); s, co = math.sin(t), math.cos(t)
    e = 6000
    half = Polygon([(q[0] + s * e, q[1] - co * e), (q[0] - s * e, q[1] + co * e),
                    (q[0] - s * e + co * e, q[1] + co * e + s * e), (q[0] + s * e + co * e, q[1] - co * e + s * e)])
    return [x for g in polys(p.intersection(half)) + polys(p.difference(half)) if g.area > 60 for x in strips(g, most)]
def fields(g):
    for p in polys(g.intersection(AREA)):
        for q in strips(p):
            l, w, t = axis(q)
            # What is on it in September: stubble, ploughed, young winter crop, maize, clover.
            var = rng.choices(range(6), [30, 20, 15, 16, 10, 9])[0]
            put('field', q, var, int(round(t / math.pi * 64)) % 64)
fields(unary_union(cover['crop']))
for g in cover['shrub'] + cover['grass']: put('meadow', g)
fields(unary_union(use['farmland']))
for k in ('meadow', 'grassland'): 
    for g in use[k]: put('meadow', g, rng.randrange(3))
wood = unary_union([g for k in ('forest', 'wood') for g in use[k]] + cover['forest'])
built = unary_union(use['residential'])
wood = wood.difference(built.buffer(2)).difference(river.buffer(3))
put('wood', wood)
for g in use['residential'] + use['retail'] + use['school'] + use['garages']: put('yard', g)
for g in use['industrial'] + use['farmyard'] + use['railway']: put('works', g)
for k in ('park', 'grass', 'village_green', 'recreation_ground', 'cemetery', 'garden', 'golf_course', 'allotments', 'orchard'):
    for g in use[k]: put('park', g)
kind = np.full((N, N), K['meadow'], np.uint8)
def stamp(k, m): kind[m] = k
for k in ('field', 'meadow', 'yard', 'works', 'park', 'wood'):
    g = unary_union([p for kk, _, _, p in land if kk == K[k]]) if any(l[0] == K[k] for l in land) else None
    if g is not None: stamp(K[k], frac(g) > (0.5 if k != 'wood' else 0.45))

# ------------------------------------------------------------------ roads and rails
WIDTH = dict(secondary=4.2, tertiary=3.6, unclassified=3.0, residential=3.0, living_street=2.6, service=2.2,
             pedestrian=3.0, track=1.8, unknown=1.8, cycleway=1.2, footway=0.8, path=0.7)
CLASS = dict(secondary=0, tertiary=1, unclassified=2, residential=2, living_street=2, pedestrian=3, service=3,
             track=4, unknown=4, cycleway=5, footway=5, path=5)
roads, rails = [], []
for r in load(SRC, 'segment'):
    g = geo(r)
    for l in ([g] if g.geom_type == 'LineString' else list(getattr(g, 'geoms', []))):
        l = l.intersection(box(-30, -30, S + 30, S + 30))
        for q in ([l] if l.geom_type == 'LineString' else [x for x in getattr(l, 'geoms', []) if x.geom_type == 'LineString']):
            q = q.simplify(0.25)
            if q.length < 3: continue
            if r['subtype'] == 'rail': rails.append(q)
            elif r['subtype'] == 'road' and r['class'] in WIDTH: roads.append((CLASS[r['class']], WIDTH[r['class']], q))
def along(l, step=0.5): return shapely.line_interpolate_point(l, np.arange(0, l.length + step, step))
def lay(l, half):
    out = set()
    for o in ({0} if half < 1 else {0, -half, half}):
        q = l if o == 0 else l.offset_curve(o)
        if q.is_empty: continue
        xy = shapely.get_coordinates(along(q)) if q.geom_type == 'LineString' else np.concatenate([shapely.get_coordinates(along(x)) for x in q.geoms])
        for x, y in np.floor(xy / CELL).astype(int):
            if 0 <= x < N and 0 <= y < N: out.add((x, y))
    return out
# Tracks that are not in the survey: down to the ford and up from it.
roads.append((4, 2.4, LineString([px(1262, 1372), px(1300, 1390), px(1352, 1392), px(1378, 1398), px(1392, 1400)])))
road = np.zeros((N, N), np.uint8)
for c, w, l in sorted(roads, key=lambda r: -r[0]):
    if c == 5: continue
    for x, y in lay(l, 1.2 if c < 3 else 0.9): road[y, x] = 1 if c < 3 else 2
railc = np.zeros((N, N), bool)
for l in rails:
    for x, y in lay(l, 0.9): railc[y, x] = True

# ------------------------------------------------------------------ crossings
# Where the river can be crossed: the ends of the line (picture coordinates), cells wide, name.
CROSS = [((735, 885), (838, 745), 3, 'Main bridge'), ((666, 790), (686, 690), 2, 'Old bridge'),
         ((352, 540), (330, 415), 3, 'Lock bridge'), ((1175, 1150), (1262, 1045), 3, 'East bridge')]
FORD = ((1290, 1392), (1420, 1392), 5)
bridges, approaches = [], []
def ground(x, y):
    x = min(max(x / CELL, 0), N - .001); y = min(max(y / CELL, 0), N - .001); i, j = int(x), int(y); f, g = x - i, y - j
    return (H[j, i] * (1 - f) + H[j, i + 1] * f) * (1 - g) + (H[j + 1, i] * (1 - f) + H[j + 1, i + 1] * f) * g
for a, b, wide, name in CROSS:
    l = LineString([px(*a), px(*b)]); wetl = l.intersection(river)
    if wetl.geom_type != 'LineString': wetl = max(wetl.geoms, key=lambda q: q.length)
    s0, s1 = l.project(Point(wetl.coords[0])) - 5, l.project(Point(wetl.coords[-1])) + 5
    A, B = l.interpolate(s0), l.interpolate(s1)
    ha, hb = max(1.5, ground(*l.interpolate(s0 - 6).coords[0])), max(1.5, ground(*l.interpolate(s1 + 6).coords[0]))
    ha, hb = min(ha, 5), min(hb, 5)
    dx, dy = B.x - A.x, B.y - A.y; steep = abs(dy) > abs(dx)
    p0, p1 = (A.y, B.y) if steep else (A.x, B.x)
    lo, hi = sorted((p0, p1)); c0, c1 = math.floor(lo / CELL), math.ceil(hi / CELL)
    n = max(1, round((c1 - c0) / 2)); turn = math.atan2(dy, dx) % math.pi
    cuts = np.linspace(c0, c1, n + 1).round().astype(int)
    for k in range(n):
        u0, u1 = cuts[k] * CELL, cuts[k + 1] * CELL
        side = lambda u: (A.x + (u - A.y) * dx / dy) if steep else (A.y + (u - A.x) * dy / dx)
        e = sorted((side(u0), side(u1)))
        v0 = math.floor((e[0] - wide * CELL / 2) / CELL + .5); v1 = math.floor((e[1] + wide * CELL / 2) / CELL + .5)
        mid = (u0 + u1) / 2; t = (mid - p0) / (p1 - p0)
        c = (side(mid), mid) if steep else (mid, side(mid))
        rect = (v0, cuts[k], v1 - v0, cuts[k + 1] - cuts[k]) if steep else (cuts[k], v0, cuts[k + 1] - cuts[k], v1 - v0)
        ln = (u1 - u0) * math.hypot(dx, dy) / (abs(dy) if steep else abs(dx))
        bridges.append([*map(int, rect), ha + (hb - ha) * t, c[0], c[1], ln, wide * CELL * 0.72, turn])
        road[rect[1]:rect[1] + rect[3], rect[0]:rect[0] + rect[2]] = 1
    # The banks are raised to the deck and the road runs on over them.
    for E, F, h in ((A, B, ha), (B, A, hb)):
        ux, uy = (E.x - F.x) / math.hypot(dx, dy), (E.y - F.y) / math.hypot(dx, dy)
        s = (vx - E.x) * ux + (vy - E.y) * uy; o = np.abs((vx - E.x) * -uy + (vy - E.y) * ux)
        k = np.clip((34 - s) / 26, 0, 1) * np.clip((14 - o) / 7, 0, 1) * (s > -5); k = k * k * (3 - 2 * k)
        H = np.where((k > 0), H * (1 - k) + h * k, H)
        far = Point(E.x + ux * 70, E.y + uy * 70)
        main = [q for c, w, q in roads if c < 3]
        near = min(main, key=lambda q: q.distance(far) + 0.3 * q.distance(E))
        to = near.interpolate(near.project(Point(E.x + ux * 24, E.y + uy * 24)))
        link = LineString([(E.x, E.y), (E.x + ux * 14, E.y + uy * 14), (to.x, to.y)])
        approaches.append(link); roads.append((1, 3.6, link))
        for x, y in lay(link, 1.6): road[y, x] = 1
        # The deck itself has the road on it.
    roads.append((1, 3.4, LineString([(A.x, A.y), (B.x, B.y)])))
(a, b, wide) = FORD
fl = LineString([px(*a), px(*b)]); d = np.abs(vy - fl.coords[0][1])
inr = (vx > fl.coords[0][0]) & (vx < fl.coords[1][0])
k = np.clip((wide * 2 + 5 - d) / 5, 0, 1) * inr
bar = WATER - 0.22
H = np.where((dr < 1) & (k > 0), np.maximum(H, H * (1 - k) + bar * k), H)
lim = np.clip(np.abs(dr) * 0.16, 0, 9) + WATER + .1   # and the banks run down to it gently
H = np.where((dr >= 0) & (dr < 40) & (k > 0), H * (1 - k) + np.minimum(H, lim) * k, H)
ford = np.zeros((N, N), bool)
fy = int(fl.coords[0][1] // CELL)
ford[fy - wide // 2:fy + wide // 2 + 1, int(fl.coords[0][0] // CELL):int(fl.coords[1][0] // CELL) + 1] = True
ford &= wet

# ------------------------------------------------------------------ buildings
sty = dict(house=1, town=2, flats=3, hall=4, barn=5, church=6, civic=7, garages=8)
square = Point(*px(745, 720)); OLD = 165
raws = []
small = []
for r in load(SRC, 'building'):
    g = geo(r)
    for p in polys(g):
        if not AREA.buffer(-8).contains(p): continue
        (small if p.area < 11 else raws).append((r, p))
# Garages in a row are one long building.
for p in polys(unary_union([p.buffer(0.25, join_style=2) for _, p in small if p.area > 3]).buffer(-0.25, join_style=2)):
    raws.append((dict(garage=1, num_floors=None), p)) if p.area >= 14 else None
solo = [p for p in polys(unary_union([p.buffer(0.25, join_style=2) for _, p in small if p.area > 3]).buffer(-0.25, join_style=2)) if p.area < 14]
def rects(p, depth=0):
    """A building's outline as one to a few turned rectangles."""
    p = p.simplify(0.3); box_ = p.minimum_rotated_rectangle
    if p.area >= 0.83 * box_.area or depth >= 3 or p.area < 24: return [box_]
    l, w, t = axis(p); o = p.centroid; q = rotate(p, -t, origin=o, use_radians=True)
    x0, y0, x1, y1 = q.bounds; best = None
    for i, (a, b) in enumerate(((x0, x1), (y0, y1))):
        for v in sorted({round(c[i], 1) for c in q.exterior.coords}):
            if v - a < 2.5 or b - v < 2.5: continue
            half = [box(x0 - 1, y0 - 1, v, y1 + 1), box(v, y0 - 1, x1 + 1, y1 + 1)] if i == 0 else [box(x0 - 1, y0 - 1, x1 + 1, v), box(x0 - 1, v, x1 + 1, y1 + 1)]
            ps = [z for h in half for z in polys(q.intersection(h))]
            cost = sum((lambda b: (b[2] - b[0]) * (b[3] - b[1]))(z.bounds) for z in ps) + 4 * len(ps)
            if best is None or cost < best[0]: best = (cost, ps)
    if best is None: return [box_]
    return [m for z in best[1] if z.area > 6 for m in rects(rotate(z, t, origin=o, use_radians=True), depth + 1)]
used = wet | pondc | (road > 0) | railc | ford
used[:2] = used[-2:] = True; used[:, :2] = used[:, -2:] = True
out, sheds = [], []
def place(box_, l, w):
    """The cells of the grid that stand for this piece: the rectangle that covers it best."""
    x0, y0, x1, y1 = box_.bounds
    a, b = int(x0 // CELL) - 1, int(y0 // CELL) - 1; c, d = int(x1 // CELL) + 2, int(y1 // CELL) + 2
    a, b, c, d = max(a, 1), max(b, 1), min(c, N - 1), min(d, N - 1)
    im = Image.new('1', ((c - a) * 6, (d - b) * 6), 0)
    ImageDraw.Draw(im).polygon([((x / CELL - a) * 6, (y / CELL - b) * 6) for x, y in box_.exterior.coords], fill=1)
    cov = np.array(im).astype(float).reshape(d - b, 6, c - a, 6).mean((1, 3))
    val = np.where(used[b:d, a:c], -9.0, cov - 0.44)
    I = np.pad(val, ((1, 0), (1, 0))).cumsum(0).cumsum(1); best = (0.02, None)
    for j0 in range(d - b):
        for j1 in range(j0 + 1, d - b + 1):
            row = I[j1] - I[j0]
            for i0 in range(c - a):
                for i1 in range(i0 + 1, c - a + 1):
                    v = row[i1] - row[i0]
                    if v > best[0]: best = (v, (a + i0, b + j0, i1 - i0, j1 - j0))
    if best[1] is None:
        ok = np.where(used[b:d, a:c], 0, cov); j, i = np.unravel_index(ok.argmax(), ok.shape)
        if ok[j, i] < 0.22: return None
        best = (0, (a + int(i), b + int(j), 1, 1))
    return best[1]
lost = 0
raws.sort(key=lambda r: -r[1].area)
for r, p in raws:
    cls, area, c = r.get('class'), p.area * 4, p.centroid   # square metres
    old = c.distance(square) < OLD and not wet[int(c.y // 4), int(c.x // 4)] and dr[int(c.y // 4), int(c.x // 4)] > 0 and c.y < px(0, 790)[1]
    f = r.get('num_floors'); z = kind[int(c.y // CELL), int(c.x // CELL)]
    h = rng.random()
    if r.get('garage'): st, fl_ = 'garages', 1
    elif cls in ('church', 'chapel'): st, fl_ = 'church', 3 if area > 200 else 2
    elif cls in ('barn', 'farm_auxiliary'): st, fl_ = 'barn', 2 if area > 300 else 1
    elif cls in ('industrial', 'warehouse') or z == K['works']: st, fl_ = 'hall', 3 if area > 3000 else 2 if area > 400 else 1
    elif cls in ('civic', 'commercial', 'retail', 'hotel', 'school', 'transportation'): st, fl_ = 'civic', min(int(f or (3 if area > 700 else 2)), 4)
    elif f and f >= 4 or cls == 'apartments': st, fl_ = 'flats', min(int(f or 4), 8)
    elif old and area > 70: st, fl_ = 'town', int(f) if f and f > 1 else rng.choice((2, 2, 3))
    elif area > 900: st, fl_ = ('barn', 2) if z in (K['field'], K['meadow']) else ('hall', 2)
    elif area > 420: st, fl_ = 'civic', 2
    else: st, fl_ = 'house', 2 if h < 0.45 and area > 85 else 1
    if st != 'garages' and st != 'flats' and f and f > 1: fl_ = min(int(f), 5)
    for b_ in rects(p):
        l, w, t = axis(b_); m = b_.centroid
        if w < 1.6: continue
        off = abs(math.sin(2 * t)) / 2 * 1.42                      # 0 along an axis, 0.71 at 45 degrees
        most = max(w, 9, min(26, 4.2 / max(off, 0.01)))
        n = max(1, math.ceil(l / most - 0.15))
        for k in range(n):
            s = ((k + 0.5) / n - 0.5) * l; x, y = m.x + math.cos(t) * s, m.y + math.sin(t) * s; seg = l / n
            piece = rotate(box(x - seg / 2, y - w / 2, x + seg / 2, y + w / 2), t, origin=(x, y), use_radians=True)
            at = place(piece, seg, w)
            if at is None: lost += 1; continue
            used[at[1]:at[1] + at[3], at[0]:at[0] + at[2]] = True
            # Joined ends are drawn without a gable: bit 0 the end at -, bit 1 the end at +.
            ends = (1 if k > 0 else 0) | (2 if k < n - 1 else 0)
            out.append([*at, x, y, seg, w, t, fl_, sty[st], ends])
for p in solo:
    l, w, t = axis(p); c = p.centroid
    if w > 1.2 and not used[int(c.y // CELL), int(c.x // CELL)] and AREA.buffer(-8).contains(c): sheds.append((c.x, c.y, l, w, t))
print('buildings', len(out), 'pieces lost', lost, 'sheds', len(sheds), collections.Counter(o[10] for o in out), 'cells', used.sum())

# ------------------------------------------------------------------ cells
stamp(K['rail'], railc)
# Belts and scraps of trees narrower than five cells are no wood to a tank: groves, open to all.
wd = kind == K['wood']; core = nd.binary_dilation(nd.binary_erosion(wd, np.ones((5, 5))), np.ones((5, 5))) & wd
core = nd.binary_dilation(core, iterations=1) & wd
kind[wd & ~core] = K['grove']; print('wood', core.mean().round(3), 'grove', (wd & ~core).mean().round(3))
pondc &= road == 0
kind[road == 2] = K['track']; kind[road == 1] = K['street']
stamp(K['river'], wet); stamp(K['pond'], pondc)
wood_c = kind == K['wood']
# Woods keep off the tracks through them by one cell, so that a column can use them.
def rle(a):
    s = []; f = a.ravel(); i = 0
    while i < len(f):
        j = i
        while j < len(f) and f[j] == f[i]: j += 1
        s.append(chr(97 + f[i]) + (str(j - i) if j - i > 1 else '')); i = j
    return ''.join(s)
q = np.round(H * 32).astype(int)
def pack(q):
    """Heights as steps from the vertex to the west (from the one above at the row's start)."""
    b = bytearray()
    for j in range(q.shape[0]):
        for i in range(q.shape[1]):
            d = int(q[j, i] - (q[j, i - 1] if i else q[j - 1, 0] if j else 0))
            z = d * 2 if d >= 0 else -d * 2 - 1
            while z > 127: b.append(z & 127 | 128); z >>= 7
            b.append(z)
    return base64.b64encode(bytes(b)).decode()
R8 = lambda v: int(round(v * 8))
T = lambda t: int(round(t / math.pi * 1024)) % 1024
bl = [v for o in out for v in (*o[:4], R8(o[4]), R8(o[5]), R8(o[6]), R8(o[7]), T(o[8]), o[9], o[10], o[11])]
br = [v for o in bridges for v in (*o[:4], int(round(o[4] * 32)), R8(o[5]), R8(o[6]), R8(o[7]), R8(o[8]), T(o[9]))]
fords = [int(c) for c in np.flatnonzero(ford)]
HEAD = '''// Generated by tools/heartland/build.py. Do not edit.
// Map data (c) OpenStreetMap contributors, Open Database Licence (openstreetmap.org/copyright),
// through Overture Maps. Heights: Terrain Tiles on AWS.
/* eslint-disable */
// prettier-ignore
'''
def wrap(s): return "'" + s + "'"
open(REPO + '/src/sim/heartland-data.ts', 'w').write(HEAD + f'''/** Heights of the 513 x 513 vertices in 1/32 unit, as zigzag steps, base64 of varints. */
export const HL_HEIGHTS = {wrap(pack(q))};
/** Kinds of the 512 x 512 cells (HL_* in heartland.ts), run-length coded: a letter, then the run. */
// prettier-ignore
export const HL_CELLS = {wrap(rle(kind))};
/** Cells of the ford. */
// prettier-ignore
export const HL_FORD: readonly number[] = {json.dumps(fords, separators=(',', ':'))};
/** Twelve numbers a building: its cells (x, y, w, h), then as it stands: middle, length, width
 * (1/8 unit), turn of the long side (1024 = half a circle), storeys, style, joined ends. */
// prettier-ignore
export const HL_BUILDINGS: readonly number[] = {json.dumps(bl, separators=(',', ':'))};
/** Ten numbers a length of bridge: cells, deck height (1/32), middle, length, width (1/8), turn. */
// prettier-ignore
export const HL_BRIDGES: readonly number[] = {json.dumps(br, separators=(',', ':'))};
''')
# ------------------------------------------------------------------ what is only drawn
Q = lambda v: int(round(v * 4))
flat = lambda c: [Q(v) for xy in c for v in xy]
def line(l): return flat(l.coords)
vroads = [[c, int(round(w * 10)), *line(l.simplify(0.3))] for c, w, l in roads]
vland = [[k, v, t, *flat(p.exterior.coords[:-1])] for k, v, t, p in land]
pit = [[*flat(p.simplify(.8).exterior.coords[:-1])] for k in ('pitch',) for g in use[k] for p in polys(g) if AREA.contains(p)]
plz = [[*flat(p.exterior.coords[:-1])] for k in ('plaza', 'pedestrian') for g in use[k] for p in polys(g) if AREA.contains(p)]
vriver = [flat(p.simplify(0.4).exterior.coords[:-1]) for p in polys(river.intersection(box(-60, -60, S + 60, S + 60)))]
vponds = [[int(round(lv * 32)), *flat(p.exterior.coords[:-1])] for p, lv in pond_out]
vstream = [line(l.simplify(0.4)) for s in streams for l in ([s] if s.geom_type == 'LineString' else getattr(s, 'geoms', [])) if l.length > 4]
vrail = [line(l) for l in rails]
vtrees = [Q(v) for g in trees_real if AREA.contains(g) for v in (g.x, g.y)]
for l in rows:
    for p in shapely.get_coordinates(along(l, 5)): vtrees += [Q(p[0]), Q(p[1])]
vsheds = [v for x, y, l, w, t in sheds for v in (Q(x), Q(y), Q(l), Q(w), T(t))]
# The country round the map: 18 km across, heights and what covers it.
M = 161
fh = (nd.gaussian_filter(dem(9000, M, 11), 0.7) - WATER_M) / 2 + WATER
fk = np.full((M, M), 1, np.uint8)
im = Image.new('L', (M, M), 1); dd = ImageDraw.Draw(im); f = lambda c: [((x - S / 2) / 4500 * (M - 1) / 2 + (M - 1) / 2, (y - S / 2) / 4500 * (M - 1) / 2 + (M - 1) / 2) for x, y in c]
for sub, v in (('crop', 1), ('shrub', 2), ('grass', 2), ('forest', 3), ('urban', 4)):
    for r in load(FAR, 'land_cover'):
        if r['subtype'] == sub:
            for p in polys(geo(r)): dd.polygon(f(p.exterior.coords), fill=v)
for r in load(FAR, 'water'):
    g = geo(r)
    if g.area > 4000:
        for p in polys(g): dd.polygon(f(p.exterior.coords), fill=5)
fk = np.array(im)
open(REPO + '/src/client/heartland-view.ts', 'w').write(HEAD.replace('// prettier-ignore\n', '') + '\n'.join(
    f'/** {doc} */\n// prettier-ignore\nexport const {name}: {ty} = {val};' for doc, name, ty, val in [
    ('Land, in the order it is painted: kind, variant, turn (64 = half a circle), outline in 1/4 unit.', 'HV_LAND', 'readonly (readonly number[])[]', json.dumps(vland, separators=(',', ':'))),
    ('Roads: class (0 main .. 5 footpath), width in 1/10 unit, line in 1/4 unit.', 'HV_ROADS', 'readonly (readonly number[])[]', json.dumps(vroads, separators=(',', ':'))),
    ('Railway lines.', 'HV_RAILS', 'readonly (readonly number[])[]', json.dumps(vrail, separators=(',', ':'))),
    ('Streams.', 'HV_STREAMS', 'readonly (readonly number[])[]', json.dumps(vstream, separators=(',', ':'))),
    ('The river.', 'HV_RIVER', 'readonly (readonly number[])[]', json.dumps(vriver, separators=(',', ':'))),
    ('Ponds: level in 1/32 unit, outline.', 'HV_PONDS', 'readonly (readonly number[])[]', json.dumps(vponds, separators=(',', ':'))),
    ('Sports pitches.', 'HV_PITCHES', 'readonly (readonly number[])[]', json.dumps(pit, separators=(',', ':'))),
    ('Paved squares.', 'HV_SQUARES', 'readonly (readonly number[])[]', json.dumps(plz, separators=(',', ':'))),
    ('Single trees, x and z.', 'HV_TREES', 'readonly number[]', json.dumps(vtrees, separators=(',', ':'))),
    ('Sheds and single garages: middle, length, width, turn.', 'HV_SHEDS', 'readonly number[]', json.dumps(vsheds, separators=(',', ':'))),
    ('The country round the map: vertices a side, over 9,000 units.', 'HV_FAR_SIDE', 'number', str(M)),
    ('Its heights in 1/32 unit, packed as in the simulation.', 'HV_FAR_HEIGHTS', 'string', wrap(pack(np.round(fh * 32).astype(int)))),
    ('What covers it: b field, c meadow, d wood, e town, f water, run-length coded.', 'HV_FAR_KINDS', 'string', wrap(rle(fk)))]) + '\n')
for f in ('src/sim/heartland-data.ts', 'src/client/heartland-view.ts'): print(f, os.path.getsize(REPO + '/' + f) // 1024, 'KB')
print('bridges', len(bridges), 'roads', len(roads), 'land', len(land), 'far', fh.min().round(1), fh.max().round(1))
if PREVIEW:
    col = np.array([(70, 120, 170), (80, 130, 190), (60, 60, 64), (120, 105, 80), (190, 175, 160), (214, 190, 110), (150, 175, 95), (70, 100, 60), (170, 165, 170), (120, 160, 90), (90, 70, 60), (105, 140, 75)], float)
    im = col[kind]; gy, gx = np.gradient(H[:-1, :-1]); im *= np.clip(1 - (gx + gy) * .5, .6, 1.4)[..., None]
    for o in out:
        im[o[1]:o[1] + o[3], o[0]:o[0] + o[2]] = [(150, 60, 45), (165, 80, 40), (120, 120, 130), (90, 90, 100), (140, 90, 50), (200, 40, 160), (60, 90, 140), (110, 80, 70)][o[10] - 1]
    for o in bridges: im[o[1]:o[1] + o[3], o[0]:o[0] + o[2]] = (250, 250, 90)
    im[ford] = (250, 150, 90)
    Image.fromarray(np.clip(im, 0, 255).astype('uint8')).resize((1536, 1536), 0).save(PREVIEW)
