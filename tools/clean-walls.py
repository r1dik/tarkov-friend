#!/usr/bin/env python3
"""Redraws the traced building plans in public/traced-floors.js as clean, straight shapes (the user, Dec 18:
"some of the buildings look really bad"). The traced walls follow screenshot pixels, so they come out
jagged and uneven. This keeps where each wall, room and stair is, and draws them again the app's own way:

- each building is turned to its own square (the main angle of its outline),
- walls become straight bars of an even thickness, ends joined to the wall they meet,
- floor outlines, dark rooms and stair flights are squared off.

Pieces that don't run along the building's square (a slanted wall) are kept, only smoothed.
Usage: python3 tools/clean-walls.py [map ...]   (default: every map in the file). Writes the file in place.
"""
import json, math, re, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import Polygon, MultiPolygon, box as sbox
from shapely.ops import unary_union
from shapely import affinity

PATH = 'public/traced-floors.js'
RES = 10            # pixels per metre for the wall raster
MIN_RUN = 0.7       # metres: a wall piece shorter than this along its line is a wall end, not a wall
INNER, OUTER = 0.32, 0.55   # wall thickness drawn (metres)


def rings_of(poly):
    """A traced polygon is [outer ring, hole, ...]; a flight or dark room is a single ring."""
    if poly and isinstance(poly[0][0], (int, float)):
        return [poly]
    return poly


def to_shape(poly):
    rs = rings_of(poly)
    try:
        p = Polygon(rs[0], [r for r in rs[1:] if len(r) >= 3]).buffer(0)
    except Exception:
        return None
    return p if not p.is_empty else None


def main_angle(polys):
    """Length-weighted direction of the long, straight edges, folded into 0..90 degrees."""
    hist = np.zeros(180)
    for p in polys:
        for g in getattr(p, 'geoms', [p]):
            s = g.simplify(0.35)
            cs = list(s.exterior.coords)
            for (x0, y0), (x1, y1) in zip(cs, cs[1:]):
                L = math.hypot(x1 - x0, y1 - y0)
                if L < 1.2:
                    continue
                a = math.degrees(math.atan2(y1 - y0, x1 - x0)) % 90
                hist[int(a * 2) % 180] += L
    if not hist.any():
        return 0.0
    sm = np.convolve(np.r_[hist[-3:], hist, hist[:3]], np.ones(5), 'same')[3:-3]
    i = int(sm.argmax())
    # refine: weighted mean around the peak
    idx = [(i + d) % 180 for d in range(-2, 3)]
    w = hist[idx]
    ang = [((i + d) / 2.0) for d in range(-2, 3)]
    return float(np.average(ang, weights=w)) if w.sum() else i / 2.0


def raster(geom, x0, y0, W, H):
    im = Image.new('L', (W, H), 0)
    dr = ImageDraw.Draw(im)
    for g in getattr(geom, 'geoms', [geom]):
        if g.is_empty:
            continue
        dr.polygon([((x - x0) * RES, (y - y0) * RES) for x, y in g.exterior.coords], fill=255)
        for h in g.interiors:
            dr.polygon([((x - x0) * RES, (y - y0) * RES) for x, y in h.coords], fill=0)
    return np.array(im) > 0


def runs_mask(m, axis, min_len):
    """Pixels that belong to a run at least min_len long along the axis (1 = rows/x, 0 = columns/y)."""
    a = m if axis == 1 else m.T
    out = np.zeros_like(a)
    for r in range(a.shape[0]):
        row = a[r]
        if not row.any():
            continue
        d = np.diff(np.r_[0, row.astype(np.int8), 0])
        st, en = np.where(d == 1)[0], np.where(d == -1)[0]
        for s, e in zip(st, en):
            if e - s >= min_len:
                out[r, s:e] = True
    return out if axis == 1 else out.T


