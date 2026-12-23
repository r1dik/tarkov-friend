#!/usr/bin/env python3
"""Labyrinth from tarkov.dev's own floor picture again (Dec 23), thin straight walls like Labs.
the user: "Your labyrinth map has stray corridors, it's why I gave you a map". His map is only looked at by eye; every
shape here comes from tarkov.dev's picture:
  - floor: the picture's floor, squared (bumps under 0.7 m smoothed, edges near the axes set straight);
  - three corridor stubs the picture has and his map doesn't are left out (around chamber 5): the narrow passage
    going up from the slanted room, the bend at the end of the long south passage, the stub off the east room;
  - walls: every see-through strip inside the floor, as thin straight lines with the picture's doorways
    (tools/labs-walls.py), pieces broken by gaps too short for a door joined;
  - chamber 3: the room beside the fire corridor stays its own room, entered by the sealed door (tarkov.dev's
    position), and the narrow passage along the fire area gets its wall (where the picture shows a rail line).
Hazards, the alarm zone and everything else stay as they are.
Usage: python3 tools/labyrinth-redraw.py the-labyrinth--ground.png   (trace.yml capture=yes)"""
import json, sys, importlib.util, numpy as np
from PIL import Image
from scipy import ndimage as nd
import math
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union
from shapely import contains_xy
def load(name):
    s = importlib.util.spec_from_file_location(name, f'{__file__.rsplit("/", 1)[0]}/{name}.py'); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
lw, ib, ir = load('labs-walls'), load('icebreaker-decks'), load('icebreaker-rooms')
X0, Z0, K = -55.0, -40.0, 10            # picture pixel (u, v) is game z = Z0 + u/K, x = X0 + v/K
for m in (lw, ib): m.X0, m.Z0, m.K = X0, Z0, K
# (x, z) outlines of the stubs left out
CUT = [
    [(26.2, 33.4), (28.4, 35.6), (24.4, 39.6), (22.2, 37.4)],          # narrow passage up from the slanted room
    [(45.2, 25.0), (45.2, 34.0), (53.0, 34.0), (53.0, 25.0)],          # the bend at the end of the south passage
    [(35.6, 57.6), (35.6, 62.0), (42.5, 62.0), (42.5, 55.2), (39.0, 56.3)],          # stub off the east room's lower corner
]
DOORWAY = [(-49.5, -12.3), (-49.5, -11.5), (-48.5, -11.5), (-48.5, -12.3)]   # chamber 3: sealed door into the side room
HAND = [[[-48.1, -16.7], [-44.5, -16.7]], [[-44.5, -16.7], [-44.5, -14.7]], [[-42.6, -16.7], [-31.0, -16.7]]]

from skimage.morphology import skeletonize
from skimage.draw import polygon as dpoly
from shapely.geometry import LineString
def centre_lines(ring, res=20, tol=0.15, minlen=0.4):
    xs=[p[0] for p in ring]; zs=[p[1] for p in ring]
    x0,z0=min(xs)-0.5,min(zs)-0.5
    H=int((max(xs)-x0+0.5)*res)+2; W=int((max(zs)-z0+0.5)*res)+2
    m=np.zeros((H,W),bool); rr,cc=dpoly([(x-x0)*res for x in xs],[(z-z0)*res for z in zs],m.shape); m[rr,cc]=True
    sk=skeletonize(m); pts=set(zip(*np.nonzero(sk)))
    nb=lambda p:[(p[0]+a,p[1]+b) for a in(-1,0,1) for b in(-1,0,1) if (a or b) and (p[0]+a,p[1]+b) in pts]
    deg={p:len(nb(p)) for p in pts}
    nodes={p for p in pts if deg[p]!=2}
    seen=set(); paths=[]
    for s in nodes or list(pts)[:1]:
        for n in nb(s):
            if (s,n) in seen: continue
            path=[s,n]; seen.add((s,n)); seen.add((n,s)); prev,cur=s,n
            while cur not in nodes:
                nx=[q for q in nb(cur) if q!=prev and (cur,q) not in seen]
                if not nx: break
                seen.add((cur,nx[0])); seen.add((nx[0],cur)); prev,cur=cur,nx[0]; path.append(cur)
            paths.append(path)
    out=[]
    for p in paths:
        g=LineString([(x0+a/res,z0+b/res) for a,b in p]) if len(p)>1 else None
        if g is None: continue
        g=g.simplify(tol)
        c=list(g.coords)
        for a,b in zip(c,c[1:]):
            if math.dist(a,b)>=minlen: out.append([[round(a[0],2),round(a[1],2)],[round(b[0],2),round(b[1],2)]])
    return out


