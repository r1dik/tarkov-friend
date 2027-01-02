#!/usr/bin/env python3
"""Icebreaker's decks, third pass (Dec 23). Everything here comes from tarkov.dev's own deck pictures; nothing is
read from any reference map (the deck map the user sent is only looked at by eye, for which rooms a deck has).
  - decks 2-6 (the accommodation block): plain rectangles for each corridor, room and hall, read by hand off
    tarkov.dev's pictures on a 1 m grid; each named room is a closed box of four straight walls with its doorway;
  - the stair tower ahead of the block, and the other decks: each deck's own part of its picture
    (tools/icebreaker-decks.py), squared (bumps under 0.7 m smoothed, edges near the axes set straight), with the
    rooms read off the pictures added as closed boxes;
  - the helipad is an even octagon on the pad's painted edge; stairs are flights placed by hand.
No short wall dashes are kept: furniture in the pictures is not a wall.
Usage: python3 tools/icebreaker-rooms.py /path/to/captures"""
import json, sys, math, io, contextlib, importlib.util, numpy as np
from scipy import ndimage as nd
spec = importlib.util.spec_from_file_location('ib', __file__.replace('icebreaker-rooms.py', 'icebreaker-decks.py'))
ib = importlib.util.module_from_spec(spec); spec.loader.exec_module(ib)
Z0, X0, K = ib.Z0, ib.X0, ib.K
R = lambda v: round(float(v), 2)

