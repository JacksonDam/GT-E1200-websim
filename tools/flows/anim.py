#!/usr/bin/env python3
"""Compare the frames of a `frames start NAME` / `frames stop` capture on both sides.

    python3 tools/flows/anim.py FLOW NAME [--strip N]

Loads shots/frames/hle/FLOW-NAME.raw and shots/frames/web/FLOW-NAME.raw (raw 128x128 RGB with a
.txt of "<index> <ns>" lines; both in the phone's own time, ms since power-on, so no alignment
is needed). Identical frames in a row are collapsed first (the firmware repaints unchanged
screens: the power-on logo is sent 46 times). For every distinct genuine frame it finds the web
frame with the same picture and prints both times: the same picture at the same time is a match.

Also writes shots/frames/FLOW-NAME.strip.png: genuine frames (top) over their web match.
"""
import os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
W = H = 128


def load(path):
    data = np.fromfile(path, np.uint8)
    n = data.size // (W * H * 3)
    frames = data[:n * W * H * 3].reshape(n, H, W, 3)
    times = [int(line.split()[1]) / 1e6 for line in open(path + '.txt')]
    return frames, np.array(times[:n])


def dedupe(frames, times):
    keep = [0] if len(frames) else []
    for i in range(1, len(frames)):
        if not np.array_equal(frames[i], frames[keep[-1]]):
            keep.append(i)
    return frames[keep], times[keep]


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        print(__doc__)
        return
    flow, name = args[0], args[1]
    nstrip = int(args[args.index('--strip') + 1]) if '--strip' in args else 12
    base = os.path.join(REPO, 'shots', 'frames')
    rf, rt = dedupe(*load(os.path.join(base, 'hle', '%s-%s.raw' % (flow, name))))
    wf, wt = dedupe(*load(os.path.join(base, 'web', '%s-%s.raw' % (flow, name))))
    print('%s %s: genuine %d distinct frames, web %d' % (flow, name, len(rf), len(wf)))
    print('%5s %10s  %5s %10s %8s  %s' % ('hle#', 'hle ms', 'web#', 'web ms', 'diff ms', 'pixels > 8'))
    pairs, j, worst = [], 0, 0
    for i in range(len(rf)):
        best = None
        for k in range(j, len(wf)):
            d = int((np.abs(rf[i].astype(int) - wf[k].astype(int)).max(axis=2) > 8).sum())
            if best is None or d < best[1]:
                best = (k, d)
            if d == 0:
                break
        k, d = best
        dt = wt[k] - rt[i]
        if d == 0:
            worst = max(worst, abs(dt))
            j = k + 1
        pairs.append((i, k))
        print('%5d %10.1f  %5d %10.1f %+8.1f  %d' % (i, rt[i], k, wt[k], dt, d))
    print('worst time difference over exact matches: %.1f ms' % worst)
    sel = pairs[::max(1, len(pairs) // nstrip)][:nstrip]
    top = np.concatenate([rf[i] for i, _ in sel], axis=1)
    bot = np.concatenate([wf[k] for _, k in sel], axis=1)
    out = os.path.join(base, '%s-%s.strip.png' % (flow, name))
    Image.fromarray(np.concatenate([top, bot], axis=0)).save(out)
    print('strip:', out)


if __name__ == '__main__':
    main()
