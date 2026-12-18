#!/usr/bin/env python3
"""Which firmware images appear, exactly, in a screenshot (magenta = transparent)?

    python3 tools/fw/whereimg.py SHOT.png [NAME-PATTERN ...] [--box X,Y,W,H] [--min N]

Prints every image (assets/img/index.json) found pixel for pixel at some position, with the
number of opaque pixels it covers. Use --box to look only where you expect it (much faster). Images of a single colour are skipped.
"""
import json, os, sys
import numpy as np
from PIL import Image
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
A = os.path.join(REPO, 'assets', 'img')


def main():
    args = sys.argv[1:]
    box, minpx = None, 6
    if '--box' in args:
        i = args.index('--box'); box = tuple(int(v) for v in args[i + 1].split(',')); del args[i:i + 2]
    if '--min' in args:
        i = args.index('--min'); minpx = int(args[i + 1]); del args[i:i + 2]
    shot, pats = args[0], args[1:]
    S = np.asarray(Image.open(shot).convert('RGB')).astype(np.int32)
    Q = (S[..., 0] << 16) | (S[..., 1] << 8) | S[..., 2]
    idx = json.load(open(os.path.join(A, 'index.json')))
    for k in sorted(idx):
        if pats and not any(p in k for p in pats):
            continue
        px = np.asarray(Image.open(os.path.join(A, k + '.png')).convert('RGB')).astype(np.int32)
        h, w, _ = px.shape
        P = (px[..., 0] << 16) | (px[..., 1] << 8) | px[..., 2]
        op = P != 0xFF00FF
        if op.sum() < minpx or h > 128 or w > 128:
            continue
        if len(np.unique(P[op])) < 2:
            continue   # one colour only: it would match anywhere that colour is

        x0, y0, x1, y1 = (0, 0, 129 - w, 129 - h) if not box else (box[0], box[1], box[0] + box[2] - w + 1, box[1] + box[3] - h + 1)
        for y in range(max(0, y0), min(129 - h, y1)):
            for x in range(max(0, x0), min(129 - w, x1)):
                if (Q[y:y + h, x:x + w][op] == P[op]).all():
                    print('%-48s %3dx%-3d at (%d, %d)  %d opaque px' % (k, w, h, x, y, op.sum()))


if __name__ == '__main__':
    main()
