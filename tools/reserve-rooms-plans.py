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

# ---- Black Knight: 3 floors, his close-up 157 x 267 (main hall 0-217, the low annex below it at 27-116).
def knight_shell(doors=True):
    L = []
    L += wall(1.5, 1.5, 155.5, 1.5)
    L += wall(1.5, 1.5, 1.5, 215.5, gaps=[(48, 60), (108, 123), (147, 173), (192, 203)] if doors else [])
    L += wall(155.5, 1.5, 155.5, 215.5, gaps=[(140, 152)] if doors else [])
    if not doors: return L + wall(1.5, 215.5, 155.5, 215.5)          # upper floors: the annex below is only a roof
    L += wall(1.5, 215.5, 27, 215.5) + wall(116, 215.5, 155.5, 215.5)
    L += wall(27, 215.5, 27, 265.5) + wall(27, 265.5, 116, 265.5) + wall(116, 215.5, 116, 265.5, gaps=[(228, 253)])
    return L
BK_STAIRS = [(120, 45, 142, 62, 'up')]
l = knight_shell()
l += wall(24, 5, 24, 43) + wall(1.5, 43, 11, 43) + wall(24, 43, 73, 43)
l += wall(83, 1.5, 83, 42)
l += wall(107, 1.5, 107, 28) + wall(107, 38, 107, 42) + wall(107, 55, 107, 70) + wall(107, 82, 107, 105) + wall(107, 117, 107, 133) + wall(107, 145, 107, 177)
l += wall(106, 43, 155.5, 43)
l += wall(1.5, 64, 64, 64) + wall(108, 64, 155.5, 64)
l += wall(83, 63, 83, 102) + wall(79, 63, 83, 63) + wall(83, 133, 83, 143)
l += wall(107, 102, 155.5, 102) + wall(107, 131, 155.5, 131) + wall(107, 162, 155.5, 162)
l += wall(82, 179, 128, 179) + wall(138, 179, 155.5, 179)
BKN = {'Ground': {'lines': l, 'stairs': BK_STAIRS, 'dark': [(24, 0, 59, 43)]}}
l = knight_shell(False)
l += wall(22.6, 1.5, 22.6, 43) + wall(22.6, 43, 43, 43)
l += wall(56, 1.5, 56, 43) + wall(54, 43, 71, 43)
l += wall(82, 1.5, 82, 42)
l += wall(106, 1.5, 106, 28) + wall(106, 38, 106, 42) + wall(104, 43, 155.5, 43)
l += wall(1.5, 64, 83, 64) + wall(106, 64, 155.5, 64)
l += wall(82, 64, 82, 178) + wall(106, 55, 106, 70) + wall(106, 82, 106, 132) + wall(106, 145, 106, 178)
l += wall(106, 102, 155.5, 102) + wall(106, 131, 155.5, 131) + wall(82, 178, 155.5, 178)
BKN['2nd Floor'] = {'lines': l, 'stairs': BK_STAIRS, 'dark': [(0, 0, 22.6, 43), (0, 64, 82, 217), (0, 178, 157, 217), (106, 102, 157, 131), (0, 217, 157, 267)]}
l = knight_shell(False)
l += wall(1.5, 43, 44, 43) + wall(56, 1.5, 56, 43) + wall(54, 43, 72, 43)
l += wall(82.4, 1.5, 82.4, 42)
l += wall(106, 1.5, 106, 28) + wall(106, 38, 106, 42) + wall(106, 43, 155.5, 43)
l += wall(1.5, 64, 89, 64) + wall(99, 64, 155.5, 64)
BKN['3rd Floor'] = {'lines': l, 'stairs': [(120, 45, 142, 62, 'down')], 'dark': [(0, 217, 157, 267)]}
ENTRIES += build('Black Knight', (-2, -34, 31, 13), 157, 267, BKN)

# ---- White Knight: 4 floors, his close-up 158 x 218.
def wk_shell(doors):
    if not doors: return box_walls(1.5, 1.5, 156.5, 216.5)
    return box_walls(1.5, 1.5, 156.5, 216.5, bottom=[(48, 70)], left=[(10, 30)], right=[(7, 33), (57, 70), (120, 145), (157, 175)])
def wk_left_rooms():
    L = wall(48, 40, 48, 75) + wall(48, 85, 48, 103) + wall(48, 113, 48, 138) + wall(48, 150, 48, 155)
    L += wall(1.5, 57, 47, 57) + wall(1.5, 88, 47, 88) + wall(1.5, 117, 47, 117) + wall(1.5, 154, 47, 154)
    return L
