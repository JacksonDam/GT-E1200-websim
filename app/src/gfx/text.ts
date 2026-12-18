import type { Gfx } from './fb';

/**
 * The firmware's bitmap text (tools/fw/fonts.py has the format and the addresses).
 *
 * A logical font (0-41, the firmware's table at 0x32D80) is a font id, a style and a height.
 * A character's glyph comes from the font's table for that style, else its style 0 table, else
 * (font ids 0-6) the default table: the lookup 0x32CF4. A glyph is its advance width and one
 * column of row bits per pixel (bit 0 = the top row); rows at or past the font's height are
 * stray bits the firmware never draws. Characters are set edge to edge (the advance includes the
 * spacing), as matched on the idle screen's soft keys.
 */
export const enum Font {
  /** font 0, 10 px */
  F10 = 0,
  F10B = 1,
  /** font 1, 12 px: the operator name on the idle screen (bold) */
  F12 = 3,
  F12B = 4,
  /** font 2, 14 px (the default table) */
  F14 = 6,
  F14B = 7,
  /** font 3, 16 px: list text, dates (regular); soft keys and titles (bold) */
  F16 = 9,
  F16B = 10,
  /** font 11, 24-px digits; font 12, 32-px digits */
  D24 = 27,
  D32 = 28,
  /** font 19: 6-px digits */
  D6 = 35,
}

type Glyph = number[];   // [w, col0, col1, ...]

function fonts() {
  return window.E1200_FONTS;
}

function inTable(table: string | 0, cp: number): Glyph | null {
  if (!table) return null;
  return fonts().tables[table].glyphs[cp] || null;
}

export function glyph(font: Font, cp: number): Glyph | null {
  const F = fonts();
  const [fid, style] = F.logical[font];
  const row = F.matrix[fid];
  const s = style === 3 ? 2 : style;
  return inTable(row[s], cp) || inTable(row[0], cp) || (fid <= 6 ? inTable(F.default, cp) : null);
}

/** The two-bit icons of the default table's private-use block E820-E82F (tools/fw/fonts.py
 *  `icon`: [w, A0, B0, A1, B1, ...], 16-row masks): E820 the SIM, E821 the phone (the memory
 *  counts of "Deleted"; refs/hle/msg-delete/02-deleted). Looked up as glyphs are. */
function iconIn(table: string | 0, cp: number): Glyph | null {
  if (!table) return null;
  return fonts().tables[table].icons?.[cp] || null;
}

export function icon2(font: Font, cp: number): Glyph | null {
  if (cp < 0xe820 || cp > 0xe82f) return null;
  const F = fonts();
  const [fid, style] = F.logical[font];
  const row = F.matrix[fid];
  const s = style === 3 ? 2 : style;
  return iconIn(row[s], cp) || iconIn(row[0], cp) || (fid <= 6 ? iconIn(F.default, cp) : null);
}

/** an icon's value 2 (value 3 is the text's colour; 1 is not seen) */
export const ICON_GREY = 0x528a;

export function height(font: Font): number {
  return fonts().logical[font][2];
}

export function width(font: Font, s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    const g = glyph(font, cp) || icon2(font, cp);
    if (g) w += g[0];
  }
  return w;
}

/** Draw s with its top-left at (x, y); returns the width. */
export function text(g: Gfx, font: Font, s: string, x: number, y: number, color: number): number {
  const h = height(font);
  let pen = x;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    const gl = glyph(font, cp);
    if (!gl) {
      const ic = icon2(font, cp);
      if (ic) {
        for (let c = 0; c < ic[0]; c++) {
          const a = ic[1 + 2 * c], b = ic[2 + 2 * c];
          for (let r = 0; r < 16; r++) {
            const v = ((a >> r) & 1) | (((b >> r) & 1) << 1);
            if (v) g.set(pen + c, y + r, v === 2 ? ICON_GREY : color);
          }
        }
        pen += ic[0];
      }
      continue;
    }
    for (let c = 0; c < gl[0]; c++) {
      const bits = gl[1 + c];
      if (!bits) continue;
      for (let r = 0; r < h; r++) if (bits & (1 << r)) g.set(pen + c, y + r, color);
    }
    pen += gl[0];
  }
  return pen - x;
}

/** The pixels text would set, as a mask over its box (for outlines). */
function mask(font: Font, s: string): { w: number; h: number; m: Uint8Array } {
  const h = height(font), w = width(font, s);
  const m = new Uint8Array(w * h);
  let pen = 0;
  for (const ch of s) {
    const gl = glyph(font, ch.codePointAt(0)!);
    if (!gl) continue;
    for (let c = 0; c < gl[0]; c++) {
      const bits = gl[1 + c];
      for (let r = 0; r < h; r++) if (bits & (1 << r)) m[r * w + pen + c] = 1;
    }
    pen += gl[0];
  }
  return { w, h, m };
}

/** Text with a one-pixel outline on all eight sides (the idle screen's soft keys and operator
 *  name: white on a black outline). */
export function outlined(g: Gfx, font: Font, s: string, x: number, y: number, color: number, edge: number): number {
  const { w, h, m } = mask(font, s);
  for (let r = -1; r <= h; r++)
    for (let c = -1; c <= w; c++) {
      if (r >= 0 && r < h && c >= 0 && c < w && m[r * w + c]) continue;
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < h && cc >= 0 && cc < w && m[rr * w + cc]) {
            near = true;
            break;
          }
        }
      if (near) g.set(x + c, y + r, edge);
    }
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (m[r * w + c]) g.set(x + c, y + r, color);
  return w;
}
