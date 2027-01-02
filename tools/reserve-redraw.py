# Redraws Reserve's buildings from the user's screenshots of a community map tool (Dec 18: "draw each building over
# again until it is correct"). Nothing from the screenshots is copied as a picture: each floor is read into plain
# shapes (floor, dark rooms, thick outer walls, thin inner walls as lines, stair flights) and written to
# public/traced-floors.js in game metres. Door gaps are kept exactly where the screenshot has them.
#
# The screenshots are not in the repo (the repo is public). Usage:
#   python3 tools/reserve-redraw.py <uploads dir> public/traced-floors.js [check dir]
# With a check dir, each floor is also drawn back in the screenshot's own frame beside the screenshot, so the two
# can be compared by eye, and scored (floor and wall overlap).
import json, re, sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from shapely.geometry import box as sbox, Polygon, MultiPolygon
from shapely.ops import unary_union

UP = sys.argv[1].rstrip('/') + '/'
OUT = sys.argv[2]
CHECK = sys.argv[3] if len(sys.argv) > 3 else None

# The 2F overview's pixels -> game metres (similarity fitted to tarkov.dev's 2F shapes, Dec 15).
S2, ANG2, TX, TZ = 0.185177758, 165.023646, 187.120306, -183.0596
C2 = S2 * np.exp(1j * np.radians(ANG2))
def ov2game(u, v):
    p = C2 * (u - 1j * v) + complex(TX, TZ)
    return round(float(p.real), 2), round(float(p.imag), 2)

# Overview screenshot of each floor and how far it sits from the 2F one (pixels).
OVK = {'2nd Floor': 'b2dce846', '3rd Floor': 'c01f0a56', '4th Floor': '96e8d430', '5th Floor': '733f8688'}
SHIFT = {'2nd Floor': (0, 0), '3rd Floor': (18, 9), '4th Floor': (37, 6), '5th Floor': (21, -6)}
# Each building's box in the 2F overview, and its ground-floor close-up (key, scale, offset into the 2F overview).
OV2 = {'train depot': (15, 14, 327, 271), 'White Knight': (685, 545, 821, 742), 'Black Knight': (1076, 548, 1204, 785),
       'White King': (1371, 564, 1647, 822), 'White Bishop': (1437, 392, 1641, 485), 'Dome': (1454, 1525, 1582, 1741),
       'Black Bishop': (1758, 333, 2134, 504), 'White Pawn': (1762, 988, 2039, 1080), 'Black Pawn': (2118, 609, 2212, 887)}
CLOSE = {'White Knight': ('682d0081', 0.84, (644, 466)), 'Black Knight': ('51ca661b', 0.842, (904, 504)),
         'White Bishop': ('b7b80fd2', 0.58, (1385, 300)), 'Black Bishop': ('0f0cb51a', 0.577, (1702, 221)),
         'Black Pawn': ('237c43a5', 0.577, (2074, 527)), 'White Pawn': ('678a3fbc', 0.58, (1723, 902)),
         'White King': ('8ff33dee', 0.577, (1356, 498)), 'Dome': ('104141bf', 0.572, (1395, 1423)),
         'train depot': ('dcd4629e', 0.597, (-12, -71))}

def classes(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    green = (g >= 130) & (g - r > 20) & (g - b > 12)
    # Walls: black, or the floor's green darkened (thin walls are drawn soft-edged). The dark grey of rooms and of
    # the ground outside leans blue, so it isn't taken.
    black = ((r + g + b) < 100) | ((g > r + 3) & (g > b + 3) & (g < 130))
    yel = (r > 140) & (g > 125) & (b < 90) & (abs(r - g) < 35)
    brown = (r > 110) & (r - g > 30) & (b < 70) & ~yel
    white = (r > 225) & (g > 225) & (b > 225)
    return green, black, yel, brown, white

def runs_boxes(m):
    """Exact rectangles covering a mask: runs per row, merged down while identical."""
    out, open_ = [], {}
    H, W = m.shape
    for y in range(H + 1):
        row = m[y] if y < H else np.zeros(W, bool)
        d = np.diff(np.concatenate([[0], row.astype(int), [0]]))
        cur = set(zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]))
        for k in list(open_):
            if k not in cur: out.append((k[0], open_.pop(k), k[1], y))
        for k in cur:
            open_.setdefault(k, y)
    return out

def polys(geom, min_area):
    if geom is None or geom.is_empty: return []
    gs = [geom] if isinstance(geom, Polygon) else [g for g in getattr(geom, 'geoms', []) if isinstance(g, Polygon)]
    return [g for g in gs if g.area >= min_area]

