# See gun-points.js. Reads DIR/list.json and the pictures, prints the spots per build in thousandths of the picture.
import base64, json, os, re, sys, time
from multiprocessing import Pool
import cv2
import numpy as np
D = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
LIST = json.load(open(f'{D}/list.json'))

def load(i):
    im = cv2.imread(f'{D}/{i}.webp', cv2.IMREAD_UNCHANGED)
    a = im[:, :, 3] if im.shape[2] == 4 else np.full(im.shape[:2], 255, np.uint8)
    g = cv2.cvtColor(im[:, :, :3], cv2.COLOR_BGR2GRAY).astype(np.float32) * 1.6
    f = a.astype(np.float32) / 255
    return np.clip(g * f + 200 * (1 - f), 0, 255).astype(np.uint8), a

def read_marks():
    """By gun id, in fractions of the standard build's picture."""
    return json.load(open(f'{HERE}/gun-marks.json'))

def snap(a, x, y, reach):
    """The nearest spot that's on the gun, or None."""
    h, w = a.shape; X, Y = int(x * w), int(y * h); r = int(reach * w)
    x1, y1 = max(0, X - r), max(0, Y - r); box = a[y1:Y + r + 1, x1:X + r + 1]
    ys, xs = np.nonzero(box > 110)
    if not len(xs): return None
    d = (xs + x1 - X) ** 2 + (ys + y1 - Y) ** 2; i = int(np.argmin(d))
    if d[i] == 0: return x, y
    if d[i] > r * r: return None
    # A little further in, so the dot sits on the part and not on its edge.
    nx, ny = xs[i] + x1, ys[i] + y1; l = max(1, d[i] ** .5)
    ix, iy = nx + (nx - X) / l * 3, ny + (ny - Y) / l * 3
    if 0 <= int(iy) < h and 0 <= int(ix) < w and a[int(iy), int(ix)] > 110: nx, ny = ix, iy
    return nx / w, ny / h

def register(sg, sa, kg, m, near, loose):
    """Scale and shift from the standard picture to another build's, by the part of the gun around the receiver."""
    h, w = sg.shape; rx, ry = m['rc'][0] * w, m['rc'][1] * h
    ys, xs = np.nonzero(sa > 110); L = xs.max() - xs.min()
    best = (-1, 1, 0, 0)
    for wide in (.13, .09):
        x1, x2 = int(max(0, rx - wide * L)), int(min(w, rx + wide * L))
        col = np.nonzero((sa[:, x1:x2] > 110).sum(1) > (x2 - x1) * .5)[0]
        y1, y2 = max(0, col.min() - 4), min(h, col.max() + 6)
        t0 = sg[y1:y2, x1:x2]
        def score(s):
            tw, th = int(round((x2 - x1) * s)), int(round((y2 - y1) * s))
            if tw < 16 or th < 8 or tw > kg.shape[1] or th > kg.shape[0]: return (-1, s, 0, 0)
            r = cv2.matchTemplate(kg, cv2.resize(t0, (tw, th), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR), cv2.TM_CCOEFF_NORMED)
            _, v, _, p = cv2.minMaxLoc(r)
            return (v, s, p[0] - x1 * s, p[1] - y1 * s)
        b = max(score(s) for s in np.geomspace(near * (.55 if loose else .78), near * (1.7 if loose else 1.3), 60 if loose else 48))
        b = max([b] + [score(b[1] * f) for f in np.linspace(.975, 1.025, 21)])
        if b[0] > best[0]: best = b
    return best

