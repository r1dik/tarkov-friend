#!/usr/bin/env python3
"""Labs redrawn for the Drawing style (the user, Dec 21: "Redraw Labs").

Each floor is traced from tarkov.dev's own floor pictures of The Lab (captured with tools/capture-floors.js through
trace.yml capture=yes; the pictures are not kept in the repo). In those pictures the walls are left see-through, so:
  - the floor is everything that isn't see-through, with seams under 0.8 m closed,
  - the walls are the see-through strips inside that floor (thicker than 0.25 m), so doorways are the gaps in them,
  - every edge within a few degrees of square is made exactly square, so walls run straight.
Stair flights are boxes measured by hand on the same pictures (wooden or metal flights, each square to the walls
around it). Sector areas reuse the boxes in tools/labs-sectors.py, cut to the new floors.
Writes a block at the end of public/drawn-maps.js between the "labs-redraw" marker lines, so it can be run again.
Run: python3 tools/labs-redraw.py captures/   (folder with the-lab--ground.png, --Second_Level.png, --Technical.png)
"""
import json, sys, importlib.util
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / 'public' / 'drawn-maps.js'
START, END = '// labs-redraw:start', '// labs-redraw:end'
X0, Z0, K = -290.0, -480.0, 10          # picture pixel (u, v) is game z = Z0 + u/K, x = X0 + v/K
PICS = {'ground': 'ground', 'Second Level': 'Second_Level', 'Technical': 'Technical'}

# Stair flights, [x0, x1, z0, z1] in game metres, measured on tarkov.dev's floor pictures. A U-shaped stair is
# its runs, each a box. 'up' and 'down' are from that floor.
R = lambda x0, x1, z0, z1: [x0, x1, z0, z1]
MAIN = {  # flights between the 1st and 2nd levels: down on the 2nd level, up on the 1st
    'reception west': [R(-259.75, -249.55, -358.4, -356.6)],
    'reception main': [R(-259.4, -249.5, -347.4, -341.45)],
    'reception east': [R(-259.8, -249.5, -332.8, -330.8)],
    'security #1': [R(-257.5, -252.0, -380.9, -379.0), R(-257.5, -254.45, -379.0, -377.0)],
    'security office': [R(-253.9, -249.1, -306.3, -304.4), R(-253.9, -252.0, -307.45, -306.3)],
    'hall west north': [R(-242.4, -231.8, -369.5, -367.6)],
    'hall east north': [R(-242.4, -231.8, -319.0, -317.1)],
    'hall west south': [R(-218.4, -208.1, -369.4, -367.6)],
    'hall centre': [R(-218.1, -207.8, -347.3, -341.3)],
    'hall east south': [R(-218.4, -208.1, -319.0, -317.0)],
    'cafeteria': [R(-210.6, -207.6, -285.2, -281.0)],
    'security #2': [R(-210.3, -206.2, -380.9, -379.0), R(-208.0, -206.2, -379.0, -377.0)],
    'offices #1 west': [R(-192.7, -183.1, -383.1, -380.2)],
    'offices #1 east': [R(-192.7, -183.1, -305.2, -302.3)],
    'work area north west': [R(-190.5, -180.9, -352.8, -350.0)],
    'work area north east': [R(-190.5, -181.0, -337.6, -334.9)],
    'work area south west': [R(-160.4, -149.1, -352.7, -350.0)],
    'work area south east': [R(-160.4, -149.1, -337.6, -334.9)],
    'offices #2 west': [R(-158.4, -146.9, -383.1, -380.2)],
    'offices #2 east': [R(-158.3, -146.9, -305.2, -302.2)],
    'control room west': [R(-139.4, -129.0, -331.1, -329.1)],
    'control room east': [R(-135.5, -129.0, -289.2, -287.0)],
    'warehouse corner': [R(-119.8, -114.2, -286.7, -284.6), R(-116.0, -114.2, -284.6, -281.6)],
}
# U stairs that run from the 2nd level down to the Technical level (up and down on the 1st level).
THROUGH = {
    'sterile lab': [R(-127.3, -125.5, -340.6, -333.75), R(-125.5, -120.2, -335.9, -333.75), R(-125.5, -120.2, -340.6, -338.5)],
    'cargo elevator': [R(-113.6, -111.8, -417.7, -412.6), R(-113.6, -107.05, -419.7, -417.7), R(-109.0, -107.05, -417.7, -412.6)],
}
# Flights between the 1st level and the Technical level only: down on the 1st, up on Technical.
TECH = {
    'boiler room': [R(-268.6, -266.3, -390.0, -388.0)],
    'boiler room west': [R(-261.6, -257.6, -364.6, -362.0)],
    'security barracks': [R(-254.0, -249.0, -304.0, -301.8)],
    'main hall west': [R(-172.1, -166.4, -358.0, -356.4)],
    'main hall east': [R(-172.1, -166.4, -331.4, -329.75)],
}

def flights_of(floor):
    out = []
    add = lambda d, kind: [out.append({'name': n, 'kind': kind, 'ring': ring(b)}) for n, bs in d.items() for b in bs]
    if floor == 'Second Level':
        add(MAIN, 'down'); add(THROUGH, 'down')
    elif floor == 'ground':
        add(MAIN, 'up'); add(THROUGH, 'both'); add(TECH, 'down')
    else:
        add(THROUGH, 'up'); add(TECH, 'up')
    return out

def ring(b):
    x0, x1, z0, z1 = b
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]

