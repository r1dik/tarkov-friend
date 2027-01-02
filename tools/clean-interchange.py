"""Interchange (the user, Dec 18: "what the heck are these lines on interchange"): the traced mall plans picked
up shop signs, logos, tree marks and arrows from the community map as if they were walls, and diagonal
edges came out as steps. This takes those marks out and straightens the steps. Run once after the plans
are traced, before tools/ultra-storage.py: python3 tools/clean-interchange.py"""
import json, math
from shapely.geometry import Polygon, MultiPolygon, box
from shapely.ops import unary_union

PATH = 'public/traced-floors.js'
# KIBA's sign is joined to the shop's front wall, so it is cut out by hand and the wall put back.
KIBA = {'floor': '2nd Floor', 'cut': box(-14.7, -27.45, 1.2, -20.4), 'wall': box(-9.71, -27.6, -9.36, -20.2), 'fill': box(-15.2, -27.45, -9.71, -20.4),
        # KIBA's entrance, where its grate door's lock is (tarkov.dev's own drawing has the gap here).
        'door': box(-9.9, -34.2, -9.1, -31.0)}

# Strips by the mall's outside walls where trees and arrows were traced: only long straight walls stay there.
STRIPS = {'2nd Floor': [box(-139.5, 100, -127.5, 176), box(-139.5, -300, -124.5, -205)]}
RES = 10  # pixels a metre

src = open(PATH).read()
head, body = src.split('window.TRACED_FLOORS = ', 1)
data = json.loads(body.rstrip().rstrip(';'))

def poly(r):
    return (Polygon(r[0], r[1:]) if isinstance(r[0][0], list) else Polygon(r)).buffer(0)

def rings(g, min_area=0.02):
    out = []
    for p in (g.geoms if hasattr(g, 'geoms') else [g]):
        if p.geom_type != 'Polygon' or p.is_empty or p.area < min_area:
            continue
        out.append([[[round(x, 2), round(z, 2)] for x, z in p.exterior.coords[:-1]]] + [[[round(x, 2), round(z, 2)] for x, z in h.coords[:-1]] for h in p.interiors])
    return out

def straight_only(g, zone, run=3.0):
    # Keep the parts of g inside zone that lie in a straight run of at least `run` metres across or down.
    x0, z0, x1, z1 = zone.bounds
    w, h = int((x1 - x0) * RES) + 1, int((z1 - z0) * RES) + 1
    inside = g.intersection(zone)
    if inside.is_empty:
        return g
    from shapely.prepared import prep
    pg = prep(inside)
    from shapely.geometry import Point
    on = [[pg.contains(Point(x0 + (i + 0.5) / RES, z0 + (j + 0.5) / RES)) for i in range(w)] for j in range(h)]
    keep, n = [], int(run * RES)
    for j in range(h):  # across
        i = 0
        while i < w:
            if on[j][i]:
                k = i
                while k < w and on[j][k]: k += 1
                if k - i >= n: keep.append(box(x0 + i / RES, z0 + j / RES, x0 + k / RES, z0 + (j + 1) / RES))
                i = k
            else: i += 1
    for i in range(w):  # down: a wall along the strip keeps its whole length, steps and all
        rows = [j for j in range(h) if on[j][i]]
        if len(rows) >= 0.4 * h:
            keep.append(box(x0 + i / RES, z0 + rows[0] / RES, x0 + (i + 1) / RES, z0 + (rows[-1] + 1) / RES))
    return unary_union([g.difference(zone)] + keep)

def is_mark(g):
    if sum(Polygon(h).area for h in g.interiors) > 0.5 * g.area:
        return False  # a ring, like the atrium's octagon
    b = g.bounds
    dim = max(b[2] - b[0], b[3] - b[1])
    mrr = g.minimum_rotated_rectangle
    xs = list(mrr.exterior.coords)
    sides = sorted([math.dist(xs[0], xs[1]), math.dist(xs[1], xs[2])])
    fill = g.area / mrr.area if mrr.area else 1
    v = len(g.simplify(0.1).exterior.coords) - 1
    return (dim < 20 and v >= 14 and fill < 0.45 and sides[0] >= 1.5) or (dim < 4 and fill < 0.6 and v >= 6)

def smooth(g, tol):
    s = g.simplify(tol, preserve_topology=True)
    return s if s.is_valid and not s.is_empty and s.area > 0.6 * g.area else g

removed = 0
for fl in [t for t in data if t['map'] == 'interchange' and t.get('walls')]:
    walls = unary_union([poly(w) for w in fl['walls']])
    if fl['floor'] == KIBA['floor']:
        walls = unary_union([walls.difference(KIBA['cut']), KIBA['wall']]).difference(KIBA['door'])
    for z in STRIPS.get(fl['floor'], []):
        walls = straight_only(walls, z)
    parts = list(walls.geoms) if hasattr(walls, 'geoms') else [walls]
    # Pieces that touch are one mark: look at them joined.
    joined = unary_union(walls.buffer(0.05))
    groups = list(joined.geoms) if hasattr(joined, 'geoms') else [joined]
    marks = [g for g in groups if is_mark(g)]
    removed += len(marks)
    keep = [p for p in parts if not any(m.contains(p.representative_point()) for m in marks)]
    fl['walls'] = rings(unary_union([smooth(p, 0.25) for p in keep]))
    for k in ('shops', 'dark', 'shapes'):
        if fl.get(k):
            fl[k] = [r for p in fl[k] for r in rings(smooth(poly(p), 0.3))]
    if fl.get('stores'):
        fl['stores'] = [[c, r] for c, p in fl['stores'] for r in rings(smooth(poly(p), 0.3))]
    if fl['floor'] == KIBA['floor']:
        sh = [poly(p) for p in fl['shops']]
        i = next(i for i, p in enumerate(sh) if p.intersects(KIBA['fill']))
        sh[i] = unary_union([sh[i], KIBA['fill']])
        fl['shops'] = [r for p in sh for r in rings(p)]
print('marks taken out:', removed)
open(PATH, 'w').write(head + 'window.TRACED_FLOORS = [\n' + ',\n'.join(json.dumps(t, separators=(',', ':')) for t in data) + '\n];\n')
