"""Idle screen and the main menu grid: every entry's title, in grid order."""
from common import walk
with walk('menu') as w:
    w.shot('idle')
    w.k('lsk'); w.shot('menu_first')
    for i in range(9):
        w.k('right'); w.shot('menu_right%d' % (i + 1))
    for i in range(4):
        w.k('down'); w.shot('menu_down%d' % (i + 1))
    w.k('rsk'); w.shot('after_rsk')
    print(w.sheet())
