#!/usr/bin/env python3
"""Super Jewel Quest's own resources, decoded from the .cla -> assets/game/.

    python3 tools/fw/game.py            # -> assets/game/game.js, index.json, png/*.png
    python3 tools/fw/game.py sheet      # a contact sheet of every sprite (scratch/game-sprites.png)

The game (menu 4) is native code with its own small graphics library (0x14E3A0-0x14E750).
Its pictures are not IFEG: they are sprite records, one after another in two runs of the
.cla (0x2AD3E4.. and 0x2B3641..), each

    u8 type, u8 w, u8 h, s8 ox, s8 oy          the hotspot: drawn at (x - ox, y - oy)
    types 9-12: u8 transparent, u8 n, n x (u8 r, g, b)     then the pixels
        type 9 1 bpp, 10 2 bpp, 11 4 bpp, 12 8 bpp, most significant bits first, rows continuous;
        the pixel bytes are padded to an even count; colour index 0 is transparent when the
        transparent byte is not 0 (0x1F23A0: index 0xFFFF, i.e. none, when it is 0)
        colours to RGB565 by truncation (0x1FE258 in its mode 3, the one the game sets: 0x14E690)
    types 2-8 index the library's global palette (0x2B3EB4); the game's records do not use them.

The blitters are 0x5C018 (1 bpp), 0xE2010 (2 bpp), 0x375FC (4 bpp), 0x7F464 (8 bpp), chosen by
type through RAM 0xA8018654 + 4 x type; the mirrored ones (0x14E414 with r3 != 0) through the
same table + 0x2C. They write the palette colour of every pixel whose index is not the
transparent one, nothing else, so a sprite is exactly its RGB565 pixels plus a mask.

Data tables of the game read by its code:
    0x2AD23A  board shapes: 8 bytes a level, bit 7 of byte r = cell (r, 0) present
    0x2ACFFC  the levels' special cells: 41 records of 14 bytes {u8 level + 1, u8 n, n x (u8 kind,
              col, row)}
    0x30B5B4  the game's six MIDI files, then the sparkle, tile and jewel sprites (pointers)
    0x2B3EB4  the library's global palette (182 RGB565 colours; the game draws fills in 3 and 0x7E)
    0x30B5A4  the game's initialised RAM (0xA80156E0): the random seed 0xD3F1BCDB at power-on
    0x30CD30  the game's font: 766 (code, offset) pairs into 0x30B6D8, glyphs u8 w, u8 h, 1 bpp

Outputs:
    assets/game/game.js       window.E1200_GAME = {sprites: {ADDR: [w, h, ox, oy, b64 565,
                              b64 mask, type, colours]}, tables: {...}}
    assets/game/index.json    every sprite's header
    assets/game/png/ADDR.png  RGBA, for looking at (not used by the app)
"""
import base64, json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, 'assets', 'game')
RUNS = [(0x2AD3E4, 0x2B0C01), (0x2B3641, 0x2B3D9C)]
# RW data initialised from flash 0x30B5A4 into RAM 0xA80156E0 at boot (checked with `peek`)
FONT_TABLE, FONT_COUNT, FONT_DATA = 0x30CD30, 0x2FE, 0x30B6D8
PALETTE, PALETTE_COUNT = 0x2B3EB4, 182   # the library's global palette (0x14E750 copies it to RAM 0xA813895C)
LEVELS = 50                              # level_init (0xF7300) reads 8 bytes a level; 0xE057C stops after 50
SEED = 0x30B5A4                          # the random generator's seed at power-on (RAM 0xA80156E0)
BPP = {9: 1, 10: 2, 11: 4, 12: 8}


def record(d, a):
    """(type, w, h, ox, oy, transparent, palette, pixel offset, size) of the sprite at a, or None."""
    t, w, h = d[a], d[a + 1], d[a + 2]
    if t not in BPP or not w or not h:
        return None
    ox, oy = struct.unpack_from('bb', d, a + 3)
    tr, n = d[a + 5], d[a + 6]
    pal = []
    for i in range(n):
        r, g, b = d[a + 7 + 3 * i:a + 10 + 3 * i]
        pal.append(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3))
    nbytes = (w * h * BPP[t] + 7) // 8
    nbytes += nbytes & 1
    return t, w, h, ox, oy, tr, pal, a + 7 + 3 * n, 7 + 3 * n + nbytes


