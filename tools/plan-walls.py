# Puts the walls typed in tools/reserve-rooms-plans.py and tools/customs-rooms-plans.py onto the map, in plain Python: each building's place comes from
# its stairs (tools/plan_frames.py), and walls are cut at the building's outline. Floor shapes, stairs and boxes stay as they are,
# but for the floors named in SHAPES. Usage: python3 tools/plan-walls.py public/traced-floors.js
import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import plan_frames as R

def inside(p, ring):
    x, y = p; c = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax: c = not c
    return c
def near(p, ring, d):
    for a, b in zip(ring, ring[1:] + ring[:1]):
        L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2; t = 0 if not L2 else max(0, min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2))
        if (a[0] + t * (b[0] - a[0]) - p[0]) ** 2 + (a[1] + t * (b[1] - a[1]) - p[1]) ** 2 < d * d: return True
    return False
def cut(a, b, ring, step=0.05):
    """The parts of a-b inside the outline (with 5 cm to spare)"""
    n = max(1, int(np.hypot(b[0] - a[0], b[1] - a[1]) / step)); out, cur = [], None
    at = lambda i: (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
    for i in range(n + 1):
        ok = inside(at(i), ring) or near(at(i), ring, 0.05)
        if ok and cur is None: cur = i
        if cur is not None and (not ok or i == n): out.append((at(cur), at(i if ok else i - 1))); cur = None
    return [(p, q) for p, q in out if np.hypot(q[0] - p[0], q[1] - p[1]) > 0.2]

# Floors whose shape changes, as corner points in the plan's own units (their floor's panel).
SHAPES = {('White King', '4th Floor'): ((498.5, 492.5), [(688, 545), (803.5, 545), (803.5, 733), (739, 733), (739, 773), (693.5, 773), (693.5, 580), (688, 580)])}

js = sys.argv[1]
head, data = R.load(js)
for which in ('reserve', 'customs'):
    got = R.plans(which); fr = R.frames(data, got, which)
    for name, (W, H, floors) in got.items():
        M, miss = fr[name]
        if miss > 0.05: sys.exit(f'{name}: the stairs in the plan and on the map differ by {miss:.2f} m')
        put = lambda p: tuple(float(v) for v in np.array([p[0], p[1], 1]) @ M)
        for f, p in floors.items():
            e = next(e for e in data if e['map'] == which and e['names'][0] == name and e['floor'] == f)
            before = len(e['lines'])
            # The Dome's outline is round where his map is square, so its walls are cut as before; same for the others.
            e['lines'] = [[[round(v, 2) for v in q] for q in seg] for a, b in p['lines'] for seg in cut(put(a), put(b), [tuple(q) for q in e['outline']] )]
            if which == 'reserve' and (name, f) in SHAPES:
                (ox, oy), pts = SHAPES[(name, f)]; r = [[round(v, 2) for v in put((x - ox, y - oy))] for x, y in pts]; e['shapes'] = [[r + r[:1]]]
            print(name, f, before, '->', len(e['lines']), 'walls')
open(js, 'w').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':')) + ';\n')