def one(args):
    gun, m, items = args; out = []
    std = items[0]; sg, sa = load(std['id']); h, w = sa.shape
    for it in items:
        if it['std']: kg, ka, (v, s, dx, dy) = sg, sa, (1, 1, 0, 0)
        else:
            kg, ka = load(it['id']); v, s, dx, dy = register(sg, sa, kg, m, std['cells'] / it['cells'], std['cells'] < 3)
        H, W = ka.shape; at = lambda x, y: ((x * w * s + dx) / W, (y * h * s + dy) / H)
        ys, xs = np.nonzero(ka > 110); l, r = xs.min(), xs.max()
        pts = {'b': [l / W, ys.min() / H, (r + 1) / W, (ys.max() + 1) / H], 'a': [W / H]}
        for key, p in m.items():
            q = [at(*p[:2])] + ([at(*p[2:])] if len(p) > 2 else [])
            if key == 'hg':
                pts[key] = [min(.99, max(.01, t)) for z in q for t in z]; continue
            if key == 'mz' and not it['std']:
                # The tip of whatever is on the barrel in this picture: the furthest left at the height of the barrel.
                y = int(q[0][1] * H); band = ka[max(0, y - 3):y + 4]; c = np.nonzero((band > 110).any(0))[0]
                if len(c): q[0] = ((c.min() + (r - l) * .006) / W, q[0][1])
            z = snap(ka, *q[0], .04 if key in ('mz', 'br', 'fs', 'rs', 'sc', 'gb') else .06)
            if z: pts[key] = list(z)
        out.append((it, v, s, {k: [round(float(t) * 1000) for t in p] for k, p in pts.items()}))
    return gun, out

if __name__ == '__main__':
    marks = read_marks(); by = {}
    for x in LIST: by.setdefault(x['gun'], []).append(x)
    t = time.time()
    with Pool(4) as p: res = p.map(one, [(g, marks[g], items) for g, items in by.items() if g in marks], chunksize=2)
    print('NO MARKS', [i[0]['name'] for g, i in by.items() if g not in marks], 'took', round(time.time() - t), 's', flush=True)
    print('MARKS ' + json.dumps(marks, separators=(',', ':')), flush=True)
    rows = [(it, v, s, p) for _, o in res for it, v, s, p in o]
    print('LOW ' + '; '.join(f"{it['name']} {v:.2f} x{s:.2f}" for it, v, s, p in sorted(rows, key=lambda r: r[1])[:70]), flush=True)
    print('SPREAD', np.histogram([r[1] for r in rows if not r[0]['std']], bins=[0, .4, .5, .6, .7, .8, .9, 1.01]), flush=True)
    for it, v, s, p in rows: print('PT', json.dumps([it['name'], it['id'], round(float(v), 2), p], separators=(',', ':')), flush=True)
    # Pictures to look the spots over, lowest score first.
    COL = dict(mz=(60, 60, 255), br=(0, 160, 255), gb=(0, 255, 255), hg=(0, 255, 0), fs=(255, 255, 0), rs=(255, 160, 0), sc=(255, 80, 80), rc=(255, 0, 255), ch=(180, 120, 255), mg=(80, 255, 160), pg=(200, 200, 60), st=(255, 255, 255))
    rows.sort(key=lambda r: (r[1], r[0]['name']))
    for i in range(0, len(rows), 24):
        S = np.full((1500, 1600, 3), (108, 96, 84), np.uint8)
        for j, (it, v, s, p) in enumerate(rows[i:i + 24]):
            X, Y = (j % 4) * 400, (j // 4) * 250; im = cv2.imread(f"{D}/{it['id']}.webp", cv2.IMREAD_UNCHANGED); h, w = im.shape[:2]
            k = min(396 / w, 226 / h); im = cv2.resize(im, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA); h, w = im.shape[:2]
            f = im[:, :, 3:].astype(np.float32) / 255; o = S[Y + 20:Y + 20 + h, X:X + w]; o[:] = np.clip(im[:, :, :3] * 1.5 * f + o * (1 - f), 0, 255)
            for key, q in p.items():
                if key in 'ab': continue
                c = COL.get(key, (220, 220, 220))
                if key == 'hg': cv2.rectangle(S, (X + q[0] * w // 1000, Y + 20 + q[1] * h // 1000), (X + q[2] * w // 1000, Y + 20 + q[3] * h // 1000), c, 1); continue
                P = (X + q[0] * w // 1000, Y + 20 + q[1] * h // 1000); cv2.circle(S, P, 3, c, -1); cv2.putText(S, key, (P[0] + 4, P[1] - 2), 0, .36, c, 1, cv2.LINE_AA)
            cv2.putText(S, f"{i + j} {it['name']} {v:.2f}", (X + 4, Y + 14), 0, .42, (255, 255, 255), 1, cv2.LINE_AA)
        print(f'SHEET P{i} ' + base64.b64encode(cv2.imencode('.jpg', S, [1, 72])[1]).decode(), flush=True)
