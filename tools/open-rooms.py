#!/usr/bin/env python3
"""Lists rooms in the app's own floor drawings (traced-floors.js) with a stretch of edge longer than a door that has no
wall along it: closed (dark) rooms and shops. Usage: python3 tools/open-rooms.py [min gap in m, default 3]"""
import json, subprocess, sys
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union
GAP = float(sys.argv[1]) if len(sys.argv) > 1 else 3.0
data = json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync('public/traced-floors.js','utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))"]))
def P(s):
    r = s if isinstance(s[0][0], list) else [s]; return Polygon(r[0], r[1:]).buffer(0)
for ei, e in enumerate(data):
    walls = [P(w) for w in e.get('walls') or []]
    walls += [LineString(l).buffer(0.2) for l in e.get('lines') or []]
    slab = unary_union([P(s) for s in e.get('shapes') or []])
    wall = unary_union(walls).buffer(0.45) if walls else None
    edge = slab.boundary.buffer(0.45) if not slab.is_empty else None
    cover = unary_union([g for g in (wall, edge) if g is not None])
    for k in ('dark', 'shops'):
        for i, s in enumerate(e.get(k) or []):
            g = P(s)
            for q in getattr(g, 'geoms', [g]):
                if q.area < 6: continue
                open_ = q.exterior.difference(cover)
                parts = [p for p in getattr(open_, 'geoms', [open_]) if p.length > GAP]
                if parts:
                    c = q.centroid
                    print(f"{ei} {e['map']} {e['names'][0]} {e['floor']} {k}[{i}] area {q.area:.0f} at {c.x:.1f},{c.y:.1f} open " + ', '.join(f"{p.length:.1f}m@{p.centroid.x:.1f},{p.centroid.y:.1f}" for p in parts))
