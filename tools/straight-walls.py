#!/usr/bin/env python3
"""Redraws the walls of a traced floor as straight lines of one width, the way the chess buildings' plans are
drawn (the user, Dec 22: Reserve's underground walls were thick and lumpy). For each building part of the floor:
  - the walls are drawn on a grid turned to that part's own walls;
  - long straight runs along the grid are kept as one centre line each (a door gap stays a gap);
  - small square blocks (pillars) stay as small squares; specks are dropped;
  - big solid blocks (rock between tunnels) are cut out of the floor, so they read as outside;
  - the floor outline, dark rooms and stair flights are squared to the same grid.
Usage: python3 tools/straight-walls.py in.json out.json   (one TRACED_FLOORS entry in, the same entry out)"""
import json, math, sys
import numpy as np
from shapely.geometry import Polygon, box as sbox
from shapely.ops import unary_union
from skimage import draw, measure
from scipy import ndimage as ndi
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import importlib.util
spec = importlib.util.spec_from_file_location('pr', __file__.rsplit('/', 1)[0] + '/picture-redraw.py')
pr = importlib.util.module_from_spec(spec); spec.loader.exec_module(pr)
turn_of, square = pr.turn_of, pr.square

K = 10            # grid cells per metre
RUN = 6           # a wall run is at least this many cells long (0.6 m)
BLOCK = 1.4       # thicker than this (metres) is solid rock, not a wall
SPECK = 0.12      # m2

def ringsof(sh): return sh if isinstance(sh[0][0], list) else [sh]
def poly(sh):
    r = ringsof(sh)
    return Polygon(r[0], r[1:]).buffer(0)

def rot(pts, t):
    c, s = math.cos(t), math.sin(t)
    return [[x * c + z * s, -x * s + z * c] for x, z in pts]
def unrot(pts, t):
    c, s = math.cos(t), math.sin(t)
    return [[round(u * c - v * s, 2), round(u * s + v * c, 2)] for u, v in pts]

