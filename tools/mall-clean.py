#!/usr/bin/env python3
"""Cleans Interchange's mall floors (the user, Dec 22: "what is this thing"): drops letters from the reference map
that were traced as holes in closed rooms, wall slivers and stray floor bits, and squares every outline to the
mall's walls. Usage: python3 tools/mall-clean.py   (edits public/traced-floors.js in place)"""
import json, subprocess, importlib.util, os
from shapely.geometry import Polygon
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('pr', os.path.join(here, 'picture-redraw.py'))
pr = importlib.util.module_from_spec(spec); spec.loader.exec_module(pr)
path = os.path.join(here, '..', 'public', 'traced-floors.js')
text = open(path).read(); at = text.index('window.TRACED_FLOORS = ')
data = json.loads(subprocess.check_output(['node', '-e', "const vm=require('vm'),fs=require('fs');const w={};vm.runInNewContext(fs.readFileSync(process.argv[1],'utf8'),{window:w});process.stdout.write(JSON.stringify(w.TRACED_FLOORS))", path]))
def P(r): return Polygon(r).buffer(0)
log = []
for e in data:
    if e['map'] != 'interchange' or e['floor'] == 'Ground': continue
    tag = e['floor']
    # Holes in closed (dark) rooms and slabs smaller than a room: letters and marks from the reference map.
    for key in ('dark', 'shapes'):
        out = []
        for sh in e.get(key) or []:
            keep = [sh[0]] + [h for h in sh[1:] if P(h).area >= 40]
            if len(keep) < len(sh): log.append(f'{tag} {key}: {len(sh) - len(keep)} small hole(s) removed')
            out.append(keep)
        e[key] = out
    # Wall slivers: thin wedges where a wall meets a door.
    walls = []
    for sh in e.get('walls') or []:
        g = P(sh[0])
        if g.is_empty: continue
        r = list(g.minimum_rotated_rectangle.exterior.coords)
        w = min(Polygon(r).length / 2 - max(((r[0][0]-r[1][0])**2+(r[0][1]-r[1][1])**2)**.5, ((r[1][0]-r[2][0])**2+(r[1][1]-r[2][1])**2)**.5), 99)
        fill = g.area / max(Polygon(r).area, 1e-6)
        if g.area < 0.25 or (fill < 0.6 and g.area < 1.5):
            log.append(f'{tag} wall sliver removed at {g.centroid.x:.1f},{g.centroid.y:.1f} ({g.area:.2f} m2)'); continue
        walls.append(sh)
    e['walls'] = walls
    # Floor bits sticking out past the mall's outer wall: clipped to the floor's main outline.
    main = max((P(sh[0]) for sh in e['shapes']), key=lambda g: g.area)
    hull = main.buffer(0.05)
    for key in ('shops', 'dark'):
        out = []
        for sh in e.get(key) or []:
            g = P(sh[0])
            if g.difference(hull).area > 0.3:
                c = g.intersection(hull)
                if c.geom_type == 'Polygon' and c.area > 1:
                    log.append(f'{tag} {key} clipped to the outer wall at {g.centroid.x:.1f},{g.centroid.y:.1f}')
                    sh = [[list(p) for p in c.exterior.coords[:-1]]] + sh[1:]
                elif c.area <= 1:
                    log.append(f'{tag} {key} outside the mall removed at {g.centroid.x:.1f},{g.centroid.y:.1f}'); continue
            out.append(sh)
        e[key] = out
    small = [sh for sh in e['shapes'] if P(sh[0]).area < 3]
    if small: log.append(f'{tag}: {len(small)} stray floor bit(s) removed')
    e['shapes'] = [sh for sh in e['shapes'] if P(sh[0]).area >= 3]
    pr.tidy(e)
    e['tidied'] = 'cleaned and squared to the mall, Dec 22'
    # The ULTRA med storage name sat on its key's label: moved to the room's top edge.
    for n in e.get('shopNames') or []:
        if n[0] == 'ULTRA med storage': n[2] = round(n[2] - 1.6, 2)
open(path, 'w').write(text[:at] + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':')) + ';\n')
print('\n'.join(log))
