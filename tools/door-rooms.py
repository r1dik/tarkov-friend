#!/usr/bin/env python3
"""For each locked door on a floor the app draws itself, is there a closed room behind it? The floor is rasterised at
0.2 m with its walls and wall lines; every locked doorway on the floor is blocked (a room may have two); then the floor is flooded from the door's two sides. A
side that stays inside 30 m is a closed room; if both sides run on past 30 m the room has an open wall.
Usage: python3 tools/door-rooms.py locks.json   (locks.json: [[map, building, floor, key, x, z], ...])"""
import json, subprocess, sys, numpy as np
from scipy import ndimage as nd
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union
from shapely import contains_xy
locks = json.load(open(sys.argv[1]))
traced = json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync(process.env.TRACED||'public/traced-floors.js','utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))"]))
drawn = json.loads(subprocess.check_output(['node', '-e', "global.window={};require('./public/drawn-maps.js');process.stdout.write(JSON.stringify(window.DRAWN_MAPS['the-lab']))"]))
def P(s):
    r = s if isinstance(s[0][0], list) else [s]; return Polygon(r[0], r[1:]).buffer(0)
def floor_of(mp, b, f):
    if mp == 'the-lab':
        e = drawn['floors']['ground' if f == 'ground' else f]
        return unary_union([P(s) for s in e['slabs']]), [P(w) for w in e.get('walls', [])] + [LineString(l).buffer(0.15) for l in e.get('lines', [])]
    want = {'ground': 'Ground'}.get(f, f)
    es = [t for t in traced if t['map'] == mp and (b in t['names'] or (mp == 'reserve' and b == 'Underground' and t['names'][0] == 'Underground')) and t['floor'] in (want, f)]
    if not es: return None, None
    e = es[0]
    rooms = [P(s) for s in (e.get('shapes') or [])] + [P(s) for s in (e.get('shops') or [])] + [P(s) for s in (e.get('dark') or [])] + [P(s[1]) for s in (e.get('stores') or [])]
    return unary_union(rooms), [P(w) for w in e.get('walls') or []] + [LineString(l).buffer(0.15) for l in e.get('lines') or []]
R, G = 30.0, 0.2
out = []
for mp, b, f, key, x, z in locks:
    fl, walls = floor_of(mp, b, f)
    if fl is None: out.append((mp, b, f, key, x, z, 'not drawn by the app')); continue
    bb = box(x - R - 2, z - R - 2, x + R + 2, z + R + 2)
    xs = np.arange(x - R - 2, x + R + 2, G); zs = np.arange(z - R - 2, z + R + 2, G)
    X, Z = np.meshgrid(xs, zs)
    free = contains_xy(fl.intersection(bb), X, Z)
    wl = unary_union([w for w in walls if w.intersects(bb)])
    if not wl.is_empty: free &= ~contains_xy(wl.buffer(0.05), X, Z)
    for m2, b2, f2, k2, x2, z2 in locks:                        # every locked doorway on this floor, shut
        if (m2, b2, f2) == (mp, b, f): free &= (X - x2) ** 2 + (Z - z2) ** 2 > float(__import__("os").environ.get("DOOR_R","1.6")) ** 2
    lab, n = nd.label(free)
    near = (X - x) ** 2 + (Z - z) ** 2 < 2.6 ** 2
    ids = [i for i in np.unique(lab[near & free]) if i]
    res = []
    for i in ids:
        m = lab == i
        far = np.sqrt(((X[m] - x) ** 2 + (Z[m] - z) ** 2).max())
        res.append((round(m.sum() * G * G), round(far, 1)))
    closed = [r for r in res if r[1] < R - 1]
    verdict = 'closed room' if closed else ('no floor by the door' if not res else 'OPEN')
    out.append((mp, b, f, key, x, z, verdict, res))
    if verdict == 'OPEN' and len(sys.argv) > 2:      # a picture of the leak: the flooded side red, walls black
        from PIL import Image
        img = np.zeros(free.shape + (3,), np.uint8); img[free] = (140, 145, 150)
        for i in ids: img[lab == i] = (200, 80, 80)
        if not wl.is_empty: img[contains_xy(wl, X, Z)] = (10, 10, 10)
        img[(X - x) ** 2 + (Z - z) ** 2 < 0.8] = (255, 220, 0)
        Image.fromarray(img).resize((free.shape[1] * 2, free.shape[0] * 2), 0).save(f"{sys.argv[2]}/{len(out):02d}.png")
for o in out: print(*o)
