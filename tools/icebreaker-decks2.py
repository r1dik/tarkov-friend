#!/usr/bin/env python3
"""Icebreaker's decks, second pass (Dec 23): floors from re3mr's deck map that Bryan sent, lined up with tarkov.dev's
own deck pictures deck by deck, so rooms, the helipad's octagon and the walkways come out whole with straight edges;
walls from tarkov.dev's pictures (see-through strips), and from the deck map's room outlines where tarkov.dev shows
none; stairs where the deck map shows them, square to the walls. Only shapes go into the repo, no picture.
Usage: python3 tools/icebreaker-decks2.py <tarkov.dev captures dir> <deck map screenshots dir>
Deck map screenshot pixel (c, r) of a deck is game x = -(c - c0) / s, z = (r - r0) / s; s, r0, c0 were fitted per
deck by overlap with tarkov.dev's floors (0.59-0.91 of each deck's area agreed)."""
import json, sys, importlib.util, numpy as np
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import box, Polygon
from shapely.ops import unary_union
def mod(n):
    spec = importlib.util.spec_from_file_location(n, __file__.replace('icebreaker-decks2.py', n + '.py')); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
ib = mod('icebreaker-decks'); lw = ib.lw
Z0, X0, K = ib.Z0, ib.X0, ib.K
# deck: (screenshot, s, r0, c0); the screenshot's file name starts with this id
FIT = {'Bridge Roof (9)': ('5484def3', 6.0, 600, 131), 'Bridge (8)': ('5484def3', 6.0, 600, 359), 'Stairs (blocked) (7)': ('5484def3', 6.0, 600, 585),
       "Officers' Deck (6)": ('05fa0de4', 6.025, 598, 132), 'Cabins (5)': ('05fa0de4', 6.025, 598, 361), 'Conference Room (4)': ('05fa0de4', 6.025, 598, 591),
       'Archives (3)': ('0677e6e1', 6.1, 598, 113), 'Gym/Canteen (2)': ('0677e6e1', 6.1, 598, 341), 'Helipad (1)': ('0677e6e1', 6.1, 598, 568),
       'ground': ('7090f241', 6.23, 595, 114), 'Storage/Security (-1)': ('7090f241', 6.23, 595, 342), 'Fuel Pumps (-2)': ('7090f241', 6.23, 595, 574),
       'Engine Room (-3)': ('85e02dca', 6.25, 597, 117)}

# Room names as re3mr's deck map labels them, placed with the same fit (a name more than 3.5 m off its deck is left out).
NAMES = {"Storage/Security (-1)":[["Safety gear storage",-10.1,-49.0,""],["Gas cylinder room A",10.9,-12.7,""],["Gas cylinder room B",-15.6,-15.1,""],["Control room A",10.8,-0.5,""],["Control room B",-12.2,-0.5,""],["Supply closet",10.8,4.3,""],["Changing room",5.0,14.1,""],["Central control station",-1.3,28.4,""],["Galley",1.4,43.7,""],["Storage A",8.3,48.6,""],["Meat storage",2.7,51.0,""],["Cold storage",-4.5,54.3,""],["Storage B",8.3,54.6,""],["Storage C",6.3,58.9,""],["Storage D",-7.7,58.9,""]],"ground":[["Compressor room",10.3,11.2,""],["Compressor room",-9.0,8.0,""],["Exam room",4.2,28.1,""],["Med office",0.3,28.4,""],["Ward 04",11.9,25.7,""],["Ward 03",11.9,30.8,""],["Ward 02",-10.6,25.2,""],["Ward 01",-10.6,30.5,""],["Laboratory",5.5,43.5,""]],"Gym/Canteen (2)":[["Gym",0.7,35.1,""],["Kitchen",1.0,44.3,""],["Canteen",-3.9,46.7,""],["Room 16",12.1,24.8,""],["Room 15",12.1,31.1,""],["Room 12",-10.8,35.1,""]],"Archives (3)":[["Archives",-0.3,43.3,""],["Room 22",12.0,24.1,""],["Room 18",-10.2,30.3,""],["Room 19",-10.2,44.9,""]],"Conference Room (4)":[["Conference room",0.7,33.5,""],["Room 23",-10.8,25.6,""],["Room 27",12.1,38.8,""]],"Cabins (5)":[["Room 38",10.3,24.6,""],["Room 31",-11.1,24.6,""],["Room 32",-11.1,29.0,""],["Room 35",10.3,37.8,""],["Room 34",-11.1,42.0,""]],"Officers' Deck (6)":[["Room 42",10.6,24.4,""],["Office",11.1,46.0,""],["Lounge",2.8,46.0,""]],"Bridge (8)":[["Bridge",0.5,42.5,""]]}

