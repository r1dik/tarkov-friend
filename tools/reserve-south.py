# Reserve's underground south, drawn by hand from tools/reserve-south-plan.py and laid onto the game with one turn, scale
# and shift (the picture is true to scale, 0.23 m a pixel). Replaces only the south; the north is reserve-underground.py's.
# Usage: python3 tools/reserve-south.py public/traced-floors.js
import json, os, sys
import numpy as np
from plan_lines import ring, wall_lines

OUT = sys.argv[1]
P = {}
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'reserve-south-plan.py'), encoding='utf-8').read(), P)
S = P['SOUTH']
px = np.array([complex(a, -b) for (a, b), _ in P['SOUTH_PAIRS']]); at = np.array([complex(x, z) for _, (x, z) in P['SOUTH_PAIRS']])
(m, t), *_ = np.linalg.lstsq(np.vstack([px, np.ones(len(px))]).T, at, rcond=None)
G = lambda p: (lambda c: [round(c.real, 2), round(c.imag, 2)])(m * complex(p[0], -p[1]) + t)
R = lambda r: [G(p) for p in ring(r)]
print(f'{abs(m):.4f} m a pixel, corners off by {np.abs(m * px + t - at).max():.1f} m at most')

js = open(OUT, encoding='utf-8').read()
head, arr = js.split('window.TRACED_FLOORS = ', 1)
data = json.loads(arr.rstrip().rstrip(';'))
e = next(e for e in data if e['map'] == 'reserve' and e['names'][0] == 'Underground')
flat = lambda v: [v] if isinstance(v[0], (int, float)) else [p for w in v for p in flat(w)]
south = lambda v: (lambda ps: -190 < sum(p[0] for p in ps) / len(ps) < -10 and -50 < sum(p[1] for p in ps) / len(ps) < 200)(flat(v))
for k in ('shapes', 'lines', 'dark', 'walls'): e[k] = [v for v in e.get(k) or [] if not south(v)]
e['flights'] = [f for f in e['flights'] if not south(f[0])]
e['shapes'].append([R(S['outline'])] + [R(h) for h in S['holes']])
e['lines'] += [[G(a), G(b)] for a, b in wall_lines(S, 'south')]
e['dark'] += [[R(d)] for d in S['dark']]
e['walls'] += [[R(d)] for d in S['solid']]
e['things'] = [v for v in e.get('things') or [] if not south(v[1])] + [[k, [R(r)]] for k, r in S['things']]
e['flights'] += [[R(f[0]) if len(f) == 2 else R(f[:4]), f[-1]] for f in S['flights']]
open(OUT, 'w', encoding='utf-8').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n')
print({k: len(v) for k, v in e.items() if isinstance(v, list) and k != 'box'})
