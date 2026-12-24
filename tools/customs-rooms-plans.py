# Floor plans for tools/customs-rooms.py, written in each of the user's close-ups' own picture units (looked at by eye),
# then moved to the floor's own frame with shifted(). Each close-up shows the building upright as on the map.

def pillars(xs, ys, h=1.4):
    """Square concrete pillars, drawn as small boxes."""
    L = []
    for x in xs:
        for y in ys: L += box_walls(x - h, y - h, x + h, y + h)
    return L

# ---- Mechanic's shop: 2 floors, each close-up 155 x 229; 1F from (278, 49), 2F from (45, 49).
l = box_walls(279.5, 50.5, 431, 276.5, left=[(229.6, 250)], right=[(194, 217)])
l += wall(295.8, 50.5, 295.8, 83.3) + wall(279.5, 83.3, 335.4, 83.3) + wall(279.5, 132.5, 335.4, 132.5)
l += wall(293.75, 132.5, 293.75, 149) + wall(307.5, 132.5, 307.5, 149) + wall(321, 132.5, 321, 149)
l += wall(334.2, 83.3, 334.2, 174) + wall(293.75, 166, 334.2, 166) + wall(334.2, 188, 334.2, 224) + wall(279.5, 224, 334.2, 224)
l += wall(377, 50.5, 377, 129.6) + wall(377, 148.3, 377, 185.8) + wall(377, 223, 377, 252) + wall(377, 270, 377, 276.5)
l += wall(377, 88, 431, 88) + wall(377, 158, 428, 158) + wall(377, 185, 408, 185) + wall(424, 185, 431, 185) + wall(377, 224, 428, 224)
MECH = {'Ground': shifted({'lines': l, 'stairs': [(295.8, 65.8, 318.8, 83.3, 'up')], 'dark': [(278, 83.3, 335.4, 132.5), (377, 49, 433, 88)]}, 278, 49)}
l = box_walls(46.5, 50.5, 198.5, 276.5)
l += wall(62, 50.5, 62, 83) + wall(46.5, 83, 101, 83)
l += wall(101, 83, 101, 102) + wall(101, 135, 101, 238) + wall(101, 263, 101, 276.5)
l += wall(143.75, 50.5, 143.75, 57) + wall(143.75, 79.6, 143.75, 190.8) + wall(143.75, 208.75, 143.75, 276.5)
l += wall(143.75, 163.75, 198.5, 163.75) + wall(143.75, 226, 198.5, 226)
MECH['2nd Floor'] = shifted({'lines': l, 'stairs': [(62, 50.5, 83, 68, 'down')], 'dark': [(143.75, 226, 200, 278)]}, 45, 49)
ENTRIES += build('mechanic', (74, -170, 94, -143), 155, 229, MECH)

# ---- USEC building: 2 floors, each close-up 202.5 x 395 (the main hall plus the stair annex at its lower left);
# 1F from (240, 14.6), 2F from (10.8, 14.6). 2F's middle is dark on his map: only its two stairwells are floor.
l = wall(273, 16, 441, 16) + wall(441, 16, 441, 211) + wall(441, 233, 441, 408) + wall(273, 408, 441, 408)
l += wall(273, 16, 273, 320) + wall(273, 338.7, 273, 408)
l += wall(241.5, 320, 273, 320) + wall(241.5, 320, 241.5, 367) + wall(241.5, 380, 241.5, 386.5) + wall(241.5, 386.5, 273, 386.5)
l += wall(329.2, 16, 329.2, 126.2) + wall(329.2, 298, 329.2, 408)
l += wall(402.7, 126.2, 423, 126.2) + wall(423, 126.2, 423, 158.5) + wall(407.7, 126.2, 407.7, 142.3) + wall(382.3, 158.5, 423, 158.5)
l += wall(423, 187.7, 423, 236.5)
l += wall(382.3, 264.6, 423, 264.6) + wall(423, 264.6, 423, 297) + wall(407.7, 280.8, 407.7, 297)
l += wall(384.6, 297, 441, 297) + wall(384.6, 297, 384.6, 307.7) + wall(384.6, 317.3, 384.6, 408) + wall(404.6, 297, 404.6, 357.7) + wall(384.6, 357.7, 441, 357.7)
US_STAIRS1 = [(382.3, 142.3, 407.7, 158.5, 'up'), (382.3, 264.6, 407.7, 280.8, 'up'), (256, 343.5, 271.5, 370, 'up')]
USEC = {'Ground': shifted({'lines': l, 'stairs': US_STAIRS1, 'dark': [(384.6, 325, 404.6, 357.7)],
                           'cut': [(240, 14.6, 271.5, 320), (240, 386.5, 271.5, 410)]}, 240, 14.6)}
