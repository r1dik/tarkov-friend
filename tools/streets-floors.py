#!/usr/bin/env python3
"""Streets floors tarkov.dev's drawing leaves out (Dec 23, the user: "streets every building").
tarkov.dev's Streets drawing (StreetsOfTarkov.svg, trace.yml capture=svg) has upper floors for only some buildings,
so loot on the others sits on nothing. Here each such floor is the building's own outline from that same drawing
(its ground-level building shape), less any part the drawing already shows on that floor. The user's map is only
looked at by eye, for which floors a building has. Output: streets-of-tarkov entries in public/traced-floors.js.
Usage: python3 tools/streets-floors.py StreetsOfTarkov.svg"""
import io, re, sys, json, math, numpy as np
from svgelements import SVG, Shape, Path
from shapely.geometry import Polygon, Point, LineString
from shapely.affinity import rotate
from shapely.ops import unary_union
KX, KZ = 605.32 / 603, 831.58 / 827
G = lambda u, v: (round(323 - u / KX, 2), round(v / KZ - 295, 2))     # svg (u, v) -> game (x, z)
# (picker, floor, a point inside the building on that floor: a loot spot tarkov.dev puts there)
FLOORS = [
    ('center parking #4', '2nd Floor', (43.3, 122.3)), ('center parking #4', '2nd Floor', (38.5, 94.05)), ('center parking #4', '2nd Floor', (43.19, 121.99)),
    ('74,119', '2nd Floor', (116.9, 137.6)), ('74,119', '2nd Floor', (123.7, 155.1)), ('74,119', '2nd Floor', (116.69, 144.13)), ('74,119', '2nd Floor', (115.07, 137.92)),
    ('cinema', '3rd Floor', (-179.3, 417.1)), ('cinema', '3rd Floor', (-179.9, 382.5)),
    ('40,-156', '2nd Floor', (63.6, -131.3)), ('40,-156', '2nd Floor', (70.7, -136.1)), ('40,-156', '2nd Floor', (69.45, -126.22)),
    ('-70,-153', '2nd Floor', (-56.1, -154.9)),
]
STAIRS = {'2nd Floor': 'Stairs-2', '3rd Floor': 'Stairs-3', '4th Floor': 'Stairs-4', '5th Floor': 'Stairs-5'}
LAYER = {'2nd Floor': 'Floor-2', '3rd Floor': 'Floor-3', '4th Floor': 'Floor-4', '5th Floor': 'Floor-5'}

def group(src, gid):
    i = src.find(f'<g id="{gid}"'); depth = 0
    for m in re.finditer(r'<g\b|</g>', src[i:]):
        depth += 1 if m.group() == '<g' else -1
        if depth == 0: return src[i:i + m.end()]

def polys(src, gid):
    head = src[:src.find('<g id="Ground_Level"')]
    svg = SVG.parse(io.StringIO(head + group(src, gid) + '</svg>'))
    out = []
    for e in svg.elements():
        if not isinstance(e, Shape): continue
        for sub in Path(e).as_subpaths():
            sp = Path(sub)
            if sp.length() == 0: continue
            pts = [G(float(a), float(b)) for a, b in sp.npoint(np.linspace(0, 1, max(8, int(sp.length() * 3))))]
            if len(pts) >= 3:
                p = Polygon(pts).buffer(0)
                if p.area > 1: out.append(p)
    return out

