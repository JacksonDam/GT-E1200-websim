"""Shared helpers for the inventory walks.

    from common import walk
    with walk('menu') as w:          # fresh phone, booted to the idle screen
        w.k('lsk'); w.shot('menu')   # key + settle, then a 3x raw shot named NN_menu.png
        w.sheet()                    # contact sheet of this walk's shots (sheet.png)

Shots go to scratch/inventory/<walk>/ in this checkout, run folders to .../runs/<walk>.
"""
import os, sys, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(HERE)), 'tools', 'fw'))
from hle import Phone  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(HERE)), 'scratch', 'inventory')


class Walk:
    def __init__(self, name, extra=(), boot=True, rtc=None, secs=300):
        self.name = name
        self.dir = os.path.join(OUT, name)
        if os.path.exists(self.dir):
            shutil.rmtree(self.dir)
        os.makedirs(self.dir)
        kw = dict(extra=list(extra), secs=secs)
        if rtc:
            kw['rtc'] = rtc
        self.ph = Phone(os.path.join(OUT, 'runs', name), **kw)
        self.boot = boot
        self.n = 0
        self.names = []

    def __enter__(self):
        self.ph.__enter__()
        if self.boot:
            self.cmd('sleep 20000')
        return self

    def __exit__(self, *a):
        self.ph.__exit__(*a)

    def cmd(self, line):
        return self.ph.cmd(line)

    def k(self, *keys, wait=700, hold=None):
        """Press keys in turn, each followed by `wait` ms of emulated time."""
        for key in keys:
            if hold:
                self.cmd('key %s %d' % (key, hold))
            else:
                self.cmd('key %s' % key)
            self.cmd('sleep %d' % wait)

    def sleep(self, ms):
        self.cmd('sleep %d' % ms)

    def no_autolock(self):
        """Settings > Phone > Keypad auto-lock > Off, so long waits do not lock the keypad
        (the default is On: the keypad locks when the backlight goes out). Lists remember
        their last position, so this goes by the digit shortcuts."""
        self.k('lsk', '9', '4', '3', wait=900)  # Keypad auto-lock: On (ticked) / Off, cursor on Off
        self.k('lsk', wait=2500)                # Save
        self.k('end', wait=900)

    def typ(self, keys, wait=150, settle=1200):
        """Type keys quickly (multi-tap needs short gaps), then let the letter commit."""
        for k in keys:
            self.k(k, wait=wait)
        self.sleep(settle)

    def shot(self, label, scale=3):
        self.n += 1
        p = os.path.join(self.dir, '%03d_%s.png' % (self.n, label))
        self.cmd('shot %s %d raw' % (p, scale))
        self.names.append(p)
        return p

    def sheet(self, cols=6, per=36, scale=1):
        """Contact sheets of the shots (1x tiles with labels), sheet1.png, sheet2.png..."""
        from PIL import Image, ImageDraw
        out = []
        for si in range(0, len(self.names), per):
            chunk = self.names[si:si + per]
            rows = (len(chunk) + cols - 1) // cols
            tw, th = 128 * 2, 128 * 2 + 14
            im = Image.new('RGB', (cols * tw, rows * th), (40, 40, 40))
            d = ImageDraw.Draw(im)
            for i, p in enumerate(chunk):
                t = Image.open(p).convert('RGB').resize((256, 256), Image.NEAREST)
                x, y = (i % cols) * tw, (i // cols) * th
                im.paste(t, (x, y + 14))
                d.text((x + 2, y + 1), os.path.basename(p)[:-4][:40], fill=(255, 255, 0))
            q = os.path.join(self.dir, 'sheet%d.png' % (si // per + 1))
            im.save(q)
            out.append(q)
        return out


def walk(name, **kw):
    return Walk(name, **kw)