def read_floor(a, frame):
    """a: RGB crop holding one building; frame: px per metre of this crop (for size limits).
    Returns shapes in crop pixel coords (x right, y down)."""
    a = a.astype(int)
    green, black, yel, brown, white = classes(a)
    stairy = yel | brown
    # Stair flights: stripe areas, read per colour (yellow goes up, brown goes down). Stripes are full-width bars,
    # so a sideways opening keeps them and drops the diagonal arrows; the bars are then joined into one box.
    flights = []
    arrows = stairy.copy()
    wide = max(6, int(round(1.0 * frame)))
    for m, kind in ((yel, 'up'), (brown, 'down')):
        # Stripes run across the flight, either way round.
        bh = nd.binary_closing(nd.binary_opening(m, structure=np.ones((1, wide), bool)), structure=np.ones((int(1.0 * frame), 1), bool))
        bv = nd.binary_closing(nd.binary_opening(m, structure=np.ones((wide, 1), bool)), structure=np.ones((1, int(1.0 * frame)), bool))
        bars = bh | bv
        lab, n = nd.label(bars)
        for i, sl in enumerate(nd.find_objects(lab)):
            comp = lab[sl] == i + 1
            h, w = comp.shape
            if h * w < 0.8 * frame * frame or comp.sum() / float(h * w) < 0.5 or min(h, w) < 0.6 * frame: continue
            x0, y0, x1, y1 = sl[1].start, sl[0].start, sl[1].stop, sl[0].stop
            flights.append(([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], kind))
    covered = np.zeros_like(stairy)
    for r, _ in flights:
        (x0, y0), (x1, y1) = r[0], r[2]; covered[y0:y1, x0:x1] = True
    # Curved flights (the Dome's round stairs) aren't boxes: what is left of the stripes, once the arrows are
    # opened away, is kept as its own outline.
    for m, kind in ((yel, 'up'), (brown, 'down')):
        rest = nd.binary_closing(m & ~covered, iterations=max(2, int(0.3 * frame)))
        rest = nd.binary_opening(rest, iterations=max(2, int(0.35 * frame)))
        lab, n = nd.label(rest)
        for i, sl in enumerate(nd.find_objects(lab)):
            comp = lab == i + 1
            if comp.sum() < 3.0 * frame * frame: continue
            g = unary_union([sbox(*b) for b in runs_boxes(comp)]).simplify(0.3 * frame)
            for pg in polys(g, 1.0 * frame * frame):
                flights.append(([tuple(c) for c in list(pg.exterior.coords)[:-1]], kind))
            covered |= comp
    arrows &= ~covered
    # The building: floor, stairs and the black walls joined to them (the map tool's icons left out), holes
    # (dark rooms) filled.
    # The map tool's chess-piece icon: white, ringed in black; the whole piece and its ring are left out.
    icon = nd.binary_fill_holes(nd.binary_dilation(white, iterations=max(2, int(0.4 * frame))))
    icon = nd.binary_dilation(icon, iterations=max(2, int(0.5 * frame)))
    body = nd.binary_closing((green | stairy | black) & ~icon, iterations=2)
    lab, n = nd.label(body)
    if not n: return None
    sizes = nd.sum(green, lab, range(1, n + 1))
    keep = np.isin(lab, [i + 1 for i in range(n) if sizes[i] >= 0.2 * sizes.max()])
    whole = nd.binary_fill_holes(keep)
    # Trim anything hanging off the building that isn't floor (black map lines touching a wall).
    whole = nd.binary_opening(whole, iterations=max(2, int(0.4 * frame)))
    # The black between a flight's stripes and round its arrows isn't wall.
    notwall = np.zeros_like(black)
    notwall |= nd.binary_dilation(covered, iterations=1)
    notwall |= nd.binary_dilation(arrows, iterations=max(2, int(0.25 * frame)))
    notwall |= icon
    wall = black & whole & ~notwall
    # Dark rooms: anything inside the building that is neither floor, wall nor stairs.
    dark = whole & ~nd.binary_dilation(green | stairy | black | arrows, iterations=1)
    dark = nd.binary_opening(dark, iterations=max(1, int(0.3 * frame)))
    dark = nd.binary_dilation(dark, iterations=max(1, int(0.3 * frame)) + 1) & whole & ~black
    # A dark room is walled: at least a quarter of its edge is wall (this leaves out the stair arrows' marks).
    lab, n = nd.label(dark)
    for i, sl in enumerate(nd.find_objects(lab)):
        comp = lab == i + 1
        ring = nd.binary_dilation(comp, iterations=3) & ~comp
        if (ring & black).sum() < 0.25 * ring.sum(): dark &= ~comp
    # Walls: thick ones (outer) as exact shapes, thin ones as lines along their middle.
    t = max(2, int(round(0.45 * frame)))
    thick = nd.binary_opening(wall, structure=np.ones((t, t)))
    thick = nd.binary_dilation(thick, iterations=1) & wall
    thin = wall & ~thick
    lines = []
    L = max(3, int(round(0.35 * frame)))
    # Round walls (the Dome's rings) are kept whole as outlines: a thin wall whose pixels are mostly not on a
    # straight run isn't cut into short straight pieces.
    L2 = max(6, int(round(1.5 * frame)))
    runs = nd.binary_opening(thin, structure=np.ones((1, L2), bool)) | nd.binary_opening(thin, structure=np.ones((L2, 1), bool))
    lb, nb = nd.label(thin, structure=np.ones((3, 3)))
    curvy = np.zeros_like(thin)
    if nb:
        frac = nd.sum(runs, lb, range(1, nb + 1)) / np.maximum(1, nd.sum(thin, lb, range(1, nb + 1)))
        curvy = np.isin(lb, [i + 1 for i in range(nb) if frac[i] < 0.6 and (lb == i + 1).sum() > 1.0 * frame * frame])
    thin = thin & ~curvy
    straight = np.zeros_like(thin)
    for horiz in (True, False):
        st = np.ones((1, L), bool) if horiz else np.ones((L, 1), bool)
        m = nd.binary_opening(thin, structure=st)
        straight |= m
        lb, nb = nd.label(m)
        for i, sl in enumerate(nd.find_objects(lb)):
            comp = lb[sl] == i + 1
            if horiz:
                mid = sl[0].start + comp.any(1).nonzero()[0].mean() + 0.5
                lines.append(((sl[1].start, mid), (sl[1].stop, mid)))
            else:
                mid = sl[1].start + comp.any(0).nonzero()[0].mean() + 0.5
                lines.append(((mid, sl[0].start), (mid, sl[0].stop)))
    # Thin walls that aren't straight (the Dome's round walls, slanted bits) are kept as their own outline.
    bent = thin & ~nd.binary_dilation(straight, iterations=1)
    lb, nb = nd.label(bent, structure=np.ones((3, 3)))
    for i, sl in enumerate(nd.find_objects(lb)):
        if (lb[sl] == i + 1).sum() < 0.3 * frame * frame: bent[sl][lb[sl] == i + 1] = False
    bent = bent | curvy
    thick = thick | bent
    whole_g = unary_union([sbox(x0, y0, x1, y1) for x0, y0, x1, y1 in runs_boxes(whole)]).simplify(0.8)
    thick_g = unary_union([sbox(x0, y0, x1, y1) for x0, y0, x1, y1 in runs_boxes(thick & ~bent)]).simplify(0.8) if (thick & ~bent).any() else None
    if bent.any():
        # Bent walls smoothed, so a round wall reads round rather than stepped.
        bg = unary_union([sbox(x0, y0, x1, y1) for x0, y0, x1, y1 in runs_boxes(bent)]).buffer(1.2, 4).buffer(-1.2, 4).simplify(0.9)
        thick_g = bg if thick_g is None else unary_union([thick_g, bg])
    dark_g = unary_union([sbox(x0, y0, x1, y1) for x0, y0, x1, y1 in runs_boxes(dark)]).simplify(0.8) if dark.any() else None
    return dict(whole=polys(whole_g, 2 * frame * frame), thick=polys(thick_g, 0.05 * frame * frame),
                dark=polys(dark_g, 2.0 * frame * frame), lines=lines, flights=flights,
                masks=dict(whole=whole, wall=wall, green=green))

