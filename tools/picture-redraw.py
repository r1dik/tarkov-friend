#!/usr/bin/env python3
"""Redraw traced floors (public/traced-floors.js) from tarkov.dev's own floor pictures, the way The Lab was redrawn
(the user, Dec 22: "redraw reserve too ... and customs").

Pictures are captured with tools/capture-floors.js through trace.yml (capture=yes, with boxes); they are not kept in
the repo. In tarkov.dev's floor pictures the walls are left see-through:
  - an upper floor or tunnel level is everything that isn't see-through (seams under 0.8 m closed), its walls the
    see-through strips inside it, so doorways are the gaps in them;
  - on the ground the picture is the satellite view with the building walls see-through, so the building is what
    those walls close in, and its walls are the walls themselves;
  - a building's shell (from its ground walls) that an upper floor doesn't cover is drawn dark, as nothing to walk on.
Every edge within a few degrees of the building's own walls is made exactly square to them (buildings on Reserve and
Customs sit at an angle, so square means square to the building, not to the map). Stair flights are kept as they
were (placed from the user's reference plans).
Run: python3 tools/picture-redraw.py captures/
"""
import json, re, sys, math
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure
from shapely.geometry import Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / 'public' / 'traced-floors.js'
K = 10

# What to redraw: the traced entry (map, first name, floor), and the capture that holds it.
JOBS = [
    # Customs boiler's tunnel and Reserve's tunnels and bunkers, all in one level: redrawn from the pictures.
    {'map': 'customs', 'name': 'boiler', 'floor': 'Underground', 'pic': 'customs--Underground--80_-106', 'origin': (80, -106)},
    {'map': 'reserve', 'name': 'Underground', 'floor': 'Bunkers', 'pic': 'reserve--Bunkers---274_-208', 'origin': (-274, -208)},
]
# Floors drawn from the user's reference plans (Customs boiler and warehouse 17, every Reserve building): their rooms,
# dark areas and stairs stay as the plans have them, and every wall is made square to its building.
TIDY = {'customs': ['boiler', 'warehouse 17'],
        'reserve': ['White King', 'White Bishop', 'Black Bishop', 'White Pawn', 'Black Pawn', 'White Knight', 'Black Knight', 'Dome', 'train depot', 'towers', 'outbuildings']}

def turn_of(pts):
    """The way most of an outline runs, in degrees from 0 to 90."""
    bins = np.zeros(90)
    for i in range(len(pts)):
        (ax, az), (bx, bz) = pts[i], pts[(i + 1) % len(pts)]
        l = math.hypot(bx - ax, bz - az)
        if l: bins[int(round(math.degrees(math.atan2(bz - az, bx - ax)) % 90)) % 90] += l
    sm = bins + 0.5 * np.roll(bins, 1) + 0.5 * np.roll(bins, -1)
    b = int(np.argmax(sm))
    ks = [(b - 1) % 90, b, (b + 1) % 90]
    w = sum(bins[k] for k in ks)
    return (sum((b + d) * bins[k] for d, k in zip((-1, 0, 1), ks)) / w) if w else float(b)

def square(ring, turn, tol=0.3):
    r = math.radians(turn); c, s = math.cos(r), math.sin(r)
    p = [[x * c + z * s, -x * s + z * c] for x, z in ring]      # into the building's own frame
    n = len(p)
    for _ in range(2):
        for i in range(n):
            a, b = p[i], p[(i + 1) % n]
            du, dv = abs(a[0] - b[0]), abs(a[1] - b[1])
            if max(du, dv) < 0.8: continue      # short bits of a curve stay as they are
            if du < tol and dv > 3 * du: a[0] = b[0] = (a[0] + b[0]) / 2
            elif dv < tol and du > 3 * dv: a[1] = b[1] = (a[1] + b[1]) / 2
    out = []
    for i in range(n):
        a, b, q = p[i - 1], p[i], p[(i + 1) % n]
        if abs((b[0] - a[0]) * (q[1] - b[1]) - (b[1] - a[1]) * (q[0] - b[0])) > 1e-6 and (a[0], a[1]) != (b[0], b[1]): out.append(b)
    return [[round(u * c - v * s, 2), round(u * s + v * c, 2)] for u, v in out]