def bars(mask, axis, x0, y0, thick_outer_px):
    """Each connected band of the mask as one straight bar (cx-range or cy-range, centre, thickness)."""
    lab, n = ndimage.label(mask)
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sl is None:
            continue
        sub = lab[sl] == i
        area = sub.sum()
        if axis == 1:   # along x
            cols = np.where(sub.any(0))[0]
            a0, a1 = sl[1].start + cols.min(), sl[1].start + cols.max() + 1
            length = (a1 - a0)
            thick = area / max(length, 1)
            rows = np.nonzero(sub)[0] + sl[0].start
            c = rows.mean() + 0.5
            out.append(dict(ax='x', a0=x0 + a0 / RES, a1=x0 + a1 / RES, c=y0 + c / RES, t=thick / RES))
        else:
            rows = np.where(sub.any(1))[0]
            a0, a1 = sl[0].start + rows.min(), sl[0].start + rows.max() + 1
            length = (a1 - a0)
            thick = area / max(length, 1)
            cols = np.nonzero(sub)[1] + sl[1].start
            c = cols.mean() + 0.5
            out.append(dict(ax='y', a0=y0 + a0 / RES, a1=y0 + a1 / RES, c=x0 + c / RES, t=thick / RES))
    return [b for b in out if b['a1'] - b['a0'] >= MIN_RUN and b['t'] >= 0.14]


def tidy_bars(bs, outline):
    # Even thickness: outer walls (on the floor's edge) thicker than inner ones.
    edge = outline.boundary if outline is not None else None
    for b in bs:
        b['t0'] = b['t']
    for b in bs:
        mid = (b['a0'] + b['a1']) / 2
        pt = (mid, b['c']) if b['ax'] == 'x' else (b['c'], mid)
        outer = edge is not None and edge.distance(Polygon([(pt[0] - .01, pt[1] - .01), (pt[0] + .01, pt[1] - .01), (pt[0] + .01, pt[1] + .01)])) < max(0.6, b['t'])
        b['t'] = OUTER if (outer or b['t'] > 0.75) else INNER
    # Line up walls that are nearly on one line.
    for ax in 'xy':
        group = sorted([b for b in bs if b['ax'] == ax], key=lambda b: b['c'])
        i = 0
        while i < len(group):
            j = i
            while j + 1 < len(group) and group[j + 1]['c'] - group[i]['c'] < 0.22:
                j += 1
            seg = group[i:j + 1]
            c = sum(b['c'] * (b['a1'] - b['a0']) for b in seg) / sum(b['a1'] - b['a0'] for b in seg)
            for b in seg:
                b['c'] = c
            i = j + 1
    # Two bars side by side (a wall traced twice, or an outline sliver next to its wall) become one.
    merged = []
    for b in sorted(bs, key=lambda b: -(b['a1'] - b['a0'])):
        twin = next((o for o in merged if o['ax'] == b['ax'] and abs(o['c'] - b['c']) < 0.5
                     and min(o['a1'], b['a1']) - max(o['a0'], b['a0']) > 0.6 * (b['a1'] - b['a0'])), None)
        if twin:
            twin['a0'], twin['a1'] = min(twin['a0'], b['a0']), max(twin['a1'], b['a1'])
            twin['t'] = max(twin['t'], b['t'])
        else:
            merged.append(b)
    bs[:] = merged
    # Join wall ends to the wall they meet (or stop just short of).
    for b in bs:
        for end in ('a0', 'a1'):
            v = b[end]
            best = None
            for o in bs:
                if o['ax'] == b['ax'] or not (o['a0'] - 0.4 <= b['c'] <= o['a1'] + 0.4):
                    continue
                d = abs(o['c'] - v)
                if d < 0.55 + o['t'] / 2 and (best is None or d < best[0]):
                    best = (d, o)
            if best:
                o = best[1]
                b[end] = o['c'] - o['t'] / 2 if end == 'a0' and o['c'] < v else o['c'] + o['t'] / 2 if end == 'a1' and o['c'] > v else o['c'] + (o['t'] / 2 if end == 'a0' else -o['t'] / 2) * -1
                # Extend through to the far face of the wall met, so corners close.
                b[end] = o['c'] - o['t'] / 2 if end == 'a0' else o['c'] + o['t'] / 2
    return bs


