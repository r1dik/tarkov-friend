#!/usr/bin/env python3
"""Labyrinth from tarkov.dev's own floor picture again (Dec 23), thin straight walls like Labs.
Bryan: "Your labyrinth map has stray corridors, it's why I gave you a map". His map is only looked at by eye; every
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
from shapely.geometry import Polygon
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
    # thick blocks: keep the pits (squares of 1.5 m or more), drop ragged pieces
    keep = [s for s in shapes if Polygon(s[0]).area >= 2.0 and Polygon(s[0]).minimum_rotated_rectangle.area < 1.4 * Polygon(s[0]).area]
    return slabs, lines + HAND, keep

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
