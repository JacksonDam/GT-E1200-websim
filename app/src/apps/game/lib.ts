/**
 * Super Jewel Quest's own little graphics library (firmware 0x14E3A0-0x14E750 and the blitters it
 * picks by sprite type), on the game's own 128 x 128 buffer. The game draws into that buffer at
 * every tick and the MMI sends the whole buffer to the panel (0x2FA18), so the buffer keeps what
 * a tick does not redraw, as the firmware's does.
 *
 * The sprites, the font, the palette and the level tables are window.E1200_GAME, decoded from the
 * firmware by tools/fw/game.py (its docstring has the formats).
 *
 * Every operation also adds its cost to `cost` (emulated instructions, a model fitted to the
 * frame times e1200-hle records: screen.ts), because the game's frames come when its drawing is
 * done and its timer restarts after it.
 */
declare global {
  interface Window {
    E1200_GAME: {
      sprites: Record<string, [number, number, number, number, string, string, number, number]>;
      tables: {
        shapes: number[][];
        specials: number[][];
        palette: number[];
        seed: number;
        font: Record<string, [number, number, string]>;
      };
    };
  }
}

export interface Sprite {
  w: number;
  h: number;
  ox: number;
  oy: number;
  px: Uint16Array;
  mask: Uint8Array;
  opaque: number;   // pixels written when drawn whole
  bpp: number;
  colours: number;
}

const sprites = new Map<number, Sprite>();

function bytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** a sprite by its record's address in the .cla (assets/game/index.json lists them) */
export function sprite(addr: number): Sprite {
  let s = sprites.get(addr);
  if (s) return s;
  const e = window.E1200_GAME.sprites[addr.toString(16).padStart(6, '0')];
  if (!e) throw new Error('game: no sprite ' + addr.toString(16));
  const [w, h, ox, oy, p64, m64, type, colours] = e;
  const pb = bytes(p64), mb = bytes(m64);
  const px = new Uint16Array(w * h), mask = new Uint8Array(w * h);
  let opaque = 0;
  for (let i = 0; i < w * h; i++) {
    px[i] = pb[2 * i] | (pb[2 * i + 1] << 8);
    mask[i] = (mb[i >> 3] >> (7 - (i & 7))) & 1;
    opaque += mask[i];
  }
  s = { w, h, ox, oy, px, mask, opaque, bpp: ({ 9: 1, 10: 2, 11: 4, 12: 8 } as Record<number, number>)[type] ?? 4, colours };
  sprites.set(addr, s);
  return s;
}

export function tables() {
  return window.E1200_GAME.tables;
}

interface Glyph {
  w: number;
  h: number;
  bits: Uint8Array;
  on: number;
}
const glyphs = new Map<number, Glyph | null>();

function glyph(code: number): Glyph | null {
  let g = glyphs.get(code);
  if (g !== undefined) return g;
  const e = window.E1200_GAME.tables.font[String(code)];
  if (e) {
    const bits = bytes(e[2]);
    let on = 0;
    for (let i = 0; i < e[0] * e[1]; i++) on += (bits[i >> 3] >> (7 - (i & 7))) & 1;
    g = { w: e[0], h: e[1], bits, on };
  } else g = null;
  glyphs.set(code, g);
  return g;
}

/** UTF-8 code points, as 0x24010 decodes the game's strings (they are all ASCII) */
function codes(s: string): number[] {
  return Array.from(s, (c) => c.codePointAt(0)!);
}

/** The palette indexes the game uses for its fills and text: 3 black, 0x7E the banners' sand. */
export const BLACK = 3, SAND = 0x7e;

export class GameGfx {
  px = new Uint16Array(128 * 128);
  /** the clip rectangle, inclusive (gfx +0x20..+0x2C) */
  x0 = 0;
  y0 = 0;
  x1 = 127;
  y1 = 127;
  colour = 0;
  colourIndex = BLACK;
  /** emulated instructions spent since the last reset (the timing model) */
  cost = 0;
  /** what was drawn, for the timing model (screen.ts): per blitter (1, 2, 4 bpp) the sprites,
   *  their palettes' colours, rows, pixels and pixels written; fills; glyphs; clears */
  counts: Record<string, number> = {};

  resetCost() {
    this.cost = 0;
    this.counts = {};
  }

  count(k: string, n = 1) {
    this.counts[k] = (this.counts[k] ?? 0) + n;
  }

  /** 0x14E6DC: clip to (x0, y0)-(x1, y1), both corners in */
  clip(x0: number, y0: number, x1: number, y1: number) {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    this.x0 = Math.max(0, x0);
    this.y0 = Math.max(0, y0);
    this.x1 = Math.min(127, x1);
    this.y1 = Math.min(127, y1);
  }