def decode(d, a):
    t, w, h, ox, oy, tr, pal, off, size = record(d, a)
    bpp = BPP[t]
    px, mask = [], []
    for i in range(w * h):
        bit = i * bpp
        v = (d[off + (bit >> 3)] >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1)
        if tr and v == 0:
            px.append(0)
            mask.append(0)
        else:
            px.append(pal[v] if v < len(pal) else 0)
            mask.append(1)
    return w, h, ox, oy, px, mask


def walk(d):
    out = []
    for lo, hi in RUNS:
        a = lo
        while a < hi:
            r = record(d, a)
            if r is None:
                break
            out.append(a)
            a += r[-1]
    return out


def font(d):
    """The game's own font (RW data, copied to RAM 0xA8016E6C / 0xA8015814 at boot from these
    flash addresses): {code: [w, h, b64 bits]}, bits 1 bpp most significant first, rows
    continuous (0x4B7F0 draws w x h, 0x14E490 advances w + 1)."""
    out = {}
    for i in range(FONT_COUNT):
        code, off = struct.unpack_from('<II', d, FONT_TABLE + 8 * i)
        g = FONT_DATA + off
        w, h = d[g], d[g + 1]
        out[code] = [w, h, base64.b64encode(d[g + 2:g + 2 + (w * h + 7) // 8]).decode()]
    return out


def tables(d):
    shapes = [list(d[0x2AD23A + 8 * i:0x2AD23A + 8 * i + 8]) for i in range(LEVELS)]
    specials = []
    for i in range(0, 0x23E, 14):
        r = d[0x2ACFFC + i:0x2ACFFC + i + 14]
        specials.append(list(r[:2 + 3 * r[1]]))
    ptrs = list(struct.unpack_from('<40I', d, 0x30B5B4))
    return {'shapes': shapes, 'specials': specials, 'table30b5b4': ['%x' % p for p in ptrs],
            'palette': list(struct.unpack_from('<%dH' % PALETTE_COUNT, d, PALETTE)),
            'seed': struct.unpack_from('<I', d, SEED)[0], 'font': font(d)}


def widen(v):
    r, g, b = (v >> 11) & 31, (v >> 5) & 63, v & 31
    return (r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)


def main():
    d = hle.cla()
    addrs = walk(d)
    os.makedirs(os.path.join(OUT, 'png'), exist_ok=True)
    from PIL import Image
    sprites, index = {}, {}
    for a in addrs:
        w, h, ox, oy, px, mask = decode(d, a)
        name = '%06x' % a
        bits = bytearray((len(mask) + 7) // 8)
        for i, m in enumerate(mask):
            if m:
                bits[i >> 3] |= 0x80 >> (i & 7)
        sprites[name] = [w, h, ox, oy, base64.b64encode(struct.pack('<%dH' % len(px), *px)).decode(),
                         base64.b64encode(bytes(bits)).decode(), d[a], d[a + 6]]
        index[name] = {'type': d[a], 'w': w, 'h': h, 'ox': ox, 'oy': oy, 'colours': d[a + 6]}
        im = Image.new('RGBA', (w, h))
        im.putdata([widen(v) + (255 if m else 0,) for v, m in zip(px, mask)])
        im.save(os.path.join(OUT, 'png', name + '.png'))
    if sys.argv[1:] == ['sheet']:
        cols, cell = 8, 140
        rows = (len(addrs) + cols - 1) // cols
        sheet = Image.new('RGBA', (cols * cell, rows * cell), (60, 60, 60, 255))
        from PIL import ImageDraw
        dr = ImageDraw.Draw(sheet)
        for k, a in enumerate(addrs):
            im = Image.open(os.path.join(OUT, 'png', '%06x.png' % a))
            x, y = (k % cols) * cell, (k // cols) * cell
            sheet.alpha_composite(im, (x + 2, y + 10))
            dr.text((x + 2, y), '%06x %dx%d' % (a, im.width, im.height), fill=(255, 255, 0, 255))
        os.makedirs(os.path.join(REPO, 'scratch'), exist_ok=True)
        sheet.save(os.path.join(REPO, 'scratch', 'game-sprites.png'))
    js = 'window.E1200_GAME = ' + json.dumps({'sprites': sprites, 'tables': tables(d)}, separators=(',', ':')) + ';\n'
    open(os.path.join(OUT, 'game.js'), 'w').write(
        '// Super Jewel Quest\'s sprites and tables, decoded from the firmware by tools/fw/game.py\n' + js)
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), indent=1, sort_keys=True)
    print('%d sprites -> %s (%d KB)' % (len(addrs), OUT, len(js) // 1024))


if __name__ == '__main__':
    main()