def raster_poly(sub, ox, oy):
    boxes = []
    for r in range(sub.shape[0]):
        d = np.diff(np.r_[0, sub[r].astype(np.int8), 0])
        for a, b in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
            boxes.append(sbox(ox + a / RES, oy + r / RES, ox + b / RES, oy + (r + 1) / RES))
    return unary_union(boxes)


def stairwell_walls(e, ang, rot, outline, bs):
    """Stairwells walled in again (the user, Dec 18: "you completely got rid of the stairwell"). The stair flights
    on this floor are grouped; each group gets walls round it with one doorway, on the side facing the middle
    of the floor. The well's floor is kept in e['wells'] (drawn a lighter grey)."""
    fl = [Polygon(r) for r, k in e.get('flights', []) if len(r) >= 3]
    fl = [rot(f, -ang) for f in fl if f.is_valid and f.area > 0.2]
    if not fl or outline is None or e.get('whole'):
        return []
    groups = []
    for f in fl:
        g = next((g for g in groups if g['u'].distance(f) < 1.2), None)
        if g:
            g['u'] = g['u'].union(f)
        else:
            groups.append({'u': f})
    walls, wells = [], []
    mid = outline.centroid
    T = INNER
    for g in groups:
        x0, y0, x1, y1 = g['u'].bounds
        if max(x1 - x0, y1 - y0) > 9 or g['u'].area < 1.0:
            continue
        x0 -= 0.35; y0 -= 0.35; x1 += 0.35; y1 += 0.35
        well = sbox(x0, y0, x1, y1).intersection(outline.buffer(-0.05))
        if well.is_empty or well.area < 1.5:
            continue
        x0, y0, x1, y1 = well.bounds
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        dx, dy = mid.x - cx, mid.y - cy
        # doorway side: the side facing the middle of the floor, and not on the building's outside wall
        sides = {'w': (-1, 0), 'e': (1, 0), 's': (0, -1), 'n': (0, 1)}
        edge = outline.boundary
        def on_outside(sd):
            seg = {'w': ((x0, y0), (x0, y1)), 'e': ((x1, y0), (x1, y1)), 's': ((x0, y0), (x1, y0)), 'n': ((x0, y1), (x1, y1))}[sd]
            from shapely.geometry import LineString
            return edge.distance(LineString(seg).interpolate(0.5, normalized=True)) < 0.8
        open_ = [sd for sd in sides if not on_outside(sd)]
        door = max(open_, key=lambda sd: sides[sd][0] * dx + sides[sd][1] * dy) if open_ else None
        for sd in sides:
            if on_outside(sd):
                continue     # the building's own wall is there
            if sd in 'we':
                x = x0 if sd == 'w' else x1
                pieces = [(y0, y1)]
                if sd == door:
                    dw = min(1.2, (y1 - y0) * 0.6); c = (y0 + y1) / 2
                    pieces = [(y0, c - dw / 2), (c + dw / 2, y1)]
                walls += [sbox(x - T / 2, a - T / 2, x + T / 2, b + T / 2) for a, b in pieces if b - a > 0.15]
            else:
                y = y0 if sd == 's' else y1
                pieces = [(x0, x1)]
                if sd == door:
                    dw = min(1.2, (x1 - x0) * 0.6); c = (x0 + x1) / 2
                    pieces = [(x0, c - dw / 2), (c + dw / 2, x1)]
                walls += [sbox(a - T / 2, y - T / 2, b + T / 2, y + T / 2) for a, b in pieces if b - a > 0.15]
        wells.append(well)
    e['_wells'] = [rot(w, ang) for w in wells]
    return walls


