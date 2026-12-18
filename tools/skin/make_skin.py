#!/usr/bin/env python3
"""Make the phone's photo for the page (assets/device/phone.webp) from a product photo on white.

    python3 tools/skin/make_skin.py PHOTO.jpg

The phone is cut out of the white background: white joined to the photo's border is
transparent, and the edge pixels are unmixed from the white with an anti-aliased alpha. The
photo is stretched upright so its LCD is square, as the 128 x 128 panel is. The LCD is painted
black: the page draws the phone's own screen there. Prints the LCD's box in the output's pixels,
for app/src/device/layout.ts.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

# the LCD in the source photo (997 x 2218), at half intensity of its blue edge
LCD_SRC = (195.5, 366.5, 788.5, 949.5)
LCD_RADIUS = 8          # its rounded corners, in source pixels
SHADOW_FROM = 2213      # the photo's last rows: the grey of the surface under the phone

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'device' / 'phone.webp'


def main(src):
    im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
    h, w, _ = im.shape

    # the background: near-white joined to the border
    white = im.min(axis=2) >= 236
    lab, _ = ndimage.label(white)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg = np.isin(lab, edge[edge > 0])
    bg[SHADOW_FROM:] = True
    fg = ~bg

    # anti-aliased alpha: the phone's outer two pixels are its colour mixed with the white. Each
    # takes the colour of the nearest pixel further in, and its alpha is how far it is from white
    # towards that colour; then it is unmixed from the white, so no halo stays.
    band = fg & ndimage.binary_dilation(bg, iterations=2)
    inner = fg & ~band
    _, (iy, ix) = ndimage.distance_transform_edt(~inner, return_indices=True)
    lum = im @ np.array([0.299, 0.587, 0.114], np.float32)
    lum_in = lum[iy, ix]
    a = np.where(inner, 1.0, 0.0).astype(np.float32)
    a[band] = np.clip((255 - lum[band]) / np.maximum(255 - lum_in[band], 1), 0, 1)
    a[a < 0.03] = 0
    k = np.clip(a, 0.1, 1)[..., None]
    rgb = np.where(band[..., None], np.clip((im - (1 - k) * 255) / k, 0, 255), im)
    rgba = np.dstack([rgb, a * 255]).astype(np.uint8)

    # crop to the phone
    ys, xs = np.nonzero(a > 0)
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    rgba = rgba[y0:y1, x0:x1]
    lx0, ly0, lx1, ly1 = LCD_SRC[0] - x0, LCD_SRC[1] - y0, LCD_SRC[2] - x0, LCD_SRC[3] - y0

    # stretch upright so the LCD is square
    sy = (lx1 - lx0) / (ly1 - ly0)
    out = Image.fromarray(rgba)
    # resize premultiplied, so transparent pixels' colours do not bleed into the edge
    pm = np.asarray(out).astype(np.float32)
    pm[..., :3] *= pm[..., 3:] / 255
    nh = round(out.height * sy)
    chans = [Image.fromarray(pm[..., i]).resize((out.width, nh), Image.LANCZOS) for i in range(4)]
    pm = np.dstack([np.asarray(c) for c in chans])
    al = np.clip(pm[..., 3:], 0, 255)
    pm[..., :3] = np.where(al > 0, pm[..., :3] * 255 / np.maximum(al, 1e-3), 0)
    out = Image.fromarray(np.clip(np.dstack([pm[..., :3], al]), 0, 255).astype(np.uint8))
    ly0, ly1 = ly0 * nh / rgba.shape[0], ly1 * nh / rgba.shape[0]

    # the LCD black, a little past its edge
    d = ImageDraw.Draw(out)
    m = 1.5
    d.rounded_rectangle((lx0 - m, ly0 - m, lx1 + m, ly1 + m), radius=LCD_RADIUS + m, fill=(0, 0, 0, 255))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    out.save(OUT, 'WEBP', quality=92, method=6)
    print('%s: %d x %d' % (OUT, out.width, out.height))
    print('LCD x %.2f y %.2f size %.2f (%.2f tall), radius %.2f' % (lx0, ly0, lx1 - lx0, ly1 - ly0, LCD_RADIUS))
    print('crop from source: x %d y %d, stretch %.5f' % (x0, y0, sy))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
