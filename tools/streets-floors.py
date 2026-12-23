#!/usr/bin/env python3
"""Streets floors tarkov.dev's drawing leaves out (Dec 23, Bryan: "streets every building").
tarkov.dev's Streets drawing (StreetsOfTarkov.svg, trace.yml capture=svg) has upper floors for only some buildings,
so loot on the others sits on nothing. Here each such floor is the building's own outline from that same drawing
(its ground-level building shape), less any part the drawing already shows on that floor. Bryan's map is only
looked at by eye, for which floors a building has. Output: streets-of-tarkov entries in public/traced-floors.js.
Usage: python3 tools/streets-floors.py StreetsOfTarkov.svg"""
import io, re, sys, json, numpy as np
from svgelements import SVG, Shape, Path
from shapely.geometry import Polygon, Point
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

# Named buildings (tarkov.dev's map labels) and the floors above ground Bryan's map shows for them, looked at by eye
# Walkable parts Bryan's map shows (light shade) that tarkov.dev leaves out on one floor but draws on the floor
# above or below, with the same walls: (picker, floor, copied from layer, (x0, z0, x1, z1) of the part)
COPIED = [
    ('accountant building', '2nd Floor', 'Floor-3', (-96.0, 265.0, -82.0, 300.0)),   # Abandoned Factory's west block
    ('74,119', '4th Floor', 'Floor-5', (100.0, 128.0, 126.0, 150.0)),                  # Corner pub's south rooms
    ('D3', '2nd Floor', 'Floor-1', (34.0, 384.0, 56.0, 407.5)),                          # D3, by Teppakot: 2F like its ground floor
]
# Floors drawn by hand where tarkov.dev has none: the walkable (light) parts of Bryan's map, read by eye and placed
# on tarkov.dev's building outline; rooms as boxes with walls and doorway gaps. Rects are (x0, x1, z0, z1).
HAND = [
    {'names': ['Cardinal B5'], 'floor': '2nd Floor',
     'rects': [(52.5, 55.1, -78.1, -40.1), (40.0, 52.5, -66.4, -48.7), (40.0, 55.1, -46.1, -45.2), (40.0, 44.3, -46.1, -40.1)],
     'lines': [[[40.0, -59.6], [49.4, -59.6]], [[40.0, -52.8], [48.6, -52.8]], [[49.4, -59.6], [49.4, -48.7]], [[47.6, -66.4], [47.6, -62.0]],
               [[52.5, -66.4], [52.5, -63.5]], [[52.5, -62.2], [52.5, -51.0]], [[52.5, -49.6], [52.5, -48.7]]],
     'flights': [(40.7, 43.3, -44.6, -42.0, 'up')]},
    {'names': ['Cardinal B5'], 'floor': '3rd Floor',
     'rects': [(52.6, 55.1, -78.1, -40.1), (55.1, 71.0, -59.2, -48.7), (55.1, 58.5, -64.8, -55.5), (58.6, 61.6, -66.6, -62.5),
               (55.1, 71.0, -48.7, -46.1), (40.0, 55.1, -46.1, -45.2), (40.0, 44.6, -46.1, -40.1)],
     'lines': [[[61.6, -59.2], [61.6, -48.7]], [[55.1, -59.2], [55.1, -56.5]], [[55.1, -55.0], [55.1, -48.7]], [[58.6, -64.8], [58.6, -62.5]]],
     'flights': [(40.7, 43.3, -44.6, -42.0, 'down')]},
]
NAMED = [   # (picker, label, label point, floors): none yet; whole-outline slabs covered closed parts (Bryan's map, dark shade)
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
            # only the room around each loot spot, not the whole outline: on Bryan's map most of these floors are
            # closed off (dark shade), the Cinema's 3rd floor too outside the hall tarkov.dev draws
            foot = foot.intersection(unary_union([pt.buffer(3.5, cap_style=3) for pt in pts]))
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
    for h in HAND:
        g = unary_union([Polygon([(a, c), (b, c), (b, d), (a, d)]) for a, b, c, d in h['rects']])
        rings = [[[[round(x, 2), round(z, 2)] for x, z in q.exterior.coords]] + [[[round(x, 2), round(z, 2)] for x, z in i.coords] for i in q.interiors] for q in getattr(g, 'geoms', [g])]
        xs = [c[0] for r in rings for c in r[0]]; zs = [c[1] for r in rings for c in r[0]]
        out.append({'map': 'streets-of-tarkov', 'names': h['names'], 'floor': h['floor'], 'box': [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
                    'shapes': rings, 'walls': [], 'lines': h['lines'],
                    'flights': [[[[a, c], [b, c], [b, d], [a, d]], k] for a, b, c, d, k in h['flights']], 'note': "drawn by hand from Bryan's map, on tarkov.dev's outline"})
        print(h['names'][0], h['floor'], 'by hand', round(g.area), 'm2')
    # named buildings: each floor Bryan's map shows that tarkov.dev draws less than four fifths of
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
