#!/usr/bin/env python3
"""Mall 2F (tarkov.dev "3rd Floor"), Dec 22: Figaro's shop-front walls and Urban Clothes' east wall, measured on the
community map tool's plan (the user's screenshot, /tmp/ic/f2.png, scale in tools/interchange-tool-maps). The traced plan
lost Figaro's front walls and bent Urban Clothes' east wall round the map tool's watermark letters.
Usage: python3 tools/mall-figaro.py   (edits public/traced-floors.js in place)"""
import json, subprocess
from shapely.geometry import Polygon, LineString, box
data = json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync('public/traced-floors.js','utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))"]))
e = [t for t in data if t['map'] == 'interchange' and t['floor'] == '3rd Floor'][0]
W = 0.4
def P(s):
    r = s if isinstance(s[0][0], list) else [s]; return Polygon(r[0], r[1:]).buffer(0)
def rings(g):
    rnd = lambda c: [[round(x, 2), round(z, 2)] for x, z in c.coords]
    return [rnd(g.exterior)] + [rnd(h) for h in g.interiors]
# What the traced plan drew round Urban Clothes' east side (bent wall and letter bits) goes.
cut = box(15.9, 35.0, 20.5, 50.2)
walls = []
for w in e['walls']:
    g = P(w).difference(cut)
    for q in getattr(g, 'geoms', [g]):
        if q.area > 0.05: walls.append(rings(q))
segs = [
    # Figaro's front on the corridor: two lengths with its doorway between, then the slanted side with a doorway at each end.
    ((31.9, 20.61), (21.85, 20.61)), ((19.03, 20.61), (9.99, 20.61)), ((8.01, 22.47), (2.93, 27.57)),
    # Urban Clothes' east wall, straight, against the closed room.
    ((17.1, 34.6), (17.1, 50.4)),
]
for i, (a, b) in enumerate(segs):
    # The east wall fills the whole strip between the shop and the closed room, so no floor shows beside it.
    walls.append(rings(LineString([a, b]).buffer((0.6 if i == 3 else W) / 2, cap_style=2, join_style=2)))
e['walls'] = walls
json.dump(e, open('/tmp/mall-figaro.json', 'w'))
print('walls', len(walls))