def polys(mask, origin, min_area, simplify):
    x0, z0 = origin
    pad = np.pad(mask, 1)
    found = []
    for c in measure.find_contours(pad.astype(float), 0.5):
        if len(c) < 4: continue
        g = Polygon([[x0 + (r - 1) / K, z0 + (q - 1) / K] for r, q in c]).buffer(0)
        if g.area >= 0.2: found.append(g)
    found.sort(key=lambda g: -g.area)
    groups = []
    for g in found:
        pt = g.representative_point()
        home = next((o for o in groups if o['shell'].contains(pt)), None)
        if home is None: groups.append({'shell': g, 'holes': []})
        elif not any(h.contains(pt) for h in home['holes']): home['holes'].append(g)
        else: groups.append({'shell': g, 'holes': []})
    res = []
    for o in groups:
        g = o['shell'].difference(unary_union(o['holes'])) if o['holes'] else o['shell']
        for q in getattr(g, 'geoms', [g]):
            if q.geom_type == 'Polygon' and q.area >= min_area: res.append(q.simplify(simplify, preserve_topology=True))
    return res

def rings(g, turn):
    rs = [square(list(g.exterior.coords)[:-1], turn)] + [square(list(h.coords)[:-1], turn) for h in g.interiors]
    rs = [r for r in rs if len(r) >= 3]
    return rs if rs and Polygon(rs[0]).area > 0.1 else None

def see(png):
    a = np.array(Image.open(png).convert('RGB')).astype(int)
    return (a[..., 0] > 170) & (a[..., 1] < 110) & (a[..., 2] > 170)

def keep_big(m, area):
    lab, n = ndi.label(m)
    if not n: return m
    sz = ndi.sum(m, lab, range(1, n + 1))
    return np.isin(lab, 1 + np.where(sz >= area * K * K)[0])

def ground_masks(png):
    S = see(png)
    # doorways in the outer walls are closed over (up to 4 m) before the walls are filled in
    shell = ndi.binary_fill_holes(ndi.binary_closing(np.pad(S, 25), iterations=22))[25:-25, 25:-25]
    shell = keep_big(ndi.binary_opening(shell, iterations=3), 25)
    walls = keep_big(S & shell, 0.15)
    return shell, walls

def floor_masks(png):
    S = see(png)
    F = ndi.binary_opening(~S, iterations=1)
    F1 = ndi.binary_closing(F, iterations=1)
    C = keep_big(ndi.binary_closing(F, iterations=4), 1.5)
    hl, hn = ndi.label(~C)
    if hn:
        hs = ndi.sum(~C, hl, range(1, hn + 1))
        edge = set(np.unique(np.r_[hl[0], hl[-1], hl[:, 0], hl[:, -1]]))
        C |= np.isin(hl, [i + 1 for i in range(hn) if hs[i] < 1.0 * K * K and (i + 1) not in edge])
    return C, keep_big(C & ~F1, 0.15)

def redraw(job, folder):
    pic = folder / f"{job['pic']}.png"
    if job.get('mode') == 'ground': floor, walls = ground_masks(pic)
    else: floor, walls = floor_masks(pic)
    dark = None
    if job.get('shell'):
        shell, _ = ground_masks(folder / f"{job['shell']}.png")
        dark = keep_big(shell & ~ndi.binary_dilation(floor, iterations=2), 2)
    fl = polys(floor, job['origin'], 1.0, 0.12)
    turns = [(g, turn_of(list(g.exterior.coords)[:-1])) for g in fl]
    whole = max(turns, key=lambda t: t[0].area)[1] if turns else 0
    def turn_at(g):
        pt = g.representative_point()
        hit = next((t for h, t in turns if h.buffer(1).contains(pt)), None)
        return whole if hit is None else hit
    shapes = [r for g, t in turns if (r := rings(g, t))]
    wall = [r for g in polys(walls, job['origin'], 0.15, 0.06) if (r := rings(g, turn_at(g)))]
    darks = [r for g in polys(dark, job['origin'], 2, 0.15) if (r := rings(g, turn_at(g) if turns else whole))] if dark is not None else []
    return shapes, wall, darks

