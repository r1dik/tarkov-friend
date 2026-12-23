# Three of Reserve's outbuildings (names 'outbuildings') were drawn as solid dark blocks: their outer wall had lost its
# hole, the floor inside it. Gives each the floor's own edge back as the hole. Usage: python3 tools/hollow-walls.py public/traced-floors.js
import json, sys
js = sys.argv[1]
head, arr = open(js).read().split('window.TRACED_FLOORS = ', 1); data = json.loads(arr.rstrip().rstrip(';'))
area = lambda r: abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1]))) / 2
mid = lambda r: (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r))
for e in data:
    for w in e.get('walls') or []:
        if len(w) > 1 or area(w[0]) < 40: continue
        for s in e['shapes']:
            a, b = area(w[0]), area(s[0])
            if b < a < b * 1.1 and max(abs(p - q) for p, q in zip(mid(w[0]), mid(s[0]))) < 8: w.append(s[0]); print('hollowed', e['map'], e['names'][0], e['floor'], [round(v) for v in mid(s[0])], round(a - b), 'm2 of wall'); break
        else: print('solid', e['map'], e['names'][0], e['floor'], [round(v) for v in mid(w[0])], round(area(w[0])), 'm2')
open(js, 'w').write(head + 'window.TRACED_FLOORS = ' + json.dumps(data, separators=(',', ':')) + ';\n')