l = wall(43.8, 16, 212, 16) + wall(212, 16, 212, 408) + wall(43.8, 408, 212, 408)
l += wall(43.8, 16, 43.8, 320) + wall(43.8, 338.7, 43.8, 408)
l += wall(12.3, 320, 43.8, 320) + wall(12.3, 320, 12.3, 386.5) + wall(12.3, 386.5, 43.8, 386.5) + wall(63.5, 320, 70.4, 320)
# Each stair comes up along its right side; the doorways at its top are the user's word for the north one ("up the stairs",
# Dec 23) and the same for the south one, its mirror image. His map draws no gap there.
l += wall(43.8, 126.2, 179.2, 126.2) + wall(192.7, 126.2, 212, 126.2) + wall(43.8, 298, 179.2, 298) + wall(192.7, 298, 212, 298)
l += wall(100.8, 16, 100.8, 82.7) + wall(100.8, 98, 100.8, 126.2)
l += wall(100.8, 49.2, 185.4, 49.2) + wall(200.8, 49.2, 212, 49.2) + wall(100.8, 76.9, 152.7, 76.9) + wall(152.7, 64.6, 152.7, 76.9)
l += wall(157.7, 126.2, 157.7, 142.3) + wall(177.7, 126.2, 177.7, 142.3) + wall(194.2, 126.2, 194.2, 158.5) + wall(152.7, 158.5, 194.2, 158.5)
l += wall(152.7, 264.6, 194.2, 264.6) + wall(177.7, 280.8, 177.7, 298) + wall(194.2, 264.6, 194.2, 298) + wall(157.7, 280.8, 157.7, 298)
l += wall(70.4, 298, 70.4, 337.3) + wall(70.4, 337.3, 80.8, 337.3) + wall(93.5, 337.3, 152.7, 337.3) + wall(152.7, 298, 152.7, 337.3)
l += wall(177.7, 298, 177.7, 311.5) + wall(177.7, 325, 177.7, 361.5)
l += wall(43.8, 361.5, 115.4, 361.5) + wall(141.5, 361.5, 212, 361.5)
US_STAIRS2 = [(152.7, 142.3, 177.7, 158.5, 'down'), (152.7, 264.6, 177.7, 280.8, 'down'), (26, 346, 42.3, 370, 'down')]
USEC['2nd Floor'] = shifted({'lines': l, 'stairs': US_STAIRS2,
                             'only': [(42.3, 14.6, 213.5, 126.2), (10.8, 298, 213.5, 410), (152.7, 126.2, 194.2, 158.5), (152.7, 264.6, 194.2, 298)],
                             'cut': [(10.8, 298, 42.3, 320), (10.8, 386.5, 42.3, 410)]}, 10.8, 14.6)
ENTRIES += build('USEC building', (556, -93, 583, -46), 202.5, 395, USEC)

