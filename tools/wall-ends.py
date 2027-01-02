#!/usr/bin/env python3
"""Wall ends that stop just short of another wall (Dec 22: mall 2F inner walls left small gaps at their ends after the
shop-wall pass). For the app's own floor drawings:
  - traced-floors.js (Reserve, Customs, Interchange mall): wall shapes closer than 0.7 m to another wall are joined
    (a break of 0.8 m or more is a doorway and stays), and short wall bits standing loose inside a closed room go;
  - drawn-maps.js (Labs): a wall line whose end stops under 0.7 m short of another wall or the floor's edge, in line
    with itself, is carried on to meet it.
Usage: python3 tools/wall-ends.py check | fix   (check exits 1 when any end stops short; run it before a release)"""
import json, subprocess, sys
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union, nearest_points
MODE = sys.argv[1] if len(sys.argv) > 1 else 'check'
JOIN, REACH = 0.35, 0.7
def P(s):
    r = s if isinstance(s[0][0], list) else [s]; return Polygon(r[0], r[1:]).buffer(0)
def rings(g):
    rnd = lambda c: [[round(x, 2), round(z, 2)] for x, z in c.coords]
    return [rnd(g.exterior)] + [rnd(h) for h in g.interiors]
FOUND = []
def parts(g): return [q for q in getattr(g, 'geoms', [g]) if not q.is_empty]

def traced():  # snap_lines is defined below and looked up when this runs
    text = open('public/traced-floors.js').read(); at = text.index('window.TRACED_FLOORS = ')
    data = json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync('public/traced-floors.js','utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))"]))
    for e in data:
        ws = [P(w) for w in e.get('walls') or []]
        if e.get('lines'):
            base = [unary_union([P(x) for x in e.get('shapes') or []]).boundary] + ws
            n = snap_lines(e['lines'], base)
            if n: FOUND.append(1); print(f"{e['map']} {e['names'][0]} {e['floor']}: {n} wall line ends just short of another wall")
        if not ws: continue
        u = unary_union(ws)
        short = 0
        comps = parts(u)
        for i, a in enumerate(comps):
            d = min((a.distance(b) for j, b in enumerate(comps) if j != i), default=9)
            if 0 < d < 2 * JOIN: short += 1
        dark = unary_union([P(d) for d in e.get('dark') or []]) if e.get('dark') else None
        loose = [q for q in comps if dark is not None and q.area < 1.0 and dark.buffer(-0.3).contains(q)]
        tag = f"{e['map']} {e['names'][0]} {e['floor']}"
        if short or loose: FOUND.append(1); print(f'{tag}: {short} wall ends just short of another wall, {len(loose)} loose bits in closed rooms')
        if MODE == 'fix' and (short or loose):
            v = u.difference(unary_union(loose)) if loose else u
            v = v.buffer(JOIN, join_style=2).buffer(-JOIN, join_style=2)
            # what closing leaves (an end meeting a wall's side at a corner) gets a short bar across the gap
            cs = parts(v); bars = []
            for i, a in enumerate(cs):
                for j in range(i + 1, len(cs)):
                    if 0 < a.distance(cs[j]) < 2 * JOIN:
                        p, q = nearest_points(a, cs[j]); bars.append(LineString([p, q]).buffer(0.2, cap_style=3, join_style=2))
            if bars: v = unary_union([v] + bars)
            e['walls'] = [rings(q) for q in parts(v) if q.area > 0.05]
    if MODE == 'fix':
        open('public/traced-floors.js', 'w').write(text[:at] + 'window.TRACED_FLOORS = ' + json.dumps(data) + ';\n')

def snap_lines(lines, base):
    """Carry each line end that stops under REACH short of another line or of base, in line with itself, on to it."""
    n = 0
    for k, l in enumerate(lines):
        others = unary_union([LineString(m) for j, m in enumerate(lines) if j != k] + base)
        for end in (0, 1):
            (ex, ez), (ox, oz) = (l[0], l[1]) if end == 0 else (l[1], l[0])
            L_ = ((ex - ox) ** 2 + (ez - oz) ** 2) ** 0.5
            if L_ < 1e-6 or others.distance(Point(ex, ez)) < 0.05: continue
            dx, dz = (ex - ox) / L_, (ez - oz) / L_
            hit = LineString([(ex, ez), (ex + dx * REACH, ez + dz * REACH)]).intersection(others)
            if hit.is_empty: continue
            t = min(Point(ex, ez).distance(Point(c)) for q in parts(hit) for c in q.coords)
            n += 1
            if MODE == 'fix': l[end] = [round(ex + dx * t, 2), round(ez + dz * t, 2)]
    return n

def labs():
    p = 'public/drawn-maps.js'; L = open(p).read().split('\n')
    i = next(i for i, l in enumerate(L) if l.startswith("Object.assign(window.DRAWN_MAPS['the-lab'], {\"floors\""))
    a = L[i].index('{'); b = L[i].rindex(');'); d = json.loads(L[i][a:b])
    for key, f in d['floors'].items():
        base = [unary_union([P(s) for s in f['slabs']]).boundary] + [P(w) for w in f.get('walls') or []]
        n = snap_lines(f.get('lines') or [], base)
        if n: FOUND.append(1); print(f'the-lab {key}: {n} wall line ends just short of another wall')
    if MODE == 'fix':
        L[i] = L[i][:a] + json.dumps(d, separators=(',', ':')) + L[i][b:]; open(p, 'w').write('\n'.join(L))
traced(); labs()
if MODE == 'check': print('wall ends: all meet' if not FOUND else 'wall ends: some stop short'); sys.exit(1 if FOUND else 0)
