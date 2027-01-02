# Reserve's buildings drawn by hand, room by room (the user, Dec 23: "make sure all rooms are drawn correctly with doors
# and stuff"). His screenshots are only looked at by eye: nothing here reads them. Each floor is written as plain
# rectangles and wall lines in the floor's own frame (0,0 = its outer top-left corner, units as in his close-ups),
# then laid onto tarkov.dev's outline of the building (Reserve.svg), square to its walls. Dark parts of his map are
# closed off or open to the floor below, so they are left out. Nothing crosses the building's outer wall.
#
# Usage: python3 tools/reserve-rooms.py <Reserve.svg> public/traced-floors.js [check.png]
import io, re, sys, json, math
import numpy as np
from svgelements import SVG, Shape, Path
from shapely.geometry import Polygon, Point, box as sbox, LineString
from shapely.ops import unary_union

SVGF, OUT = sys.argv[1], sys.argv[2]
src = open(SVGF).read()
G = lambda u, v: (289 - u * 592 / 827.28742, -274 + v * 546 / 761.16437)   # svg -> game (x, z)

def group(gid):
    i = src.find(f'<g id="{gid}"'); depth = 0
    for m in re.finditer(r'<g\b|</g>', src[i:]):
        depth += 1 if m.group() == '<g' else -1
        if depth == 0: return src[i:i + m.end()]

def polys(gid):
    head = src[:src.find('<g id="Ground_Level"')]
    svg = SVG.parse(io.StringIO(head + group(gid) + '</svg>'))
    out = []
    for e in svg.elements():
        if not isinstance(e, Shape): continue
        for sub in Path(e).as_subpaths():
            sp = Path(sub)
            if sp.length() == 0: continue
            pts = [G(float(a), float(b)) for a, b in sp.npoint(np.linspace(0, 1, max(8, int(sp.length() * 3))))]
            p = Polygon(pts).buffer(0)
            if p.area > 1: out.append(p)
    return out

BUILDINGS = polys('Buildings')

def outline(box, largest=False):
    x0, z0, x1, z1 = box
    bb = sbox(x0 - 3, z0 - 3, x1 + 3, z1 + 3)
    if largest: return max([p for p in BUILDINGS if p.intersects(bb)], key=lambda p: p.intersection(bb).area)
    return unary_union([p for p in BUILDINGS if p.intersects(bb) and p.intersection(bb).area > 0.5 * p.area])

def corners(o):
    """The building's tightest rectangle, corners named as they sit on screen (top-left, top-right, bottom-left)."""
    c = list(o.minimum_rotated_rectangle.exterior.coords)[:4]
    scr = [((289 - x) * 827.28742 / 592, (z + 274) * 761.16437 / 546) for x, z in c]
    order = sorted(range(4), key=lambda i: scr[i][1])
    top = sorted(order[:2], key=lambda i: scr[i][0]); bot = sorted(order[2:], key=lambda i: scr[i][0])
    return c[top[0]], c[top[1]], c[bot[0]]

def frame(o, W, H, turn=0):
    """Floor frame (0..W, 0..H, his close-up's units) -> game metres. turn: quarter turns of his close-up against the
    screen (his map tool shows some buildings turned)."""
    tl, tr, bl = corners(o)
    br = (tr[0] + bl[0] - tl[0], tr[1] + bl[1] - tl[1])
    for _ in range(turn % 4): tl, tr, br, bl = bl, tl, tr, br     # a quarter turn clockwise of the close-up
    tl, tr, bl = np.array(tl), np.array(tr), np.array(bl)
    return lambda x, y: tuple(round(float(v), 2) for v in tl + (tr - tl) * x / W + (bl - tl) * y / H)

