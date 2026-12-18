#!/usr/bin/env python3
"""Contact sheet of a flow's shots at 2x: python3 tools/flows/sheet.py FLOW [hle|web] -> shots/sheets/FLOW-SIDE.png"""
import glob, os, sys
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
flow = sys.argv[1]
side = sys.argv[2] if len(sys.argv) > 2 else 'hle'
d = os.path.join(REPO, 'refs', 'hle', flow) if side == 'hle' else os.path.join(REPO, 'shots', 'flows', flow)
fs = sorted(glob.glob(os.path.join(d, '*.png')))
cols = min(6, len(fs))
rows = (len(fs) + cols - 1) // cols
im = Image.new('RGB', (cols * 266, rows * 276), (40, 40, 40))
dr = ImageDraw.Draw(im)
for i, f in enumerate(fs):
    x, y = (i % cols) * 266, (i // cols) * 276
    im.paste(Image.open(f).convert('RGB').resize((256, 256), Image.NEAREST), (x + 5, y + 2))
    dr.text((x + 5, y + 260), os.path.basename(f)[:-4], fill=(230, 230, 230))
out = os.path.join(REPO, 'shots', 'sheets')
os.makedirs(out, exist_ok=True)
im.save(os.path.join(out, '%s-%s.png' % (flow, side)))
print(os.path.join(out, '%s-%s.png' % (flow, side)))