def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r

def deck_map(path, s, r0, c0, shape):
    """The deck map's classes warped into the capture's frame (0.1 m pixels): deck, outline (black), stairs (white)."""
    a = np.asarray(Image.open(path).convert('RGB')).astype(int)
    a[1075 if '7090f241' in path else 1040:] = 0   # the deck's title and number under it (the Infirmary's bow reaches lower)
    lum = a.mean(2); sat = a.max(2) - a.min(2)
    black = a.max(2) < 26                          # outlines; the page around the ship is 30-31 grey, left out
    white = (lum > 195) & (sat < 45)
    navy = (a.max(2) >= 26) & (lum < 60)
    icon = sat > 90                                 # lock, key, boss and extract icons and their colours            # the ship's dark ground under the deck map: open areas and thin walls
    deck = (lum > 75) & ~white & (sat < 90)        # not the yellow signal-area dots or icons
    H, W = shape
    vv, uu = np.mgrid[0:H, 0:W]
    z = Z0 + uu / K; x = X0 + vv / K
    r = np.round(r0 + z * s).astype(int); c = np.round(c0 - x * s).astype(int)
    ok = (r >= 0) & (r < a.shape[0]) & (c >= 0) & (c < a.shape[1]) & (abs(c - c0) < 104)   # this deck's column only
    take = lambda m: np.where(ok, m[np.clip(r, 0, a.shape[0] - 1), np.clip(c, 0, a.shape[1] - 1)], False)
    return take(deck), take(black), take(white), take(navy), take(icon)

def squared(m):
    """Straight edges: bumps and notches under 0.7 m smoothed off with a square brush (Bryan: lumpy lines)."""
    sq = np.ones((7, 7), bool)
    return nd.binary_closing(nd.binary_opening(m, structure=sq), structure=sq)

def orthogonal(shapes, tol=10):
    """Edges within tol degrees of the axes set square (both ends to their mean); slanted hull edges stay."""
    out = []
    for poly in shapes:
        rings = []
        for ring in poly:
            pts = [list(p) for p in ring[:-1]] if ring[0] == ring[-1] else [list(p) for p in ring]
            n = len(pts)
            for _ in range(2):
                for i in range(n):
                    p, q = pts[i], pts[(i + 1) % n]
                    dx, dz = q[0] - p[0], q[1] - p[1]
                    if abs(dx) < 1e-9 and abs(dz) < 1e-9: continue
                    ang = abs(np.degrees(np.arctan2(dz, dx))) % 180
                    if min(ang, 180 - ang) < tol: m = (p[1] + q[1]) / 2; p[1] = q[1] = round(m, 2)        # along x
                    elif abs(ang - 90) < tol: m = (p[0] + q[0]) / 2; p[0] = q[0] = round(m, 2)          # along z
            pts.append(pts[0]); rings.append(pts)
        out.append(rings)
    return out

def stairs(white, floor, black=None, icon=None):
    """White blocks on the deck map are stairs: each becomes one flight, a rectangle square to the axes."""
    lab, n = nd.label(white & nd.binary_dilation(floor, iterations=3))
    fl = []
    for i, sl in enumerate(nd.find_objects(lab), 1):
        m = lab[sl] == i; h, w = m.shape; area = m.sum()
        # Specks, text, icons and lamp glows: a stair is a solid bar at least 2.2 times as long as it is wide.
        # Keycard icons are white cards too, but over 1.6 m wide on the deck map's scale.
        if area < 60 or area > 3000 or area < 0.7 * h * w or min(h, w) < 6 or min(h, w) > 13 or max(h, w) < 2.2 * min(h, w): continue
        if icon is not None and (icon[sl] & m).sum() > 0.2 * m.sum(): continue
        if black is not None:                     # icons (keycards, keys) are white inside a black outline; stairs sit on the deck
            ring = nd.binary_dilation(m, iterations=3) & ~m
            if (black[sl] & ring).sum() > 0.25 * ring.sum(): continue
        v0, v1, u0, u1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        x0, x1, z0, z1 = X0 + v0 / K, X0 + v1 / K, Z0 + u0 / K, Z0 + u1 / K
        fl.append({'name': f's{len(fl) + 1}', 'kind': 'both', 'ring': [[round(x0, 2), round(z0, 2)], [round(x1, 2), round(z0, 2)], [round(x1, 2), round(z1, 2)], [round(x0, 2), round(z1, 2)]]})
    return fl