def to_game(res, f):
    ring = lambda cs: [list(f(x, y)) for x, y in cs]
    def poly(p):
        return [ring(list(p.exterior.coords)[:-1])] + [ring(list(h.coords)[:-1]) for h in p.interiors]
    return dict(
        shapes=[poly(p) for p in res['whole']],
        walls=[poly(p) for p in res['thick']],
        dark=[poly(p) for p in res['dark']],
        lines=[[list(f(*p)), list(f(*q))] for p, q in res['lines']],
        flights=[[ring(r), k] for r, k in res['flights']])

def draw_back(res, size, scale):
    """The read floor drawn again in the crop's frame, in the app's colours."""
    W, H = size
    im = Image.new('RGB', (W * scale, H * scale), (40, 70, 70)); d = ImageDraw.Draw(im)
    P = lambda cs: [(x * scale, y * scale) for x, y in cs]
    for p in res['whole']:
        d.polygon(P(p.exterior.coords), fill=(139, 146, 154))
        for h in p.interiors: d.polygon(P(h.coords), fill=(40, 70, 70))
    for p in res['thick']:
        # Each wall painted through its own mask, so one wall's hole doesn't paint over another wall.
        mk = Image.new('L', im.size, 0); md = ImageDraw.Draw(mk)
        md.polygon(P(p.exterior.coords), fill=255)
        for h in p.interiors: md.polygon(P(h.coords), fill=0)
        im.paste((28, 36, 44), (0, 0), mk)
    for p in res['dark']: d.polygon(P(p.exterior.coords), fill=(74, 83, 93))
    for r, k in res['flights']:
        d.polygon(P(r), fill=(185, 191, 197), outline=(91, 99, 107))
    for p, q in res['lines']: d.line(P([p, q]), fill=(28, 36, 44), width=max(2, scale))
    return im

