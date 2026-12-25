#!/usr/bin/env python3
"""
Surveys a real place for a map of the battle: 4,096 m square, north up, at true scale. Writes the
file src/command/town.ts opens; run tools/command/field.ts on it afterwards.

Map data (c) OpenStreetMap contributors, Open Database Licence, through Overture Maps (release
2026-12-16.0). Heights: Terrain Tiles on AWS.

    pip install numpy scipy pillow shapely pyarrow fsspec aiohttp requests
    tools/command/survey.py <place> <folder to keep the downloads in> [preview.png]

A survey unit is two metres, as in Brodna's file: 2,048 units a side, cells of 4 units.
"""
import base64, collections, concurrent.futures as cf, io, json, math, os, pickle, random, re, sys
import fsspec, numpy as np, pyarrow.compute as pc, pyarrow.parquet as pq, requests, shapely, shapely.wkb
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from shapely.affinity import rotate
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

PLACES = {
    # Lipnice nad Sazavou in the Czech highlands. `level`: metres above the sea that are nought here,
    # set so that all of it lies well over the water (which this place has only in ponds).
    'strazna': dict(lat=49.6145, lon=15.4135, level=425.0, seed=7,
                    # The castle's rock, which the height data has worn smooth: middle, height, spread, in metres.
                    mound=(-15, 48, 7.0, 48.0), heart=[-20, 90, 430],
                    # Its towers: a point in the building, a make of src/command/looks.ts, how high to
                    # the battlements, and length and width where the survey's outline is no tower.
                    towers=[(8, 88, 'keep', 30, 19, 15), (-27, 24, 'keep', 22), (-40, 61, 'round', 17)],
                    # What else is to look like something: a point in or by the building, and the make.
                    looks=[(-14, 73, 'palace'), (-49, 84, 'palace'), (0, 20, 'palace'), (-15, 29, 'palace'), (-71, 64, 'palace'),
                           (2, -31, 'palace'), (-82, 93, 'townhall')]),
}
NAME, KEEP = sys.argv[1:3]
PREVIEW = sys.argv[3] if len(sys.argv) > 3 else None
P = PLACES[NAME]
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LAT, LON = P['lat'], P['lon']
KX, KY = 111320 * math.cos(math.radians(LAT)), 111320
S, N, CELL = 2048, 512, 4
rng = random.Random(P['seed'])
os.makedirs(f'{KEEP}/{NAME}', exist_ok=True)

# ------------------------------------------------------------------ what is fetched
HOST = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
REL = 'release/2026-12-16.0/'
HALF = 2450
SPAN = (LON - HALF / KX, LAT - HALF / KY, LON + HALF / KX, LAT + HALF / KY)
def kept(name, make):
    fn = f'{KEEP}/{NAME}/{name}.pkl'
    if not os.path.exists(fn):
        got = make()
        with open(fn, 'wb') as f: pickle.dump(got, f)
    with open(fn, 'rb') as f: return pickle.load(f)
def pull(theme, typ, cols):
    keys, tok = [], None
    while True:
        q = {'list-type': 2, 'prefix': f'{REL}theme={theme}/type={typ}/', **({'continuation-token': tok} if tok else {})}
        t = requests.get(HOST, params=q, timeout=60).text
        keys += re.findall(r'<Key>([^<]+\.parquet)</Key>', t)
        m = re.search(r'<NextContinuationToken>([^<]+)<', t)
        if not m: break
        tok = m.group(1)
    def groups(key):
        """The parts of a file that touch the area, by its footer."""
        r = requests.get(HOST + key, headers={'Range': 'bytes=-8'}, timeout=60)
        n = int.from_bytes(r.content[:4], 'little')
        r = requests.get(HOST + key, headers={'Range': f'bytes=-{n + 8}'}, timeout=120)
        md = pq.ParquetFile(io.BytesIO(r.content)).metadata
        names = [md.schema.column(i).path for i in range(md.num_columns)]
        ix = [names.index('bbox.' + a) for a in ('xmin', 'xmax', 'ymin', 'ymax')]
        out = []
        for g in range(md.num_row_groups):
            s = [md.row_group(g).column(i).statistics for i in ix]
            if s[0].min <= SPAN[2] and s[1].max >= SPAN[0] and s[2].min <= SPAN[3] and s[3].max >= SPAN[1]: out.append((key, g))
        return out
    with cf.ThreadPoolExecutor(24) as ex: need = [x for l in ex.map(groups, keys) for x in l]
    fs = fsspec.filesystem('https', block_size=2 ** 20)
    rows = []
    for key, g in need:
        with fs.open(HOST + key) as f:
            pf = pq.ParquetFile(f, pre_buffer=True)
            have = set(pf.schema_arrow.names)
            t = pf.read_row_group(g, columns=[c for c in cols if c in have] + ['bbox'])
        b = t['bbox'].combine_chunks()
        m = pc.and_(pc.and_(pc.less_equal(b.field('xmin'), SPAN[2]), pc.greater_equal(b.field('xmax'), SPAN[0])),
                    pc.and_(pc.less_equal(b.field('ymin'), SPAN[3]), pc.greater_equal(b.field('ymax'), SPAN[1])))
        rows += t.filter(m).to_pylist()
    return rows
