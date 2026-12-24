# Interchange's mall drawn by hand (Dec 23), replacing the floors traced from map-tool screenshots. The plans in
# tools/mall-rooms-plans.py were typed by eye in the screenshots' pixels; this only maps them onto the game (the same
# pixel -> map -> game steps the mall has used since Dec 15), walls each room in and cuts the doorways out.
# Plain Python, nothing to install.
#
# Usage: python3 tools/mall-rooms.py public/traced-floors.js
import json, os, sys
from plan_lines import ring, wall_lines

OUT = sys.argv[1]
P = {}
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mall-rooms-plans.py'), encoding='utf-8').read(), P)
FLOORS = [('2nd Floor', 'F1', (526.15, 124.49, 0.38586)), ('3rd Floor', 'F2', (499.61, 264.1, 0.24704))]
BOX = [-222, -327, 120, 218]

def build(plan, name, frm):
    u0, v0, s = frm
    G = lambda p: [round(598 - 0.9143 * (u0 + s * p[0]), 2), round(-442 + 0.9166 * (v0 + s * p[1]), 2)]
    R = lambda r: [G(p) for p in ring(r)]
    return {
        'shapes': [[R(plan['slab'])]], 'lines': [[G(a), G(b)] for a, b in wall_lines(plan, name)],
        'dark': [[R(one) for one in r] if isinstance(r[0], list) else [R(r)] for r in plan['dark']],
        'shops': [[R(r)] for r in plan['shops']], 'stores': [[c, [R(r)]] for c, r in plan['stores']],
        'things': [[k, [R(r)]] for k, r in plan.get('things', [])],
        'flights': [[R(f[:4]), f[4]] for f in plan['flights']],
        'shopNames': [[n, *G((x, y)), t] for n, x, y, t in plan['names']],
    }

js = open(OUT, encoding='utf-8').read()
head, arr = js.split('window.TRACED_FLOORS = ', 1)
ents = json.loads(arr.rstrip().rstrip(';'))
mall = lambda e: e['map'] == 'interchange' and e['names'] == ['mall']
first = next(i for i, e in enumerate(ents) if mall(e))
new = [{'map': 'interchange', 'names': ['mall'], 'floor': floor, 'whole': False, 'box': BOX, 'bare': True, 'walkway': True,
        'note': 'drawn by hand, room by room, Dec 23', **build(P[key], key, frm)} for floor, key, frm in FLOORS]
# Parking: the stairs that come up from it to the mall (1F's flights going down)
new.insert(0, {'map': 'interchange', 'names': ['mall'], 'floor': 'Ground', 'whole': False, 'box': BOX, 'shapes': [], 'walls': [],
               'flights': [[r, 'up'] for r, k in new[0]['flights'] if k == 'down']})
data = [e for e in ents[:first] if not mall(e)] + new + [e for e in ents[first:] if not mall(e)]
open(OUT, 'w', encoding='utf-8').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n')
for e in new: print(e['floor'], {k: len(v) for k, v in e.items() if isinstance(v, list) and k != 'box'})