# ---- the accommodation block, read off tarkov.dev's deck pictures (z along the ship, x across) ----
# shared lines: top rooms x -12..-7.1, top corridor -7.1..-4.9, middle -4.9..6.1, bottom corridor 6.1..8.4,
# bottom rooms 8.4..12; stair landings z 19.5-21.6, corridors to z 43.7, middle rooms end at z 51.
TR, TC, MID, BC, BR = (-12.0, -7.1), (-7.1, -4.9), (-4.9, 6.1), (6.1, 8.4), (8.4, 12.0)
def hall(z0, z1, x0, x1): return ('hall', z0, z1, x0, x1, [], '')
def room(z0, z1, x0, x1, doors, name=''): return ('room', z0, z1, x0, x1, doors, name)
def top(z0, z1, name='', c=None): return room(z0, z1, *TR, [('S', c or (z0 + z1) / 2, 1.0)], name)
def bot(z0, z1, name='', c=None): return room(z0, z1, *BR, [('N', c or (z0 + z1) / 2, 1.0)], name)
CORR = [hall(21.6, 43.7, *TC), hall(21.6, 43.7, *BC), hall(19.5, 21.6, -12.0, -4.9), hall(19.5, 21.6, 6.1, 11.7)]
STAIRS_ROOM = room(36.3, 41.7, *MID, [('N', 39.0, 3.0), ('S', 39.0, 3.0)])
BLOCK = {
    'Gym/Canteen (2)': CORR + [
        room(25.3, 36.3, *MID, [('N', 30.8, 1.4), ('S', 30.8, 1.4), ('E', 0.6, 1.4)], 'Gym'),
        room(36.3, 41.7, *MID, [('N', 39.0, 3.0), ('S', 39.0, 3.0), ('W', 0.6, 1.4), ('E', 0.6, 1.2)]),
        room(41.7, 45.0, *MID, [('W', 0.6, 1.2), ('E', 0.6, 1.2)], 'Kitchen'),
        hall(43.7, 45.0, -8.7, -4.9), hall(43.7, 45.0, 6.1, 9.0),
        room(45.0, 51.0, -8.7, 9.0, [('W', -6.0, 1.8), ('W', 0.6, 1.2), ('W', 7.25, 1.8), ('N', 47.5, 1.0), ('S', 47.5, 1.0)], 'Canteen'),
        room(44.0, 51.0, -12.0, -8.7, [('S', 47.5, 1.0)]), room(44.0, 51.0, 9.0, 12.0, [('N', 47.5, 1.0)]),
        top(29.9, 36.9, 'Room 12', 33.0), bot(22.8, 26.7, 'Room 16', 24.0), bot(29.9, 34.2, 'Room 15', 32.0), bot(34.2, 36.9)],
    'Archives (3)': CORR + [
        STAIRS_ROOM[:5] + ([('N', 39.0, 3.0), ('S', 39.0, 3.0), ('E', 0.6, 1.2)], ''),
        room(41.7, 50.3, *MID, [('W', 0.6, 1.2), ('N', 44.5, 1.0), ('S', 44.5, 1.0)], 'Archives'),
        hall(43.7, 51.0, -8.7, -4.9), hall(43.7, 51.0, 6.1, 9.0),
        top(29.4, 37.0, 'Room 18', 33.0), top(39.4, 46.5, 'Room 19', 42.0),
        room(46.7, 50.3, -4.9, 2.0, [('W', 0.0, 1.6)]),                                  # inner room in the archives' corner
        bot(22.6, 26.7, 'Room 22', 24.0)],
    'Conference Room (4)': CORR + [
        room(30.5, 36.3, *MID, [('N', 33.4, 1.2), ('S', 33.4, 1.2), ('E', 0.6, 1.2)], 'Conference room'),
        STAIRS_ROOM[:5] + ([('N', 39.0, 3.0), ('S', 39.0, 3.0), ('W', 0.6, 1.2)], ''),
        top(24.2, 27.7, 'Room 23', 26.0), bot(36.8, 40.8, 'Room 27', 38.0)],
    'Cabins (5)': CORR + [STAIRS_ROOM,
        top(23.7, 27.3, 'Room 31'), top(27.3, 31.3, 'Room 32'), top(37.0, 43.7, 'Room 34'),
        bot(22.8, 27.0, 'Room 38'), bot(36.3, 43.7, 'Room 35')],
    "Officers' Deck (6)": [hall(21.6, 46.7, *TC), hall(21.6, 46.7, *BC), hall(19.5, 21.6, -12.0, -4.9), hall(19.5, 21.6, 6.1, 11.7),
        room(25.3, 30.0, -4.9, 0.0, [('N', 28.0, 1.0)], 'HVAC control room'),            # behind the C-1 door
        room(36.3, 41.7, *MID, [('N', 39.0, 3.0), ('S', 39.0, 3.0), ('E', 0.6, 1.4)]),
        room(41.7, 46.7, *MID, [('W', 0.6, 1.4), ('N', 44.2, 1.0), ('S', 44.2, 1.0)], 'Lounge'),
        bot(22.8, 30.0, 'Room 42'), bot(40.7, 46.7, 'Office')],
}
# ---- rooms on the other decks, read off their pictures the same way ----
ROOMS = {
    'ground': [
        room(24.5, 29.25, -12.0, -7.25, [('S', 26.9, 1.0)], 'Ward 02'), room(29.5, 34.1, -12.0, -7.25, [('S', 31.8, 1.0)], 'Ward 01'),
        room(24.5, 29.25, 8.5, 12.25, [('N', 26.9, 1.0)], 'Ward 04'), room(29.5, 34.1, 8.5, 12.25, [('N', 31.8, 1.0)], 'Ward 03'),
        room(28.75, 36.25, -4.75, -1.5, [('N', 32.5, 1.0)]),
        room(22.75, 27.0, -1.5, 2.5, [('W', 0.5, 1.0)]), room(27.0, 36.25, -1.5, 2.5, [('E', 0.5, 1.0)], 'Med office'),
        room(22.75, 27.0, 2.5, 6.0, [('S', 24.9, 1.0)]), room(27.0, 32.0, 2.5, 6.0, [('S', 29.5, 1.0)], 'Exam room'),
        room(32.0, 36.25, 2.5, 6.0, [('S', 34.1, 1.0)]),
        room(39.0, 42.5, 8.5, 12.25, [('N', 40.7, 1.0), ('E', 11.0, 1.0)]),
        room(3.6, 12.2, -11.1, -6.5, [('E', -7.5, 1.0)], 'Compressor room'),
        room(3.6, 7.6, 9.0, 11.5, [('N', 5.6, 1.0)]), room(7.6, 10.6, 9.0, 11.5, [('N', 9.1, 1.0)]),
        room(10.6, 16.75, 9.0, 11.5, [('N', 13.7, 1.0)], 'Compressor room'),
        room(42.5, 51.0, 0.75, 9.6, [('W', 7.3, 1.2)], 'Laboratory'), room(46.0, 51.0, 9.6, 12.5, [('N', 48.5, 1.0)])],
    'Storage/Security (-1)': [
        room(-48.25, -44.5, -12.1, -7.3, [('S', -46.4, 1.0)], 'Safety gear storage'),
        room(-7.6, 1.3, -14.4, -10.9, [('S', -3.2, 1.0)], 'Gas cylinder room B'), room(-7.6, 1.3, 11.6, 14.75, [('N', -3.2, 1.0)], 'Gas cylinder room A'),
        room(3.8, 13.4, -13.8, -9.8, [('S', 8.6, 1.0)], 'Control room B'), room(3.8, 11.3, 10.4, 14.3, [('N', 7.5, 1.0)], 'Control room A'),
        room(11.75, 16.75, 10.4, 14.3, [('N', 14.2, 1.0)], 'Supply closet'), room(13.8, 20.0, 2.3, 6.0, [('W', 4.2, 1.0)], 'Changing room'),
        room(22.8, 32.8, -4.8, 6.0, [('N', 27.8, 1.2), ('S', 27.8, 1.2)], 'Central control station'),
        room(36.5, 41.7, -4.8, 6.0, [('N', 39.0, 3.0), ('S', 39.0, 3.0), ('E', 0.6, 1.2)]),
        room(41.8, 50.1, -4.8, 6.0, [('W', 0.6, 1.2), ('N', 46.0, 1.0), ('E', 3.1, 1.0)], 'Galley'),
        room(50.1, 53.2, 0.2, 6.0, [('W', 3.1, 1.0)], 'Meat storage'), room(48.0, 53.4, 6.2, 10.4, [('N', 50.7, 1.0)], 'Storage A'),
        room(53.4, 57.4, -9.6, 6.0, [('W', -7.0, 1.0)], 'Cold storage'), room(53.6, 57.2, 6.2, 9.75, [('N', 55.4, 1.0)], 'Storage B'),
        room(57.4, 59.25, 3.5, 8.7, [('W', 6.1, 1.0)], 'Storage C'), room(57.8, 59.25, -8.8, -2.3, [('W', -5.5, 1.0)], 'Storage D')],
}
EXTRA_NAMES = {'Bridge (8)': [['Bridge', 0.5, 42.0, '']]}
# ---- the helipad: an even octagon on the pad's painted edge (tarkov.dev's Helipad picture) ----
HELI_C, HELI_A = (0.15, -60.5), 13.5
def octagon(cx, cz, a):
    r = a / math.cos(math.pi / 8)
    return [[R(cx + r * math.cos(math.pi / 8 + k * math.pi / 4)), R(cz + r * math.sin(math.pi / 8 + k * math.pi / 4))] for k in range(8)]
