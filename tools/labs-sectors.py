#!/usr/bin/env python3
"""Labs sectors, room names and stair destinations for the Drawing style (the user, Dec 18: Labs still confusing).

Writes a block at the end of public/drawn-maps.js, between the "labs-sectors" marker lines, so it can be run
again. Sector areas are boxes drawn by hand around the game's own sector names (Y, O, G, R, B), cut to each
floor's drawn outline. Room name positions come from tarkov.dev's maps.json labels (MIT licence, (c) Oskar
Risberg); the level of each name comes from its height range. Nothing is taken from any community map.
Run: python3 tools/labs-sectors.py path/to/tarkov.dev/src/data/maps.json
"""
import json, re, sys
from pathlib import Path
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / 'public' / 'drawn-maps.js'
START, END = '// labs-sectors:start', '// labs-sectors:end'

SECTORS = {
    'Y': ('Parking', '#c9b458'),
    'O': ('Labs and offices', '#c98a52'),
    'G': ('Medical and sterile', '#7fae7a'),
    'R': ('Admin and recreation', '#b9706d'),
    'B': ('Warehouse and support', '#6f93b8'),
}
# (x0, z0, x1, z1) in game metres, per floor.
BOXES = {
    'ground': {
        'Y': [(-290, -482, -195, -372)],
        'R': [(-290, -372, -198, -265)],
        'B': [(-200, -293, -138, -190), (-140, -330, -100, -240)],
        'O': [(-200, -430, -140, -293)],
        'G': [(-140, -432, -100, -330)],
    },
    'Second Level': {
        'Y': [(-253, -392, -205, -372)],
        'R': [(-290, -372, -198, -265), (-205, -392, -198, -372)],
        'B': [(-200, -300, -140, -265), (-140, -330, -100, -265)],
        'O': [(-200, -445, -140, -300)],
        'G': [(-140, -445, -100, -325)],
    },
}
SECTOR_OF = {
    'Parking': 'Y', 'Vestibules #1': 'Y', 'Vestibules #2': 'Y', 'Security #1': 'Y', 'Security #2': 'Y',
    'Main Working Area': 'O', 'Negotiation Room': 'O', 'Offices #1': 'O', 'Offices #2': 'O',
    'Infirmary Lvl 1': 'G', 'Infirmary Lvl 2': 'G', 'Test Room': 'G', 'Sterile Laboratory': 'G',
    'Server Room': 'B', 'Warehouse Tunnels': 'B', 'Warehouse': 'B', 'Warehouse Gate': 'B', 'Control Room': 'B',
}
# Ways down to the Technical level that the 1st level drawing lacked: Technical has stairs up there, and the
# 1st level has openings in its floor (main hall) or a stairwell (boiler room) at the same spots.
EXTRA_STAIRS = {'ground': [[-258.1, -365.8, 'down'], [-168.0, -332.0, 'down'], [-168.0, -355.4, 'down']]}

# Shorter names where two would overlap at the usual zoom; the level is already in the floor picker.
RENAME = {'Infirmary Lvl 1': 'Infirmary', 'Infirmary Lvl 2': 'Infirmary', "Men's Locker Room": None,
          "Women's Locker Room": ('Locker rooms', -236.5, -280)}

def sentence(t):
    w = t.split(' ')
    return ' '.join([w[0]] + [x if x.startswith('#') else x.lower() for x in w[1:]])

def rings_of(sh):
    return sh if isinstance(sh[0][0], list) else [sh]

def poly(sh):
    r = rings_of(sh)
    p = Polygon(r[0], r[1:]).buffer(0)
    return p

def out_rings(g):
    out = []
    for p in getattr(g, 'geoms', [g]):
        if p.is_empty or p.geom_type != 'Polygon' or p.area < 0.5:
            continue
        p = p.simplify(0.15, preserve_topology=True)
        out.append([[[round(x, 1), round(z, 1)] for x, z in p.exterior.coords[:-1]]] +
                   [[[round(x, 1), round(z, 1)] for x, z in h.coords[:-1]] for h in p.interiors])
    return out

def main():
    src = FILE.read_text()
    head = src.split(START)[0].rstrip() + '\n'
    win = {}
    exec_js = re.search(r"window\.DRAWN_MAPS = (\{.*?\n\});", head, re.S)
    body = exec_js.group(1)
    lab_line = next(l for l in body.splitlines() if l.strip().startswith("'the-lab':"))
    lab = json.loads(lab_line.strip()[len("'the-lab':"):].rstrip(',').strip())
    tdev = json.load(open(sys.argv[1]))
    labels = next(m for m in tdev if m['normalizedName'] == 'the-lab')['maps'][0]['labels']

    floors = {}
    for name, boxes in BOXES.items():
        f = lab['floors'][name]
        slab = unary_union([poly(s) for s in f['slabs']])
        rooms = unary_union([poly(s) for s in f.get('rooms', [])])
        areas, fills = [], []
        for key, bs in boxes.items():
            b = unary_union([box(*x) for x in bs])
            areas.append([key, out_rings(slab.intersection(b))])
            fills.append([key, out_rings(rooms.intersection(b))])
        floors[name] = {'areas': areas, 'roomFills': fills}

    names = {'ground': [], 'Second Level': [], 'Technical': []}
    for l in labels:
        x, z = l['position']
        t = l['text']
        if t in RENAME:
            r = RENAME[t]
            if r is None:
                continue
            t, x, z = (r, x, z) if isinstance(r, str) else r
        t = sentence(t).replace('building #2', 'Building #2')
        k = SECTOR_OF.get(l['text'], 'R')  # looked up before renaming
        if l['bottom'] >= 3:
            names['Second Level'].append([t, x, z, k])
        else:
            names['ground'].append([t, x, z, k])
            if l['bottom'] < -100:
                names['Technical'].append([t, x, z, k])

    data = {
        'sectors': [[k, n, c] for k, (n, c) in SECTORS.items()],
        'sectorFloors': floors,
        'names': names,
        'stairTo': {'ground': {'up': '2F', 'down': 'Tech'}, 'Second Level': {'down': '1F'}, 'Technical': {'up': '1F'}},
        'extraStairs': EXTRA_STAIRS,
    }
    block = (f"{START}\n// Labs sectors (Y, O, G, R, B as the game names them), room names and where stairs lead. Written by\n"
             f"// tools/labs-sectors.py; room name positions from tarkov.dev's maps.json (MIT, (c) Oskar Risberg).\n"
             f"Object.assign(window.DRAWN_MAPS['the-lab'], {json.dumps(data, separators=(',', ':'))});\n{END}\n")
    FILE.write_text(head + block)
    print({k: sum(len(r) for _, r in v['areas']) for k, v in floors.items()}, {k: len(v) for k, v in names.items()})

main()