def clean(entry, walls_only=False):
    shapes = [poly(s) for s in entry['shapes']]
    homes = [(g, turn_of(list(g.exterior.coords)[:-1])) for g in shapes if g.area > 1]
    def home_of(g):
        c = g.representative_point()
        return min(range(len(homes)), key=lambda i: homes[i][0].distance(c))
    walls = [poly(w) for w in entry.get('walls') or []]
    walls = [w for w in walls if not w.is_empty and w.area > 0]
    by_home = {}
    for w in walls: by_home.setdefault(home_of(w), []).append(w)
    lines, pillars, rock = [], [], []
    for hi, ws in by_home.items():
        t = math.radians(homes[hi][1])
        rw = [Polygon(rot(list(w.exterior.coords), t), [rot(list(h.coords), t) for h in w.interiors]).buffer(0) for w in ws]
        u = unary_union(rw)
        u0, v0, u1, v1 = u.bounds
        W, H = int((u1 - u0) * K) + 4, int((v1 - v0) * K) + 4
        m = np.zeros((H, W), bool)
        for g in getattr(u, 'geoms', [u]):
            if g.geom_type != 'Polygon': continue
            ex = np.array(g.exterior.coords)
            rr, cc = draw.polygon((ex[:, 1] - v0) * K + 2, (ex[:, 0] - u0) * K + 2, m.shape)
            m[rr, cc] = True
            for h in g.interiors:
                hx = np.array(h.coords); rr, cc = draw.polygon((hx[:, 1] - v0) * K + 2, (hx[:, 0] - u0) * K + 2, m.shape); m[rr, cc] = False
        to_m = lambda r, c: [u0 + (c - 2) / K, v0 + (r - 2) / K]
        lab, n = ndi.label(m)
        dist = ndi.distance_transform_edt(m)
        for i in range(1, n + 1):
            comp = lab == i
            area = comp.sum() / K / K
            if area < SPECK: continue
            thick = 2 * dist[comp].max() / K
            rr, cc = np.nonzero(comp)
            if thick > BLOCK and area > 4 and walls_only:
                # Keep the layout: a solid block stays a block, squared.
                for c in measure.find_contours(np.pad(comp, 1).astype(float), 0.5):
                    g = Polygon([to_m(r - 1, q - 1) for r, q in c]).buffer(0).simplify(0.3)
                    if g.geom_type == 'Polygon' and g.area > 2: pillars.append([unrot(square(list(g.exterior.coords)[:-1], 0, tol=0.5), t)])
                continue
            if thick > BLOCK and area > 4:
                # Solid rock between tunnels: cut it out of the floor, squared.
                for c in measure.find_contours(np.pad(comp, 1).astype(float), 0.5):
                    g = Polygon([to_m(r - 1, q - 1) for r, q in c]).buffer(0).simplify(0.3)
                    if g.geom_type == 'Polygon' and g.area > 2: rock.append(unrot(square(list(g.exterior.coords)[:-1], 0, tol=0.5), t))
                continue
            hspan, vspan = (cc.max() - cc.min() + 1) / K, (rr.max() - rr.min() + 1) / K
            if area < 2.5 and max(hspan, vspan) < 2.2 * max(min(hspan, vspan), 0.3) and max(hspan, vspan) < 1.6:
                # A pillar: a small square.
                a, b = to_m(rr.min(), cc.min()), to_m(rr.max() + 1, cc.max() + 1)
                pillars.append([unrot([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], t)])
                continue
            # Straight runs along the grid, each drawn as its centre line.
            for axis in (1, 0):
                st = np.ones((1, RUN), bool) if axis == 1 else np.ones((RUN, 1), bool)
                runs = ndi.binary_opening(comp, structure=st)
                rl, rn = ndi.label(runs)
                for j in range(1, rn + 1):
                    r2, c2 = np.nonzero(rl == j)
                    if axis == 1:
                        if (c2.max() - c2.min() + 1) < RUN: continue
                        v = r2.mean(); p0, p1 = to_m(v, c2.min()), to_m(v, c2.max() + 1)
                    else:
                        if (r2.max() - r2.min() + 1) < RUN: continue
                        uu = c2.mean(); p0, p1 = to_m(r2.min(), uu), to_m(r2.max() + 1, uu)
                    if math.dist(p0, p1) >= 0.5: lines.append(unrot([p0, p1], t))
    if walls_only:
        entry.update(walls=pillars, lines=lines)
        return entry
    # A wall that runs both ways at a corner gives two lines that meet; short overlaps are fine at 3 px.
    floor = unary_union(shapes)
    if rock: floor = floor.difference(unary_union([Polygon(r).buffer(0) for r in rock]))
    out_shapes = []
    for g in getattr(floor, 'geoms', [floor]):
        if g.geom_type != 'Polygon' or g.area < 1: continue
        t = homes[home_of(g)][1]
        g = g.simplify(0.25, preserve_topology=True)
        rs = [square(list(g.exterior.coords)[:-1], t)] + [square(list(h.coords)[:-1], t) for h in g.interiors if Polygon(h).area > 1]
        rs = [r for r in rs if len(r) >= 3]
        if rs: out_shapes.append(rs)
    dark = []
    for d in entry.get('dark') or []:
        g = poly(d).simplify(0.25, preserve_topology=True)
        if g.geom_type == 'Polygon' and g.area > 0.5: dark.append([square(list(g.exterior.coords)[:-1], homes[home_of(g)][1])])
    flights = []
    for ring, k in entry.get('flights') or []:
        g = Polygon(ring).buffer(0)
        flights.append([square(ring, homes[home_of(g)][1], tol=0.6) or ring, k])
    entry.update(shapes=out_shapes, walls=pillars, lines=lines, dark=dark, flights=flights, bare=False)
    entry['straightened'] = 'walls as straight lines of one width, Dec 22'
    return entry

if __name__ == '__main__':
    e = json.load(open(sys.argv[1]))
    out = clean(e)
    print({k: len(out.get(k) or []) for k in ('shapes', 'walls', 'lines', 'dark', 'flights')})
    json.dump(out, open(sys.argv[2], 'w'))