def square(ring, tol=0.3):
    """Make every edge that is nearly square to the axes exactly square, then drop points left in a line."""
    p = [list(q) for q in ring]
    n = len(p)
    for _ in range(2):
        for i in range(n):
            a, b = p[i], p[(i + 1) % n]
            dx, dz = abs(a[0] - b[0]), abs(a[1] - b[1])
            if dx < tol and dz > 3 * dx: b[0] = a[0] = round((a[0] + b[0]) / 2, 2)
            elif dz < tol and dx > 3 * dz: b[1] = a[1] = round((a[1] + b[1]) / 2, 2)
    out = []
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
        if abs(cross) > 1e-6 and (b[0], b[1]) != (a[0], a[1]): out.append([round(b[0], 2), round(b[1], 2)])
    return out

def to_game(c):
    # contour rows are v (x), cols are u (z), on a mask padded by one pixel
    return [[X0 + (r - 1) / K, Z0 + (q - 1) / K] for r, q in c]

def shapes(mask, simplify, min_area):
    pad = np.pad(mask, 1)
    polys = []
    for c in measure.find_contours(pad.astype(float), 0.5):
        if len(c) < 4: continue
        pg = Polygon(to_game(c)).buffer(0)
        if pg.area < min_area: continue
        polys.append(pg)
    # nest holes: contours come as outer rings and holes; union the outers then subtract the holes
    polys.sort(key=lambda p: -p.area)
    out = []
    for p in polys:
        hit = next((o for o in out if o['shell'].contains(p.representative_point())), None)
        if hit is None: out.append({'shell': p, 'holes': []})
        else:
            inner = next((h for h in hit['holes'] if h.contains(p.representative_point())), None)
            if inner is None: hit['holes'].append(p)
            else: out.append({'shell': p, 'holes': []})  # an island inside a hole
    res = []
    for o in out:
        g = o['shell'].difference(unary_union(o['holes'])) if o['holes'] else o['shell']
        for q in getattr(g, 'geoms', [g]):
            if q.geom_type != 'Polygon' or q.area < min_area: continue
            q = q.simplify(simplify, preserve_topology=True)
            rings = [square(list(q.exterior.coords)[:-1])] + [square(list(h.coords)[:-1]) for h in q.interiors]
            rings = [r for r in rings if len(r) >= 3]
            if rings: res.append([[[round(x, 2), round(z, 2)] for x, z in r] for r in rings])
    return res

def floor_of(png):
    a = np.array(Image.open(png).convert('RGB')).astype(int)
    see = (a[..., 0] > 170) & (a[..., 1] < 110) & (a[..., 2] > 170)
    F = ndi.binary_opening(~see, iterations=1)
    F1 = ndi.binary_closing(F, iterations=1)          # seams of a pixel or two
    C = ndi.binary_closing(F, iterations=4)           # the floor, walls up to 0.8 m thick closed over
    lab, n = ndi.label(C); sz = ndi.sum(C, lab, range(1, n + 1)); C = np.isin(lab, 1 + np.where(sz >= 4 * K * K)[0])
    hl, hn = ndi.label(~C); hs = ndi.sum(~C, hl, range(1, hn + 1))
    edge = set(np.unique(np.r_[hl[0], hl[-1], hl[:, 0], hl[:, -1]]))
    C |= np.isin(hl, [i + 1 for i in range(hn) if hs[i] < 1.5 * K * K and (i + 1) not in edge])
    W = C & ~F1
    # walls in these pictures can be a single pixel wide, so none are dropped for being thin
    wl, wn = ndi.label(W); ws = ndi.sum(W, wl, range(1, wn + 1)); W = np.isin(wl, 1 + np.where(ws >= 0.15 * K * K)[0])
    return shapes(C, 0.12, 2.0), shapes(W, 0.08, 0.25)

def load_sectors():
    src = (ROOT / 'tools' / 'labs-sectors.py').read_text().replace('\nmain()\n', '\n')
    ns = {'__file__': str(ROOT / 'tools' / 'labs-sectors.py')}
    exec(compile(src, 'labs-sectors.py', 'exec'), ns)
    return ns['BOXES'], ns['out_rings']

def main():
    folder = Path(sys.argv[1])
    BOXES, out_rings = load_sectors()
    floors, sector_floors = {}, {}
    for name, pic in PICS.items():
        slabs, walls = floor_of(folder / f'the-lab--{pic}.png')
        floors[name] = {'slabs': slabs, 'walls': walls, 'flights': flights_of(name), 'bare': True}
        if name in BOXES:
            slab = unary_union([Polygon(s[0], s[1:]).buffer(0) for s in slabs])
            sector_floors[name] = {'areas': [[k, out_rings(slab.intersection(unary_union([box(*b) for b in bs])))] for k, bs in BOXES[name].items()], 'roomFills': []}
        print(name, len(slabs), 'floor shapes,', len(walls), 'walls,', len(floors[name]['flights']), 'flights')
    src = FILE.read_text()
    head = src.split(START)[0].rstrip() + '\n'
    block = (f"{START}\n// The Lab redrawn (the user, Dec 21): floors and walls traced from tarkov.dev's own floor pictures, stair flights\n"
             f"// measured on them, every wall square. Written by tools/labs-redraw.py.\n"
             f"Object.assign(window.DRAWN_MAPS['the-lab'], {json.dumps({'floors': floors, 'sectorFloors': sector_floors}, separators=(',', ':'))});\n{END}\n")
    FILE.write_text(head + block)

if __name__ == '__main__':
    main()
