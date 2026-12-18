#!/usr/bin/env python3
"""Snapshot the phone's RAM after power-on, for running the firmware's own decoders off-line.

    python3 tools/fw/ramsnap.py            # -> scratch/fw/ram.bin (4 MB at 0xA0000000), dtcm.bin

The image decoder (0xce24) keeps its tables in initialised RAM (0xA801E7C4...), which the boot
fills in; tools/fw/images.py runs that decoder under unicorn on top of this snapshot. Read with
e1200-hle's `peek` (256 bytes per command), 20 s after power-on, on a fresh run folder.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hle import Phone, TMP

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, 'scratch', 'fw')


def dump(ph, base, size):
    out = bytearray()
    for a in range(base, base + size, 256):
        out += bytes.fromhex(ph.cmd('peek 0x%x 256' % a))
    return bytes(out)


def main():
    os.makedirs(OUT, exist_ok=True)
    with Phone(os.path.join(TMP, 'runs', 'ramsnap')) as ph:
        ph.cmd('sleep 20000')
        ram = dump(ph, 0xA0000000, 0x400000)
        dtcm = dump(ph, 0x1F000000, 0x10000)
    open(os.path.join(OUT, 'ram.bin'), 'wb').write(ram)
    open(os.path.join(OUT, 'dtcm.bin'), 'wb').write(dtcm)
    print('ram.bin %d bytes, dtcm.bin %d bytes in %s' % (len(ram), len(dtcm), OUT))


if __name__ == '__main__':
    main()