# ---- stair flights, placed by hand on tarkov.dev's pictures (x0, x1, z0, z1, kind) ----
CURVED = (-1.5, 4.5, 38.6, 40.8)                     # the curved stair in the stair room, as one straight box
LANDING = [(-11.3, -5.2, 19.7, 21.5), (6.3, 11.5, 19.7, 21.5)]
FLIGHTS = {}
for d, k in [('Storage/Security (-1)', 'up'), ('ground', 'up'), ('Helipad (1)', 'up'), ('Gym/Canteen (2)', 'up'),
             ('Archives (3)', 'up'), ('Conference Room (4)', 'up'), ('Cabins (5)', 'up'), ("Officers' Deck (6)", 'down')]:
    FLIGHTS[d] = [('curved stair', *CURVED, k)]
# narrow stairs along the ship: the dark stairwell openings in tarkov.dev's pictures (x0, x1, z0, z1)
OPENINGS = {
    'Storage/Security (-1)': [(-6.1, -5.2, -17.4, -14.7), (-6.1, -5.2, -4.9, -2.2), (6.7, 7.6, -17.4, -14.7), (6.7, 7.6, -4.9, -2.2),
                              (-10.2, -9.3, -54.3, -51.8), (9.7, 10.7, -54.3, -51.8)],
    'ground': [(-14.8, -13.6, -21.6, -18.7), (-14.7, -13.7, 3.6, 6.2), (14.1, 15.3, -21.6, -18.7), (14.3, 15.2, 3.7, 6.2),
               (-10.3, -9.3, -54.9, -51.8), (9.7, 10.8, -54.5, -51.8)],
    'Helipad (1)': [(-8.7, -7.6, -26.5, -23.5), (1.7, 2.7, -34.2, -30.8)],
    'Gym/Canteen (2)': [(-3.3, -2.3, -26.0, -23.2), (9.6, 10.8, 14.0, 17.5)],
    'Archives (3)': [(-10.4, -9.1, 14.2, 17.5), (9.6, 10.8, 14.2, 17.5), (-3.4, -2.5, -15.9, -13.2), (3.9, 4.8, -15.9, -13.2), (3.7, 4.6, -31.5, -28.5)],
    'Conference Room (4)': [(-8.2, -7.2, 14.3, 17.3)],
    'Cabins (5)': [(-5.8, -4.8, 14.0, 17.1), (6.4, 7.4, 14.0, 17.1)],
    "Officers' Deck (6)": [(-8.3, -7.4, 19.4, 22.6)],
    'Stairs (blocked) (7)': [(-9.0, -8.1, 32.8, 35.6), (8.9, 9.5, 32.8, 35.6)],
    'Bridge (8)': [(-9.1, -8.1, 32.7, 36.0), (7.1, 8.1, 33.4, 36.6)],
}
for d, ops in OPENINGS.items():
    FLIGHTS.setdefault(d, []).extend(('stair', *o, 'down') for o in ops)

