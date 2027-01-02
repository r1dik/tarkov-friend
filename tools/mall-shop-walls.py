#!/usr/bin/env python3
"""Interchange mall (the user, Dec 22: rooms without all their walls): every shop and closed room on the mall's two upper
floors gets its walls where the community map tool's plan draws them (the user's screenshots, /tmp/ic/f1.png for the
app's 1F and f2.png for 2F; positions only). Each edge of a shop or closed room is walked in 0.1 m steps; where the
plan has its black outline line there a straight 0.4 m wall goes in, in place of the traced bits along that edge; a break in the outline
at least 0.8 m long stays open (a doorway or an open shop front).
Usage: python3 tools/mall-shop-walls.py   (edits public/traced-floors.js in place)"""
import json, subprocess, math, numpy as np
from PIL import Image
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union
data = json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync('public/traced-floors.js','utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))"]))
PLANS = {'2nd Floor': ('/tmp/ic/f1.png', 0.38586, 526.15, 124.49), '3rd Floor': ('/tmp/ic/f2.png', 0.24704, 499.61, 264.1)}
W, STEP, DOOR, PROBE = 0.4, 0.1, 0.8, 0.45
def P(s):
    r = s if isinstance(s[0][0], list) else [s]; return Polygon(r[0], r[1:]).buffer(0)
def rings(g):
    rnd = lambda c: [[round(x, 2), round(z, 2)] for x, z in c.coords]
    return [rnd(g.exterior)] + [rnd(h) for h in g.interiors]
for e in data:
    if e['map'] != 'interchange' or e['floor'] not in PLANS: continue
    png, s, ax, ay = PLANS[e['floor']]
    a = np.asarray(Image.open(png).convert('RGB')).max(2)
    def black(x, z):
        u, v = ((598 - x) / 0.9143 - ax) / s, ((z + 442) / 0.9166 - ay) / s
        i, j = int(round(v)), int(round(u))
        return 0 <= i < a.shape[0] and 0 <= j < a.shape[1] and a[i, j] < 60
    rooms = [P(x) for x in e.get('shops') or []] + [P(x) for x in e.get('dark') or []]
    added = []
    for q in rooms:
        for poly in getattr(q, 'geoms', [q]):
            c = list(poly.exterior.coords)
            for (x0, z0), (x1, z1) in zip(c, c[1:]):
                L = math.hypot(x1 - x0, z1 - z0)
                if L < 0.5: continue
                nx, nz = -(z1 - z0) / L, (x1 - x0) / L
                n = int(L / STEP)
                on = []
                for k in range(n + 1):
                    t = k / max(n, 1); x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
                    on.append(any(black(x + nx * d, z + nz * d) for d in np.arange(-PROBE, PROBE + 1e-6, 0.1)))
                # breaks shorter than a door are wall too
                k = 0
                while k <= n:
                    if on[k]: k += 1; continue
                    j = k
                    while j <= n and not on[j]: j += 1
                    if (j - k) * STEP < DOOR and k > 0 and j <= n: on[k:j] = [True] * (j - k)
                    k = j
                k = 0
                while k <= n:
                    if not on[k]: k += 1; continue
                    j = k
                    while j <= n and on[j]: j += 1
                    if (j - k) * STEP >= 0.6:
                        ta, tb = k / max(n, 1), min(j, n) / max(n, 1)
                        ax_, az_, bx_, bz_ = x0 + (x1 - x0) * ta, z0 + (z1 - z0) * ta, x0 + (x1 - x0) * tb, z0 + (z1 - z0) * tb
                        # The mall is square to the map: a wall within 4 degrees of square is set square.
                        if abs(bx_ - ax_) < 0.07 * abs(bz_ - az_): ax_ = bx_ = (ax_ + bx_) / 2
                        elif abs(bz_ - az_) < 0.07 * abs(bx_ - ax_): az_ = bz_ = (az_ + bz_) / 2
                        added.append(LineString([(ax_, az_), (bx_, bz_)]).buffer(W / 2, cap_style=2, join_style=2))
                    k = j
    if added:
        # The new straight walls replace the traced bits along the same edges, which were lumpy and broken.
        # walls along both a shop and the closed room beside it merge into one, with no floor showing between them
        u = unary_union(added).buffer(0.3, join_style=2).buffer(-0.3, join_style=2)
        parts = [g for g in getattr(u, 'geoms', [u]) if g.area > 0.15]
        near = u.buffer(0.5, join_style=2)
        kept = []
        for w in e['walls']:
            g = P(w).difference(near)
            kept += [rings(q) for q in getattr(g, 'geoms', [g]) if q.area > 0.15]
        e['walls'] = kept + [rings(g) for g in parts]
        print(e['floor'], 'walls added', len(parts), round(sum(g.area for g in parts), 1), 'm2')
    json.dump(e, open(f"/tmp/mall-walls-{e['floor'][0]}.json", 'w'))