WKN = {}
l = wk_shell(True) + wk_left_rooms()
l += wall(1.5, 38, 10, 38) + wall(17, 38, 70, 38) + wall(72, 1.5, 72, 87) + wall(72, 118, 72, 153) + wall(72, 177, 72, 216.5)
l += wall(72, 154, 156.5, 154)
l += wall(1.5, 177, 48, 177) + wall(82, 177, 100, 177) + wall(110, 177, 133, 177) + wall(143, 177, 156.5, 177)
l += wall(48, 192, 48, 216.5) + wall(97, 177, 97, 216.5) + wall(130, 177, 130, 216.5)
WKN['Ground'] = {'lines': l, 'stairs': [(15, 157, 37, 175, 'up')]}
l = wk_shell(False) + wk_left_rooms() + wall(1.5, 38, 53, 38) + wall(72.3, 1.5, 72.3, 216.5)
WKN['2nd Floor'] = {'lines': l, 'stairs': [(15, 157, 37, 175, 'up')], 'dark': [(0, 0, 72, 38), (72.3, 0, 158, 218), (0, 177, 48, 218)]}
l = wk_shell(False) + wall(1.5, 154, 52, 154) + wall(62, 154, 156.5, 154)
l += wall(1.5, 177, 47, 177) + wall(47, 177, 47, 180) + wall(81, 177, 97, 177) + wall(108, 177, 156.5, 177)
l += wall(47, 192, 47, 216.5) + wall(70, 177, 70, 216.5) + wall(95, 177, 95, 216.5)
WKN['3rd Floor'] = {'lines': l, 'stairs': [(17, 143, 38, 153, 'up'), (13, 157, 35, 175, 'down')]}
l = box_walls(1.5, 1.5, 156.5, 216.5) + wall(1.5, 154.5, 156.5, 154.5)
WKN['4th Floor'] = {'lines': l, 'stairs': [(18, 143, 38, 153, 'down')], 'dark': [(0, 0, 158, 142), (40, 142, 158, 154.5), (0, 142, 16, 154.5)]}
ENTRIES += build('White Knight', (64, -52, 98, -11), 158, 218, WKN)

# ---- White Bishop: 3 floors, his close-up 161.6 x 73, lying long side across as on screen.
WBN = {}
l = box_walls(1, 1, 160.6, 72, top=[(61, 71)], bottom=[(27, 40)], right=[(29, 40)])
l += wall(33, 1, 33, 25) + wall(1, 26, 24, 26) + wall(28, 26, 34, 26) + wall(48, 1, 48, 25)
l += wall(19, 27, 19, 32) + wall(19, 36, 19, 41) + wall(1, 42, 26, 42) + wall(26, 42, 26, 46)
l += wall(39, 42, 44, 42) + wall(49, 42, 59, 42) + wall(59, 27, 59, 42)
l += wall(26, 51, 26, 72) + wall(41, 42, 41, 72)
l += wall(93, 1, 93, 31) + wall(93, 39, 93, 72) + wall(106, 1, 106, 29)
l += wall(106, 28, 113, 28) + wall(117, 28, 130, 28) + wall(134, 28, 147, 28) + wall(151, 28, 160.6, 28)
l += wall(124, 1, 124, 28) + wall(143, 1, 143, 28)
l += wall(93, 40, 107, 40) + wall(112, 40, 128, 40) + wall(132, 40, 149, 40) + wall(154, 40, 160.6, 40)
l += wall(116, 40, 116, 72) + wall(138, 40, 138, 72)
WBN['Ground'] = {'lines': l, 'stairs': [(34, 7, 48, 23, 'up'), (93, 7, 106, 23, 'up')]}
l = box_walls(1, 1, 160.6, 72, top=[(94, 106)])
l += wall(38, 1, 38, 28) + wall(57, 1, 57, 28) + wall(106, 1, 106, 28) + wall(124, 1, 124, 28) + wall(143, 1, 143, 28) + wall(94, 8, 94, 28)
l += wall(1, 28.4, 27, 28.4) + wall(33, 28.4, 42, 28.4) + wall(48, 28.4, 83, 28.4) + wall(89, 28.4, 94, 28.4) + wall(106, 28.4, 112, 28.4)
l += wall(118, 28.4, 130, 28.4) + wall(135, 28.4, 148, 28.4) + wall(153, 28.4, 160.6, 28.4)
l += wall(1, 44, 43, 44) + wall(48, 44, 81, 44) + wall(86, 44, 104, 44) + wall(109, 44, 139, 44) + wall(144, 44, 160.6, 44)
l += wall(38, 48, 38, 72) + wall(70.6, 44, 70.6, 72) + wall(90.6, 44, 90.6, 72) + wall(116, 44, 116, 72)
WBN['2nd Floor'] = {'lines': l, 'stairs': [(94, 9, 106, 25, 'up'), (6, 29, 22, 43, 'down')]}
l = box_walls(1, 1, 160.6, 71) + wall(1, 25.6, 30, 25.6) + wall(29.4, 35, 29.4, 42) + wall(1, 42, 30, 42)
WBN['3rd Floor'] = {'lines': l, 'stairs': [(6, 27, 22, 41, 'down')]}
ENTRIES += build('White Bishop', (-91, -49, -48, -17), 161.6, 73, WBN)
