#!/usr/bin/env python3
"""Decode every image in the firmware with the firmware's own decoder -> assets/img/.

    python3 tools/fw/ramsnap.py      # once: the RAM the decoder's tables live in
    python3 tools/fw/images.py       # -> assets/img/{cla,tfi}/... .png + assets/img/index.json

The images are IFEG ("IFEG", u16 w, u16 h, 01 00 00 65, u32 length, then a compressed stream;
the codec is a block transform coder in ARM code at 0x8A6C-0xCF00). Rather than re-implement
it, this runs the firmware's own entry points under unicorn (tools/fw/guest.py):
    0x8900(ctx)          init
    0x8910(src, &w, &h)  header: checks "IFEG", returns w and h
    0xCE24(src, dst)     decode: w*h RGB565 pixels into dst, returns the bytes consumed
(the call sequence of the firmware's own wrapper at 0x1346A0). The output is therefore exactly
the phone's pixels.

Sources:
- the .cla: 300 IFEG blocks (by address: assets/img/cla/XXXXXX.png). Two more "IFEG" words at
  0x98C4 and 0xCF08 are the decoder's own literal pools, not images.
- the .tfi: every .ifg file of partition "a" (tools/fw/tfs.py), by path.

Transparency: the decoder has none. Drawn images treat magenta (RGB565 0xF81F) as transparent:
the menu's focus icon over its focus background and the status icons over the wallpaper match
the phone exactly only with that key, and black outlines are drawn. The PNGs keep
the key colour; the web's blitter applies it.

Outputs:
- assets/img/<name>.png: RGB888 widened from RGB565 by bit replication, as the panel shows them
  (for looking at; not used by the app)
- assets/img/index.json: {name: {w, h, src, bytes}}, src "cla:0xADDR" or the /a/ path
- assets/img/images.js: window.E1200_IMAGES = {name: [w, h, base64 of little-endian RGB565]},
  a plain script because a file:// page can neither fetch nor read back a PNG's pixels
"""
import json, os, re, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle, tfs
from guest import Guest

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, 'assets', 'img')
DECODER_POOLS = {0x98C4, 0xCF08}


def widen(px):
    """RGB565 words -> RGB888 bytes, as e1200-hle's panel (bit replication)."""
    out = bytearray(len(px) * 3)
    for i, v in enumerate(px):
        r, g, b = (v >> 11) & 31, (v >> 5) & 63, v & 31
        out[3 * i] = (r << 3) | (r >> 2)
        out[3 * i + 1] = (g << 2) | (g >> 4)
        out[3 * i + 2] = (b << 3) | (b >> 2)
    return bytes(out)


class Decoder:
    def __init__(self):
        self.g = Guest()

    def decode(self, blob):
        """blob starts with an IFEG header; returns (w, h, [rgb565...], bytes consumed)."""
        g = self.g
        g.reset_heap()
        w, h = struct.unpack_from('<HH', blob, 4)
        src = g.alloc(len(blob) + 64)
        g.write(src, blob)
        ctx = g.alloc(64)
        g.call(0x8900, ctx)
        wp, hp = g.alloc(4), g.alloc(4)
        if g.call(0x8910, src, wp, hp) != 0:
            raise ValueError('not IFEG')
        dst = g.alloc(w * h * 2 + 64)
        n = g.call(0xCE24, src, dst)
        if n >= 0x80000000:
            raise ValueError('decoder error %d' % (n - (1 << 32)))
        px = struct.unpack('<%dH' % (w * h), g.read(dst, w * h * 2))
        return w, h, px, n


def all_images():
    """Yield (name, src, blob) for every image in the firmware."""
    d = hle.cla()
    for m in re.finditer(b'IFEG', d):
        a = m.start()
        if a in DECODER_POOLS:
            continue
        yield 'cla/%06x' % a, 'cla:0x%06x' % a, d[a:a + 0x40000]
    t = hle.tfi()
    for e in tfs.files():
        b = tfs.data(e, t)
        if b[:4] == b'IFEG':
            yield 'tfi' + e['path'][2:].rsplit('.', 1)[0], e['path'], b


def main():
    from PIL import Image
    dec = Decoder()
    import base64
    index, packed = {}, {}
    for name, src, blob in all_images():
        w, h, px, n = dec.decode(blob)
        packed[name] = [w, h, base64.b64encode(struct.pack('<%dH' % len(px), *px)).decode()]
        path = os.path.join(OUT, name + '.png')
        os.makedirs(os.path.dirname(path), exist_ok=True)
        Image.frombytes('RGB', (w, h), widen(px)).save(path)
        index[name] = dict(w=w, h=h, src=src, bytes=n)
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump(index, f, indent=1, sort_keys=True)
    with open(os.path.join(OUT, 'images.js'), 'w') as f:
        f.write("/* Decoded from E1200XPLD1 by tools/fw/images.py. Samsung's art: local use only. */\n")
        f.write('window.E1200_IMAGES = ')
        json.dump(packed, f, separators=(',', ':'), sort_keys=True)
        f.write(';\n')
    print('%d images -> %s' % (len(index), OUT))


if __name__ == '__main__':
    main()