# Named buildings (tarkov.dev's map labels) and the floors above ground the user's map shows for them, looked at by eye
# Walkable parts the user's map shows (light shade) that tarkov.dev leaves out on one floor but draws on the floor
# above or below, with the same walls: (picker, floor, copied from layer, (x0, z0, x1, z1) of the part)
COPIED = [
]
# Floors drawn by hand where tarkov.dev has none: the walkable (light) parts of the user's map, read by eye and placed
# on tarkov.dev's building outline; rooms as boxes with walls and doorway gaps. Rects are (x0, x1, z0, z1).
HAND = [
    # Cardinal B5: building x 39.8-69.2, z -78.6 to -38.2 (tarkov.dev's ground floor); his inset read by eye
    {'names': ['Cardinal B5'], 'floor': '2nd Floor',
     'rects': [(51.67, 54.1, -75.97, -39.9), (39.8, 51.67, -64.77, -47.7), (49.7, 54.1, -45.5, -39.9),
               (43.9, 49.7, -45.5, -43.6), (39.8, 43.9, -45.5, -38.2)],
     'lines': [[[47.1, -64.77], [47.1, -60.6]], [[47.1, -60.6], [49.0, -60.6]], [[50.0, -60.6], [51.67, -60.6]],
               [[39.8, -58.4], [43.5, -58.4]], [[44.5, -58.4], [48.75, -58.4]],
               [[48.75, -58.4], [48.75, -53.0]], [[48.75, -52.0], [48.75, -47.7]],
               [[39.8, -51.8], [44.0, -51.8]], [[45.0, -51.8], [48.75, -51.8]],
               [[51.67, -64.77], [51.67, -63.0]], [[51.67, -62.0], [51.67, -56.5]], [[51.67, -55.5], [51.67, -50.0]], [[51.67, -49.0], [51.67, -47.7]]],
     'flights': [(41.0, 42.9, -44.0, -41.6, 'up')]},
    {'names': ['Cardinal B5'], 'floor': '3rd Floor',
     'rects': [(51.67, 54.1, -75.97, -39.9), (54.1, 57.3, -63.2, -60.1), (54.1, 69.2, -58.4, -47.9), (60.7, 69.2, -47.9, -45.0),
               (39.8, 45.7, -47.9, -38.2), (45.7, 51.67, -47.9, -45.5), (50.0, 51.67, -45.5, -39.9)],
     'lines': [[[54.1, -54.25], [58.3, -54.25]], [[58.0, -54.25], [58.0, -51.5]], [[58.0, -50.5], [58.0, -47.9]],
               [[63.36, -58.4], [63.36, -53.5]], [[63.36, -52.5], [63.36, -47.9]],
               [[60.7, -47.9], [64.5, -47.9]], [[65.5, -47.9], [69.2, -47.9]],
               [[54.1, -58.4], [54.1, -57.0]], [[54.1, -56.0], [54.1, -50.5]], [[54.1, -49.5], [54.1, -47.9]],
               [[51.67, -47.9], [51.67, -46.5]], [[45.7, -47.9], [51.67, -47.9]]],
     'flights': [(40.8, 42.7, -44.0, -41.6, 'down')]},
    # Housing department 2F: the walkable corridor and stair room tarkov.dev leaves out (his inset, light parts)
    {'names': ['Housing department'], 'floor': '2nd Floor',
     'rects': [(82.5, 88.0, 133.0, 138.0)],
     'lines': [[[82.5, 133.0], [82.5, 135.0]], [[82.5, 136.0], [82.5, 138.0]]],
     'flights': []},
]
def inset_map(P, G):
    """Affine map from three points of an inset (px, py) to the same three corners of tarkov.dev's outline (x, z)."""
    A = np.array([[px, py, 1] for px, py in P], float); X = np.linalg.solve(A, np.array([g[0] for g in G])); Z = np.linalg.solve(A, np.array([g[1] for g in G]))
    return lambda q: (round(float(X @ [q[0], q[1], 1]), 2), round(float(Z @ [q[0], q[1], 1]), 2))
# Corner pub 4F (his inset, light parts at the south end): inset corners (52,835) (300,835) (52,135) -> the block's corners
CP = inset_map([(52, 835), (300, 835), (52, 135)], [(136.5, 154.4), (120.8, 160.6), (136.5 - 0.367 * 47.6, 154.4 - 0.931 * 47.6)])
# D3 2F (his inset, light L round a closed middle): inset corners left, top, right -> tarkov.dev's ground-floor corners
D3 = inset_map([(140, 268), (460, 85), (580, 300)], [(55.5, 388.0), (47.2, 382.6), (33.5, 403.5)])
def wall_turn(pt, buildings):
    """The turn of the building wall nearest a point (degrees, 0-90): the room cut round a loot spot is laid
    square to the building it is in, not to the map (Streets' angled blocks, Dec 23)."""
    best = None
    for bl in buildings:
        if bl.distance(pt) > 12: continue
        cs = list(bl.simplify(0.3).exterior.coords)
        for i in range(len(cs) - 1):
            (ax, az), (bx, bz) = cs[i], cs[i + 1]
            if math.hypot(bx - ax, bz - az) < 3: continue
            d = LineString([cs[i], cs[i + 1]]).distance(pt)
            if best is None or d < best[0]: best = (d, math.degrees(math.atan2(bz - az, bx - ax)) % 90)
    return best[1] if best else 0.0
