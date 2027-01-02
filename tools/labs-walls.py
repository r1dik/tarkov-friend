#!/usr/bin/env python3
"""Labs walls from tarkov.dev's own floor pictures again, thin ones included (the user, Dec 22: "See how red room doesn't
have all of its walls"). The pictures leave walls see-through; tools/labs-redraw.py kept only strips thicker than
0.25 m, so rooms whose walls are one picture pixel thin (0.1 m) were left open, like the Red keycard room's top and
east walls. Here every see-through strip inside the floor is a wall:
  - straight runs at least 0.9 m long and at most 0.8 m thick become 2-point centre lines (drawn one width),
  - what is left (thick blocks, slanted walls, pillars) stays a filled shape,
  - door gaps are the breaks in the strips, as in the pictures.
Only the walls are replaced; floors, stairs, sectors and names stay as they are.
Usage: python3 tools/labs-walls.py /path/to/captures   (the-lab--<level>.png from trace.yml capture=yes;
       edits the labs-redraw block of public/drawn-maps.js)"""
import json, sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import box
from shapely.ops import unary_union
X0, Z0, K = -290.0, -480.0, 10          # picture pixel (u, v) is game z = Z0 + u/K, x = X0 + v/K
LEVELS = {'ground': 'ground', 'Second Level': 'Second_Level', 'Technical': 'Technical'}
RUN, THICK = 9, 8                        # pixels: shortest straight run, thickest strip drawn as a line

def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r

def join_runs(lines, gap=0.7, tol=0.2):
    """Pieces of one wall broken by breaks too short to be a door (under 0.7 m) become one line."""
    out = []
    for ax in (0, 1):   # ax 0: x fixed (runs along z); ax 1: z fixed (runs along x)
        segs = sorted(([l[0][ax], min(l[0][1 - ax], l[1][1 - ax]), max(l[0][1 - ax], l[1][1 - ax])] for l in lines if l[0][ax] == l[1][ax]), key=lambda t: (t[0], t[1]))
        rows = []
        for c, a, b in segs:
            row = next((r for r in rows if abs(r[0] - c) <= tol), None)
            if row is None: rows.append([c, [[a, b]]])
            else: row[1].append([a, b])
        for c, rs in rows:
            rs.sort(); cur = rs[0][:]
            for a, b in rs[1:]:
                if a - cur[1] <= gap: cur[1] = max(cur[1], b)
                else: out.append((ax, c, cur)); cur = [a, b]
            out.append((ax, c, cur))
    res = []
    for ax, c, (a, b) in out:
        res.append([[round(c, 2), round(a, 2)], [round(c, 2), round(b, 2)]] if ax == 0 else [[round(a, 2), round(c, 2)], [round(b, 2), round(c, 2)]])
    return res

def walls_of(png):
    a = np.asarray(Image.open(png).convert('RGB')).astype(int)
    see = (a[..., 0] > 170) & (a[..., 1] < 100) & (a[..., 2] > 170)
    floor = nd.binary_closing(~see, structure=disk(4), iterations=1)
    w = floor & see
    lab, n = nd.label(w)
    if n:
        size = nd.sum(w, lab, range(1, n + 1)); w = np.isin(lab, np.nonzero(size >= 3)[0] + 1)
    lines, used = [], np.zeros_like(w)
    for axis, se in ((1, np.ones((1, RUN), bool)), (0, np.ones((RUN, 1), bool))):
        runs = nd.binary_opening(w, structure=se)
        lab, n = nd.label(runs)
        for sl in nd.find_objects(lab):
            r0, r1, c0, c1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
            thick = (r1 - r0) if axis == 1 else (c1 - c0)
            if thick > THICK: continue
            if axis == 1:   # along u (z), centre row v
                x = X0 + (r0 + r1) / 2 / K; lines.append([[round(x, 2), round(Z0 + c0 / K, 2)], [round(x, 2), round(Z0 + c1 / K, 2)]])
            else:
                z = Z0 + (c0 + c1) / 2 / K; lines.append([[round(X0 + r0 / K, 2), round(z, 2)], [round(X0 + r1 / K, 2), round(z, 2)]])
            used[sl] |= runs[sl]
    lines = join_runs(lines)
    rest = w & ~nd.binary_dilation(used, iterations=1)
    lab, n = nd.label(rest)
    shapes = []
    for i, sl in enumerate(nd.find_objects(lab), 1):
        m = lab[sl] == i
        if m.sum() < 25: continue        # under 0.25 m2: a speck
        boxes = []
        for rr in range(m.shape[0]):
            row = np.concatenate([[0], m[rr].astype(int), [0]]); d = np.diff(row)
            for s, e in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
                v = sl[0].start + rr; boxes.append(box(sl[1].start + s, v, sl[1].start + e, v + 1))
        g = unary_union(boxes).simplify(0.6)
        for q in getattr(g, 'geoms', [g]):
            if q.area < 25: continue
            shapes.append([[[round(X0 + y / K, 2), round(Z0 + x / K, 2)] for x, y in q.exterior.coords]] +
                          [[[round(X0 + y / K, 2), round(Z0 + x / K, 2)] for x, y in h.coords] for h in q.interiors])
    return lines, shapes

if __name__ == '__main__':
    src = sys.argv[1]
    p = 'public/drawn-maps.js'; L = open(p).read().split('\n')
    i = next(i for i, l in enumerate(L) if l.startswith("Object.assign(window.DRAWN_MAPS['the-lab'], {\"floors\""))
    a = L[i].index('{'); b = L[i].rindex(');'); d = json.loads(L[i][a:b])
    for key, file in LEVELS.items():
        lines, shapes = walls_of(f'{src}/the-lab--{file}.png')
        f = d['floors'][key]
        keep = f.get('handLines', [])   # walls added by hand (the Black keycard room) stay
        f['lines'] = lines + keep; f['walls'] = shapes; f['straightened'] = 'walls from the pictures, thin ones too, Dec 22'
        print(key, len(lines), 'lines', len(shapes), 'shapes')
    L[i] = L[i][:a] + json.dumps(d, separators=(',', ':')) + L[i][b:]
    open(p, 'w').write('\n'.join(L))
