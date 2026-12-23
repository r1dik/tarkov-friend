#!/usr/bin/env python3
"""Icebreaker's decks for the Drawing style, from tarkov.dev's own deck pictures (the user, Dec 23: re3mr's deck maps as
the guide; tarkov.dev's pictures had not loaded before, now they do). Each deck picture shows its own deck in full
and every deck below it darker (about half as bright per deck), so a deck's floor is where its picture is not just
a darker copy of the deck below; walls are see-through in the pictures, as on Labs.
  - floor: the deck's own part of its picture, closed over thin walls, small specks and pinholes dropped;
    the main deck (Infirmary) is everything inside the hull, which is drawn by hand from its picture (the ice
    around the ship is in the same picture),
  - walls: see-through strips inside the floor; straight runs become centre lines, the rest filled shapes,
    door gaps are the breaks in the strips (as in tools/labs-walls.py).
Usage: python3 tools/icebreaker-decks.py /path/to/captures   (icebreaker--<deck>.png from trace.yml capture=yes;
       writes the icebreaker block of public/drawn-maps.js). No picture goes into the repo, only the shapes."""
import json, sys, re, importlib.util, numpy as np
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import box, Polygon
from shapely.ops import unary_union
from shapely import contains_xy
spec = importlib.util.spec_from_file_location('lw', __file__.replace('icebreaker-decks.py', 'labs-walls.py'))
lw = importlib.util.module_from_spec(spec); spec.loader.exec_module(lw)
Z0, X0, K = -93.7, -25.1, 10            # picture pixel (u, v) is game z = Z0 + u/K, x = X0 + v/K
# Bottom deck first: each deck is told apart from the one below it.
DECKS = [('Engine Room (-3)', 'Engine_Room_3_'), ('Fuel Pumps (-2)', 'Fuel_Pumps_2_'), ('Storage/Security (-1)', 'Storage_Security_1_'),
         ('ground', 'ground'), ('Helipad (1)', 'Helipad_1_'), ('Gym/Canteen (2)', 'Gym_Canteen_2_'), ('Archives (3)', 'Archives_3_'),
         ('Conference Room (4)', 'Conference_Room_4_'), ('Cabins (5)', 'Cabins_5_'), ("Officers' Deck (6)", 'Officers_Deck_6_'),
         ('Stairs (blocked) (7)', 'Stairs_blocked_7_'), ('Bridge (8)', 'Bridge_8_'), ('Bridge Roof (9)', 'Bridge_Roof_9_')]
# The hull at main-deck level, symmetric about x = 0, read off the Infirmary picture (stern at low z, bow at high z).
HALF = [(3, -86), (6.8, -82.7), (10.5, -77.2), (13.1, -68.7), (14.9, -58.7), (16.0, -48.7), (16.6, -33.7), (16.6, 58.7), (13.1, 69.7), (7.1, 78.7), (0, 85)]
NAMES = {"Storage/Security (-1)":[["Safety gear storage",-12.6,-42.5,""],["Gas control room A",13.1,-3.9,""],["Gas control room B",-14.2,-4.2,""],["Control room A",11.0,7.0,""],["Control room B",-12.5,7.0,""],["Supply closet",11.0,12.0,""],["Changing room",6.1,20.2,""],["Central control station",-1.3,36.2,""],["Galley",1.5,52.1,""],["Storage A",8.5,57.5,""],["Meat storage",4.0,58.9,""]],"ground":[["Compressor room",9.8,16.4,""],["Compressor room",-9.8,15.7,""],["Exam room",3.6,36.2,""],["Med office",-0.3,36.6,""],["Ward 04",11.5,33.8,""],["Ward 03",11.5,39.0,""],["Ward 02",-11.5,33.3,""],["Ward 01",-11.5,38.7,""],["Laboratory",4.9,52.0,""]],"Gym/Canteen (2)":[["Gym",0.2,34.9,""],["Kitchen",0.5,44.1,""],["Canteen",-4.4,46.6,""],["Room 16",11.6,24.6,""],["Room 15",11.6,31.0,""],["Room 12",-11.3,34.9,""]],"Archives (3)":[["Archives",-0.8,43.1,""],["Room 22",11.5,23.9,""],["Room 18",-10.7,30.2,""],["Room 19",-10.7,44.8,""]],"Conference Room (4)":[["Conference room",0.0,33.1,""],["Room 23",-11.3,25.2,""],["Room 27",11.3,38.4,""]],"Cabins (5)":[["Room 38",9.5,24.3,""],["Room 31",-11.6,24.3,""],["Room 32",-11.6,28.7,""],["Room 35",9.5,37.4,""],["Room 34",-11.6,41.5,""]],"Officers' Deck (6)":[["Room 42",9.8,24.1,""],["Office",10.3,45.4,""],["Lounge",2.1,45.4,""]],"Bridge (8)":[["Bridge",0.0,42.1,""]]}
HULL = Polygon([(x, z) for x, z in HALF] + [(-x, z) for x, z in reversed(HALF)])

def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r

def mask_to_shapes(m, min_area=400, simp=2.5):
    """A mask (picture pixels) to polygons in game (x, z): rows of runs joined, simplified by simp pixels."""
    lab, n = nd.label(m); out = []
    for i, sl in enumerate(nd.find_objects(lab), 1):
        mm = lab[sl] == i
        if mm.sum() < min_area: continue
        boxes = []
        for rr in range(mm.shape[0]):
            row = np.concatenate([[0], mm[rr].astype(int), [0]]); d = np.diff(row)
            for s, e in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
                v = sl[0].start + rr; boxes.append(box(sl[1].start + s, v, sl[1].start + e, v + 1))
        g = unary_union(boxes).simplify(simp)
        for q in getattr(g, 'geoms', [g]):
            if q.area < min_area: continue
            P = lambda c: [[round(X0 + y / K, 2), round(Z0 + x / K, 2)] for x, y in c]
            out.append([P(q.exterior.coords)] + [P(h.coords) for h in q.interiors if Polygon(h).area >= 200])
    return out