def squared(m, axis_from, axis_to):
    """Inset shapes squared to the building: the affine inset map can shear, so a flight or wall line is laid out
    along the building's own wall direction in game metres (axis_from -> axis_to, inset points), never slanted to it."""
    a, b = np.array(m(axis_from)), np.array(m(axis_to)); u = (b - a) / np.linalg.norm(b - a); v = np.array([-u[1], u[0]])
    def rect(quad):
        P = np.array([m(q) for q in quad]); pu, pv = P @ u, P @ v
        return [[round(float(x), 2), round(float(z), 2)] for x, z in (u * pu.min() + v * pv.min(), u * pu.max() + v * pv.min(), u * pu.max() + v * pv.max(), u * pu.min() + v * pv.max())]
    def line(seg):
        P = np.array([m(q) for q in seg]); pu, pv = P @ u, P @ v
        if np.ptp(pu) >= np.ptp(pv): ends = [u * x + v * pv.mean() for x in pu]
        else: ends = [u * pu.mean() + v * y for y in pv]
        return [[round(float(x), 2), round(float(z), 2)] for x, z in ends]
    return rect, line
ANGLED = [
    {'names': ['Corner pub'], 'floor': '4th Floor',
     'polys': [[(52, 635), (195, 635), (195, 690), (52, 690)], [(175, 690), (255, 690), (255, 740), (175, 740)], [(200, 740), (255, 740), (255, 835), (200, 835)],
               [(255, 695), (300, 695), (300, 745), (255, 745)], [(255, 795), (300, 795), (300, 835), (255, 835)]],
     'lines': [[(125, 640), (125, 668)], [(255, 700), (255, 712)], [(255, 730), (255, 745)], [(255, 800), (255, 812)], [(200, 750), (200, 835)]],
     'flights': [[(78, 642), (120, 642), (120, 684), (78, 684)]], 'map': CP, 'axis': [(52, 835), (300, 835)]},
    {'names': ['D3'], 'floor': '2nd Floor',
     'polys': [[(140, 268), (460, 85), (580, 300), (258, 478)]], 'minus': [[(262, 245), (432, 140), (432, 105), (455, 90), (575, 295), (525, 305), (515, 282), (320, 355)]],
     'lines': [[(210, 385), (240, 370)], [(270, 355), (320, 440)]],
     'flights': [[(350, 330), (405, 305), (415, 325), (360, 350)]], 'map': D3, 'axis': [(140, 268), (460, 85)]},
]
NAMED = [   # (picker, label, label point, floors): none yet; whole-outline slabs covered closed parts (the user's map, dark shade)
]
PICKER = {'center parking #4': (32.4, 63.2, 53.8, 162.8), '74,119': (74.3, 119.4, 135.3, 157.6), 'cinema': (-195.6, 372.9, -122.8, 490.0),
          '40,-156': (40.1, -155.5, 72.5, -115.6), '-70,-153': (-69.8, -156.0, -47.9, -141.9), 'concordia': (131.9, 340.8, 278.3, 418.0),
          'center parking': (-170.5, -82.9, -15.5, 4.4), 'center parking #3': (-128.5, 41.7, -37.7, 165.8), '33,201': (33.0, 200.6, 76.1, 238.4),
          'accountant building': (-232.9, 220.5, -82.9, 305.4), '48,270': (48.2, 269.7, 70.1, 349.4), '100,-70': (100.3, -70.4, 146.0, -13.1)}   # the app's picker boxes