def bar_poly(b):
    h = b['t'] / 2
    if b['ax'] == 'x':
        return sbox(b['a0'], b['c'] - h, b['a1'], b['c'] + h)
    return sbox(b['c'] - h, b['a0'], b['c'] + h, b['a1'])


def square_off(geom, step=0.25, close=0.35):
    """A shape in the building's frame, squared to a grid and with small steps smoothed away."""
    if geom is None or geom.is_empty:
        return geom
    x0, y0, x1, y1 = geom.bounds
    pts = []
    sc = 1 / step
    W, H = int((x1 - x0) * sc) + 3, int((y1 - y0) * sc) + 3
    im = Image.new('L', (W, H), 0)
    dr = ImageDraw.Draw(im)
    for g in getattr(geom, 'geoms', [geom]):
        dr.polygon([((x - x0) * sc + 1, (y - y0) * sc + 1) for x, y in g.exterior.coords], fill=255)
        for h in g.interiors:
            dr.polygon([((x - x0) * sc + 1, (y - y0) * sc + 1) for x, y in h.coords], fill=0)
    m = np.array(im) > 127
    boxes = []
    for r in range(m.shape[0]):
        d = np.diff(np.r_[0, m[r].astype(np.int8), 0])
        for s, e in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
            boxes.append(sbox(x0 + (s - 1) * step, y0 + (r - 1) * step, x0 + (e - 1) * step, y0 + r * step))
    if not boxes:
        return geom
    u = unary_union(boxes)
    u = u.buffer(close, join_style=2).buffer(-2 * close, join_style=2).buffer(close, join_style=2)
    return u.simplify(0.01) if not u.is_empty else geom


def out_rings(geom, nd=2):
    res = []
    for g in getattr(geom, 'geoms', [geom]):
        if g.is_empty or g.area < 0.05:
            continue
        rs = [[[round(x, nd), round(y, nd)] for x, y in list(g.exterior.coords)[:-1]]]
        rs += [[[round(x, nd), round(y, nd)] for x, y in list(h.coords)[:-1]] for h in g.interiors]
        res.append(rs)
    return res