  /** 0x14E6C0 */
  unclip() {
    this.x0 = 0;
    this.y0 = 0;
    this.x1 = 127;
    this.y1 = 127;
  }

  /** 0x14E3A0: the buffer to black */
  clear() {
    this.px.fill(0);
    this.count('clear');
  }

  /** 0x14E724: a global palette index; index 4 draws nothing */
  setColour(i: number) {
    this.colourIndex = i & 0xff;
    const pal = window.E1200_GAME.tables.palette;
    this.colour = i === 4 ? pal[0] : pal[this.colourIndex];
  }

  private plot(x: number, y: number) {
    if (this.colourIndex === 4) return;
    this.px[y * 128 + x] = this.colour;
  }

  /** 0xDA888 fill_rect(x, y, w, h) = 0x14E5EC(x, y, x + w, y + h): both corners in */
  fillRect(x: number, y: number, w: number, h: number) {
    let ax = x, ay = y, bx = x + w, by = y + h;
    if (ax > bx) [ax, bx] = [bx, ax];
    if (ay > by) [ay, by] = [by, ay];
    ax = Math.max(ax, this.x0);
    bx = Math.min(bx, this.x1);
    ay = Math.max(ay, this.y0);
    by = Math.min(by, this.y1);
    for (let yy = ay; yy <= by; yy++) for (let xx = ax; xx <= bx; xx++) this.plot(xx, yy);
    this.count('fillN');
    if (bx >= ax && by >= ay) this.count('fill', (bx - ax + 1) * (by - ay + 1));
  }

  /** 0xC91BC spr / 0xC91C8 spr_flip: a sprite record at (x, y) by its hotspot (0x14E3B4: at
   *  x - ox; mirrored, 0x14E414: at x - w + ox), clipped (0x5EC38) */
  spr(addr: number, x: number, y: number, flip = false) {
    const s = sprite(addr);
    let X = flip ? x - s.w + s.ox : x - s.ox;
    let Y = y - s.oy;
    const b = 's' + s.bpp + (flip ? 'f' : '');
    this.count(b + 'n');
    this.count(b + 'c', s.colours);
    let cw = s.w, ch = s.h, sx = 0, sy = 0;
    if (X > this.x1) return;
    if (X < this.x0) {
      cw -= this.x0 - X;
      sx += this.x0 - X;
      X = this.x0;
    }
    if (Y > this.y1) return;
    if (Y < this.y0) {
      ch -= this.y0 - Y;
      sy += this.y0 - Y;
      Y = this.y0;
    }
    if (cw <= 0 || ch <= 0) return;
    if (X + cw > this.x1 + 1) cw = this.x1 - X + 1;
    if (Y + ch > this.y1 + 1) ch = this.y1 - Y + 1;
    this.count(b + 'r', ch);
    this.count(b + 'p', cw * ch);
    let on = 0;
    for (let r = 0; r < ch; r++) {
      const dst = (Y + r) * 128 + X;
      for (let c = 0; c < cw; c++) {
        // mirrored: screen column X + c shows the sprite's column (w - 1 - (sx + c))
        const col = flip ? s.w - 1 - (sx + c) : sx + c;
        const i = (sy + r) * s.w + col;
        if (s.mask[i]) {
          this.px[dst + c] = s.px[i];
          on++;
        }
      }
    }
    this.count(b + 'o', on);
  }

  /** 0x14E650: the width (each glyph's width + 1) and height (the tallest glyph) of a string */
  measure(str: string): [number, number] {
    let w = 0, h = 0;
    for (const c of codes(str)) {
      const g = glyph(c);
      if (!g) continue;
      w += g.w + 1;
      h = Math.max(h, g.h);
    }
    return [w, h];
  }

  /** 0xC947C text(str, x, y, font 1, colour, align) = 0x14E490: align 0 from x, 1 centred on x
   *  (x - width / 2), 2 ending at x (x - width); glyphs w x h, 1 bpp, x advancing w + 1 */
  text(str: string, x: number, y: number, colour: number, align: number) {
    const [w] = this.measure(str);
    this.count('texts');
    if (align === 1) x -= w >> 1;
    else if (align === 2) x -= w;
    const saved = this.colourIndex;
    this.setColour(colour);
    for (const c of codes(str)) {
      const g = glyph(c);
      if (!g) continue;
      this.count('glyphs');
      this.count('glyphPx', g.w * g.h);
      this.count('glyphOn', g.on);
      for (let i = 0; i < g.w * g.h; i++) {
        if (!((g.bits[i >> 3] >> (7 - (i & 7))) & 1)) continue;
        const xx = x + (i % g.w), yy = y + Math.floor(i / g.w);
        if (xx >= this.x0 && xx <= this.x1 && yy >= this.y0 && yy <= this.y1) this.plot(xx, yy);
      }
      x += g.w + 1;
    }
    this.setColour(saved);
  }
}