def score(res, scale_mask):
    m = res['masks']
    return dict(walls=int(m['wall'].sum()), floor=int(m['whole'].sum()))

def best_angle(a):
    """The turn (degrees) that squares a building's walls up with the picture: the one whose wall pixels pile up
    into the sharpest rows and columns."""
    _, black, *_ = classes(a.astype(int))
    im = Image.fromarray((black * 255).astype(np.uint8))
    best = (0, 0)
    for ang in np.arange(-45, 45, 0.25):
        m = np.asarray(im.rotate(ang, expand=True, resample=Image.BILINEAR)) > 127
        sc = float((m.sum(0) ** 2).sum() + (m.sum(1) ** 2).sum())
        if sc > best[1]: best = (ang, sc)
    return best[0]

def turned(a, ang):
    """The picture turned by ang (anticlockwise, as PIL does) and a map from the turned picture back to it."""
    im = Image.fromarray(a.astype(np.uint8))
    r = np.asarray(im.rotate(ang, expand=True, resample=Image.BICUBIC, fillcolor=(56, 60, 70))).astype(int)
    h, w = a.shape[:2]; H, W = r.shape[:2]
    c, s_ = np.cos(np.radians(ang)), np.sin(np.radians(ang))
    def back(x, y):
        dx, dy = x - W / 2.0, y - H / 2.0
        return w / 2.0 + dx * c - dy * s_, h / 2.0 + dx * s_ + dy * c
    return r, back

# Buildings drawn at a slant in the screenshots.
SLANT = {'Dome'}

def load(k):
    return np.asarray(Image.open(UP + k + '-image.png').convert('RGB'))

if __name__ == '__main__':
    src = open(OUT).read()
    mm = re.search(r'window\.TRACED_FLOORS\s*=\s*', src)
    data = json.loads(src[mm.end():].rstrip().rstrip(';'))
    if CHECK: os.makedirs(CHECK, exist_ok=True)
    done = []
    for e in data:
        if e['map'] != 'reserve' or not e.get('names') or e['names'][0] not in OV2: continue
        name, fl = e['names'][0], e['floor']
        if fl == 'Ground':
            k, s, (ou, ov) = CLOSE[name]
            a = load(k); x0, y0 = 0, 0
            frame = 1.0 / (s * S2)   # close-up px per metre
            f = lambda x, y, ou=ou, ov=ov, s=s: ov2game(ou + s * x, ov + s * y)
        elif fl in OVK:
            du, dv = SHIFT[fl]; bx = OV2[name]; M = 14
            full = load(OVK[fl])
            x0, y0 = max(0, bx[0] + du - M), max(0, bx[1] + dv - M)
            a = full[y0:bx[3] + dv + M, x0:bx[2] + du + M]
            frame = 1.0 / S2
            f = lambda x, y, x0=x0, y0=y0, du=du, dv=dv: ov2game(x0 + x - du, y0 + y - dv)
        else:
            continue
        back_ = lambda x, y: (x, y)
        if name in SLANT:
            # Turn the picture before it is enlarged, so the walls come out straight rather than stepped.
            ang = best_angle(a)
            a, back_ = turned(a, ang)
        # Read at a fixed 10 px per metre so thin walls survive and sizes mean the same everywhere.
        z = 10.0 / frame
        big = np.stack([nd.zoom(a[..., c], z, order=0) for c in range(3)], -1)
        res = read_floor(big, 10.0)
        if not res or not res['whole']: print('nothing read', name, fl); continue
        g = to_game(res, lambda x, y: f(*back_(x / z, y / z)))
        e.update(shapes=g['shapes'], walls=g['walls'], dark=g['dark'], lines=g['lines'], flights=g['flights'], wells=[], bare=True)
        e.pop('stairs', None)
        done.append((name, fl, len(g['walls']), len(g['lines']), len(g['dark']), len(g['flights'])))
        if CHECK:
            ref = Image.fromarray(big.astype(np.uint8))
            back = draw_back(res, ref.size, 1)
            sheet = Image.new('RGB', (ref.width * 2 + 10, ref.height), (0, 0, 0))
            sheet.paste(ref, (0, 0)); sheet.paste(back, (ref.width + 10, 0))
            sheet.save(f"{CHECK}/{name.replace(' ', '_')}__{fl.replace(' ', '_')}.png")
    for d in done: print('%-13s %-10s thick %3d lines %3d dark %2d flights %2d' % d)
    open(OUT, 'w').write(src[:mm.end()] + json.dumps(data, separators=(',', ':')) + ';\n')
