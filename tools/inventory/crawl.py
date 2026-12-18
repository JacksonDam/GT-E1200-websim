"""Crawl a menu tree of the real firmware by keys, depth first, from a fresh boot.

    python3 crawl.py NAME DEPTH KEY [KEY...]     e.g. crawl.py settings 3 lsk 9

From the idle screen it presses KEY..., then at every screen:
  - shoots it, waits 3 s and shoots again: a screen that changed by itself (a popup that timed
    out, a blinking cursor, an animation) is recorded as "moving" and not explored further;
  - presses Down until the picture wraps or stops changing: the list's positions;
  - at each position presses OK, and (separately) the left soft key, and explores what opens;
  - goes back with the right soft key; if the picture is not the one it left, it reboots the
    phone and replays the keys (runs are deterministic, a boot takes about half a second).
A picture seen before (anywhere in this crawl) is recorded as a link and not explored again.

Output in scratch/inventory/crawl_NAME/ in this checkout:
  nNNNN.png (1x raw), index.json, tree.txt, sheetN.png (2x tiles, labelled, in tree order).
"""
import hashlib, json, os, shutil, sys
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(HERE)), 'tools', 'fw'))
from hle import Phone  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(HERE)), 'scratch', 'inventory')
KEYWAIT, CHILDWAIT, MOVEWAIT, MAXPOS = 700, 1000, 3000, 40


