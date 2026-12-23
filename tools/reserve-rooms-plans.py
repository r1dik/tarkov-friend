# Floor plans for tools/reserve-rooms.py, one building at a time, in each close-up's own units (looked at by eye).

# ---- Black Pawn: 5 floors, his close-up 90 x 265 per floor, upright as on screen.
def pawn_rooms(floor):
    G1 = floor == 1
    L = box_walls(1.5, 1.5, 88.5, 263.5, top=[(55, 70)], bottom=[(33, 47)], left=[(43, 57), (209, 223)], right=[(66, 74), (201, 215)]) if G1 else box_walls(1.5, 1.5, 88.5, 263.5)
    # top right: three rooms, each with its doorway; 2F's first one is dark, 3F's lower two open to the hall instead
    doors = {1: [(26, 33), (43, 50)], 2: [(43, 50)], 3: [(26, 33)], 4: [(26, 33), (43, 50)]}[floor]
    L += wall(48.5, 1.5, 48.5, 79, gaps=doors) + wall(48.5, 41, 88.5, 41) + wall(48.5, 61, 88.5, 61, gaps=[(65, 71)])
    L += wall(48.5, 79, 88.5, 79, gaps=[(65, 72)] if floor == 3 else [])
    # top left: the end room, the small room and the stairwell
    L += wall(1.5, 23.5, 39, 23.5) + wall(46, 23.5, 48.5, 23.5) + wall(33, 23.5, 33, 27) + wall(33, 34, 33, 40.5)
    L += wall(1.5, 40.5, 33, 40.5) + wall(33, 51, 33, 58) + wall(1.5, 58, 33, 58)
    # bottom, the same turned round
    L += wall(50.5, 186, 50.5, 263.5, gaps=[(214, 220)] + ([(230, 237)] if floor != 2 else [])) + wall(50.5, 186, 88.5, 186) + wall(50.5, 224, 88.5, 224)
    L += wall(1.5, 206, 33, 206) + wall(33, 206, 33, 214) + wall(1.5, 224, 33, 224)
    if floor in (1, 2): L += wall(33, 224, 33, 230.5) + wall(33, 236, 33, 240.5)
    else: L += wall(33, 224, 33, 240.5)
    L += wall(1.5, 240.5, 50.5, 240.5) if floor == 3 else wall(1.5, 240.5, 39, 240.5) + wall(46, 240.5, 50.5, 240.5)
    return L, [(8, 41, 27, 58, 'up'), (8, 207.5, 27, 224.5, 'up')]