def main(path):
    src = open(path).read()
    buildings = polys(src, 'buildings')
    ground = unary_union([p.buffer(0.6) for p in polys(src, 'Floor-1')]).buffer(-0.6)
    comps = list(getattr(ground, 'geoms', [ground]))
    out = []
    for pick in dict.fromkeys(f[0] for f in FLOORS):
        for floor in dict.fromkeys(f[1] for f in FLOORS if f[0] == pick):
            pts = [Point(*f[2]) for f in FLOORS if f[0] == pick and f[1] == floor]
            clips = [f[3] for f in FLOORS if f[0] == pick and f[1] == floor and len(f) > 3]
            # the building: its ground-floor rooms in tarkov.dev's drawing, or else its block outline cut to the spots
            x0, z0, x1, z1 = PICKER[pick]; pbox = Polygon([(x0, z0), (x1, z0), (x1, z1), (x0, z1)])
            if clips:                     # a whole arm of a block: its outline in tarkov.dev's drawing, cut to the arm
                parts = []
                for f in FLOORS:
                    if f[0] != pick or f[1] != floor or len(f) < 4: continue
                    cx0, cz0, cx1, cz1 = f[3]; pt = Point(*f[2])
                    blk = unary_union([b for b in buildings if b.buffer(1).contains(pt)])
                    parts.append(blk.intersection(Polygon([(cx0, cz0), (cx1, cz0), (cx1, cz1), (cx0, cz1)])))
                foot = unary_union(parts)
            elif floor != '2nd Floor':    # an upper floor follows the floor below it in tarkov.dev's drawing
                below = unary_union([q for q in polys(src, 'Floor-2') if q.intersects(pbox)])
                foot = unary_union([q for q in getattr(below, 'geoms', [below]) if any(q.distance(pt) < 6 for pt in pts)])
            else:
                foot = unary_union([q for q in comps if any(q.distance(pt) < 3 for pt in pts)])
            for pt in ([] if clips else pts):
                if not foot.is_empty and foot.buffer(0.5).contains(pt): continue
                blk = unary_union([b for b in buildings if b.buffer(1).contains(pt)])
                foot = foot.union(blk.intersection(pt.buffer(9, cap_style=3)).intersection(pbox))
            # only the room around each loot spot, not the whole outline: on the user's map most of these floors are
            # closed off (dark shade), the Cinema's 3rd floor too outside the hall tarkov.dev draws
            foot = foot.intersection(unary_union([rotate(pt.buffer(3.5, cap_style=3), wall_turn(pt, buildings), origin=pt) for pt in pts]))
            have = unary_union([q for q in polys(src, LAYER[floor]) if q.intersects(foot)])
            g = (foot.difference(have.buffer(0.05)) if not have.is_empty else foot).simplify(0.15)
            rings = [[[list(c) for c in q.exterior.coords]] + [[list(c) for c in h.coords] for h in q.interiors] for q in getattr(g, 'geoms', [g]) if q.area >= 4]
            if not rings: print('nothing for', pick, floor); continue
            xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
            # tarkov.dev's own stairs on this floor and the one below stay in view above the new floor
            fl = []
            for gid in [STAIRS[floor]]:
                for q in polys(src, gid):
                    if q.intersects(g.buffer(2)):
                        r = q.minimum_rotated_rectangle
                        fl.append([[[round(a, 2), round(b, 2)] for a, b in list(r.exterior.coords)[:4]], 'up' if gid == STAIRS[floor] else 'down'])
            out.append({'map': 'streets-of-tarkov', 'names': [pick], 'floor': floor, 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                        'shapes': rings, 'walls': [], 'flights': fl, 'note': 'building outline from tarkov.dev, floor not in its drawing'})
            print(pick, floor, len(rings), 'parts', round(g.area), 'm2', [all(g.buffer(0.5).contains(pt) for pt in pts)])
    for pick, floor, layer, (cx0, cz0, cx1, cz1) in COPIED:
        clip = Polygon([(cx0, cz0), (cx1, cz0), (cx1, cz1), (cx0, cz1)])
        part = unary_union([q.intersection(clip) for q in polys(src, layer) if q.intersects(clip)])
        have = unary_union([q for q in polys(src, LAYER[floor]) if q.intersects(clip)])
        g = (part.difference(have.buffer(0.05)) if not have.is_empty else part).simplify(0.1)
        rings = [[[list(c) for c in q.exterior.coords]] + [[list(c) for c in h.coords] for h in q.interiors] for q in getattr(g, 'geoms', [g]) if q.area >= 4]
        if not rings: print('nothing copied for', pick, floor); continue
        xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
        fl = [[[[round(a, 2), round(b, 2)] for a, b in list(q.minimum_rotated_rectangle.exterior.coords)[:4]], 'up']
              for q in polys(src, STAIRS[floor]) + polys(src, STAIRS[{'2nd Floor': '3rd Floor', '3rd Floor': '4th Floor', '4th Floor': '5th Floor'}.get(floor, floor)]) if q.intersects(clip)]
        out.append({'map': 'streets-of-tarkov', 'names': [pick], 'floor': floor, 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                    'shapes': rings, 'walls': [], 'flights': fl, 'note': f'walls as tarkov.dev draws them on {layer}'})
        print(pick, floor, 'copied from', layer, round(g.area), 'm2,', sum(len(r) - 1 for r in rings), 'rooms/holes')
    walls = unary_union(buildings)
    for h in ANGLED:
        m = h['map']; rect, line = squared(m, *h['axis'])
        g = unary_union([Polygon([m(q) for q in p]) for p in h['polys']])
        if h.get('minus'): g = g.difference(unary_union([Polygon([m(q) for q in p]) for p in h['minus']]))
        g = g.intersection(walls)                       # nothing crosses an outer wall
        rings = [[[list(c) for c in q.exterior.coords]] + [[list(c) for c in i.coords] for i in q.interiors] for q in getattr(g, 'geoms', [g]) if q.area >= 2]
        xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
        out.append({'map': 'streets-of-tarkov', 'names': h['names'], 'floor': h['floor'], 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                    'shapes': rings, 'walls': [], 'lines': [line(l) for l in h['lines']],
                    'flights': [[rect(f), 'up'] for f in h['flights']], 'note': "drawn by hand from the user's map, on tarkov.dev's outline"})
        print(h['names'][0], h['floor'], 'by hand (angled)', round(g.area), 'm2')
    for h in HAND:
        g = unary_union([Polygon([(a, c), (b, c), (b, d), (a, d)]) for a, b, c, d in h['rects']]).intersection(walls)
        rings = [[[[round(x, 2), round(z, 2)] for x, z in q.exterior.coords]] + [[[round(x, 2), round(z, 2)] for x, z in i.coords] for i in q.interiors] for q in getattr(g, 'geoms', [g])]
        xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
        out.append({'map': 'streets-of-tarkov', 'names': h['names'], 'floor': h['floor'], 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                    'shapes': rings, 'walls': [], 'lines': h['lines'],
                    'flights': [[[[a, c], [b, c], [b, d], [a, d]], k] for a, b, c, d, k in h['flights']], 'note': "drawn by hand from the user's map, on tarkov.dev's outline"})
        print(h['names'][0], h['floor'], 'by hand', round(g.area), 'm2')
    # named buildings: each floor the user's map shows that tarkov.dev draws less than four fifths of
    for pick, label, (lx, lz), floors in NAMED:
        x0, z0, x1, z1 = PICKER[pick]; pbox = Polygon([(x0, z0), (x1, z0), (x1, z1), (x0, z1)]); lp = Point(lx, lz)
        foot = unary_union([q for q in comps if q.distance(lp) < 6]).intersection(pbox)
        if foot.area < 30: print('no outline for', label); continue
        for floor in floors:
            have = unary_union([q for q in polys(src, LAYER[floor]) if q.intersects(foot)])
            if not have.is_empty and have.intersection(foot).area >= 0.8 * foot.area: print(label, floor, 'drawn by tarkov.dev'); continue
            g = (foot.difference(have.buffer(0.05)) if not have.is_empty else foot)
            done = unary_union([Polygon(r[0], r[1:]).buffer(0) for t in out if t['floor'] == floor for r in t['shapes']])
            if not done.is_empty: g = g.difference(done.buffer(0.05))
            g = g.simplify(0.15)
            rings = [[[list(c) for c in q.exterior.coords]] + [[list(c) for c in h.coords] for h in q.interiors] for q in getattr(g, 'geoms', [g]) if q.area >= 6]
            if not rings: continue
            xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
            fl = []
            for q in polys(src, STAIRS[floor]):
                if q.intersects(g.buffer(2)):
                    r = q.minimum_rotated_rectangle; fl.append([[[round(a, 2), round(b, 2)] for a, b in list(r.exterior.coords)[:4]], 'up'])
            out.append({'map': 'streets-of-tarkov', 'names': [pick, label], 'floor': floor, 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                        'shapes': rings, 'walls': [], 'flights': fl, 'note': 'building outline from tarkov.dev, floor not in its drawing'})
            print(label, floor, 'added', round(g.area), 'of', round(foot.area), 'm2')
    return out

if __name__ == '__main__':
    new = main(sys.argv[1])
    p = 'public/traced-floors.js'; s = open(p).read()
    a = s.index('window.TRACED_FLOORS = ') + len('window.TRACED_FLOORS = '); b = s.rindex(';')
    T = [t for t in json.loads(s[a:b]) if t['map'] != 'streets-of-tarkov'] + new
    open(p, 'w').write(s[:a] + json.dumps(T, separators=(',', ':')) + s[b:])