class Crawler:
    def __init__(self, name, depth, root, extra=(), acts=('ok', 'lsk'), skip=()):
        self.name, self.depth, self.root, self.extra, self.acts = name, depth, list(root), list(extra), acts
        self.skip = [tuple(s) for s in skip]   # key-path prefixes not to enter
        self.dir = os.path.join(OUT, 'crawl_' + name)
        if os.path.exists(self.dir):
            shutil.rmtree(self.dir)
        os.makedirs(self.dir)
        self.ph, self.cur = None, None
        self.nodes, self.seen, self.nshot, self.boots, self.where = [], {}, 0, 0, {}

    # -- the phone ------------------------------------------------------------------------
    def reboot(self):
        if self.ph:
            self.ph.__exit__(None, None, None)
        self.ph = Phone(os.path.join(OUT, 'runs', 'crawl_' + self.name), extra=self.extra)
        self.ph.__enter__()
        self.ph.cmd('sleep 20000')
        self.cur, self.boots = [], self.boots + 1

    def key(self, k, wait=KEYWAIT):
        if ':' in k:                 # NAME:MS = a held key
            n, ms = k.split(':')
            self.ph.cmd('key %s %s' % (n, ms))
        else:
            self.ph.cmd('key ' + k)
        self.ph.cmd('sleep %d' % wait)
        if self.cur is not None:
            self.cur = self.cur + [k]

    def goto(self, path):
        if self.cur is not None and path[:len(self.cur)] == self.cur:
            for k in path[len(self.cur):]:
                self.key(k)
            return
        if os.environ.get('CRAWL_DEBUG'):
            print('reboot: at', self.cur, 'want', path, 'last', getattr(self, 'why', ''))
        self.reboot()
        for k in path:
            self.key(k)

    def back_to(self, ppath, hp):
        """After a back key: where are we? The expected place, a known one, or unknown."""
        hb = self.shot()
        if hb == hp:
            self.cur = list(ppath)
        elif hb in self.where:
            self.cur = list(self.where[hb])
        else:
            self.cur = None
            self.why = 'back gave %s not %s' % (hb, hp)

    def shot(self):
        self.nshot += 1
        p = os.path.join(self.dir, 'tmp%05d.png' % self.nshot)
        self.ph.cmd('shot %s 1 raw' % p)
        im = Image.open(p).convert('RGB')
        h = hashlib.md5(im.tobytes()).hexdigest()[:12]
        q = os.path.join(self.dir, 'img_%s.png' % h)
        if os.path.exists(q):
            os.unlink(p)
        else:
            os.rename(p, q)
        return h

    # -- the crawl ------------------------------------------------------------------------
    def add(self, path, parent, step, h, kind, extra=None):
        n = dict(id=len(self.nodes), path=path, parent=parent, step=step, img=h, kind=kind)
        if extra:
            n.update(extra)
        self.nodes.append(n)
        return n

    def explore(self, path, parent, step, depth):
        h0 = self.shot()
        self.ph.cmd('sleep %d' % MOVEWAIT)
        h1 = self.shot()
        small = False
        if h0 != h1:
            a = Image.open(os.path.join(self.dir, 'img_%s.png' % h0)).convert('RGB')
            b = Image.open(os.path.join(self.dir, 'img_%s.png' % h1)).convert('RGB')
            from PIL import ImageChops
            bb = ImageChops.difference(a, b).getbbox()
            small = bb is not None and bb[3] - bb[1] <= 20 and bb[3] <= 112
        if h0 != h1 and not small:
            self.add(path, parent, step, h0, 'moving', dict(after=h1))
            if h0 not in self.seen:
                self.seen[h0] = len(self.nodes) - 1
            return
        if h0 in self.seen:
            self.add(path, parent, step, h0, 'link', dict(to=self.seen[h0]))
            return
        node = self.add(path, parent, step, h0, 'screen', dict(marquee=h1) if small else None)
        self.seen[h0] = node['id']
        if depth >= self.depth:
            node['kind'] = 'leaf'
            return
        # positions
        pos = [h0]
        for i in range(MAXPOS):
            self.key('down')
            h = self.shot()
            if h == pos[-1]:
                node['end'] = 'stops'
                break
            if h in pos:
                node['end'] = 'wraps' if h == pos[0] else 'wraps to %d' % pos.index(h)
                break
            pos.append(h)
        else:
            node['end'] = 'max'
        node['pos'] = pos
        for i, hp in enumerate(pos):
            self.where.setdefault(hp, list(path) + ['down'] * i)
        if node['end'] == 'wraps':
            self.cur = list(path)
        elif node['end'] == 'stops':
            for i in range(len(pos) - 1):
                self.key('up')
            self.cur = list(path) if self.shot() == h0 else None
        for i, hp in enumerate(pos):
            ppath = path + ['down'] * i
            got = {}
            for act in self.acts:
                if any(tuple(ppath + [act])[:len(s)] == s for s in self.skip):
                    continue
                self.goto(ppath)
                self.key(act, CHILDWAIT)
                hc = self.shot()
                if hc == hp:
                    self.cur = list(ppath)
                    continue
                if hc in got.values():
                    node.setdefault('same', []).append('%d.%s=%s' % (i, act, [a for a, v in got.items() if v == hc][0]))
                    self.key('rsk')
                    self.back_to(ppath, hp)
                    continue
                got[act] = hc
                self.explore(ppath + [act], node['id'], 'd%d.%s' % (i, act), depth + 1)
                if self.cur is not None:
                    self.key('rsk')
                    self.back_to(ppath, hp)
        # one right press, to see a picker or tabs
        self.goto(path)
        self.key('right')
        hr = self.shot()
        if hr != h0:
            node['right'] = hr
            self.key('left')
            self.back_to(path, h0)
        else:
            self.cur = list(path)

    def run(self):
        self.reboot()
        for k in self.root:
            self.key(k)
        self.explore(list(self.root), None, 'root', 0)
        if self.ph:
            self.ph.__exit__(None, None, None)
        self.report()

    # -- output ---------------------------------------------------------------------------
    def report(self):
        kids = {}
        for n in self.nodes:
            kids.setdefault(n['parent'], []).append(n)
        order, lines = [], []

        def walk(n, ind):
            tag = n['kind']
            if n['kind'] == 'link':
                tag += ' -> n%d' % n['to']
            if 'pos' in n:
                tag += ', %d positions (%s)' % (len(n['pos']), n.get('end'))
            if 'marquee' in n:
                tag += ', marquee/cursor'
            if 'right' in n:
                tag += ', right changes it'
            if n.get('same'):
                tag += ', same: ' + ' '.join(n['same'])
            lines.append('%sn%d %s [%s] %s' % ('  ' * ind, n['id'], n['step'], n['img'], tag))
            order.append(n)
            for c in kids.get(n['id'], []):
                walk(c, ind + 1)
        for r in kids.get(None, []):
            walk(r, 0)
        open(os.path.join(self.dir, 'tree.txt'), 'w').write('\n'.join(lines) + '\n')
        json.dump(self.nodes, open(os.path.join(self.dir, 'index.json'), 'w'), indent=1)
        # sheet tiles: each node's picture, its later picture if moving, scrolled positions
        tiles, done = [], set()
        for n in order:
            if n['kind'] == 'link':
                continue
            lab = 'n%d<%s %s' % (n['id'], 'n%d' % n['parent'] if n['parent'] is not None else '-', n['step'])
            if n['img'] not in done:
                tiles.append((n['img'], lab))
                done.add(n['img'])
            if n['kind'] == 'moving' and n['after'] not in done:
                tiles.append((n['after'], 'n%d later' % n['id']))
                done.add(n['after'])
            pos = n.get('pos', [])
            for i, hp in enumerate(pos):
                if i and (i % 4 == 0 or i == len(pos) - 1) and hp not in done:
                    tiles.append((hp, 'n%d pos %d/%d' % (n['id'], i, len(pos))))
                    done.add(hp)
            if 'right' in n and n['right'] not in done:
                tiles.append((n['right'], 'n%d right' % n['id']))
                done.add(n['right'])
        cols, per = 6, 36
        for si in range(0, len(tiles), per):
            chunk = tiles[si:si + per]
            rows = (len(chunk) + cols - 1) // cols
            im = Image.new('RGB', (cols * 256, rows * 270), (40, 40, 40))
            d = ImageDraw.Draw(im)
            for i, (h, lab) in enumerate(chunk):
                t = Image.open(os.path.join(self.dir, 'img_%s.png' % h)).convert('RGB').resize((256, 256), Image.NEAREST)
                x, y = (i % cols) * 256, (i // cols) * 270
                im.paste(t, (x, y + 14))
                d.text((x + 2, y + 1), lab[:42], fill=(255, 255, 0))
            im.save(os.path.join(self.dir, 'sheet%d.png' % (si // per + 1)))
        print('%s: %d nodes, %d pictures, %d sheets, %d boots' % (
            self.name, len(self.nodes), len(done), (len(tiles) + per - 1) // per, self.boots))


if __name__ == '__main__':
    a = sys.argv[1:]
    extra = []
    while a and a[0].startswith('--'):
        if a[0] == '--no-sim':
            extra.append('--no-sim')
        a = a[1:]
    Crawler(a[0], int(a[1]), a[2:], extra=extra).run()
