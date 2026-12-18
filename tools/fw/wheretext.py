#!/usr/bin/env python3
"""Where, in which font and colour, is a string drawn in a screenshot?

    python3 tools/fw/wheretext.py SHOT.png "Contacts" ["Menu" ...] [--box X,Y,W,H]

Renders each string in every glyph table of the firmware (tools/fw/fonts.py) at the heights the
logical fonts use, and reports positions where every set pixel of the text has one colour on the
screen. Prints: table, height, x, y (the text's top-left, as app/src/gfx/text.ts takes it), the
colour as RGB565, and how many unset pixels in the box share that colour (0 = clean). The logical
font ids for a table and height are in fonts.js `logical` (e.g. 288ad8 at 16 = Font.F16B).
"""
import os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fonts

F = fonts.load()


def mask(text, table, height):
    g = F['tables'][table]['glyphs']
    cols = []
    for ch in text:
        gl = g.get(str(ord(ch)))
        if gl is None:
            return None
        cols += gl[1:]
    m = np.zeros((height, len(cols)), bool)
    for x, v in enumerate(cols):
        for y in range(height):
            if v >> y & 1:
                m[y, x] = True
    return m


def find(S, text, box=None):
    res = []
    for tb, t in F['tables'].items():
        for h in sorted({lf[2] for lf in F['logical']}):
            if h > t['rows']:
                continue
            m = mask(text, tb, h)
            if m is None or not m.any():
                continue
            H, W = m.shape
            x0, y0, x1, y1 = (0, 0, 129 - W, 129 - H) if not box else (box[0], box[1], box[0] + box[2] - W + 1, box[1] + box[3] - H + 1)
            for y in range(max(0, y0), min(129 - H, y1)):
                for x in range(max(0, x0), min(129 - W, x1)):
                    win = S[y:y + H, x:x + W]
                    on = win[m]
                    if (on == on[0]).all():
                        bad = int((win[~m] == on[0]).sum())
                        res.append((bad, tb, h, x, y, int(on[0])))
    # cleanest first, and the tallest height that still matches (a short height matches only the
    # text's top rows); one line per (table, x, y)
    res.sort(key=lambda r: (r[0], -r[2]))
    seen, out = set(), []
    for r in res:
        if (r[1], r[3], r[4]) in seen:
            continue
        seen.add((r[1], r[3], r[4]))
        out.append(r)
    return out[:8]


def main():
    args = sys.argv[1:]
    box = None
    if '--box' in args:
        i = args.index('--box'); box = tuple(int(v) for v in args[i + 1].split(',')); del args[i:i + 2]
    a = np.asarray(Image.open(args[0]).convert('RGB')).astype(np.int32)
    S = ((a[..., 0] >> 3) << 11) | ((a[..., 1] >> 2) << 5) | (a[..., 2] >> 3)
    for text in args[1:]:
        hits = find(S, text, box)
        print(repr(text))
        for bad, tb, h, x, y, c in hits:
            print('   table %s height %2d at (%3d, %3d) colour %04x  (%d stray)' % (tb, h, x, y, c, bad))
        if not hits:
            print('   not found')


if __name__ == '__main__':
    main()