def build(cap, shots):
    I = {n: np.asarray(Image.open(f'{cap}/icebreaker--{f}.png').convert('RGB')).astype(int) for n, f in ib.DECKS}
    res = {}
    for name, f in ib.DECKS:
        a = I[name]; see = (a[..., 0] > 170) & (a[..., 1] < 100) & (a[..., 2] > 170)
        sh, s, r0, c0 = FIT[name]
        import glob
        deck, black, white, navy, icon = deck_map(glob.glob(f'{shots}/{sh}*.png')[0], s, r0, c0, see.shape)
        # Floor: the deck map's deck, its outlines and its stairs, black boxes (labels, icons) filled in, open areas out.
        # Black boxes (the deck map's labels and boss notes) sit on the deck: floor; thin black lines are its walls.
        box_ = nd.binary_opening(black, structure=np.ones((9, 9), bool)); box_all = nd.binary_dilation(box_, iterations=2)
        white = white & ~nd.binary_dilation(nd.binary_fill_holes(box_), iterations=4)    # the white writing in those boxes
        lab, n = nd.label(box_)
        for i, sl in enumerate(nd.find_objects(lab), 1):            # a box over an open area stays open
            m = lab[sl] == i; big = tuple(slice(max(q.start - 6, 0), q.stop + 6) for q in sl)
            mm = np.zeros(deck[big].shape, bool); mm[sl[0].start - big[0].start:sl[0].stop - big[0].start, sl[1].start - big[1].start:sl[1].stop - big[1].start] = m
            ring = nd.binary_dilation(mm, iterations=5) & ~mm
            if (deck[big] & ring).sum() < 0.5 * ring.sum(): box_[sl] &= ~m
        icon = nd.binary_dilation(icon, structure=disk(9))           # an icon and its outline sit on the deck
        floor = deck | white | (black & nd.binary_dilation(deck, iterations=4)) | box_
        floor |= icon & nd.binary_fill_holes(nd.binary_closing(floor, structure=disk(3)))   # icons on the deck, not writing beside it
        whole = nd.binary_fill_holes(floor)
        void = nd.binary_opening(whole & ~floor, structure=np.ones((13, 13), bool))      # open areas over 1.3 m across
        floor = whole & ~void
        floor = squared(floor)
        holes = nd.binary_fill_holes(floor) & ~floor                    # icons and labels on the deck map leave pinholes
        lab, n = nd.label(holes)
        if n: floor |= np.isin(lab, np.nonzero(nd.sum(holes, lab, range(1, n + 1)) < 700)[0] + 1)
        lab, n = nd.label(floor)
        for i, sl in enumerate(nd.find_objects(lab), 1):            # specks, and parts made mostly of writing, go
            m = lab[sl] == i
            if m.sum() < 1500 or (deck[sl] & m).sum() < 0.5 * m.sum(): floor[sl] &= ~m
        if name == 'ground': floor &= nd.binary_erosion(np.ones_like(floor), iterations=1)
        slabs = orthogonal(ib.mask_to_shapes(floor, min_area=1500, simp=5))
        # Walls: tarkov.dev's see-through strips inside the floor, then the deck map's outlines where none is near.
        tk = see & nd.binary_erosion(floor, iterations=2)
        # the deck map's walls: black outlines and the thin dark gaps between rooms, inside the floor
        mine = (black & ~box_all & ~icon | navy & ~icon) & nd.binary_erosion(floor, iterations=3) & ~nd.binary_dilation(tk, structure=disk(8))
        pic = np.where((tk | mine)[..., None], [255, 0, 255], [128, 128, 128]).astype(np.uint8)
        pic[~floor] = [255, 0, 255]
        tmp = f'/tmp/ice2-wall.png'; Image.fromarray(pic).save(tmp)
        lw.X0, lw.Z0, lw.K = X0, Z0, K
        lines, shapes = lw.walls_of(tmp)
        res[name] = {'slabs': slabs, 'walls': shapes, 'lines': lines, 'flights': stairs(white, floor, black, icon), 'bare': True}
        print(name, len(slabs), 'floor parts', len(lines), 'lines', len(shapes), 'shapes', len(res[name]['flights']), 'stairs', round(floor.sum() / K / K), 'm2')
    return res

if __name__ == '__main__':
    floors = build(sys.argv[1], sys.argv[2])
    p = 'public/drawn-maps.js'; L = open(p).read().split('\n')
    tag = "window.DRAWN_MAPS['icebreaker'] = "
    i = next(i for i, l in enumerate(L) if l.startswith(tag))
    d = json.loads(L[i][len(tag):-1]); d['floors'] = floors; d['names'] = NAMES
    L[i] = tag + json.dumps(d, separators=(',', ':')) + ';'
    open(p, 'w').write('\n'.join(L))