# ---- Skeleton (the unfinished building with pillars): 2 floors, each close-up 165.4 x 347.3; 1F from (248.8, 17.3),
# 2F from (23.8, 17.3). 2F has no floor over its top end (only a narrow strip), and four holes.
SK_ROWS = [23, 55.8, 90.4, 123, 156.5, 190.4, 223.8, 256.5, 289.2, 325, 359.6]
l = box_walls(250.3, 18.8, 412.7, 363.1, bottom=[(301.2, 330)])
l += pillars([253.8, 330.8, 408.8], SK_ROWS)
l += wall(330.8, 91.8, 330.8, 148.6) + wall(330.8, 191.8, 330.8, 255.6) + wall(330.8, 293.4, 330.8, 358.2)
l += wall(358.8, 89.2, 412.7, 89.2) + wall(358.8, 89.2, 358.8, 153.1) + wall(358.8, 153.1, 382.7, 153.1)
l += wall(291.2, 190.4, 330.8, 190.4) + wall(291.2, 190.4, 291.2, 233.8) + wall(291.2, 252, 291.2, 259.6) + wall(291.2, 259.6, 325.8, 259.6)
l += box_walls(298.8, 31.5, 309.6, 77)                     # the narrow stair up to the strip at 2F's open end
l += wall(361.5, 322, 400, 322)
SK = {'Ground': shifted({'lines': l, 'stairs': [(382.7, 128.8, 402.7, 153.1, 'up'), (260.4, 296, 280.8, 320, 'up'), (298.8, 31.5, 309.6, 77, 'up')],
                         'dark': [(259.6, 23, 270.4, 79), (284.6, 23, 296, 79), (313.5, 23, 323, 79)]}, 248.8, 17.3)}
l = wall(25.3, 18.8, 25.3, 363.1) + wall(187.7, 18.8, 187.7, 363.1)
l += wall(25.3, 77, 78.8, 77) + wall(87.7, 77, 187.7, 77) + wall(78.8, 31.5, 78.8, 77) + wall(87.7, 31.5, 87.7, 77) + wall(78.8, 31.5, 87.7, 31.5)
l += wall(25.3, 363.1, 61.5, 363.1) + wall(148, 363.1, 187.7, 363.1)
l += pillars([28.8, 105.8, 183.8], SK_ROWS)
l += wall(105.8, 91.8, 105.8, 155.1) + wall(105.8, 191.8, 105.8, 254.4) + wall(105.8, 290.6, 105.8, 358.2)
SK['2nd Floor'] = shifted({'lines': l, 'stairs': [(159.6, 128.8, 177.7, 152, 'down'), (35.4, 296, 55.8, 320, 'down'), (78.8, 31.5, 87.7, 77, 'down')],
                          'only': [(23.8, 77, 189.2, 364.6), (78.8, 31.5, 87.7, 77)],
                          'dark': [(23.8, 128.8, 45.4, 152), (60.8, 128.8, 105.8, 152), (109.6, 228.8, 152, 250), (168.5, 228.8, 189.2, 250)]}, 23.8, 17.3)
ENTRIES += build('skeleton', (185, -160, 221, -96), 165.4, 347.3, SK)

# ---- Big red: the hall, close-up 278 x 525.5 from (258.3, 34.5), and the office upstairs.
l = box_walls(259.8, 36, 534.9, 558.5, top=[(418, 462)], bottom=[(397.5, 440)], left=[(297, 345)])
BR = {'Ground': shifted({'lines': l, 'stairs': [(313, 370, 354, 401.5, 'up')]}, 258.3, 34.5)}
# 2F: the office upstairs. His picture draws it beside the hall at the same scale (11 x 23 m, as tarkov.dev's 2F): two
# rooms and a corridor along their east side. His 1F puts it against the west wall; tarkov.dev's 2F and the Director's
# office lock put it 6 m further in, so it goes where the lock is, with the stair at its north-west corner as he draws it.
OX, OY = 311 - 60, 368 - 357.5
l = box_walls(60 + 1.5 + OX, 357.5 + 1.5 + OY, 156 - 1.5 + OX, 556 - 1.5 + OY)
l += wall(131 + OX, 357.5 + OY, 131 + OX, 425 + OY) + wall(131 + OX, 435 + OY, 131 + OX, 502 + OY) + wall(131 + OX, 512 + OY, 131 + OX, 556 + OY)
l += wall(60 + OX, 456 + OY, 131 + OX, 456 + OY)
BR['2nd Floor'] = shifted({'lines': l, 'stairs': [(313, 370, 354, 401.5, 'down')], 'only': [(60 + OX, 357.5 + OY, 156 + OX, 556 + OY)]}, 258.3, 34.5)
ENTRIES += build('big red', (-226, -153, -193, -91), 278, 525.5, BR)