def px(x, z): return int(round((x - X0) * K)), int(round((z - Z0) * K))
def paint(m, r):
    _, z0, z1, x0, x1 = r[:5]; v0, u0 = px(x0, z0); v1, u1 = px(x1, z1); m[max(v0, 0):v1, max(u0, 0):u1] = True

def squared(m, n=7):
    sq = np.ones((n, n), bool)
    return nd.binary_closing(nd.binary_opening(m, structure=sq), structure=sq)

def orthogonal(shapes, tol=10):
    out = []
    for poly in shapes:
        rings = []
        for ring in poly:
            pts = [list(p) for p in (ring[:-1] if ring[0] == ring[-1] else ring)]
            n = len(pts)
            for _ in range(2):
                for i in range(n):
                    p, q = pts[i], pts[(i + 1) % n]
                    dx, dz = q[0] - p[0], q[1] - p[1]
                    if abs(dx) < 1e-9 and abs(dz) < 1e-9: continue
                    ang = abs(math.degrees(math.atan2(dz, dx))) % 180
                    if min(ang, 180 - ang) < tol: p[1] = q[1] = R((p[1] + q[1]) / 2)
                    elif abs(ang - 90) < tol: p[0] = q[0] = R((p[0] + q[0]) / 2)
            pts.append(pts[0]); rings.append(pts)
        out.append(rings)
    return out

