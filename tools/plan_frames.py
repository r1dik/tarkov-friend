# Runs the Reserve or Customs plans (tools/<map>-rooms-plans.py) in plain Python and finds how each building's frame lies on the
# map: from the stairs, which both the plan and public/traced-floors.js hold. Used by tools/plan-walls.py.
import json, os, re, sys, types
HERE = os.path.dirname(os.path.abspath(__file__))

class _Inset:
    """The outline moved in by d, for outlines with square corners (all the plans need of shapely)."""
    def __init__(self, pts): self.pts = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
    def buffer(self, d, join_style=2):
        p = self.pts[:-1] if self.pts[0] == self.pts[-1] else self.pts
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])); s = 1 if area > 0 else -1
        n = len(p); norm = []
        for a, b in zip(p, p[1:] + p[:1]):
            L = max(abs(b[0] - a[0]), abs(b[1] - a[1])); norm.append((-(b[1] - a[1]) / L * s, (b[0] - a[0]) / L * s))
        out = [(p[i][0] + (norm[i - 1][0] + norm[i][0]) * -d, p[i][1] + (norm[i - 1][1] + norm[i][1]) * -d) for i in range(n)]
        q = _Inset(out + out[:1]); q.exterior = types.SimpleNamespace(coords=out + out[:1]); return q

def plans(which='reserve'):
    """{building: (W, H, floors)} as typed"""
    got = {}
    src = open(os.path.join(HERE, f'{which}-rooms.py')).read()
    ns = {'math': __import__('math')}
    for fn in ('wall', 'box_walls', 'arc') + (('shifted', 'path') if which == 'customs' else ()): exec(re.search(rf'^def {fn}\(.*?(?=^\S)', src, re.S | re.M).group(), ns)
    def build(name, box, W, H, floors, **k): got[name] = (W, H, floors); return []
    geo = types.SimpleNamespace(coords=[]); fake = types.ModuleType('shapely.geometry'); fake.Polygon = _Inset
    old = {k: sys.modules.get(k) for k in ('shapely', 'shapely.geometry')}
    sys.modules['shapely'] = types.ModuleType('shapely'); sys.modules['shapely.geometry'] = fake
    ns.update(build=build, ENTRIES=[], unary_union=lambda l: types.SimpleNamespace(geoms=[]), outline=lambda *a: None, frame=lambda *a: (lambda x, y: (0, 0)))
    exec(open(os.path.join(HERE, f'{which}-rooms-plans.py')).read(), ns)
    for k, v in old.items():
        if v is None: sys.modules.pop(k)
        else: sys.modules[k] = v
    return got

def fit(pairs):
    """The affine map (x, y) -> (X, Z) through the pairs, least squares, and its worst miss in metres"""
    import numpy as np
    A = np.array([[x, y, 1] for (x, y), _ in pairs]); B = np.array([q for _, q in pairs])
    M = np.linalg.lstsq(A, B, rcond=None)[0]
    return M, float(np.abs(A @ M - B).max())

def load(js):
    head, arr = open(js).read().split('window.TRACED_FLOORS = ', 1)
    return head, json.loads(arr.rstrip().rstrip(';'))

def frames(data, got, which='reserve'):
    out = {}
    for name, (W, H, floors) in got.items():
        pairs = []
        for f, p in floors.items():
            e = next(e for e in data if e['map'] == which and e['names'][0] == name and e['floor'] == f)
            for (a, b, c, d, k), (ring, _) in zip(p.get('stairs', []), e['flights']): pairs += list(zip([(a, b), (c, b), (c, d), (a, d)], ring))
        out[name] = fit(pairs)
    return out