def tidy(entry):
    """Square every ring and line of a floor drawn from a reference plan to its own building's walls (an entry can
    hold several buildings, each at its own angle)."""
    shapes = entry.get('shapes') or []
    if not shapes: return
    homes = [(Polygon(sh[0]).buffer(0), turn_of(sh[0])) for sh in shapes if len(sh[0]) >= 3]
    def turn_at(pts):
        c = Polygon(pts).buffer(0).representative_point() if len(pts) >= 3 else Polygon([*pts, pts[0]] if len(pts) == 2 else pts * 3).centroid
        best = min(homes, key=lambda h: h[0].distance(c))
        return best[1]
    # Plans traced from a low-resolution picture (Customs) have ragged edges: smoothed first, then squared.
    tol = 0.35 if entry['map'] == 'customs' else 0.12
    def smooth(ring):
        g = Polygon(ring).buffer(0)
        if g.geom_type != 'Polygon' or g.area < 0.3: return ring
        g = g.simplify(tol, preserve_topology=True)
        return [list(q) for q in g.exterior.coords[:-1]]
    sq = lambda sh, t: [r for r in (square(smooth(ring), t) for ring in sh) if len(r) >= 3]
    entry['shapes'] = [r for (g, t), sh in zip(homes, shapes) if (r := sq(sh, t))]
    for key in ('walls', 'dark'):
        if entry.get(key): entry[key] = [r for sh in entry[key] if (r := sq(sh, turn_at(sh[0])))]
    if entry.get('lines'):
        out = []
        for line in entry['lines']:
            r = math.radians(turn_at(line)); c, s_ = math.cos(r), math.sin(r)
            p = [[x * c + z * s_, -x * s_ + z * c] for x, z in line]
            for a, b in zip(p, p[1:]):
                du, dv = abs(a[0] - b[0]), abs(a[1] - b[1])
                if du < 0.3 and dv > 3 * du: a[0] = b[0] = (a[0] + b[0]) / 2
                elif dv < 0.3 and du > 3 * dv: a[1] = b[1] = (a[1] + b[1]) / 2
            out.append([[round(u * c - v * s_, 2), round(u * s_ + v * c, 2)] for u, v in p])
        entry['lines'] = out
    if entry.get('flights'):
        entry['flights'] = [[square(ring, turn_at(ring), tol=0.6) or ring, k] for ring, k in entry['flights']]
    entry['tidied'] = 'square to the building, Dec 22'

def main():
    folder = Path(sys.argv[1])
    src = FILE.read_text()
    m = re.search(r'window\.TRACED_FLOORS = (\[.*\]);', src, re.S)
    data = json.loads(m.group(1))
    for job in JOBS:
        entry = next(t for t in data if t['map'] == job['map'] and t['floor'] == job['floor'] and job['name'] in t['names'])
        shapes, walls, dark = redraw(job, folder)
        entry.update({'shapes': shapes, 'walls': walls, 'dark': dark, 'lines': [], 'bare': True, 'redrawn': 'tarkov.dev pictures, Dec 22'})
        entry.pop('wells', None)
        print(job['map'], job['name'], job['floor'], len(shapes), 'floor shapes,', len(walls), 'walls,', len(dark), 'dark,', len(entry.get('flights') or []), 'flights kept')
    for t in data:
        if any(n in TIDY.get(t['map'], []) for n in t['names']) and not t.get('redrawn'):
            tidy(t)
            print('squared', t['map'], t['names'][0], t['floor'])
    FILE.write_text(src[:m.start(1)] + json.dumps(data, separators=(',', ':')) + src[m.end(1):])

if __name__ == '__main__':
    main()
