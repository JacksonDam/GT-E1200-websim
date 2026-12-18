#!/usr/bin/env python3
"""Plan the moves of a Super Jewel Quest level for a flow, by playing the web build.

    python3 tools/flows/game_plan.py FLOW OUT.txt [--moves N] [--hammer K]

Runs the flow FLOW's steps on the web build (flow mode: the phone's time moves only when told),
then plays from the board it reaches: at every turn it reads the game's state
(window.__game, flow mode only), picks the swap that turns the most brown cells gold (ties: the
lowest, then the leftmost), walks the cursor there, picks the jewel and swaps it, and waits for
the board to settle. Every key and wait goes into OUT.txt as flow steps, which a flow appends to
FLOW's steps (tools/flows/defs/game.py) and replays on both sides. The random seed starts from the
firmware's own value at power-on, so the boards are the same on e1200-hle as long as the port is
faithful; a capture that leaves the plan is a bug to find.

`--hammer K`: the K-th turn breaks a brown cell with a hammer (key 7, OK) instead of a swap.
"""
import json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ['GAME_NOPLAN'] = '1'
import flow  # noqa: E402

MARGIN = 500

STATE_JS = '''
const s = window.__game; if (!s) return null; const g = s.game, r = g.r;
return {state: r.state, cur: [g.curRow, g.curCol], sel: g.selected, hammers: g.hammers,
        jewel: Array.from(r.jewel), cells: Array.from(r.cellState), level: g.level, mode: g.mode,
        t: window.__e1200.state().t};
'''


def triples(b, cells):
    """cells (indexes) in a three in a row on board b"""
    out = set()
    for r in range(8):
        for c in range(8):
            j = b[r * 8 + c]
            if not j:
                continue
            if c >= 2 and b[r * 8 + c - 1] == j and b[r * 8 + c - 2] == j:
                out |= {r * 8 + c, r * 8 + c - 1, r * 8 + c - 2}
            if r >= 2 and b[(r - 1) * 8 + c] == j and b[(r - 2) * 8 + c] == j:
                out |= {r * 8 + c, (r - 1) * 8 + c, (r - 2) * 8 + c}
    return out


def playable(cells, r, c):
    return 0 <= r < 8 and 0 <= c < 8 and cells[r * 8 + c] not in (0, 3, 4)


def best_move(st):
    b, cells = st['jewel'], st['cells']
    best = None
    for r in range(7, -1, -1):
        for c in range(8):
            if not playable(cells, r, c) or not b[r * 8 + c]:
                continue
            for d, (dr, dc) in (('right', (0, 1)), ('down', (1, 0)), ('left', (0, -1)), ('up', (-1, 0))):
                r2, c2 = r + dr, c + dc
                if not playable(cells, r2, c2):
                    continue
                nb = list(b)
                nb[r * 8 + c], nb[r2 * 8 + c2] = nb[r2 * 8 + c2], nb[r * 8 + c]
                m = triples(nb, cells)
                if not m:
                    continue
                score = sum(1 for i in m if cells[i] == 1)
                if best is None or score > best[0]:
                    best = (score, r, c, d)
    return best


class Planner:
    def __init__(self, name):
        flows = flow.load_flows()
        self.f = flows[name]
        self.steps = []
        self.side = flow.WebSide(name, self.f)

    def st(self):
        return self.side.ev(STATE_JS)

    def key(self, k):
        self.side.key('key', [k])
        self.steps.append('key %s' % k)

    def sleep(self, ms):
        self.side.sleep(ms)
        self.steps.append('sleep %d' % ms)

    def settle(self, limit=20000):
        """wait in 100 ms steps until the board takes keys again (state 2)"""
        waited = 0
        while waited < limit:
            st = self.st()
            if st['state'] in (2,) and waited >= 300:
                return st
            if st['state'] in (0xd, 0x12, 0xf):
                return st
            self.side.sleep(100)
            waited += 100
        raise SystemExit('the board did not settle: %s' % self.st())

    def walk(self, r, c):
        """cursor keys to (r, c), reading back after each (absent cells are skipped by the game)"""
        for _ in range(40):
            st = self.st()
            cr, cc = st['cur']
            if (cr, cc) == (r, c):
                return
            if cc != c:
                self.key('right' if (c - cc) % 8 <= 4 else 'left')
            else:
                self.key('down' if (r - cr) % 8 <= 4 else 'up')
        raise SystemExit('cursor did not reach %d,%d' % (r, c))

    def run(self, moves, hammer_turn=None):
        with self.side:
            for verb, args in flow.expand(self.f['steps'], 'web'):
                if verb == 'key':
                    self.side.key(verb, args)
                elif verb == 'sleep':
                    self.side.sleep(int(args[0]))
                elif verb in ('down', 'up'):
                    self.side.key(verb, args)
                elif verb == 'light':
                    for _ in range(0, int(args[0]), int(args[1]) if len(args) > 1 else 10):
                        self.side.sleep(int(args[1]) if len(args) > 1 else 10)
                elif verb in ('shot', 'frames', 'record'):
                    pass
                else:
                    raise SystemExit('plan: step %s not supported' % verb)
            st = self.settle()
            pending = 0
            for turn in range(moves):
                if st['state'] != 2:
                    break
                if hammer_turn is not None and turn == hammer_turn and st['hammers'] > 0:
                    target = next(i for i in range(63, -1, -1) if st['cells'][i] == 1 and st['jewel'][i])
                    self.walk(target // 8, target % 8)
                    self.key('7')
                    self.key('ok')
                else:
                    mv = best_move(st)
                    if not mv:
                        break
                    _, r, c, d = mv
                    self.walk(r, c)
                    self.key('ok')
                    self.key(d)
                t0 = self.st()['t']
                st = self.settle()
                ms = int(round((st['t'] - t0) / 100.0)) * 100
                self.steps.append('sleep %d' % ms)
                # a margin: e1200-hle's ticks may run a little behind the web's
                self.sleep(MARGIN)
                self.steps.append('shot turn%02d' % (turn + 1))
                if st['state'] != 2:
                    break
        return st


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        print(__doc__)
        return
    name, out = args[0], args[1]
    moves = int(args[args.index('--moves') + 1]) if '--moves' in args else 200
    hammer = int(args[args.index('--hammer') + 1]) if '--hammer' in args else None
    p = Planner(name)
    st = p.run(moves, hammer)
    # merge consecutive sleeps
    merged = []
    for s in p.steps:
        if s.startswith('sleep') and merged and merged[-1].startswith('sleep'):
            merged[-1] = 'sleep %d' % (int(merged[-1].split()[1]) + int(s.split()[1]))
        else:
            merged.append(s)
    open(out, 'w').write('\n'.join(merged) + '\n')
    print('%d steps -> %s; ends in state %#x, level %d, cells left %d' % (
        len(merged), out, st['state'], st['level'], sum(1 for x in st['cells'] if x == 1)))


if __name__ == '__main__':
    main()