def build(name, box, W, H, floors, turn=0, largest=False):
    o = outline(box, largest); m = frame(o, W, H, turn)
    inside = o.buffer(0.05)
    out = []
    for fname, f in floors.items():
        full = sbox(0, 0, W, H)
        slab = full.difference(unary_union([sbox(*r) for r in f.get('dark', [])])) if f.get('dark') else full
        if f.get('cut'): slab = slab.difference(unary_union([sbox(*r) for r in f['cut']]))
        if 'only' in f: slab = slab.intersection(unary_union([sbox(*r) for r in f['only']] + [Point(cx, cy).buffer(r, 48) for cx, cy, r in f.get('discs', [])]))
        parts = [q for q in getattr(slab, 'geoms', [slab]) if q.geom_type == 'Polygon' and q.area > 0.5]
        geo = unary_union([Polygon([m(x, y) for x, y in p.exterior.coords], [[m(x, y) for x, y in h.coords] for h in p.interiors]) for p in parts]).intersection(inside)
        rings = [[[list(c) for c in q.exterior.coords]] + [[list(c) for c in h.coords] for h in q.interiors] for q in getattr(geo, 'geoms', [geo]) if q.geom_type == 'Polygon' and q.area >= 1]
        # outer wall along the frame's edge, with its doorways; inner walls as lines
        lines = []
        for seg in f.get('lines', []):
            ls = LineString([m(*seg[0]), m(*seg[1])]).intersection(inside)
            if not ls.is_empty and ls.length > 0.2: lines += [[list(c) for c in s.coords] for s in getattr(ls, 'geoms', [ls]) if s.length > 0.2]
        flights = [[[list(m(a, b)), list(m(c, b)), list(m(c, d)), list(m(a, d))], k] for a, b, c, d, k in f.get('stairs', [])]
        xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
        dark = []
        if False and f.get('dark'):                                     # dark rooms filled dark, so nothing under them shows through
            dg = unary_union([Polygon([m(x, y) for x, y in sbox(*r).exterior.coords]) for r in f['dark']]).intersection(inside)
            dark = [[[list(c) for c in q.exterior.coords]] for q in getattr(dg, 'geoms', [dg]) if q.geom_type == 'Polygon' and q.area >= 0.5]
        out.append({'map': 'reserve', 'names': [name], 'floor': fname, 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                    'shapes': rings, 'walls': [], 'lines': lines, 'flights': flights, 'dark': dark, 'bare': True,
                    'outline': [[round(x, 2), round(z, 2)] for x, z in o.simplify(0.2).exterior.coords] if o.geom_type == 'Polygon' else [],
                    'note': "drawn by hand from the user's map (looked at, not traced), on tarkov.dev's outline"})
        print(name, fname, round(geo.area), 'm2,', len(lines), 'walls,', len(flights), 'stairs')
    return out

def wall(x0, y0, x1, y1, gaps=()):
    """A straight wall from (x0,y0) to (x1,y1) with doorway gaps given as (from, to) along it."""
    horiz = y0 == y1
    a, b = (x0, x1) if horiz else (y0, y1)
    cuts = sorted(gaps); segs = []; cur = a
    for g0, g1 in cuts:
        if g0 > cur: segs.append((cur, g0))
        cur = max(cur, g1)
    if cur < b: segs.append((cur, b))
    return [((s, y0), (e, y0)) if horiz else ((x0, s), (x0, e)) for s, e in segs]

def box_walls(x0, y0, x1, y1, top=(), bottom=(), left=(), right=()):
    return wall(x0, y0, x1, y0, top) + wall(x0, y1, x1, y1, bottom) + wall(x0, y0, x0, y1, left) + wall(x1, y0, x1, y1, right)

def arc(cx, cy, r, a0, a1, step=10):
    """A curved wall as short straight pieces, from angle a0 to a1 (degrees, clockwise from east as his picture draws)."""
    n = max(2, int(abs(a1 - a0) / step) + 1)
    pts = [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / (n - 1))), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / (n - 1)))) for i in range(n)]
    return [(pts[i], pts[i + 1]) for i in range(n - 1)]

ENTRIES = []
exec(open(__file__.replace('reserve-rooms.py', 'reserve-rooms-plans.py')).read())

# Write: replace the chess buildings' floors in traced-floors.js, keep the rest.
js = open(OUT).read()
head, arr = js.split('window.TRACED_FLOORS = ', 1)
data = json.loads(arr.rstrip().rstrip(';'))
mine = {(e['names'][0], e['floor']) for e in ENTRIES}
names = {e['names'][0] for e in ENTRIES}
data = [e for e in data if not (e['map'] == 'reserve' and e['names'][0] in names)] + ENTRIES
for e in data:
    if e['map'] == 'reserve' and e['names'][0] == 'Underground':
        for seg in UG_ADD:
            if seg not in e['lines']: e['lines'].append(seg)
open(OUT, 'w').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':')) + ';\n')
