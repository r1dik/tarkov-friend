# Floor plans for tools/reserve-rooms.py, one building at a time, in each close-up's own units (looked at by eye).

# ---- Black Pawn: 5 floors, his close-up 90 x 265 per floor, upright as on screen.
def pawn_rooms(outer_gaps, stairs_dir='up'):
    L = []
    T, B, Lf, R = outer_gaps
    L += box_walls(1.5, 1.5, 88.5, 263.5, top=T, bottom=B, left=Lf, right=R)
    # top: room block to the right of the hall, stairwell and room to the left
    L += wall(48.5, 1.5, 48.5, 79, gaps=[(24, 37)])
    L += wall(48.5, 41, 88.5, 41) + wall(48.5, 61, 88.5, 61, gaps=[(63, 70)]) + wall(48.5, 79, 88.5, 79)
    L += wall(1.5, 23.5, 39, 23.5) + wall(40, 21, 40, 26)
    L += wall(1.5, 40.5, 33, 40.5) + wall(33, 36, 33, 40.5)
    L += wall(1.5, 58, 38.5, 58) + wall(38.5, 51, 38.5, 58)
    # bottom, the same turned round
    L += wall(50, 186, 50, 263.5, gaps=[(224, 230)])
    L += wall(50, 186, 88.5, 186) + wall(50, 223, 88.5, 223)
    L += wall(1.5, 206, 38.5, 206) + wall(38.5, 206, 38.5, 212)
    L += wall(1.5, 224, 33, 224) + wall(33, 224, 33, 228)
    L += wall(1.5, 239.5, 43, 239.5) + wall(43, 236, 43, 241)
    S = [(8, 41, 27, 58, stairs_dir), (8, 207.5, 27, 224.5, stairs_dir)]
    return L, S

BP = {}
l, s = pawn_rooms(([(56, 70)], [(38, 52)], [(43, 56), (209, 222)], [(66, 74), (201, 215)]))
BP['Ground'] = {'lines': l, 'stairs': s}
l, s = pawn_rooms(((), (), (), ()))
BP['2nd Floor'] = {'lines': l, 'stairs': s, 'dark': [(48.5, 0, 90, 41), (50, 223, 90, 265)]}
BP['3rd Floor'] = {'lines': l, 'stairs': s, 'dark': [(0, 224, 32, 240), (0, 240, 50, 265)]}
BP['4th Floor'] = {'lines': l, 'stairs': s, 'dark': [(0, 225, 32, 239.5)]}
BP['5th Floor'] = {'lines': box_walls(1.5, 1.5, 88.5, 263.5) + wall(1.5, 40.5, 33, 40.5) + wall(33, 50, 33, 58) + wall(1.5, 58, 33, 58)
                            + wall(1.5, 206.5, 33, 206.5) + wall(33, 206.5, 33, 214) + wall(1.5, 224.5, 33, 224.5),
                   'stairs': [(8, 41, 28, 49, 'down'), (8, 215, 28, 222, 'down')]}
ENTRIES += build('Black Pawn', (-180, 24, -149, 79), 90, 265, BP)
