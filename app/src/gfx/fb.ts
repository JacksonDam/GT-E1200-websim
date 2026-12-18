/**
 * The panel's memory: 128 x 128 RGB565, as the firmware writes it (e1200-hle's LCD model). Every
 * screen is painted here by code, with the firmware's own images and fonts, and the canvas shows
 * it. Colours are RGB565 numbers throughout; rgb() makes one from 8-bit components the way the
 * firmware's 565 values come out (truncation).
 */
export const W = 128, H = 128;

/** The transparent colour of the firmware's images (magenta; tools/fw/images.py). */
export const KEY = 0xf81f;

export function rgb(r: number, g: number, b: number): number {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}

/** 565 -> [r, g, b] 8-bit, widened by bit replication (as e1200-hle shows the panel). */
export function widen(c: number): [number, number, number] {
  const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

export interface Image565 {
  w: number;
  h: number;
  px: Uint16Array;
}

export class Gfx {
  px = new Uint16Array(W * H);
  /** clip rectangle */
  cx0 = 0;
  cy0 = 0;
  cx1 = W;
  cy1 = H;

  clip(x: number, y: number, w: number, h: number) {
    this.cx0 = Math.max(0, x);
    this.cy0 = Math.max(0, y);
    this.cx1 = Math.min(W, x + w);
    this.cy1 = Math.min(H, y + h);
  }

  unclip() {
    this.cx0 = 0;
    this.cy0 = 0;
    this.cx1 = W;
    this.cy1 = H;
  }

  fill(x: number, y: number, w: number, h: number, c: number) {
    const x0 = Math.max(this.cx0, x), y0 = Math.max(this.cy0, y);
    const x1 = Math.min(this.cx1, x + w), y1 = Math.min(this.cy1, y + h);
    for (let yy = y0; yy < y1; yy++) this.px.fill(c, yy * W + x0, yy * W + x1);
  }

  set(x: number, y: number, c: number) {
    if (x >= this.cx0 && x < this.cx1 && y >= this.cy0 && y < this.cy1) this.px[y * W + x] = c;
  }

  /** an image at (x, y); the key colour is skipped unless opaque */
  blit(img: Image565, x: number, y: number, opaque = false) {
    const x0 = Math.max(this.cx0, x), y0 = Math.max(this.cy0, y);
    const x1 = Math.min(this.cx1, x + img.w), y1 = Math.min(this.cy1, y + img.h);
    for (let yy = y0; yy < y1; yy++) {
      const src = (yy - y) * img.w - x;
      const dst = yy * W;
      for (let xx = x0; xx < x1; xx++) {
        const c = img.px[src + xx];
        if (opaque || c !== KEY) this.px[dst + xx] = c;
      }
    }
  }

  /** part of an image: (sx, sy, w, h) of img at (x, y) */
  blitPart(img: Image565, sx: number, sy: number, w: number, h: number, x: number, y: number) {
    for (let yy = 0; yy < h; yy++) {
      const ty = y + yy;
      if (ty < this.cy0 || ty >= this.cy1) continue;
      for (let xx = 0; xx < w; xx++) {
        const tx = x + xx;
        if (tx < this.cx0 || tx >= this.cx1) continue;
        const c = img.px[(sy + yy) * img.w + sx + xx];
        if (c !== KEY) this.px[ty * W + tx] = c;
      }
    }
  }

  /** halve every channel: the idle screen's dark band (each 565 channel shifted right once) */
  darken(x: number, y: number, w: number, h: number) {
    const x0 = Math.max(this.cx0, x), y0 = Math.max(this.cy0, y);
    const x1 = Math.min(this.cx1, x + w), y1 = Math.min(this.cy1, y + h);
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) {
        const i = yy * W + xx;
        this.px[i] = (this.px[i] >> 1) & 0x7bef;
      }
  }

  hline(x: number, y: number, w: number, c: number) {
    this.fill(x, y, w, 1, c);
  }

  vline(x: number, y: number, h: number, c: number) {
    this.fill(x, y, 1, h, c);
  }

  rect(x: number, y: number, w: number, h: number, c: number) {
    this.hline(x, y, w, c);
    this.hline(x, y + h - 1, w, c);
    this.vline(x, y, h, c);
    this.vline(x + w - 1, y, h, c);
  }
}
