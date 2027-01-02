# Plans for tools/reserve-underground.py, in the user's two underground pictures' own pixels (read by eye with a grid).
# rects / polys / discs: floor. dark / darkpolys: dark rooms on his picture (floor, filled dark). walls: thin inner walls.
# stairs: (x0, y0, x1, y1, kind) square to the picture, or ((p0, p1, p3), kind) for a flight turned with its tunnel.

def hw(y, *spans):
    """Horizontal walls at y over the given (x0, x1) spans."""
    return [((a, y), (b, y)) for a, b in spans]

def vw(x, *spans):
    return [((x, a), (x, b)) for a, b in spans]

# ---- North: the long storage bunker. The side rooms' doorways sit where the game's lock marks are (RB-PSP/PSV), a few
# metres from where his picture draws them.
# The long storage bunker: His picture draws its entry room (hermetic door, two stairs down) apart, above
# the hall; in the game it sits over the hall's north end, where the two stairwells meet, so the hall is what's drawn.
NORTH = {
    'rects': [(190.6, 377.5, 398, 883.75), (240.6, 883.75, 347, 987.5), (20, 718.75, 190.6, 743.75),
              (56, 743.75, 117.5, 817), (56, 817, 72, 873), (56, 856, 100, 873), (398, 754, 461, 779), (409, 779, 461, 861)],
    'walls': vw(195.6, (412, 489)) + vw(228.75, (412, 489)) + hw(488.75, (195.6, 228.75))
             + vw(359.4, (412, 489)) + vw(392.5, (412, 489)) + hw(488.75, (359.4, 392.5))
             + hw(570, (190.6, 201), (213, 240.6)) + vw(240.6, (570, 675)) + hw(675, (190.6, 192), (204, 240.6))
             + hw(570, (345.6, 346), (358, 398)) + vw(345.6, (570, 676)) + hw(676, (345.6, 352), (364, 398))
             + hw(779.4, (190.6, 201), (213, 240.6)) + vw(240.6, (779.4, 883.75))
             + hw(780.6, (345.6, 346), (358, 398)) + vw(345.6, (780.6, 883.75))
             + vw(72, (773, 817), (817, 857.5)) + hw(773, (72, 100), (106, 117.5)) + hw(817, (72, 117.5)) + hw(856, (72, 100))
             + hw(782.5, (409, 437.5), (447, 461)) + vw(425, (786, 815)) + hw(815, (425, 461)),
    'stairs': [(195.6, 448, 228.75, 489, 'up'), (359.4, 448, 392.5, 489, 'up'), (59.4, 820, 70, 851, 'up'), (68.75, 857.5, 100, 873, 'up'),
               (410.6, 807.5, 425, 845, 'up'), (425, 848, 443.75, 861, 'up')],
    'dark': [(427, 815, 461, 843)],
}
# corners read by eye: his hall's corners and the west tunnel's end, against tarkov.dev's outline (game x, z)
NORTH_PAIRS = [[[190.6, 377.5], [62.6, -194.8]], [[398, 377.5], [16.1, -181.9]], [[240.6, 987.5], [89.4, -51.3]],
               [[347, 987.5], [65.9, -44.9]], [[20, 718.75], [120.7, -124.5]], [[20, 743.75], [122.3, -118.9]]]

# The south has its own plan and tool: tools/reserve-south-plan.py, tools/reserve-south.py.
PICTURES = [('north', NORTH, NORTH_PAIRS)]