def centre(poly):
    c = list(poly.minimum_rotated_rectangle.exterior.coords)[:4]
    e = [(c[i], c[(i + 1) % 4]) for i in range(4)]; L = [math.dist(a, b) for a, b in e]
    i = 0 if L[0] >= L[1] else 1
    (a, b), (c2, d) = e[i], e[i + 2]
    m = lambda p, q: [round((p[0] + q[0]) / 2, 2), round((p[1] + q[1]) / 2, 2)]
    return [m(a, d), m(b, c2)], max(L), min(L)

def poly_mask(shape, pts):
    H, W = shape; vv, uu = np.mgrid[0:H, 0:W]
    return contains_xy(Polygon([((z - Z0) * K, (x - X0) * K) for x, z in pts]), uu + 0.5, vv + 0.5)

def main(png):
    a = np.asarray(Image.open(png).convert('RGB')).copy()
    see = (a[..., 0] > 170) & (a[..., 1] < 100) & (a[..., 2] > 170)
    for c in CUT: a[poly_mask(see.shape, c)] = [255, 0, 255]
    a[poly_mask(see.shape, DOORWAY)] = [60, 60, 60]
    Image.fromarray(a).save('/tmp/labyrinth-cut.png')
    see = (a[..., 0] > 170) & (a[..., 1] < 100) & (a[..., 2] > 170)
    floor = nd.binary_closing(~see, structure=lw.disk(4))
    floor = ir.squared(floor)
    lab, n = nd.label(floor)
    sz = nd.sum(floor, lab, range(1, n + 1)); floor = np.isin(lab, np.nonzero(sz >= 400)[0] + 1)
    slabs = ir.orthogonal(ib.mask_to_shapes(floor, min_area=400, simp=3))
    lines, shapes = lw.walls_of('/tmp/labyrinth-cut.png')
    # slanted and thick pieces: each becomes the centre line of its long side (thin, like the rest)
    for sh in shapes:
        lines += [l for l in centre_lines(sh[0]) if math.dist(*l) >= 0.6]
    # walls the earlier drawing had (also from tarkov.dev's picture, Dec 15) that the thin pass missed:
    # added back wherever no new line already runs along them
    new = [LineString(l) for l in lines]
    for l in json.load(open(__file__.replace('labyrinth-redraw.py', 'labyrinth-v0322-walls.json'))):
        g = LineString(l)
        if g.length < 0.5: continue
        near = unary_union([n for n in new if n.distance(g) < 0.6]) if any(n.distance(g) < 0.6 for n in new) else None
        covered = 0 if near is None else g.intersection(near.buffer(0.5)).length / g.length
        if covered < 0.6: lines.append(l); new.append(g)
    def snap(l):
        (x1, z1), (x2, z2) = l; ang = abs(math.degrees(math.atan2(z2 - z1, x2 - x1))) % 180
        if min(ang, 180 - ang) < 8: z1 = z2 = round((z1 + z2) / 2, 2)
        elif abs(ang - 90) < 8: x1 = x2 = round((x1 + x2) / 2, 2)
        return [[x1, z1], [x2, z2]]
    return slabs, [snap(l) for l in lines] + HAND, []

if __name__ == '__main__':
    slabs, lines, walls = main(sys.argv[1])
    p = 'public/drawn-maps.js'; L = open(p).read().split('\n')
    tag = "  'the-labyrinth': "
    i = next(i for i, l in enumerate(L) if l.startswith(tag))
    body = L[i][len(tag):]; end = body.rstrip().endswith(',')
    d = json.loads(body.rstrip().rstrip(','))
    d['floors']['ground'] = {'slabs': slabs, 'walls': walls, 'lines': lines, 'handLines': HAND}
    L[i] = tag + json.dumps(d, separators=(',', ':')) + (',' if end else '')
    open(p, 'w').write('\n'.join(L))
    print(len(slabs), 'floor parts', len(lines), 'wall lines', len(walls), 'blocks')