def clean_entry(e, ang=None):
    slabs = [to_shape(s) for s in e.get('shapes', [])]
    slabs = [s for s in slabs if s is not None]
    walls = [to_shape(w) for w in e.get('walls', [])]
    walls = [w for w in walls if w is not None]
    if not slabs and not walls:
        return e
    allg = unary_union(slabs + walls)
    if ang is None:
        ang = main_angle(slabs or walls)
    cx, cy = allg.centroid.x, allg.centroid.y
    rot = lambda g, a: affinity.rotate(g, a, origin=(cx, cy))
    out = dict(e)
    # Floors: squared off in the building's frame.
    sq_slabs = [square_off(rot(s, -ang)) for s in slabs]
    out['shapes'] = [rr for q in sq_slabs for rr in out_rings(rot(q, ang))]
    outline = rot(unary_union(slabs), -ang) if slabs else None
    # Walls: straight bars; what doesn't run along the building's square stays, smoothed.
    if walls:
        wr = rot(unary_union(walls), -ang)
        x0, y0, x1, y1 = wr.bounds
        x0 -= 1; y0 -= 1
        W, H = int((x1 - x0) * RES) + 3, int((y1 - y0) * RES) + 3
        m = raster(wr, x0, y0, W, H)
        # Solid blocks (shafts, pillars, closed-off areas) stay solid: components that fill their box.
        lab, nlab = ndimage.label(m)
        solid = np.zeros_like(m)
        blocks = []
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            sub = ndimage.binary_fill_holes(lab[sl] == i)
            h, w = sub.shape
            if min(h, w) >= 0.9 * RES and sub.sum() / (h * w) > 0.72:
                solid[sl] |= sub
                blocks.append(square_off(raster_poly(sub, x0 + sl[1].start / RES, y0 + sl[0].start / RES), 0.25, 0.2))
        # Thick parts inside joined walls (a closed-off room drawn solid) stay solid too.
        thick = ndimage.binary_opening(m & ~solid, structure=np.ones((16, 16), bool))
        lab2, _ = ndimage.label(thick)
        for i, sl in enumerate(ndimage.find_objects(lab2), 1):
            sub = lab2[sl] == i
            if sub.sum() >= 1.5 * RES * RES:
                blk = square_off(raster_poly(sub, x0 + sl[1].start / RES, y0 + sl[0].start / RES), 0.25, 0.2)
                blocks.append(blk)
                solid[sl] |= sub
        m = m & ~ndimage.binary_dilation(solid, iterations=1)
        mh = runs_mask(m, 1, int(MIN_RUN * RES))
        mv = runs_mask(m, 0, int(MIN_RUN * RES))
        mh &= ~(mv & ~runs_mask(m & ~mv, 1, int(MIN_RUN * RES)))   # crossings go to the longer direction
        bs = bars(mh, 1, x0, y0, 0) + bars(mv & ~mh, 0, x0, y0, 0)
        bs = tidy_bars(bs, outline)
        # A bar with little traced wall under it is a raster mistake (Black Bishop 2F had one across the
        # whole building): dropped.
        near_w = wr.buffer(0.3)
        bs = [b for b in bs if bar_poly(b).intersection(near_w).area >= 0.45 * bar_poly(b).area]
        # Outer walls drawn a little wider so no hairline of floor shows outside them.
        polys = [bar_poly(dict(b, t=b['t'] + 0.16) if b['t'] >= OUTER else b) for b in bs] + [b for b in blocks if b is not None and not b.is_empty]
        # The floor stops at the outside face of its outer walls (no thin strip of floor showing outside them).
        cuts = []
        for b in bs:
            h = b['t'] / 2
            for sgn in (-1, 1):
                if b['ax'] == 'x':
                    strip = sbox(b['a0'] - .2, b['c'] + sgn * h if sgn > 0 else b['c'] - h - 1.0, b['a1'] + .2, b['c'] + h + 1.0 if sgn > 0 else b['c'] - h)
                else:
                    strip = sbox(b['c'] + h if sgn > 0 else b['c'] - h - 1.0, b['a0'] - .2, b['c'] + h + 1.0 if sgn > 0 else b['c'] - h, b['a1'] + .2)
                if outline is not None and outline.intersection(strip).area < 0.35 * strip.area:
                    cuts.append(strip)
        if cuts and sq_slabs:
            cut = unary_union(cuts)
            out['shapes'] = [rr for q in sq_slabs for rr in out_rings(rot(q.difference(cut), ang))]
        polys += stairwell_walls(e, ang, rot, outline, bs)
        covered = unary_union(polys + [bar_poly(dict(b, t=max(b['t'], b.get('t0', 0)) + 0.3)) for b in bs]).buffer(0.25) if polys else Polygon()
        rest = wr.difference(covered).buffer(-0.14, join_style=2).buffer(0.14, join_style=2)   # no thin slivers
        near = unary_union([bar_poly(b) for b in bs]).buffer(2.0) if bs else Polygon()
        # Leftovers that sit along a wall already drawn straight are the rest of that wall: dropped.
        keep = [g for g in getattr(rest, 'geoms', [rest]) if not g.is_empty and g.area > 0.6 and g.minimum_rotated_rectangle.length > 3.0
                and g.intersection(near).area < 0.6 * g.area]
        pieces = [rot(p, ang) for p in polys] + [rot(g.buffer(0.08).buffer(-0.08).simplify(0.15), ang) for g in keep]
        w_out = []
        for p in pieces:
            w_out += out_rings(p)
        out['walls'] = w_out
    # Thin strips of floor left outside the outer walls (they showed as pale lines): opened away, and the
    # floor's edge band next to a wall cut back to the wall.
    if out.get('shapes') and out.get('walls'):
        wu = unary_union([g for g in (to_shape(w) for w in out['walls']) if g is not None])
        sh2 = []
        for sh in out['shapes']:
            g = to_shape(sh)
            if g is None:
                continue
            band = g.difference(g.buffer(-0.35, join_style=2)).intersection(wu.buffer(0.3)).difference(wu)
            c = g.difference(band.buffer(0.01))
            sh2 += out_rings(c) if not c.is_empty and c.area > 0.9 * g.area else [sh]
        out['shapes'] = sh2
    if out.get('shapes'):
        sh2 = []
        for sh in out['shapes']:
            g = to_shape(sh)
            if g is None:
                continue
            o = g.buffer(-0.2, join_style=2).buffer(0.2, join_style=2)
            sh2 += out_rings(o) if not o.is_empty and o.area > 0.9 * g.area else [sh]
        out['shapes'] = sh2
    if e.get('_wells'):
        out['wells'] = [rr[0] for w in e.pop('_wells') for rr in out_rings(w)]
        out.pop('_wells', None)
    for key in ('dark', 'shops'):
        if e.get(key):
            res = []
            for d in e[key]:
                s = to_shape(d)
                if s is None:
                    continue
                q = rot(square_off(rot(s, -ang)), ang)
                # Kept as [outer ring, holes...], the form the app reads for dark rooms and shops.
                res += out_rings(q)
            out[key] = res
    if e.get('flights'):
        fl = []
        for ring, kind in e['flights']:
            s = Polygon(ring)
            if not s.is_valid or s.area < 0.05:
                fl.append([ring, kind]); continue
            r = rot(s, -ang)
            bx = sbox(*r.bounds)
            # snap the flight to the building's square only if it is roughly square to it already
            if r.area / bx.area > 0.8:
                pts = list(rot(bx, ang).exterior.coords)[:-1]
                # keep the original corner order (direction of travel): start nearest to the original first corner
                k = min(range(4), key=lambda i: math.hypot(pts[i][0] - ring[0][0], pts[i][1] - ring[0][1]))
                pts = pts[k:] + pts[:k]
                # and the same turning direction as the original
                def orient(p):
                    return sum((p[(i + 1) % len(p)][0] - p[i][0]) * (p[(i + 1) % len(p)][1] + p[i][1]) for i in range(len(p)))
                if (orient(pts) > 0) != (orient(ring) > 0):
                    pts = [pts[0]] + pts[1:][::-1]
                fl.append([[[round(x, 2), round(y, 2)] for x, y in pts], kind])
            else:
                fl.append([ring, kind])
        out['flights'] = fl
    return out