MASKS = {}   # deck -> (floor mask, see-through mask, lit mask), for tools/icebreaker-rooms.py

def decks(src):
    I = [np.asarray(Image.open(f'{src}/icebreaker--{f}.png').convert('RGB')).astype(float) for _, f in DECKS]
    MG = [(a[..., 0] > 170) & (a[..., 1] < 100) & (a[..., 2] > 170) for a in I]
    lum = [a.mean(2) for a in I]
    H, W = MG[0].shape
    vv, uu = np.mgrid[0:H, 0:W]
    hull = contains_xy(HULL, X0 + vv / K, Z0 + uu / K)
    res = {}
    for k, (name, _) in enumerate(DECKS):
        if name == 'ground':
            big_void = nd.binary_opening(MG[k], structure=disk(6))          # rooms of the decks above, no floor here
            lit = hull & ~big_void
        elif k == 0:
            lit = ~MG[0]
        else:
            # The deck below shows through as a darker copy: same detail (high correlation over 1.5 m patches) and
            # under 3/4 as bright, or plain and darker. Everything else that isn't see-through is this deck.
            a, b, both = lum[k], lum[k - 1], ~MG[k] & ~MG[k - 1]
            f = lambda x: nd.uniform_filter(x, 15)
            m = f(both.astype(float)) + 1e-6
            ma, mb = f(a * both) / m, f(b * both) / m
            va, vb = f(a * a * both) / m - ma ** 2, f(b * b * both) / m - mb ** 2
            c = (f(a * b * both) / m - ma * mb) / np.sqrt(np.maximum(va * vb, 1e-6))
            ratio = ma / (mb + 1e-3)
            copy = both & (((c > 0.85) & (ratio < 0.75)) | ((np.sqrt(np.maximum(va, 0)) < 2.5) & (ratio < 0.7)))
            # Far below, a deck shows nearly black (under 6 of 255 on average), where the copy test can't see detail.
            own = ~MG[k]; mo = f(a * own) / (f(own.astype(float)) + 1e-6)
            lit = nd.binary_opening(own & ~copy & (mo > 6), iterations=3)
        lab, n = nd.label(lit)
        if n:
            sz = nd.sum(lit, lab, range(1, n + 1)); lit = np.isin(lab, np.nonzero(sz >= 400)[0] + 1)   # under 4 m2: specks
        floor = nd.binary_closing(lit | (MG[k] & nd.binary_dilation(lit, structure=disk(4))), structure=disk(4))
        # Holes in the floor: pinholes (under 3 m2) are floor; so are dark rooms ringed by the deck that the picture
        # still shows (mostly not see-through), up to 120 m2. Big see-through holes are open to the deck below.
        holes = nd.binary_fill_holes(floor) & ~floor
        lab, n = nd.label(holes)
        for i, sl in enumerate(nd.find_objects(lab), 1):
            h = lab[sl] == i; sz = h.sum(); see = (MG[k][sl] & h).sum() / sz
            if sz < 300 or (sz < 12000 and see < 0.3): floor[sl] |= h
        if name == 'ground': floor &= hull
        # Thin strips (rails, crane arms, the edges of decks far below): parts under 30 m2, or under 1.5 m wide on average.
        lab, n = nd.label(floor)
        for i, sl in enumerate(nd.find_objects(lab), 1):
            m = lab[sl] == i; area = m.sum(); edge = (m & ~nd.binary_erosion(m)).sum()
            if area < 3000 or area / max(edge, 1) < 7: floor[sl] &= ~m
        MASKS[name] = (floor.copy(), MG[k].copy(), lit.copy())
        slabs = mask_to_shapes(floor)
        # walls: see-through strips inside the floor, as on Labs (labs-walls.walls_of reads a picture file, so feed it one)
        pic = np.where(floor[..., None], np.where(MG[k][..., None], [255, 0, 255], [128, 128, 128]), [255, 0, 255]).astype(np.uint8)
        tmp = f'/tmp/ice-wall-{k}.png'; Image.fromarray(pic).save(tmp)
        lw.X0, lw.Z0, lw.K = X0, Z0, K
        lines, shapes = lw.walls_of(tmp)
        res[name] = {'slabs': slabs, 'walls': shapes, 'lines': lines, 'bare': True}
        print(name, len(slabs), 'floor parts', len(lines), 'lines', len(shapes), 'shapes', round(floor.sum() / K / K), 'm2')
    return res

if __name__ == '__main__':
    floors = decks(sys.argv[1])
    p = 'public/drawn-maps.js'; L = open(p).read().split('\n')
    tag = "window.DRAWN_MAPS['icebreaker'] = "
    # Room names read off re3mr's deck map (the user, Dec 23), placed by its scale and the keycard doors both share;
    # a name that would land off its deck by more than 3 m is left out (the far stern storage rooms).
    line = tag + json.dumps({'floors': floors, 'names': NAMES}, separators=(',', ':')) + ';'
    i = next((i for i, l in enumerate(L) if l.startswith(tag)), None)
    if i is None: L.append(line)
    else: L[i] = line
    open(p, 'w').write('\n'.join(L))
