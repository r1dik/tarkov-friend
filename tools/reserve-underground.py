# Reserve's underground (the north storage bunker and the south tunnels under the chess buildings), drawn by hand
# from the user's two pictures (Dec 23). His pictures are only looked at by eye: nothing here reads them. The plans are
# typed in his pictures' own pixels (tools/reserve-underground-plans.py) and laid onto the game with one turn, scale and
# shift per picture, worked out from a dozen corners read by eye against tarkov.dev's outline of the bunkers: his
# pictures are true to scale (0.23 m a pixel, every corner within about 1 m). Dark rooms on his pictures have loot in
# them, so down here they are drawn as dark rooms, not left out.
# Parts of the underground his pictures don't show are kept as they were.
#
# Usage: python3 tools/reserve-underground.py public/traced-floors.js
import sys, json, math
import numpy as np
from shapely.geometry import Polygon, LineString, Point, box as sbox
from shapely.ops import unary_union

OUT = sys.argv[1]

def similarity(pairs):
    """Turn, scale and shift (with the mirror his top-down pictures need) from picture pixels to game metres."""
    P = np.array([complex(a, -b) for (a, b), _ in pairs]); Q = np.array([complex(x, z) for _, (x, z) in pairs])
    A = np.vstack([P, np.ones(len(P))]).T
    (m, t), *_ = np.linalg.lstsq(A, Q, rcond=None)
    err = np.abs(A @ np.array([m, t]) - Q)
    f = lambda x, y: (lambda c: (round(c.real, 2), round(c.imag, 2)))(m * complex(x, -y) + t)
    return f, abs(m), err

def piece(plan, f):
    floor = unary_union([sbox(*r) for r in plan['rects']] + [Polygon(p) for p in plan.get('polys', [])] +
                        [Point(cx, cy).buffer(r, 32) for cx, cy, r in plan.get('discs', [])])
    # Dark rooms on his pictures are still rooms down here (loot lies in them), so they stay floor, filled dark.
    darkg = unary_union([sbox(*r) for r in plan.get('dark', [])] + [Polygon(p) for p in plan.get('darkpolys', [])])
    floor = unary_union([floor, darkg])
    floor = floor.buffer(0.3, join_style=2).buffer(-0.3, join_style=2)          # close hairline gaps between pieces
    shapes = []
    for q in getattr(floor, 'geoms', [floor]):
        if q.geom_type != 'Polygon' or q.area < 4: continue
        shapes.append([[list(f(*c)) for c in q.exterior.coords]] + [[list(f(*c)) for c in h.coords] for h in q.interiors])
    inside = floor.buffer(0.5)
    lines = []
    for a, b in plan.get('walls', []):
        ls = LineString([a, b]).intersection(inside)
        for s in getattr(ls, 'geoms', [ls]):
            if s.geom_type == 'LineString' and s.length > 1: lines.append([list(f(*c)) for c in s.coords])
    flights = []
    for st in plan.get('stairs', []):
        if len(st) == 5:
            a, b, c, d, k = st; ring = [(a, b), (c, b), (c, d), (a, d)]
        else:
            # a flight in a turned tunnel: squared to the nearest long edge of the tunnel, over the points given
            (p0, p1, p3), k = st
            pts = [p0, p1, p3, (p1[0] + p3[0] - p0[0], p1[1] + p3[1] - p0[1])]
            c = Point(sum(x for x, _ in pts) / 4, sum(y for _, y in pts) / 4)
            edges = [LineString([a, b]) for q in getattr(floor, 'geoms', [floor]) for r in [q.exterior, *q.interiors]
                     for a, b in zip(r.coords, r.coords[1:]) if math.dist(a, b) > 12]
            e = min(edges, key=lambda e: e.distance(c)); (ax, ay), (bx, by) = e.coords
            L = math.hypot(bx - ax, by - ay); ux, uy = (bx - ax) / L, (by - ay) / L
            us = [x * ux + y * uy for x, y in pts]; vs = [-x * uy + y * ux for x, y in pts]
            back = lambda u, v: (u * ux - v * uy, u * uy + v * ux)
            ring = [back(min(us), min(vs)), back(max(us), min(vs)), back(max(us), max(vs)), back(min(us), max(vs))]
        flights.append([[list(f(*c)) for c in ring], k])
    dark = [[[list(f(*c)) for c in q.exterior.coords]] for q in getattr(darkg, 'geoms', [darkg]) if q.geom_type == 'Polygon' and q.area > 2]
    return shapes, lines, flights, floor, dark