BP = {}
l, s = pawn_rooms(1)
BP['Ground'] = {'lines': l, 'stairs': s}
l, s = pawn_rooms(2)
BP['2nd Floor'] = {'lines': l, 'stairs': s, 'dark': [(48.5, 0, 90, 41), (50, 223, 90, 265)]}
l, s = pawn_rooms(3)
BP['3rd Floor'] = {'lines': l, 'stairs': s, 'dark': [(0, 224, 32, 240), (0, 240, 50, 265)]}
l, s = pawn_rooms(4)
BP['4th Floor'] = {'lines': l, 'stairs': s, 'dark': [(0, 225, 32, 239.5)]}
BP['5th Floor'] = {'lines': box_walls(1.5, 1.5, 88.5, 263.5) + wall(1.5, 40.5, 35, 40.5) + wall(35, 51, 35, 58) + wall(1.5, 58, 35, 58)
                            + wall(1.5, 206.5, 35, 206.5) + wall(35, 206.5, 35, 214) + wall(1.5, 224.5, 35, 224.5),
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
def wk_left_rooms(cross=True):
    L = wall(48, 40, 48, 75) + wall(48, 85, 48, 103) + wall(48, 113, 48, 138) + wall(48, 150, 48, 155)
    if cross: L += wall(1.5, 57, 47, 57)
    L += wall(1.5, 88, 47, 88) + wall(1.5, 117, 47, 117) + wall(1.5, 154, 47, 154)
    return L
WKN = {}
l = wk_shell(True) + wk_left_rooms()
l += wall(1.5, 38, 10, 38) + wall(17, 38, 70, 38) + wall(72, 1.5, 72, 87) + wall(72, 118, 72, 153) + wall(72, 177, 72, 216.5)
l += wall(72, 154, 156.5, 154)
l += wall(1.5, 177, 48, 177) + wall(82, 177, 100, 177) + wall(110, 177, 133, 177) + wall(143, 177, 156.5, 177)
l += wall(48, 177, 48, 181) + wall(48, 192, 48, 216.5) + wall(97, 177, 97, 216.5) + wall(130, 177, 130, 216.5)
WKN['Ground'] = {'lines': l, 'stairs': [(15, 157, 37, 175, 'up')]}
l = wk_shell(False) + wk_left_rooms(False) + wall(1.5, 38, 54, 38) + wall(65.5, 38, 72.3, 38) + wall(72.3, 1.5, 72.3, 216.5) + wall(48, 155, 48, 216.5)
WKN['2nd Floor'] = {'lines': l, 'stairs': [(15, 157, 37, 175, 'up')], 'dark': [(0, 0, 72, 38), (72.3, 0, 158, 218), (0, 177, 48, 218)]}
l = wk_shell(False) + wall(1.5, 154, 52, 154) + wall(62, 154, 156.5, 154)
l += wall(1.5, 177, 47, 177) + wall(47, 177, 47, 180) + wall(81, 177, 97, 177) + wall(108, 177, 156.5, 177)
l += wall(47, 192, 47, 216.5) + wall(70, 177, 70, 216.5) + wall(95, 177, 95, 216.5)
WKN['3rd Floor'] = {'lines': l, 'stairs': [(17, 143, 38, 153, 'up'), (13, 157, 35, 175, 'down')]}
l = box_walls(1.5, 1.5, 156.5, 216.5) + wall(1.5, 154.5, 35, 154.5) + wall(40, 154.5, 156.5, 154.5) + wall(40, 143, 40, 154.5)  # the stair's top opens south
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

# ---- Black Bishop: 3 floors, his close-up 359 x 161 (left wing 0-97.5 with its top at 12.5, middle hall up to the top
# edge, right wing 317.5-359 from 56 down, two porches below at 135-167.5 and 285-319.5).
WING = 46.5   # the right wing's top wall: on his map level with the rooms' (56), but tarkov.dev's outline and the loot by it put it 2 m further up
def bishop_shell(porches=True):
    L = wall(2.5, 12.5, 2.5, 141) + wall(2.5, 12.5, 97.5, 12.5) + wall(97.5, 1.5, 97.5, 12.5) + wall(97.5, 1.5, 317.5, 1.5)
    L += wall(317.5, 1.5, 317.5, 56) + wall(317.5, WING, 357.5, WING) + wall(357.5, WING, 357.5, 141)
    if not porches: return L + wall(2.5, 141, 357.5, 141)            # upper floors: the porches below are roofs
    L += wall(2.5, 141, 135, 141) + wall(167.5, 141, 285, 141) + wall(319.5, 141, 357.5, 141)
    for a, b in ((135, 167.5), (285, 319.5)): L += wall(a, 141, a, 159.5) + wall(a, 159.5, b, 159.5) + wall(b, 141, b, 159.5)
    return L
def bishop_middle(top_gaps, floor):
    """The two stairwells, the rooms between them, the long corridor and the rooms below it."""
    L = wall(97.5, 56, 317.5, 56, gaps=top_gaps)
    L += wall(142.6, 56, 142.6, 87 if floor == 3 else 104) + wall(160, 56, 160, 86) + wall(218.7, 56, 218.7, 86) + wall(291.5, 56, 291.5, 86) + wall(309, 56, 309, 86)
    L += wall(160, 86, 204, 86) + wall(213, 86, 221.6, 86) + wall(231, 86, 291.5, 86) + wall(309, 86, 312.6, 86) + wall(319.5, 86, 357.5, 86)
    # below the corridor: 1F's two porch halls stand open to it, 2F's left room takes in the corner by the stairs, 3F's rooms are wider
    if floor == 1: L += wall(160, 103.5, 163.7, 103.5) + wall(286, 103.5, 291.5, 103.5) + wall(309, 103.5, 312.6, 103.5) + wall(142.6, 135.5, 142.6, 141)
    if floor == 2: L += wall(142.6, 103.5, 145.7, 103.5) + wall(154, 103.5, 163.7, 103.5) + wall(286, 103.5, 297, 103.5) + wall(304, 103.5, 312.6, 103.5)
    if floor == 3: L += wall(142.6, 95, 142.6, 141) + wall(142.6, 103.5, 163.7, 103.5) + wall(286, 103.5, 312.6, 103.5)
    else: L += wall(160, 103.5, 160, 141) + wall(309, 103.5, 309, 141)
    L += wall(173, 103.5, 279, 103.5) + wall(319.5, 103.5, 357.5, 103.5) + wall(322.6, 86, 322.6, 91) + wall(322.6, 98, 322.6, 103.5)
    L += wall(218.7, 103.5, 218.7, 141) + wall(291.5, 103.5, 291.5, 141)
    return L
BBS = [(143, 66, 159.5, 85, 'up'), (292.6, 66, 310, 85, 'up')]
BBN = {}
l = bishop_shell() + bishop_middle([(167.5, 177.5)], 1)
l += wall(37, 15, 37, 46) + wall(37, 34.5, 41, 34.5) + wall(57.5, 15, 57.5, 35) + wall(50, 34.5, 57.5, 34.5)
l += wall(68, 35, 97.5, 35) + wall(71, 15, 71, 25) + wall(66, 24.5, 71, 24.5)
l += wall(2.5, 46, 6, 46) + wall(34, 46, 37, 46) + wall(44, 46, 69.5, 46) + wall(69, 46, 69, 70) + wall(69, 76, 69, 140)
l += wall(69, 63, 74.5, 63) + wall(81, 63, 97.5, 63) + wall(69, 110, 74.5, 110) + wall(81, 110, 97.5, 110)
l += wall(97.5, 12.5, 97.5, 141) + wall(99, 98, 142.5, 98)
BBN['Ground'] = {'lines': l, 'stairs': BBS + [(72, 17.5, 90, 34.5, 'up')]}
PORCHES = [(130, 141.5, 359, 161)]
l = bishop_shell(False) + bishop_middle([], 2) + wall(97.6, 12.5, 97.6, 141) + box_walls(2.5, 14, 37, 43, right=[(31.5, 41.5)])
BBN['2nd Floor'] = {'lines': l, 'stairs': BBS, 'dark': [(0, 0, 97.6, 14), (0, 43, 97.6, 161), (37, 0, 97.6, 161), (97.6, 0, 317.5, 54.5)] + PORCHES}
l = bishop_shell(False) + bishop_middle([(237, 262)], 3) + wall(97.6, 56, 97.6, 96) + wall(97.6, 106, 97.6, 141)
l += wall(2.5, 44, 35, 44) + wall(35, 13.5, 35, 31) + wall(35, 42, 35, 44)
BBN['3rd Floor'] = {'lines': l, 'stairs': [(143, 64, 159.5, 84.6, 'down'), (292.6, 64, 310, 84.6, 'down')], 'dark': [(0, 0, 35, 44), (97.6, 0, 317.5, 55)] + PORCHES}
ENTRIES += build('Black Bishop', (-177, -38, -104, 5), 359, 161, BBN)

# ---- White Pawn: 5 floors, his close-up 266 x 89, lying long side across as on screen.
def wpawn(floor):
    L = box_walls(1.5, 1.5, 264.5, 87.5, top=[(42, 55), (207, 220)], bottom=[(47, 61), (143, 170)], left=[(35, 47.5)], right=[(56, 69.4)]) if floor == 1 \
        else box_walls(1.5, 1.5, 264.5, 87.5)
    # left end: the far room, the small room and the stairwell above the passage, two rooms below it
    L += (wall(23, 1.5, 23, 52.2) if floor == 3 else wall(23, 1.5, 23, 39) + wall(23, 47.5, 23, 52.2)) + wall(23, 34.5, 27, 34.5) + wall(33, 34.5, 38.5, 34.5)
    L += wall(38.5, 1.5, 38.5, 34.5) + wall(57.2, 1.5, 57.2, 35) + wall(48.5, 35, 57.2, 35)
    L += wall(1.5, 52.2, 79, 52.2, gaps={1: [(44, 49)], 2: [(26.5, 33), (43.5, 49)], 3: [(26.5, 33)], 4: [(26.5, 33), (43.5, 49)]}[floor])
    L += wall(40, 52.2, 40, 87.5) + wall(79, 52.2, 79, 87.5)
    # right end
    L += wall(204.7, 1.5, 204.7, 35) + wall(204.7, 35, 212.5, 35) + wall(222.5, 1.5, 222.5, 35) + wall(222.5, 35, 229.5, 35)
    L += wall(240.6, 1.5, 240.6, 39) + wall(240.6, 47.5, 240.6, 51.6) + wall(236, 35, 240.6, 35)
    if floor == 2: return L + wall(185, 51.6, 264.5, 51.6) + wall(185, 51.6, 185, 87.5), WPS
    L += wall(185, 51.6, 214, 51.6) + wall(220.3, 51.6, 230.6, 51.6) + wall(237.5, 51.6, 264.5, 51.6)
    L += wall(185, 51.6, 185, 87.5, gaps=[(67, 74.5)] if floor == 3 else []) + wall(202.2, 51.6, 202.2, 87.5, gaps=[(65, 71)]) + wall(222.5, 51.6, 222.5, 87.5)
    return L, WPS
WPS = [(40.6, 11.6, 56.3, 28.8, 'up'), (205.6, 11.6, 221.3, 28.8, 'up')]
WPN = {}
l, s = wpawn(1); WPN['Ground'] = {'lines': l, 'stairs': s, 'dark': [(0, 52.2, 40, 89)]}
l, s = wpawn(2); WPN['2nd Floor'] = {'lines': l, 'stairs': s, 'dark': [(185, 51.6, 266, 89)]}
l, s = wpawn(3); WPN['3rd Floor'] = {'lines': l, 'stairs': s, 'dark': [(0, 0, 23, 52.2), (40, 52.2, 78, 89)]}
l, s = wpawn(4)
WPN['4th Floor'] = {'lines': l, 'stairs': s}
l = box_walls(1.5, 1.5, 264.5, 86.5) + wall(39, 1.5, 39, 35) + wall(57, 1.5, 57, 35) + wall(52.5, 35, 57, 35)
l += wall(204.7, 1.5, 204.7, 35) + wall(204.7, 35, 209.5, 35) + wall(223.5, 1.5, 223.5, 35)
l += wall(93, 52.8, 147.5, 52.8) + wall(93.8, 52.8, 93.8, 86.5) + wall(147, 68, 147, 86.5)
WPN['5th Floor'] = {'lines': l, 'stairs': [(40.6, 11.6, 47, 29.4, 'down'), (214, 11.6, 221, 29.4, 'down')]}
ENTRIES += build('White Pawn', (-132, 73, -78, 104), 266, 89, WPN)

def shifted(f, ox, oy):
    """A floor written in his whole picture's units, moved to the floor's own frame (its top-left at ox, oy)."""
    g = dict(f)
    g['lines'] = [((a[0] - ox, a[1] - oy), (b[0] - ox, b[1] - oy)) for a, b in f.get('lines', [])]
    g['stairs'] = [(a - ox, b - oy, c - ox, d - oy, k) for a, b, c, d, k in f.get('stairs', [])]
    for k in ('dark', 'cut', 'only'):
        if k in f: g[k] = [(a - ox, b - oy, c - ox, d - oy) for a, b, c, d in f[k]]
    return g

def path(*pts, gaps=()):
    """Walls along a run of corner points; gaps as (x0, y0, x1, y1) boxes the walls skip."""
    L = []
    for p, q in zip(pts, pts[1:]):
        # wall() runs left to right and top to bottom, so a side walked the other way is turned round (half the outer walls
        # of White King and the train depot were missing for that)
        if p[0] == q[0] or p[1] == q[1]: (p, q) = sorted((p, q)); L += wall(p[0], p[1], q[0], q[1])
        else: L.append((p, q))
    if not gaps: return L
    out = []
    for a, b in L:
        segs = [(a, b)]
        for gx0, gy0, gx1, gy1 in gaps:
            nxt = []
            for s, e in segs:
                if s[1] == e[1] and gy0 <= s[1] <= gy1:                       # horizontal
                    lo, hi = sorted((s[0], e[0])); y = s[1]
                    nxt += [((x0, y), (x1, y)) for x0, x1 in ((lo, max(lo, min(hi, gx0))), (min(hi, max(lo, gx1)), hi)) if x1 - x0 > 0.3]
                elif s[0] == e[0] and gx0 <= s[0] <= gx1:                     # vertical
                    lo, hi = sorted((s[1], e[1])); x = s[0]
                    nxt += [((x, y0), (x, y1)) for y0, y1 in ((lo, max(lo, min(hi, gy0))), (min(hi, max(lo, gy1)), hi)) if y1 - y0 > 0.3]
                else: nxt.append((s, e))
            segs = nxt
        out += segs
    return out

# ---- White King: 4 floors, written in his picture's units; 1F's frame from (67.5, 91), 307.5 x 283.5.
WK_OUT = [(136.25, 91), (283.75, 91), (283.75, 144), (375, 144), (375, 332.5), (308.75, 332.5), (308.75, 372), (210, 372), (210, 374.5),
          (67.5, 374.5), (67.5, 225), (107.5, 225), (107.5, 166), (136.25, 166), (136.25, 91)]
def inset_path(pts, gaps=(), d=1.5):
    """Walls along an outline, moved in by half a wall so they sit inside the building's edge."""
    from shapely.geometry import Polygon as _P
    q = _P(pts).buffer(-d, join_style=2)
    return path(*[(round(x, 2), round(y, 2)) for x, y in q.exterior.coords], gaps=gaps)
# the parts of the frame outside the building (his outline), left out of every floor
WK_CUT = [(67.5, 91, 136.25, 166), (67.5, 166, 107.5, 225), (283.75, 91, 375, 144), (308.75, 332.5, 375, 374.5), (210, 372, 308.75, 374.5)]
l = inset_path(WK_OUT, gaps=[(261, 85, 282.5, 97), (102, 206, 113, 221), (370, 222.5, 380, 240), (311, 327, 321, 338), (152.5, 369, 178.75, 380)])
l += wall(137.5, 167, 142.5, 167) + wall(151, 167, 221, 167) + wall(229, 167, 240, 167)
l += wall(159.5, 167.5, 159.5, 188) + wall(159.5, 187.5, 180.5, 187.5) + wall(188, 187.5, 195, 187.5) + wall(195, 167.5, 195, 188) + wall(214.5, 167.5, 214.5, 187.5)
l += wall(136.5, 167, 136.5, 204) + wall(136.5, 216, 136.5, 225)
l += wall(159, 205.75, 182.5, 205.75) + wall(191, 205.75, 202.5, 205.75) + wall(209.5, 205.75, 237, 205.75)
l += wall(159.5, 205.75, 159.5, 225) + wall(194.5, 205.75, 194.5, 225)
l += wall(260, 92.5, 260, 97) + wall(260, 105, 260, 330) + wall(260, 145.5, 265, 145.5) + wall(274, 145.5, 285, 145.5)
l += wall(230, 167.5, 260, 167.5) + wall(237, 167.5, 237, 194) + wall(237, 187, 280, 187) + wall(291, 187, 309, 187) + wall(320, 187, 372.5, 187)
l += wall(302, 187, 302, 196) + wall(330.5, 187, 330.5, 197.5)
l += wall(237, 206, 237, 232) + wall(107.5, 225, 208.75, 225) + wall(222.5, 225, 260, 225)
l += wall(302, 207.5, 302, 260) + wall(330.5, 209, 330.5, 221) + wall(330.5, 221, 375, 221)
l += wall(237, 242, 237, 301) + wall(237, 301, 304, 301)
l += wall(261, 281, 302.5, 281) + wall(302, 271, 302, 282.5) + wall(302, 309, 302, 330) + wall(302, 311, 330, 311)
l += wall(330, 244.5, 375, 244.5) + wall(330.5, 244.5, 330.5, 252) + wall(330.5, 262.5, 330.5, 290) + wall(330.5, 301, 330.5, 317.5) + wall(330.5, 323.5, 330.5, 330)
l += wall(250, 332, 307.5, 332)
WKG = {'Ground': shifted({'lines': l, 'cut': WK_CUT, 'dark': [(237.5, 169, 260, 186)],
                          'stairs': [(120.5, 110, 135, 145, 'up'), (119, 169, 133, 177.5, 'up'), (108, 177.5, 117, 192.5, 'up'), (192, 172.5, 210, 187.5, 'up'),
                                     (186, 246, 207.5, 267.5, 'up'), (241, 266, 250, 286, 'up'), (270, 281, 292.5, 300, 'up')]}, 67.5, 91)}
def wk_outline(ox, oy, gaps=()):
    """1F's outline moved to another floor's panel (that floor's top-left at ox, oy)."""
    dx, dy = ox - 67.5, oy - 91
    return inset_path([(x + dx, y + dy) for x, y in WK_OUT], gaps=gaps), [(a + dx, b + dy, c + dx, d + dy) for a, b, c, d in WK_CUT]
# 2F (panel's top-left at 498.5, 92.75): the top wing and the hall below the middle are dark (open to 1F)
o, cut = wk_outline(498.5, 92.75)
l = o + wall(567, 168, 690.5, 168)
l += wall(565.5, 188.6, 572, 188.6) + wall(582, 188.6, 613.6, 188.6) + wall(620, 188.6, 626, 188.6) + wall(643.6, 188.6, 649, 188.6) + wall(655.5, 188.6, 690.5, 188.6)
l += wall(624, 168, 624, 188.6) + wall(643.6, 168, 643.6, 188.6)
l += wall(565.5, 182, 565.5, 223.6) + wall(589, 188.6, 589, 223.6) + wall(540, 223.6, 690.5, 223.6)
l += wall(690.5, 145.5, 690.5, 333) + wall(665.5, 223.6, 665.5, 301) + wall(665.5, 301, 731, 301) + wall(690.5, 280.5, 731, 280.5)
l += wall(690.5, 186.5, 710, 186.5) + wall(721, 186.5, 738.6, 186.5) + wall(749.5, 186.5, 804, 186.5)
l += wall(731, 186.5, 731, 196) + wall(731, 207, 731, 260.5) + wall(731, 272, 731, 280.5) + wall(731, 301, 731, 317) + wall(731, 323.6, 731, 333)
l += wall(760, 186.5, 760, 230) + wall(760, 236.5, 760, 252) + wall(760, 262.7, 760, 290) + wall(760, 300, 760, 317) + wall(760, 323.6, 760, 333)
l += wall(760, 221.5, 804, 221.5) + wall(760, 245, 804, 245) + wall(731, 312, 760, 312)
WKG['2nd Floor'] = shifted({'lines': l, 'cut': cut, 'only': [(540, 167, 690.5, 223.6), (690.5, 145.5, 804, 333), (665.5, 223.6, 690.5, 301), (612, 242, 638, 269)],
                            'dark': [(760, 186.5, 804, 221.5), (539.5, 192, 565.5, 223.6)],
                            'stairs': [(550.5, 110, 565, 144, 'up'), (614, 244, 636, 267, 'up'), (624.5, 169, 645, 187, 'up'), (539.5, 176, 548.6, 192, 'up'), (549.5, 169, 565.5, 178, 'up'),
                                       (699.5, 280, 722, 301, 'up'), (670, 260, 679, 280, 'up')]}, 498.5, 92.75)
# 3F (panel's top-left at 68, 492.5): the top wing is one open room; the hall in the lower left is dark
o, cut = wk_outline(68, 492.5)
l = o + wall(260.5, 545, 260.5, 612) + wall(260.5, 625, 260.5, 702)
l += wall(260.5, 587.5, 280.5, 587.5) + wall(291, 587.5, 309.5, 587.5) + wall(320, 587.5, 373.5, 587.5) + wall(302, 587.5, 302, 597) + wall(330.5, 587.5, 330.5, 598)
l += wall(302, 608, 302, 660.5) + wall(302, 673, 302, 682)
l += wall(330.5, 609, 330.5, 629) + wall(330.5, 638, 330.5, 657.5) + wall(330.5, 668, 330.5, 691) + wall(330.5, 702, 330.5, 733)
l += wall(330.5, 628, 373.5, 628) + wall(330.5, 655.5, 373.5, 655.5)
# RB-RH's room (dark on his map, locked): walled in, its doorway at the lock's corner
l += wall(260.5, 627, 302, 627) + wall(268, 655.5, 302, 655.5)
l += wall(260.5, 682, 303.6, 682) + wall(260.5, 702, 303.6, 702)
l += wall(208, 626, 260.5, 626) + wall(208, 626, 208, 630) + wall(208, 636, 208, 776) + wall(208, 653, 244, 653) + wall(244, 653, 244, 662) + wall(244, 673.6, 244, 698)
l += wall(208, 692.7, 244, 692.7) + wall(244, 709, 244, 740) + wall(244, 752, 244, 776) + wall(208, 736, 244, 736)
l += wall(260.5, 733, 310.5, 733) + wall(261.5, 733, 261.5, 747) + wall(261.5, 757, 261.5, 776)
WKG['3rd Floor'] = shifted({'lines': l, 'cut': cut, 'dark': [(68, 623.6, 185.5, 776), (185.5, 668, 208, 776), (260.5, 628, 301, 653)],
                            'stairs': [(119.5, 510, 135.5, 546.4, 'up'), (251, 546, 260.5, 578, 'up'), (272, 683, 292, 701, 'down'), (185.5, 644, 206, 667, 'down')]}, 68, 492.5)
# 4F (panel's top-left at 498.5, 492.5): only the east part is a floor
o, cut = wk_outline(498.5, 492.5)
l = o + wall(695, 557.5, 695, 773.6) + wall(695, 682, 731, 682) + wall(731, 682, 731, 685.5) + wall(731, 693, 731, 702) + wall(695, 702, 731, 702)
WKG['4th Floor'] = shifted({'lines': l, 'cut': cut, 'only': [(693.5, 545, 804, 773.6), (688, 545, 693.5, 580)],
                            'stairs': [(688, 555.5, 697, 578, 'down'), (697, 681, 731, 702, 'down')]}, 498.5, 492.5)
ENTRIES += build('White King', (-81, -16, -22, 39), 307.5, 283.5, WKG)

# ---- Dome: the main building only (tarkov.dev draws its sheds apart); his close-up 146 x 258, the wide block on top.
DMN = {}
l = box_walls(1.5, 1.5, 144.5, 139, left=[(47, 62)], right=[(29.5, 48.8)], bottom=[(9.6, 23)]) + box_walls(1.5, 139, 111.3, 256.5, top=[(9.6, 23)], bottom=[(3.8, 21)])
l += wall(3.8, 29.5, 86.5, 29.5) + wall(25, 1.5, 25, 29.5) + wall(86.5, 1.5, 86.5, 11) + wall(86.5, 25, 86.5, 29.5)
l += wall(107.7, 1.5, 107.7, 33.4) + wall(107.7, 52.6, 144.5, 52.6) + wall(107.7, 49, 107.7, 52.6)
DMN['Ground'] = {'lines': l, 'stairs': [(42, 4, 67.3, 27.6, 'up'), (28.8, 257, 61.5, 268, 'up')], 'dark': [(0, 0, 25, 29.5)], 'cut': [(111.3, 139, 146, 258)]}
l = box_walls(1.5, 1.5, 144.5, 139, bottom=[(9.6, 23)]) + box_walls(1.5, 139, 111.3, 256.5, top=[(9.6, 23)])
l += wall(2, 29.5, 82.7, 29.5) + wall(25, 1.5, 25, 29.5) + wall(82, 1.5, 82, 12) + wall(82, 25, 82, 29.5) + wall(103.8, 1.5, 103.8, 33.4) + wall(103.8, 49, 103.8, 52.6)
l += wall(107.7, 20, 123, 20) + wall(131, 20, 138.5, 20)
l += wall(28.8, 52.6, 138.5, 52.6) + wall(28.8, 52.6, 28.8, 68) + wall(28.8, 81.5, 28.8, 110.3) + wall(28.8, 123.8, 28.8, 139)
l += wall(88.5, 52.6, 88.5, 102.6) + wall(88.5, 125.7, 88.5, 139) + wall(28.8, 93.8, 88.5, 93.8)
DMN['2nd Floor'] = {'lines': l, 'stairs': [(36.5, 4, 63.5, 27.6, 'up'), (25, 258, 55.8, 268, 'up')], 'dark': [(0, 0, 25, 29.5)], 'cut': [(111.3, 139, 146, 258)]}
l = box_walls(1.5, 1.5, 144.5, 139, bottom=[(9.6, 23)]) + box_walls(1.5, 139, 111.3, 256.5, top=[(9.6, 23)], bottom=[(26.9, 36.5)])
l += wall(3.8, 30.3, 9.6, 30.3) + wall(15.4, 30.3, 84.6, 30.3) + wall(21.2, 1.5, 21.2, 30.3) + wall(84.6, 1.5, 84.6, 12) + wall(84.6, 25.7, 84.6, 30.3)
l += wall(105.8, 1.5, 105.8, 54.5) + wall(107.7, 20.7, 125, 20.7) + wall(133, 20.7, 140, 20.7) + wall(105.8, 54.5, 140, 54.5)
l += wall(29.6, 53.8, 29.6, 110) + wall(29.6, 125.7, 29.6, 139) + wall(29.6, 93.8, 93, 93.8) + wall(29.6, 53.8, 93, 53.8) + wall(93, 53.8, 93, 139)
DMN['3rd Floor'] = {'lines': l, 'stairs': [(42, 4.5, 67.3, 27.6, 'up'), (21, 140, 53.8, 151.5, 'down'), (36.5, 257, 63.5, 268, 'down')], 'dark': [(29.6, 53.8, 93, 93.8)], 'cut': [(111.3, 139, 146, 258)]}
l = box_walls(1.5, 1.5, 144.5, 138.4) + wall(1.5, 138.4, 1.5, 152) + wall(57, 138.4, 57, 152) + wall(1.5, 152, 57, 152)
l += arc(67.3, 68, 55.8, 105, 155) + arc(67.3, 68, 55.8, 200, 330) + arc(67.3, 68, 55.8, 25, 75) + arc(67.3, 68, 23.5, 0, 360)
DMN['4th Floor'] = {'lines': l, 'stairs': [(11.3, 64, 26.5, 89, 'up'), (98, 47, 112.3, 74, 'up'), (21.2, 140, 55.8, 151.5, 'down')],
                    'only': [(0, 0, 146, 139), (0, 139, 57, 152)]}
l = arc(75.4, 71.2, 55.6, 20, 160) + arc(75.4, 71.2, 55.6, 200, 340) + arc(75.4, 71.2, 42.7, 60, 80) + arc(75.4, 71.2, 42.7, 100, 120)
l += arc(75.4, 71.2, 42.7, 240, 260) + arc(75.4, 71.2, 42.7, 280, 300) + arc(75.4, 71.2, 24, 100, 440)
DMN['5th Floor'] = {'lines': l, 'stairs': [(19.7, 63.5, 34.6, 90.5, 'down'), (115.4, 46.2, 130.8, 76.9, 'down')], 'only': [], 'discs': [(75.4, 71.2, 56.5)]}
ENTRIES += build('Dome', (-69, 160, 27, 203), 146, 258, DMN, largest=True)

# ---- Train depot: 3 floors, his close-up 356 x 293 (hall 22-310 across, side annexes 142-199 down, a bump on the east).
# (the west wall stands where tarkov.dev's outline has it, 2 m further in than on his map)
TD_OUT = [(23.5, 1.5), (310, 1.5), (310, 67), (331.5, 67), (331.5, 91), (310, 91), (310, 142.5), (354.5, 142.5), (354.5, 191), (310, 191),
          (310, 291.5), (43.5, 291.5), (43.5, 191), (1.5, 191), (1.5, 142.5), (43.5, 142.5), (43.5, 51.5), (23.5, 51.5), (23.5, 1.5)]
TD_CUT = [(0, 0, 22, 142), (0, 198.7, 28.3, 293), (310, 0, 356, 65), (331.5, 65, 356, 142), (310, 98.7, 331.5, 142), (310, 198.7, 356, 293)]
TDN = {}
l = path(*TD_OUT, gaps=[(38, 113, 48, 140), (305, 113, 315, 140), (305, 260, 315, 287), (123, 286, 147, 297)])
TDN['Ground'] = {'lines': l, 'cut': TD_CUT, 'dark': [(0, 0, 356, 113), (0, 142, 33.3, 199), (310, 142, 356, 199)],
                 'stairs': [(115, 236.7, 128.7, 244.7, 'down'), (210, 236.7, 223.3, 244.7, 'down')]}
l = path(*TD_OUT) + wall(33.3, 143, 33.3, 154.5) + wall(33.3, 163.7, 33.3, 193.3) + wall(308.6, 141.3, 308.6, 154) + wall(308.6, 164, 308.6, 180) + wall(308.6, 189, 308.6, 193.3) + wall(308.6, 170, 334, 170) + wall(334, 170, 334, 193.3) + wall(266.7, 91, 310, 91, gaps=[(275, 292.5)]) + wall(308.6, 141.3, 333.3, 141.3) + wall(73.3, 1.5, 73.3, 10) + wall(73.3, 30, 73.3, 93.3) + wall(22, 53.3, 73.3, 53.3) + wall(43.5, 93.3, 73.3, 93.3) + wall(266.7, 1.5, 266.7, 10) + wall(266.7, 30, 266.7, 90)
TDN['2nd Floor'] = {'lines': l, 'cut': TD_CUT, 'only': [(22, 1.5, 310, 53.3), (73.3, 53.3, 310, 111.5), (43.5, 94, 73.3, 111.5), (310, 63, 333, 93), (0, 141.3, 356, 193.3), (113, 235, 132, 248), (130, 235, 152, 259), (208, 235, 227, 248), (192, 235, 214, 259)],
                    'stairs': [(76.7, 70, 93.3, 96.7, 'down'), (246.7, 70, 263.3, 96.7, 'down'), (93.3, 153, 116.7, 170, 'up'), (223, 153, 246.7, 170, 'up'),
                               (115.3, 238, 130, 245, 'down'), (210, 238, 224.7, 245, 'down')]}
l = path(*TD_OUT) + wall(43.5, 92, 50, 92) + wall(59, 92, 73.3, 92)
TDN['3rd Floor'] = {'lines': l, 'cut': TD_CUT, 'only': [(33.3, 52, 73.3, 92), (50, 92, 83.3, 265), (70, 152, 93.3, 192), (266.7, 52, 310, 92), (256.7, 92, 290, 262),
                                                     (246.7, 152, 290, 192), (70, 235, 150, 262), (190, 235, 270, 262), (310, 63, 333, 92)],
                    'stairs': [(76.7, 72, 86.7, 98.7, 'down'), (256.7, 72, 266.7, 98.7, 'down'), (93.3, 152, 116.7, 168.7, 'down'), (223, 152, 246.7, 168.7, 'down'),
                               (93.3, 248.5, 126.7, 257, 'down'), (213.3, 248.5, 246.7, 257, 'down')]}
ENTRIES += build('train depot', (133, -179, 195, -116), 356, 293, TDN)

# ---- Underground: RB-OP's room under White King closed on its west side, a door beside the lock
# (tarkov.dev's floor there leaves the room open to the room next to it).
UG_ADD = []   # the underground is drawn by tools/reserve-underground.py now

# ---- The east bunker: tarkov.dev's floor picture there is blank, so the loot spots in it (six, at its floor's height)
# get the room round each, square to the bunker beside them (turned as its walls are), so they sit on a floor.
import math as _math
def _room(x, z, half=3.5, turn=-15.0):
    c, s = _math.cos(_math.radians(turn)), _math.sin(_math.radians(turn))
    return [[round(x + c * dx - s * dz, 2), round(z + s * dx + c * dz, 2)] for dx, dz in ((-half, -half), (half, -half), (half, half), (-half, half), (-half, -half))]
_spots = [(179.39, 20.34), (180.29, 22.06), (169.70, 11.45), (174.83, 7.73), (133.13, -12.22), (182.34, 24.15)]
from shapely.geometry import Polygon as _Poly
_g = unary_union([_Poly(_room(x, z)) for x, z in _spots])
_rings = [[[list(c) for c in q.exterior.coords]] for q in getattr(_g, 'geoms', [_g])]
ENTRIES.append({'map': 'reserve', 'names': ['east bunker'], 'floor': 'Bunkers', 'whole': True, 'box': [126, -26, 238, 45], 'shapes': _rings, 'walls': [], 'lines': [], 'flights': [],
                'note': 'drawn by hand: the rooms round the loot spots tarkov.dev shows no floor for'})
