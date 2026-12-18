#!/usr/bin/env python3
"""Fit Super Jewel Quest's drawing-time model to e1200-hle.

    python3 tools/flows/game_timing.py collect FLOW...   # -> shots/game-timing/FLOW.json
    python3 tools/flows/game_timing.py fit [FLOW...]     # least squares -> the COST table
    python3 tools/flows/game_timing.py show FLOW         # every tick: genuine and modelled

The game's next tick depends on when its timer restarts, i.e. on how long the tick it is
handling takes (app/src/apps/game/screen.ts). `collect` replays a flow on e1200-hle with
E1200_WATCH_MEM on the game's globals 0xA81385C8-0xA81385F8: every tick starts with a read of
the frozen flag (0xDA23C, the first instruction of the tick handler that touches memory) and
ends with the app framework reading the timer's period (0xDB5D8) before restarting it. The same
flow on the web build gives, per tick, what it drew and computed (lib.ts and logic.ts count
it). Ticks pair by order. `fit` finds the cost of each counted thing in ms.
"""
import json, os, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import flow  # noqa: E402

OUT = os.path.join(flow.REPO, 'shots', 'game-timing')
WATCH = '0xa81385c8,0x30'


FINE = {'E1200_PROF': '1', 'E1200_TIME_US': '1'}   # short slices, times to 100 ns (e1200-hle)


def dsp_ticks(path):
    """[(ms, took, note-ons, updates, pcm chunks)] of every DSP tick that took a frame"""
    sys.path.insert(0, os.path.join(flow.REPO, 'tools', 'fw'))
    import sounds
    out = []
    for at, took, shm, _ in sounds.ticks(path):
        if took == 1:
            fr = sounds.frame(shm)
            out.append((at / 1e6, 1, len(fr['notes']), len(fr['ups']), sum(c is not None for c in fr['pcm'])))
        elif took == 2:
            out.append((at / 1e6, 2, 0, 0, 0))
    return out


def hle_ticks(name, f):
    dump = os.path.join(OUT, name + '.dsp')
    env = dict(FINE, E1200_WATCH_MEM=WATCH, E1200_DSP_DUMP=dump)
    os.environ.update(env)
    try:
        with flow.HleSide(name + '-timing', f) as side:
            flow.run(side, name, f, os.path.join(OUT, 'hle', name))
            log = side.ph.log
    finally:
        for k in env:
            del os.environ[k]
    starts, rests = [], []
    for line in open(log):
        m = re.match(r'mem: (read|write)32 (\w+) [<>-]+ (\w+)\s+pc (\w+) lr (\w+) t ([\d.]+)', line)
        if not m:
            continue
        rw, a, v, pc, lr, t = m.groups()
        a, t = int(a, 16), float(t) * 1000
        if a == 0xA81385F4 and rw == 'read' and lr == '000e0531':
            starts.append(t)
        if a == 0xA81385C8 and rw == 'read':
            rests.append(t)
    dsp = dsp_ticks(dump) if os.path.exists(dump) else []
    return starts, rests, dsp


def web_ticks(name, f, starts):
    with flow.WebSide(name, f) as side:
        side.ev('window.__gameStarts = %s; return 1;' % json.dumps(starts))
        flow.run(side, name, f, os.path.join(OUT, 'web', name))
        return side.ev('return window.__game ? window.__game.log : [];')


def collect(names):
    flows = flow.load_flows()
    os.makedirs(OUT, exist_ok=True)
    for name in flow.pick(flows, names):
        f = flows[name]
        starts, rests, dsp = hle_ticks(name, f)
        web = web_ticks(name, f, starts)
        # each start's restart: the first restart after it
        pairs = []
        j = 0
        for s in starts:
            while j < len(rests) and rests[j] < s:
                j += 1
            if j < len(rests):
                pairs.append((s, rests[j]))
        json.dump({'hle': pairs, 'web': web, 'dsp': dsp}, open(os.path.join(OUT, name + '.json'), 'w'))
        print('%-20s hle %d ticks, web %d ticks' % (name, len(pairs), len(web)))


def load(names):
    rows = []
    for n in names:
        d = json.load(open(os.path.join(OUT, n + '.json')))
        for (s, r), w in zip(d['hle'], d['web']):
            rows.append((n, s, r, w))
    return rows


GROUPS = {
    'n1': ['s1n', 's1fn'], 'n2': ['s2n', 's2fn'], 'n4': ['s4n', 's4fn'],
    'c': ['s1c', 's1fc', 's2c', 's2fc', 's4c', 's4fc'],
    'p1': ['s1p', 's1fp'], 'p2': ['s2p', 's2fp'], 'p4': ['s4p', 's4fp'],
    'o': ['s1o', 's1fo', 's2o', 's2fo', 's4o', 's4fo'],
    'r': ['s1r', 's1fr', 's2r', 's2fr', 's4r', 's4fr'],
}


def features(w, keys):
    out = []
    for k in keys:
        if k in GROUPS:
            out.append(sum(w.get(x, 0) for x in GROUPS[k]))
        else:
            out.append(w.get(k, 0))
    return out


KEYS = ['n1', 'n2', 'n4', 'c', 'p1', 'p2', 'p4', 'o', 'r', 'fill', 'fillN', 'glyphs', 'glyphPx', 'glyphOn',
        'clear', 'rand', 'hint', 'hintIt', 'matches', 'fall', 'init', 'load', 'save']


def fit(names, music=False):
    if not names:
        names = [f[:-5] for f in os.listdir(OUT) if f.endswith('.json')]
    rows = [r for r in load(names) if bool(r[3].get('music')) == music]
    keys = [k for k in KEYS if any(features(w, [k])[0] for _, _, _, w in rows)]
    X = np.array([[1.0] + features(w, keys) for _, _, _, w in rows])
    y = np.array([r - s for _, s, r, _ in rows])
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    res = y - X @ coef
    print('%d ticks (music %s); residual |max| %.2f ms, rms %.3f ms' % (
        len(y), music, np.abs(res).max(), np.sqrt((res ** 2).mean())))
    big = np.argsort(-np.abs(res))[:8]
    for i in big:
        n, s, r, w = rows[i]
        print('   worst %-14s start %9.1f  res %+.2f  state %#x mode %d' % (n, s, res[i], w['state'], w['mode']))
    print('restart after the tick starts (ms) = %.4f' % coef[0])
    for k, c in zip(keys, coef[1:]):
        print('  %-10s %.6f' % (k, c))
    return dict(zip(['base'] + keys, coef))


def show(name):
    rows = load([name])
    for i, (n, s, r, w) in enumerate(rows):
        print('%4d  start %10.1f  hle %6.2f  web %6.2f  (web start %10.1f) mode %d state %#x' % (
            i, s, r - s, w.get('p', 0), w['t'], w['mode'], w['state']))


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a:
        print(__doc__)
    elif a[0] == 'collect':
        collect(a[1:])
    elif a[0] == 'fit':
        fit([x for x in a[1:] if x != '--music'], '--music' in a)
    elif a[0] == 'show':
        show(a[1])