exec(open(__file__.replace('reserve-underground.py', 'reserve-underground-plans.py')).read())

js = open(OUT).read()
head, arr = js.split('window.TRACED_FLOORS = ', 1)
data = json.loads(arr.rstrip().rstrip(';'))
old = next(e for e in data if e['map'] == 'reserve' and e['names'][0] == 'Underground')
new_shapes, new_lines, new_flights, new_dark, areas = [], [], [], [], []
for name, plan, pairs in PICTURES:
    f, scale, err = similarity(pairs)
    s, l, fl, floor, dk = piece(plan, f)
    new_shapes += s; new_lines += l; new_flights += fl; new_dark += dk
    areas.append(unary_union([Polygon(r[0]) for r in s]))
    # join check: walk the drawn floor, walls in the way, and every room must be reached (Dec 23: the round room and a side
    # room stood apart from the passage)
    import numpy as _np
    from scipy import ndimage as _nd
    from shapely import contains_xy as _cxy
    walls = unary_union([LineString(w).buffer(0.75) for w in plan.get('walls', [])]) if plan.get('walls') else Polygon()
    x0, y0, x1, y1 = floor.bounds; X, Y = _np.meshgrid(_np.arange(x0, x1, 1.0), _np.arange(y0, y1, 1.0))
    free = _cxy(floor.buffer(-0.6), X, Y) & ~_cxy(walls, X, Y)
    lab, n = _nd.label(free); sizes = _nd.sum(free, lab, range(1, n + 1))
    darkg = unary_union([sbox(*r) for r in plan.get('dark', [])] + [Polygon(q) for q in plan.get('darkpolys', [])])
    parts = [(int(sz), [round(float(X[lab == i + 1].mean())), round(float(Y[lab == i + 1].mean()))]) for i, sz in enumerate(sizes) if sz >= 30]
    parts = [q for q in parts if not darkg.contains(Point(*q[1]))]          # a dark room walled all round is closed off
    if len(parts) > 1: sys.exit(f'{name}: not joined to the rest (pixels, middle): {sorted(parts, reverse=True)[1:]}')
    print(name, f'{scale:.4f} m/px, corners off by {err.max():.1f} m at most,', len(s), 'floors', len(l), 'walls', len(fl), 'stairs')
mine = unary_union(areas).buffer(3)
ring = lambda sh: sh[0] if isinstance(sh[0][0], list) else sh
keep = [sh for sh in old['shapes'] if not mine.contains(Polygon(ring(sh)).representative_point())]
# ...but not a leftover inside a picture's own ground (Dec 23: D-2's level, drawn apart on his map, floated beside its real place)
keep = [sh for sh in keep if not mine.convex_hull.contains(Polygon(ring(sh)).representative_point())]
kept = unary_union([Polygon(ring(sh)).buffer(0.5) for sh in keep]) if keep else Polygon()
inkept = lambda pts: kept.contains(LineString(pts).centroid) if len(pts) > 1 else False
old.update({
    'shapes': keep + new_shapes,
    'lines': [l for l in old.get('lines', []) if inkept(l)] + new_lines,
    'flights': [fl for fl in old.get('flights', []) if inkept(fl[0])] + new_flights,
    'dark': [d for d in old.get('dark', []) if inkept(ring(d))] + new_dark,
    'walls': [w for w in old.get('walls', []) if inkept(ring(w))],
    'bare': False,
    'note': "north and south drawn by hand from the user's two underground pictures (looked at, not traced); his dark rooms filled dark",
})
print('kept from before:', len(keep), 'pieces')
open(OUT, 'w').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':')) + ';\n')
