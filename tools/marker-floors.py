#!/usr/bin/env python3
"""Builds public/marker-floors.js from a markers run's log (tools/marker-check.js). A spot moves only when it is
within 1 m of its own floor's top or bottom and the drawing shows it on the floor right beyond that edge
(the ground level when nothing else is there). Usage: python3 tools/marker-floors.py run.log"""
import re, sys, json, os
INF = 1e9
fixes, kept = {}, []
for line in open(sys.argv[1], encoding='utf8', errors='replace'):
    m = re.search(r'FIX (\S+) \S+ ".*?" (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) from (.+?) (null|\[[^\]]*\]) to (\[.*\])\s*$', line)
    if not m: continue
    name, x, z, y = m.group(1), float(m.group(2)), float(m.group(3)), float(m.group(4))
    own = json.loads(m.group(6)); alts = json.loads(m.group(7))
    lo, hi = (own if own else [-INF, INF])
    lo = -INF if lo is None or lo < -1e5 else lo; hi = INF if hi is None or hi > 1e5 else hi
    pick = None
    if y - lo <= 1.0:   # near the bottom: the floor below
        below = [a for a in alts if a[1] and lo - 1.5 <= a[1][1] <= lo + 0.5]
        pick = max(below, key=lambda a: a[1][1])[0] if below else next((a[0] for a in alts if a[0] == 'ground'), None)
    elif hi - y <= 1.0:  # near the top: the floor above
        above = [a for a in alts if a[1] and hi - 0.5 <= a[1][0] <= hi + 1.5]
        pick = min(above, key=lambda a: a[1][0])[0] if above else None
    if pick: fixes.setdefault(name, []).append([round(x, 2), round(z, 2), round(y, 2), pick])
    else: kept.append(line.strip()[:160])
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'marker-floors.js')
head = open(path).read().split('window.MARKER_FLOORS')[0]
body = 'window.MARKER_FLOORS = {\n' + ''.join(f'  {json.dumps(k)}: {json.dumps(v)},\n' for k, v in sorted(fixes.items())) + '};\n'
open(path, 'w').write(head + body)
print('moved', {k: len(v) for k, v in fixes.items()})
print('left', len(kept)); print('\n'.join(kept))