def load(typ):
    theme = dict(building='buildings', segment='transportation').get(typ, 'base')
    cols = ['geometry', 'subtype', 'class', 'names'] + (['num_floors'] if typ == 'building' else [])
    return kept(typ, lambda: pull(theme, typ, cols))

def tile(lat, lon, z):
    n = 2 ** z; r = math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(r)) / math.pi) / 2 * n
def dem(half, n, z):
    def make():
        x0, y0 = tile(LAT + half / KY, LON - half / KX, z); x1, y1 = tile(LAT - half / KY, LON + half / KX, z)
        T = {}
        def g(t):
            r = requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{t[0]}/{t[1]}.png', timeout=60)
            a = np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB')).astype(float)
            T[t] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        X, Y = range(int(x0), int(x1) + 1), range(int(y0), int(y1) + 1)
        with cf.ThreadPoolExecutor(8) as ex: list(ex.map(g, [(x, y) for x in X for y in Y]))
        W = np.block([[T[(x, y)] for x in X] for y in Y])
        u = (np.linspace(x0, x1, n) - X[0]) * 256 - .5; v = (np.linspace(y0, y1, n) - Y[0]) * 256 - .5
        return nd.map_coordinates(W, np.meshgrid(v, u, indexing='ij'), order=1, mode='nearest')
    return kept(f'dem_{half}_{n}', make)

def U(g):
    """Degrees to units."""
    return shapely.transform(g, lambda a: np.c_[(a[:, 0] - LON) * KX / 2 + S / 2, S / 2 - (a[:, 1] - LAT) * KY / 2])