def main():
    src = open(PATH).read()
    m = re.search(r'window\.TRACED_FLOORS\s*=\s*', src)
    head = src[:m.end()]
    body = src[m.end():].rstrip().rstrip(';')
    data = json.loads(body)
    maps = set(sys.argv[1:])
    # One angle per building, from all its floors together (a small top floor alone can mislead).
    angs = {}
    for e in data:
        if maps and e['map'] not in maps or e.get('walkway') or e.get('whole'):
            continue
        k = (e['map'], tuple(e.get('names') or []))
        angs.setdefault(k, []).extend(x for x in (to_shape(s) for s in e.get('shapes', []) + e.get('walls', [])) if x is not None)
    angs = {k: main_angle(v) for k, v in angs.items() if v}
    n = 0
    for i, e in enumerate(data):
        if maps and e['map'] not in maps:
            continue
        if e.get('walkway'):      # Interchange's mall: shops and walkway are its own drawing
            continue
        data[i] = clean_entry(e, None if e.get('whole') else angs.get((e['map'], tuple(e.get('names') or []))))
        n += 1
    # Same layout as the file had: one plan per line, so a change shows as a change to that plan only.
    open(PATH, 'w').write(head + '[\n' + ',\n'.join(json.dumps(e, separators=(',', ':')) for e in data) + '\n];\n')
    print(f'cleaned {n} plans')


if __name__ == '__main__':
    main()
