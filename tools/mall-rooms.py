# Interchange's mall drawn by hand (Dec 23), replacing the floors traced from Bryan's map-tool screenshots. The plans in
# tools/mall-rooms-plans.py were typed by eye in his screenshots' pixels; this only maps them onto the game (the same
# pixel -> map -> game steps the mall has used since Dec 15) and walls each room in.
#
# Usage: python3 tools/mall-rooms.py public/traced-floors.js
import json, math, sys
from shapely.geometry import Polygon, LineString, Point, MultiLineString, box as sbox
from shapely.ops import unary_union, linemerge

OUT = sys.argv[1]
exec(open(__file__.replace('mall-rooms.py', 'mall-rooms-plans.py')).read())
FLOORS = [('2nd Floor', 'F1', (526.15, 124.49, 0.38586)), ('3rd Floor', 'F2', (499.61, 264.1, 0.24704))]
DOOR_M = 1.8                                    # a shop's doorway, metres

def poly(r):
    return Polygon(r) if isinstance(r, list) else sbox(*r[:4])

def build(plan, frm):
    u0, v0, s = frm
    G = lambda x, y: [round(598 - 0.9143 * (u0 + s * x), 2), round(-442 + 0.9166 * (v0 + s * y), 2)]
    mpp = s * 0.9143                            # metres a pixel
    ring = lambda p: [G(x, y) for x, y in list(p.exterior.coords)[:-1]]
    shops = [poly(r) for r in plan['shops']]; dark = [poly(r) for r in plan['dark']]
    stores = [(c, Polygon(r)) for c, r in plan['stores']]
    rooms = shops + dark
    explicit = [LineString(w) for w in plan['walls']] + [LineString(w) for w in plan['outer']]
    locked = [poly(r) for r in plan.get('locked', [])]
    # doorways: the locked rooms' at the lock marks, every other shop one on its longest side open to the walkway
    doors = [Point(p) for p in plan.get('doors', [])]
    half = DOOR_M / mpp / 2
    for i, sh in enumerate(shops):
        if any(sh.equals(l) for l in locked): continue
        others = unary_union([r.boundary for j, r in enumerate(rooms) if j != i] + [c[1].boundary for c in stores] + explicit).buffer(1.0)
        cs = list(sh.exterior.coords); best = None
        for a, b in zip(cs, cs[1:]):
            e = LineString([a, b])
            if e.length < 2 * half + 2: continue
            free = e.difference(others).length
            if free > 0.6 * e.length and (best is None or e.length > best.length): best = e
        if best is None:                                            # no long free side: the longest stretch that is free
            parts = [g for a, b in zip(cs, cs[1:]) for g in getattr(LineString([a, b]).difference(others), 'geoms', [LineString([a, b]).difference(others)]) if not g.is_empty]
            best = max(parts, key=lambda g: g.length, default=None)
            if best is None or best.length < 2 * half: continue
        doors.append(best.interpolate(0.5, normalized=True))
    gaps = unary_union([d.buffer(half) for d in doors])
    lines = unary_union([r.boundary for r in rooms] + explicit).difference(gaps)
    segs = []
    for g in getattr(lines, 'geoms', [lines]):
        cs = list(g.coords)
        segs += [[G(*a), G(*b)] for a, b in zip(cs, cs[1:]) if math.dist(a, b) * mpp > 0.15]
    slab = Polygon(plan['slab'])
    fl = []
    for x0, y0, x1, y1, k in plan['flights']:
        fl.append([[G(x0, y0), G(x1, y0), G(x1, y1), G(x0, y1)], k])
    return {
        'shapes': [[ring(slab)]], 'lines': segs, 'dark': [[ring(d)] for d in dark], 'shops': [[ring(sh)] for sh in shops],
        'stores': [[c, [ring(p)]] for c, p in stores], 'flights': fl,
        'shopNames': [[n, *G(x, y), t] for n, x, y, t in plan['names']],
    }

js = open(OUT).read()
head, arr = js.split('window.TRACED_FLOORS = ', 1)
ents = json.loads(arr.rstrip().rstrip(';'))
keep = [e for e in ents if not (e['map'] == 'interchange' and e['names'] == ['mall'])]
at = next(i for i, e in enumerate(ents) if e['map'] == 'interchange' and e['names'] == ['mall'])
BOX = [-222, -327, 120, 218]
new = []
for floor, key, frm in FLOORS:
    if key not in globals(): continue
    b = build(globals()[key], frm)
    new.append({'map': 'interchange', 'names': ['mall'], 'floor': floor, 'whole': False, 'box': BOX, 'bare': True, 'walkway': True,
                'note': 'drawn by hand from his map, Dec 23', **b})
old2 = [e for e in ents if e['map'] == 'interchange' and e['names'] == ['mall'] and e['floor'] == '3rd Floor']
if 'F2' not in globals(): new += old2                              # 2F keeps its old drawing until its plan is typed
f1 = next(e for e in new if e['floor'] == '2nd Floor')
# Parking: the stairs that come up from it to the mall (the mall 1F's flights going down)
new.insert(0, {'map': 'interchange', 'names': ['mall'], 'floor': 'Ground', 'whole': False, 'box': BOX, 'shapes': [], 'walls': [],
               'flights': [[r, 'up'] for r, k in f1['flights'] if k == 'down']})
before = sum(1 for e in ents[:at] if not (e['map'] == 'interchange' and e['names'] == ['mall']))
data = keep[:before] + new + keep[before:]
open(OUT, 'w').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n')
for e in new: print(e['floor'], {k: len(v) for k, v in e.items() if isinstance(v, list) and k != 'box'})