def geo(r): return U(shapely.make_valid(shapely.force_2d(shapely.wkb.loads(r['geometry']))))
def polys(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [p for q in getattr(g, 'geoms', []) for p in polys(q)]
def lines(g):
    if g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    return [p for q in getattr(g, 'geoms', []) for p in lines(q)]
AREA = box(0, 0, S, S)

# ------------------------------------------------------------------ heights and ponds
H = nd.gaussian_filter(dem(2048, N + 1, 14), 1.4)
H = (H - P['level']) / 2
vx, vy = np.meshgrid(np.arange(N + 1) * CELL, np.arange(N + 1) * CELL)
pts = shapely.points(vx.ravel(), vy.ravel())
def sdf(g, reach):
    """Distance to the edge of g at every vertex: positive outside, negative inside."""
    near = shapely.dwithin(pts, g, reach)
    d = np.full(len(pts), float(reach))
    d[near] = shapely.distance(pts[near], g)
    ins = shapely.contains(g, pts)
    d[ins] = -shapely.distance(pts[ins], g.boundary)
    return d.reshape(N + 1, N + 1)
mx, mz, mh, mr = P['mound']
H += mh / 2 * np.exp(-(((vx - S / 2) * 2 - mx) ** 2 + ((vy - S / 2) * 2 - mz) ** 2) / (2 * mr ** 2))
ponds = []
wet = [p.simplify(0.6) for r in load('water') if r['class'] != 'swimming_pool' for p in polys(geo(r)) if p.area > 90 and AREA.contains(p)]
for p in polys(unary_union(wet)):
    d = sdf(p, 24)
    rim = H[(d > 0) & (d < 7)]
    if len(rim) == 0: continue
    lv = float(np.percentile(rim, 12)) - 0.35
    shore = lv + np.clip(d * 0.42, -1.6, 1.4)
    k = np.clip((d - 2) / 3.6, 0, 1); k = k * k * (3 - 2 * k)
    land = np.maximum(np.maximum(H, lv + 0.35 + 0.05 * np.clip(d, 0, 20)), lv + 0.35)
    H = np.where(d < 24, np.where(d < 0, shore, shore * (1 - k) + land * k), H)
    ponds.append((p, lv))
print('ponds', len(ponds), 'metres', (H.min() * 2).round(1), (H.max() * 2).round(1))
assert H.min() * 2 > 3, 'raise the ground: `level` is too high'

def frac(g, sub=4):
    """Share of every cell that g covers, by sampling."""
    k = N * sub
    im = Image.new('1', (k, k), 0); dd = ImageDraw.Draw(im)
    f = lambda c: [(x * k / S, y * k / S) for x, y in c]
    for p in polys(g):
        dd.polygon(f(p.exterior.coords), fill=1)
        for i in p.interiors: dd.polygon(f(i.coords), fill=0)
    return np.array(im).astype(float).reshape(N, sub, N, sub).mean((1, 3))
pondc = frac(unary_union([p for p, _ in ponds])) > 0.45

# ------------------------------------------------------------------ what grows and lies where
K = dict(river=0, pond=1, street=2, track=3, yard=4, field=5, meadow=6, wood=7, works=8, park=9, rail=10, grove=11)
land = []   # (kind, variant, turn 0..63, polygon) in the order they are painted
def put(kind, g, var=0, turn=0):
    for p in polys(g.intersection(AREA)):
        # A clearing is cut out by a slit: the file knows outlines only.
        for q in ([p] if not p.interiors else unhole(p)):
            q = q.simplify(0.8)
            if q.is_valid and q.area > 25: land.append((K[kind], var, turn, q))
def unhole(p):
    if not [i for i in p.interiors if Polygon(i).area > 40]: return [Polygon(p.exterior)]
    x0, y0, x1, y1 = p.bounds; i = max(p.interiors, key=lambda r: Polygon(r).area); c = Polygon(i).centroid
    half = (box(x0, y0, c.x, y1), box(c.x, y0, x1, y1)) if x1 - x0 > y1 - y0 else (box(x0, y0, x1, c.y), box(x0, c.y, x1, y1))
    return [r for h in half for q in polys(p.intersection(h)) for r in unhole(q)]
use = collections.defaultdict(list)
for t in ('land_use', 'land'):
    for r in load(t):
        g = geo(r)
        if g.area > 0 and g.intersects(AREA): use[r['class']].append(g)
def axis(p):
    """Length, width and turn (radians, of the long side) of the smallest box round p."""
    c = list(p.minimum_rotated_rectangle.exterior.coords)
    a = (c[1][0] - c[0][0], c[1][1] - c[0][1]); b = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    la, lb = math.hypot(*a), math.hypot(*b)
    if la < lb: a, la, lb = b, lb, la
    return la, lb, math.atan2(a[1], a[0]) % math.pi
def strips(p, most=26000):
    if p.area < most: return [p]
    l, w, t = axis(p); c = p.centroid
    k = rng.uniform(-0.12, 0.12) * l; e = 6000; s, co = math.sin(t), math.cos(t)
    q = (c.x + co * k, c.y + s * k)
    half = Polygon([(q[0] + s * e, q[1] - co * e), (q[0] - s * e, q[1] + co * e),
                    (q[0] - s * e + co * e, q[1] + co * e + s * e), (q[0] + s * e + co * e, q[1] - co * e + s * e)])
    return [x for g in polys(p.intersection(half)) + polys(p.difference(half)) if g.area > 60 for x in strips(g, most)]
def fields(g):
    for p in polys(g.intersection(AREA)):
        for q in strips(p):
            t = axis(q)[2]
            put('field', q, rng.choices(range(6), [30, 30, 10, 20, 5, 5])[0], int(round(t / math.pi * 64)) % 64)
fields(unary_union(use['farmland']))
for k in ('meadow', 'grassland'):
    for g in use[k]: put('meadow', g, rng.randrange(3))
built = unary_union(use['residential'])
wood = unary_union([g for k in ('forest', 'wood') for g in use[k]])
scrub = unary_union(use['scrub']).difference(built.buffer(2)).difference(wood)
for g in use['residential'] + use['school'] + use['garages']: put('yard', g)
for g in use['industrial'] + use['farmyard'] + use['railway'] + use['quarry']: put('works', g)
for k in ('park', 'grass', 'village_green', 'recreation_ground', 'cemetery', 'grave_yard', 'garden', 'allotments', 'orchard', 'playground', 'pitch'):
    for g in use[k]: put('park', g)
# A wood inside the village counts as wood.
put('grove', scrub); put('wood', wood)
kind = np.full((N, N), K['meadow'], np.uint8)
for k in ('field', 'meadow', 'yard', 'works', 'park', 'grove', 'wood'):
    l = [p for kk, _, _, p in land if kk == K[k]]
    if l: kind[frac(unary_union(l)) > (0.45 if k == 'wood' else 0.5)] = K[k]

# ------------------------------------------------------------------ roads and rails
WIDTH = dict(secondary=4.2, tertiary=3.4, unclassified=2.8, residential=2.8, living_street=2.6, service=2.2,
             pedestrian=3.0, track=1.7, unknown=1.7, cycleway=1.2, footway=0.8, path=0.7, steps=0.8)
CLASS = dict(secondary=0, tertiary=1, unclassified=2, residential=2, living_street=2, pedestrian=3, service=3,
             track=4, unknown=4, cycleway=5, footway=5, path=5, steps=5)
roads, rails = [], []
for r in load('segment'):
    for q in lines(geo(r).intersection(box(-30, -30, S + 30, S + 30))):
        q = q.simplify(0.25)
        if q.length < 3: continue
        if r['subtype'] == 'rail': rails.append(q)
        elif r['subtype'] == 'road' and r['class'] in WIDTH: roads.append((CLASS[r['class']], WIDTH[r['class']], q))
def along(l, step=0.5): return shapely.line_interpolate_point(l, np.arange(0, l.length + step, step))
road = np.zeros((N, N), np.uint8)
for c, w, l in sorted(roads, key=lambda r: -r[0]):
    if c == 5: continue
    for x, y in np.floor(shapely.get_coordinates(along(l)) / CELL).astype(int):
        if 0 <= x < N and 0 <= y < N: road[y, x] = 1 if c < 3 else 2
kind[(road == 2)] = K['track']; kind[road == 1] = K['street']; kind[pondc & (road == 0)] = K['pond']

# ------------------------------------------------------------------ buildings
STYLE = dict(house=1, town=2, flats=3, hall=4, barn=5, church=6, civic=7, garages=8)
def rects(p, depth=0):
    """A building's outline as one to a few turned rectangles."""
    p = p.simplify(0.3); b = p.minimum_rotated_rectangle
    if p.area >= 0.83 * b.area or depth >= 3 or p.area < 24: return [b]
    l, w, t = axis(p); o = p.centroid; q = rotate(p, -t, origin=o, use_radians=True)
    x0, y0, x1, y1 = q.bounds; best = None
    for i, (a, z) in enumerate(((x0, x1), (y0, y1))):
        for v in sorted({round(c[i], 1) for c in q.exterior.coords}):
            if v - a < 2.5 or z - v < 2.5: continue
            half = [box(x0 - 1, y0 - 1, v, y1 + 1), box(v, y0 - 1, x1 + 1, y1 + 1)] if i == 0 else [box(x0 - 1, y0 - 1, x1 + 1, v), box(x0 - 1, v, x1 + 1, y1 + 1)]
            ps = [z_ for h in half for z_ in polys(q.intersection(h))]
            cost = sum((lambda e: (e[2] - e[0]) * (e[3] - e[1]))(z_.bounds) for z_ in ps) + 4 * len(ps)
            if best is None or cost < best[0]: best = (cost, ps)
    if best is None: return [b]
    return [m for z in best[1] if z.area > 6 for m in rects(rotate(z, t, origin=o, use_radians=True), depth + 1)]
raws, small = [], []
for r in load('building'):
    for p in polys(geo(r)):
        if AREA.buffer(-8).contains(p): (small if p.area < 9 else raws).append((r, p))
heart = Point(S / 2, S / 2)
out, sheds, names, marks = [], [], [], []
for r, p in sorted(raws, key=lambda r: -r[1].area):
    cls, area, c = r.get('class'), p.area * 4, p.centroid
    f = r.get('num_floors'); z = kind[min(N - 1, int(c.y // CELL)), min(N - 1, int(c.x // CELL))]
    h = rng.random()
    if r.get('names') and r['names'].get('primary'): names.append((r['names']['primary'], round((c.x - S / 2) * 2), round((c.y - S / 2) * 2), round(area)))
    if cls in ('church', 'chapel'): st, n_ = 'church', 3 if area > 200 else 2
    elif cls in ('barn', 'farm_auxiliary'): st, n_ = 'barn', 2 if area > 300 else 1
    elif cls in ('industrial', 'warehouse') or z == K['works']: st, n_ = 'hall', 2 if area > 400 else 1
    elif cls in ('commercial', 'retail', 'hotel', 'school', 'transportation'): st, n_ = 'civic', min(int(f or (3 if area > 700 else 2)), 4)
    elif f and f >= 4 or cls == 'apartments': st, n_ = 'flats', min(int(f or 4), 6)
    elif c.distance(heart) < 110 and area > 90: st, n_ = 'town', int(f) if f and f > 1 else rng.choice((2, 2, 2, 3))
    elif area > 700: st, n_ = 'barn', 2
    elif area > 420: st, n_ = 'civic', 2
    else: st, n_ = 'house', 2 if h < 0.45 and area > 85 else 1
    if st not in ('garages', 'flats') and f and f > 1: n_ = min(int(f), 4)
    tower = next((t for t in P['towers'] if p.buffer(1).contains(Point(S / 2 + t[0] / 2, S / 2 + t[1] / 2))), None)
    for b in [p.minimum_rotated_rectangle] if tower else rects(p):
        l, w, t = axis(b); m = b.centroid
        if w < 1.6: continue
        if tower:
            marks.append([len(out), tower[2], tower[3]])
            if len(tower) > 4: l, w = tower[4] / 2, tower[5] / 2
            st, n_ = 'civic', 4
        n = max(1, math.ceil(l / 26 - 0.15))
        for k in range(n):
            s = ((k + 0.5) / n - 0.5) * l; seg = l / n
            # Joined ends are drawn without a gable: bit 0 the end at -, bit 1 the end at +.
            out.append([m.x + math.cos(t) * s, m.y + math.sin(t) * s, seg, w, t, n_, STYLE[st], (k > 0) | (2 if k < n - 1 else 0)])
for r, p in small:
    l, w, t = axis(p); c = p.centroid
    if w > 1.2: sheds.append((c.x, c.y, l, w, t))
for x, z, make in P['looks']:
    marks.append([min(range(len(out)), key=lambda i: math.hypot((out[i][0] - S / 2) * 2 - x, (out[i][1] - S / 2) * 2 - z)), make])
print('landmarks', marks)
print('buildings', len(out), 'sheds', len(sheds), collections.Counter(o[6] for o in out))
for n in sorted(names, key=lambda n: -n[3])[:20]: print('  ', *n)

# ------------------------------------------------------------------ the file
def rle(a):
    s, f, i = [], a.ravel(), 0
    while i < len(f):
        j = i
        while j < len(f) and f[j] == f[i]: j += 1
        s.append(chr(97 + f[i]) + (str(j - i) if j - i > 1 else '')); i = j
    return ''.join(s)
def pack(q):
    """Heights as steps from the vertex to the west (from the one above at the row's start)."""
    q = np.round(q * 32).astype(int); b = bytearray()
    for j in range(q.shape[0]):
        for i in range(q.shape[1]):
            d = int(q[j, i] - (q[j, i - 1] if i else q[j - 1, 0] if j else 0))
            z = d * 2 if d >= 0 else -d * 2 - 1
            while z > 127: b.append(z & 127 | 128); z >>= 7
            b.append(z)
    return base64.b64encode(bytes(b)).decode()
R8 = lambda v: int(round(v * 8))
T = lambda t: int(round(t / math.pi * 1024)) % 1024
Q = lambda v: int(round(v * 4))
flat = lambda c: [Q(v) for xy in c for v in xy]
trees = [Q(v) for r in load('land') if r['class'] == 'tree' for g in [geo(r)] if AREA.contains(g) for v in (g.x, g.y)]
for r in load('land'):
    if r['class'] == 'tree_row':
        for l in lines(geo(r)):
            for p in shapely.get_coordinates(along(l, 5)): trees += [Q(p[0]), Q(p[1])]
FAR = 161
far = (nd.gaussian_filter(dem(9000, FAR, 11), 0.7) - P['level']) / 2
town = dict(
    note='Map data (c) OpenStreetMap contributors, Open Database Licence, through Overture Maps. Heights: Terrain Tiles on AWS.',
    origin=[S // 2, S // 2], spans=[], heart=P['heart'],
    heights=pack(H), cells=rle(kind),
    # The first four of twelve are Brodna's grid cells, which nothing here reads.
    buildings=[v for o in out for v in (0, 0, 0, 0, R8(o[0]), R8(o[1]), R8(o[2]), R8(o[3]), T(o[4]), *map(int, o[5:]))],
    bridges=[], land=[[k, v, t, *flat(p.exterior.coords[:-1])] for k, v, t, p in land],
    roads=[[c, int(round(w * 10)), *flat(l.simplify(0.3).coords)] for c, w, l in roads],
    rails=[flat(l.coords) for l in rails], river=[],
    ponds=[[int(round(lv * 32)), *flat(p.exterior.coords[:-1])] for p, lv in ponds],
    pitches=[flat(p.simplify(.8).exterior.coords[:-1]) for g in use['pitch'] for p in polys(g) if AREA.contains(p)],
    squares=[flat(p.exterior.coords[:-1]) for k in ('plaza', 'pedestrian') for g in use[k] for p in polys(g) if AREA.contains(p)],
    trees=trees, sheds=[v for x, y, l, w, t in sheds for v in (Q(x), Q(y), Q(l), Q(w), T(t))],
    farSide=FAR, farHeights=pack(far), landmarks=marks)
path = f'{REPO}/public/models/command/{NAME}.json'
with open(path, 'w') as f: json.dump(town, f, separators=(',', ':'))
print(path, os.path.getsize(path) // 1024, 'KB', 'far', (far.min() * 2).round(), (far.max() * 2).round())
if PREVIEW:
    # The part that is fought over, 1,440 m a side, a pixel a metre, with height lines of 10 m.
    col = np.array([(70, 120, 170), (80, 130, 190), (60, 60, 64), (120, 105, 80), (205, 195, 180), (225, 210, 150), (185, 200, 150), (90, 125, 90), (180, 170, 180), (150, 180, 120), (90, 70, 60), (135, 165, 115)], float)
    W = 1440; g = (np.arange(W) + .5 - W / 2) / 2 + S / 2
    ii = (g / CELL).astype(int); im = col[kind][np.ix_(ii, ii)]
    h = nd.map_coordinates(H * 2, np.meshgrid(g / CELL, g / CELL, indexing='ij'), order=1)
    line = np.floor(h / 10); e = (line != np.roll(line, 1, 0)) | (line != np.roll(line, 1, 1)); im[e] *= .7
    im = Image.fromarray(im.astype('uint8')); dd = ImageDraw.Draw(im); X = lambda v: (v - S / 2) * 2 + W / 2
    for c, w, l in roads:
        dd.line([(X(x), X(y)) for x, y in l.coords], fill=(50, 50, 55) if c < 4 else (130, 100, 70), width=max(1, int(w * 2)) if c < 4 else 2)
    for o in out:
        b = rotate(box(o[0] - o[2] / 2, o[1] - o[3] / 2, o[0] + o[2] / 2, o[1] + o[3] / 2), o[4], use_radians=True)
        dd.polygon([(X(x), X(y)) for x, y in b.exterior.coords], fill=[(150, 60, 45), (165, 80, 40), (120, 120, 130), (90, 90, 100), (140, 90, 50), (200, 40, 160), (60, 90, 140), (110, 80, 70)][o[6] - 1])
    for v in range(-700, 701, 100):
        dd.line([(v + 720, 0), (v + 720, 6)], fill=(0, 0, 0)); dd.text((v + 722, 4), str(v), fill=(0, 0, 0)); dd.text((2, v + 714), str(v), fill=(0, 0, 0))
    im.save(PREVIEW)