def room_walls(rooms):
    """Each room's four sides, with every doorway on that line (from either room sharing it) cut out."""
    sides, gaps = [], []
    for t, z0, z1, x0, x1, doors, _ in rooms:
        if t != 'room': continue
        sides += [('x', x0, z0, z1), ('x', x1, z0, z1), ('z', z0, x0, x1), ('z', z1, x0, x1)]
        for s, c, w in doors:
            line = {'N': ('x', x0), 'S': ('x', x1), 'W': ('z', z0), 'E': ('z', z1)}[s]
            gaps.append((*line, c - w / 2, c + w / 2))
    segs = []
    for ax, v, a, b in sides:                      # a wall along x = v runs over z in [a, b] (or along z = v over x)
        cuts = sorted((s, e) for gax, gv, s, e in gaps if gax == ax and abs(gv - v) < 0.05 and e > a and s < b)
        pos = a
        for s, e in cuts + [(b, b)]:
            if s - pos > 0.15: segs.append((ax, v, pos, min(s, b)))
            pos = max(pos, e)
    out, seen = [], set()
    for ax, v, a, b in segs:
        key = (ax, R(v), R(a), R(b))
        if key in seen: continue
        seen.add(key)
        out.append([[R(v), R(a)], [R(v), R(b)]] if ax == 'x' else [[R(a), R(v)], [R(b), R(v)]])
    return out

def build(src):
    with contextlib.redirect_stdout(io.StringIO()): ib.decks(src)
    floors, names = {}, {}
    for name, _ in ib.DECKS:
        floor = ib.MASKS[name][0].copy()
        rects = BLOCK.get(name, []) + ROOMS.get(name, [])
        if name in BLOCK:                              # the block's own outline replaces the picture's past the tower
            u = int(round((19.5 - Z0) * K)); floor[:, u:] = False
            fl = np.zeros_like(floor)
            for r in rects: paint(fl, r)
            floor = squared(floor, 15) | fl                 # the tower's edges: no step under 1.5 m
        else:
            for r in rects: paint(floor, r)
            floor = squared(floor, 11 if name == 'Storage/Security (-1)' else 7)
        if name == 'Helipad (1)':
            floor[:, :int(round((-48.0 - Z0) * K))] = False
        if name == 'Bridge (8)':                       # the dark well behind the bridge: the deck below shows through
            v0, u0 = px(-5.0, 25.5); v1, u1 = px(6.0, 34.5); floor[v0:v1, u0:u1] = False
        if name in ('Stairs (blocked) (7)', 'Bridge (8)', 'Bridge Roof (9)'):     # rails and ladders under 1.4 m wide are not deck
            floor = nd.binary_opening(floor, structure=np.ones((14, 14), bool))
        lab, n = nd.label(floor)
        for i, sl in enumerate(nd.find_objects(lab), 1):
            m = lab[sl] == i; area = m.sum(); edge = (m & ~nd.binary_erosion(m)).sum()
            if area < 1500 or area / max(edge, 1) < 6: floor[sl] &= ~m
        slabs = orthogonal(ib.mask_to_shapes(floor, min_area=1000, simp=4))
        if name == 'Helipad (1)':
            slabs.append([octagon(*HELI_C, HELI_A) + [octagon(*HELI_C, HELI_A)[0]]])
        lines = room_walls(rects)
        fl = [{'name': f[0], 'kind': f[5], 'ring': [[f[1], f[3]], [f[2], f[3]], [f[2], f[4]], [f[1], f[4]]]} for f in FLIGHTS.get(name, [])]
        floors[name] = {'slabs': slabs, 'walls': [], 'lines': lines, 'flights': fl, 'bare': True}
        nm = [[r[6], R((r[3] + r[4]) / 2), R((r[1] + r[2]) / 2), ''] for r in rects if r[6]] + EXTRA_NAMES.get(name, [])
        if nm: names[name] = nm
        print(f'{name}: {len(slabs)} floor parts, {sum(r[0] == "room" for r in rects)} rooms, {len(lines)} wall lines, {len(fl)} flights, {round(floor.sum() / K / K)} m2')
    return floors, names

if __name__ == '__main__':
    floors, names = build(sys.argv[1])
    p = 'public/drawn-maps.js'; L = open(p).read().split('\n')
    tag = "window.DRAWN_MAPS['icebreaker'] = "
    i = next(i for i, l in enumerate(L) if l.startswith(tag))
    L[i] = tag + json.dumps({'floors': floors, 'names': names}, separators=(',', ':')) + ';'
    open(p, 'w').write('\n'.join(L))
