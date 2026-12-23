# Interchange's mall drawn by hand (Dec 23), replacing the floors traced from map-tool screenshots. The plans in
# tools/mall-rooms-plans.py were typed by eye in the screenshots' pixels; this only maps them onto the game (the same
# pixel -> map -> game steps the mall has used since Dec 15), walls each room in and cuts the doorways out.
# Plain Python, nothing to install.
#
# Usage: python3 tools/mall-rooms.py public/traced-floors.js
import json, math, os, sys

OUT = sys.argv[1]
P = {}
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mall-rooms-plans.py'), encoding='utf-8').read(), P)
FLOORS = [('2nd Floor', 'F1', (526.15, 124.49, 0.38586)), ('3rd Floor', 'F2', (499.61, 264.1, 0.24704))]
BOX = [-222, -327, 120, 218]

def ring(r):
    return list(r) if isinstance(r[0], tuple) else [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]

def cut(spans, a, b):
    """spans with a..b taken out"""
    out = []
    for s, e in spans:
        if b <= s or a >= e: out.append((s, e)); continue
        if a > s: out.append((s, a))
        if b < e: out.append((b, e))
    return out

def merge(spans):
    out = []
    for s, e in sorted(spans):
        if out and s <= out[-1][1]: out[-1] = (out[-1][0], max(e, out[-1][1]))
        else: out.append((s, e))
    return out

def clip(a, b, box):
    """The part of a-b inside box, as two fractions along it, or None"""
    t0, t1 = 0.0, 1.0
    for i in (0, 1):
        d, lo, hi = b[i] - a[i], box[i] - a[i], box[i + 2] - a[i]
        if d == 0:
            if lo > 0 or hi < 0: return None
            continue
        u, v = sorted((lo / d, hi / d)); t0, t1 = max(t0, u), min(t1, v)
    return (t0, t1) if t0 < t1 else None

def wall_lines(plan, name):
    """Every wall as straight pieces between the doorways. Rooms share walls, so pieces on one line are joined first."""
    level, upright, slanted = {}, {}, []
    paths = [ring(r) + ring(r)[:1] for r in plan['shops']] + [p for w in plan['walls'] for p in [w]]
    for r in plan['dark']:
        for one in (r if isinstance(r[0], list) else [r]): paths.append(ring(one) + ring(one)[:1])
    for p in paths:
        for a, b in zip(p, p[1:]):
            if a[1] == b[1]: level.setdefault(a[1], []).append(tuple(sorted((a[0], b[0]))))
            elif a[0] == b[0]: upright.setdefault(a[0], []).append(tuple(sorted((a[1], b[1]))))
            elif (a, b) not in slanted and (b, a) not in slanted: slanted.append((a, b))
    segs = []
    left = {g: 0.0 for g in plan['gaps']}
    for axis, lines in (('y', level), ('x', upright)):
        for at, spans in lines.items():
            spans = merge(spans)
            for g in plan['gaps']:
                if g[0] == axis and g[1] == at:
                    before = sum(e - s for s, e in spans); spans = cut(spans, g[2], g[3]); left[g] += before - sum(e - s for s, e in spans)
            segs += [((s, at), (e, at)) if axis == 'y' else ((at, s), (at, e)) for s, e in spans if e - s > 0.3]
    for a, b in slanted:
        spans = [(0.0, 1.0)]
        for g in plan['gaps']:
            if g[0] == 'd':
                c = clip(a, b, g[1:])
                if c: spans = cut(spans, *c); left[g] += c[1] - c[0]
        at = lambda t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        segs += [(at(s), at(e)) for s, e in spans if e - s > 0.01]
    # A doorway typed beside its wall would leave the room shut without a word, so it stops the run.
    dud = [g for g, cutout in left.items() if cutout < (0.05 if g[0] == 'd' else 0.9 * (g[3] - g[2]))]
    if dud: sys.exit(f'{name}: doorways with no whole wall to cut: {dud}')
    return segs

def build(plan, name, frm):
    u0, v0, s = frm
    G = lambda p: [round(598 - 0.9143 * (u0 + s * p[0]), 2), round(-442 + 0.9166 * (v0 + s * p[1]), 2)]
    R = lambda r: [G(p) for p in ring(r)]
    return {
        'shapes': [[R(plan['slab'])]], 'lines': [[G(a), G(b)] for a, b in wall_lines(plan, name)],
        'dark': [[R(one) for one in r] if isinstance(r[0], list) else [R(r)] for r in plan['dark']],
        'shops': [[R(r)] for r in plan['shops']], 'stores': [[c, [R(r)]] for c, r in plan['stores']],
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
