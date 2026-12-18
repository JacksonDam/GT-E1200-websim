#!/usr/bin/env python3
"""Decode the firmware's bitmap fonts -> assets/fonts/fonts.js (+ a proof sheet in scratch/).

    python3 tools/fw/fonts.py

What the firmware has (found by tracing which flash the text drawing reads; e1200-hle
E1200_WATCH_READS):
- Glyph tables ("range tables"): records of 16 bytes {u16 first, u16 last, u32 glyphs,
  u32 offsets, u32 kind (1, or 2 for the private-use block E820-E82F: two-bit icons, `icon`
  below, kept apart as the table's `icons`)}, ended by a record whose kind is 0. `offsets` is a u16 array (last - first + 2 entries) into `glyphs`.
- A glyph: one byte, the advance width w, then w column bytes for rows 0-7 and, for taller
  fonts, w more bytes per further 8 rows (LSB = top row); every glyph of a table has the same
  number of byte rows. Bits at or below the font's height are
  stray bytes of the font generator (rows 12-15 of the 12-px fonts repeat other rows) and are
  never drawn.
- The font matrix at 0x273130: 26 font ids x 4 styles (0 regular, 1 bold, 2, 3 = 2) of range
  table pointers. The lookup 0x32CF4 (font, style, char) tries the style, then style 0, then,
  for font ids 0-6, the default table 0x273020.
- Logical fonts 0x32D80: 42 ids -> (font id, style, height) from u16 tables 0x288EE6 (font) and
  0x288F3A (style) and u8 table 0x288EBC (height): 0-2 = font 0 at 10 px, 3-5 font 1 at 12,
  6-8 font 2 at 14, 9-11 font 3 at 16, ... 27 = font 11 (24-px digits), 28 = font 12 (32-px
  digits), 35 = font 19 (the 6-px digits).

fonts.js (a plain script: file:// pages cannot fetch JSON) sets window.E1200_FONTS =
  {tables: {ADDR: {rows, glyphs: {codepoint: [w, col0, col1, ...]}}},   col = up to 32 row bits
   matrix: [[t0, t1, t2, t3] x 26] (table address or 0),
   logical: [[font, style, height] x 42]}
"""
import json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, 'assets', 'fonts')
MATRIX, NFONTS = 0x273130, 26
DEFAULT = 0x273020
LOGICAL = (0x288EE6, 0x288F3A, 0x288EBC, 42)


def u32(d, a):
    return struct.unpack_from('<I', d, a)[0]


def ranges(d, t):
    out = []
    while True:
        f, l, pa, pb, kind = struct.unpack_from('<HHIII', d, t)
        if kind == 0 or f > l:
            return out
        out.append((f, l, pa, pb, kind))
        t += 16


def table(d, t):
    """{codepoint: [w, col...]} and the number of byte rows (planes) of a range table.

    The planes are the table's (len - 1) / w, the same for every glyph; each glyph is read from
    its offset with that many planes. (The last offset of font 0x2889B8's 0x20-0x7F range runs
    into the next table, so the end offsets are not trusted.)"""
    import collections
    count = collections.Counter()
    spans = []
    icons = {}
    for f, l, pa, pb, kind in ranges(d, t):
        n = l - f + 1
        offs = struct.unpack_from('<%dH' % (n + 1), d, pb)
        for i in range(n):
            a, ln = pa + offs[i], offs[i + 1] - offs[i]
            if kind == 2:
                if d[a] and ln == 1 + 4 * d[a]:
                    icons[f + i] = icon(d, a)
                continue
            spans.append((f + i, a, ln))
            w = d[a]
            if w and ln > 1 and (ln - 1) % w == 0 and (ln - 1) // w <= 4:
                count[(ln - 1) // w] += 1
    planes = count.most_common(1)[0][0]
    glyphs = {}
    for cp, a, ln in spans:
        if ln == 0 or cp in icons:
            continue
        w = d[a]
        cols = []
        for c in range(w):
            v = 0
            for k in range(planes):
                v |= d[a + 1 + k * w + c] << (8 * k)
            cols.append(v)
        glyphs[cp] = [w] + cols
    return glyphs, planes, icons


def icon(d, a):
    """A glyph of a kind 2 range (the private-use block E820-E82F of the default table: the
    memory icons of "Deleted" and Memory status): two bits a pixel. The advance w, then per band
    of 8 rows, per column, two bytes: plane A and plane B (LSB = top row). Pixel value A + 2B:
    3 the text's colour, 2 grey, 0 nothing (refs/hle/msg-delete/02-deleted: E820 the SIM, E821
    the phone, exact). -> [w, A0, B0, A1, B1, ...] with 16-row masks per column."""
    w = d[a]
    out = [w]
    for c in range(w):
        va = vb = 0
        for band in range(2):
            base = a + 1 + band * 2 * w
            va |= d[base + 2 * c] << (8 * band)
            vb |= d[base + 2 * c + 1] << (8 * band)
        out += [va, vb]
    return out


def load():
    d = hle.cla()
    matrix = [[u32(d, MATRIX + 16 * f + 4 * s) for s in range(4)] for f in range(NFONTS)]
    a, b, c, n = LOGICAL
    logical = [[struct.unpack_from('<H', d, a + 2 * i)[0], struct.unpack_from('<H', d, b + 2 * i)[0], d[c + i]]
               for i in range(n)]
    tables = {}
    for t in sorted({t for row in matrix for t in row if t} | {DEFAULT}):
        g, planes, icons = table(d, t)
        tables['%06x' % t] = dict(rows=planes * 8, glyphs={str(k): v for k, v in sorted(g.items())})
        if icons:
            tables['%06x' % t]['icons'] = {str(k): v for k, v in sorted(icons.items())}
    return dict(tables=tables, matrix=[['%06x' % t if t else 0 for t in row] for row in matrix],
                default='%06x' % DEFAULT, logical=logical)


def main():
    f = load()
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'fonts.js'), 'w') as fp:
        fp.write('/* Decoded from E1200XPLD1 by tools/fw/fonts.py. Samsung\'s fonts: local use only. */\n')
        fp.write('window.E1200_FONTS = ')
        json.dump(f, fp, separators=(',', ':'))
        fp.write(';\n')
    for k, t in f['tables'].items():
        print('table %s: %d rows, %d glyphs' % (k, t['rows'], len(t['glyphs'])))


if __name__ == '__main__':
    main()
