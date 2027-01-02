"""Interchange 3rd Floor (the user, Dec 18): the ULTRA medical storage, the back room of Apteka behind the
locked door. The traced plan split it between Na Svyazi and a smaller room, so its loot looked like it lay
in another store. This draws it as one room where tarkov.dev's loot spots and its door are (game metres).
Run once after the plans are drawn: python3 tools/ultra-storage.py"""
import json, re
from shapely.geometry import Polygon, MultiPolygon, box
from shapely.ops import unary_union

PATH = 'public/traced-floors.js'
INNER = box(61.68, 37.6, 67.6, 42.34)          # the room's floor
WALLS = [box(61.2, 37.2, 68.05, 37.6),        # north, against Na Svyazi
         box(67.6, 37.2, 68.05, 40.35),       # west, above the door
         box(67.6, 41.45, 68.05, 42.95),      # west, below the door (door at z 40.9)
         box(65.0, 42.34, 68.05, 42.95)]      # south, closing it off from Apteka's back hall
COLOR = '#b8d4ea'
NAME = ['ULTRA med storage', 64.6, 39.9, 0]

src = open(PATH).read()
head, body = src.split('window.TRACED_FLOORS = ', 1)
data = json.loads(body.rstrip().rstrip(';'))
fl = next(t for t in data if t['map'] == 'interchange' and t['floor'] == '3rd Floor')
if any(n[0] == NAME[0] for n in fl.get('shopNames', [])):
    raise SystemExit('already done')

def poly(rings):
    return Polygon(rings[0], rings[1:]) if isinstance(rings[0][0], list) else Polygon(rings)

def rings(g):
    out = []
    for p in (g.geoms if isinstance(g, MultiPolygon) else [g]):
        if p.is_empty or p.area < 0.02:
            continue
        out.append([[[round(x, 2), round(z, 2)] for x, z in p.exterior.coords[:-1]]] + [[[round(x, 2), round(z, 2)] for x, z in h.coords[:-1]] for h in p.interiors])
    return out

cut = INNER.buffer(-0.02)
walls = []
for w in fl['walls']:
    p = poly(w)
    walls += rings(p.difference(cut)) if p.intersects(cut) else [w]
walls += rings(unary_union(WALLS))
fl['walls'] = walls
shops = []
for s in fl.get('shops', []):
    p = poly(s)
    shops += rings(p.difference(INNER)) if p.intersects(INNER) else [s]
fl['shops'] = shops
fl.setdefault('stores', []).append([COLOR, rings(INNER)[0]])
fl['shopNames'].append(NAME)
open(PATH, 'w').write(head + 'window.TRACED_FLOORS = [\n' + ',\n'.join(json.dumps(t, separators=(',', ':')) for t in data) + '\n];\n')
print('walls', len(walls), 'shops', len(shops))
