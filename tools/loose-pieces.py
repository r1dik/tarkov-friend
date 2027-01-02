#!/usr/bin/env python3
"""Lists floor pieces in the app's own floor drawings (traced-floors.js) that connect to nothing: small slab, shop
or room pieces more than 0.3 m from every other piece of the same floor, and pieces that sit inside a dark
(closed) room. Usage: python3 tools/loose-pieces.py [traced-floors.json]"""
import json, subprocess, sys
from shapely.geometry import Polygon
from shapely.ops import unary_union
src = sys.argv[1] if len(sys.argv) > 1 else None
data = json.loads(open(src).read()) if src else json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync('public/traced-floors.js','utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))"]))
def P(s):
    r = s if isinstance(s[0][0], list) else [s]
    return Polygon(r[0], r[1:]).buffer(0)
for ei, e in enumerate(data):
    pieces = []
    for k in ('shapes', 'shops'):
        for i, s in enumerate(e.get(k) or []):
            g = P(s)
            for q in getattr(g, 'geoms', [g]): pieces.append((k, i, q))
    for k in ('stores',):
        for i, (c, s) in enumerate(e.get(k) or []):
            g = P(s); pieces.append((k, i, g))
    dark = unary_union([P(d) for d in e.get('dark') or []]) if e.get('dark') else None
    for k, i, q in pieces:
        if q.is_empty: continue
        others = [o for kk, ii, o in pieces if o is not q]
        gap = min((q.distance(o) for o in others), default=99)
        in_dark = dark is not None and q.area > 0 and q.intersection(dark).area > 0.6 * q.area and k == 'shapes'
        if (q.area < 40 and gap > 0.3) or in_dark:
            c = q.centroid
            print(f"{ei} {e['map']} {'/'.join(e.get('names') or [])} {e['floor']} {k}[{i}] area {q.area:.1f} gap {gap:.1f} at {c.x:.1f},{c.y:.1f}{' IN DARK ROOM' if in_dark else ''}")
