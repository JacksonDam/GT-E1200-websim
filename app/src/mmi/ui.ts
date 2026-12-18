import { Gfx, W, H } from '../gfx/fb';
import { img } from '../gfx/res';
import { Font, outlined, text, width } from '../gfx/text';
import { drawBattery, drawSlot, profileIcon, signalIcon } from './status';
import { T } from './theme';

/**
 * Pieces many screens share, each measured on e1200-hle (refs/hle/): colours, the status bar, soft keys, title bars, the dimming under popups.
 */
export const C = {
  white: 0xffff,
  black: 0x0000,
  /** the menus' and lists' background (Ocean's dark blue; the theme's: mmi/theme.ts) */
  get menuBg() { return T.bg; },
  /** the line above the soft keys and under titles in menus */
  get menuLine() { return T.line; },
  /** soft-key text in menus */
  get menuKey() { return T.key; },
  /** text on the menus' background, the highlighted row and the text on it (by theme) */
  get text() { return T.text; },
  get hi() { return T.hi; },
  get hiText() { return T.hiText; },
  /** the line above a popup's soft-key row */
  popupLine: 0x9cf3,
  /** the tint of the popups' icons (alpha masks) */
  get popupIcon() { return T.popupIcon; },
};

/** The status bar: signal (or no SIM / no service), the call or message icon, the profile in
 *  force's icon, the battery (the model's icons: mmi/status.ts). */
export function statusBar(g: Gfx) {
  const signal = signalIcon();
  if (signal) g.blit(img(signal), 0, 0);
  drawSlot(g);
  g.blit(img(profileIcon()), 92, 0);
  drawBattery(g);
}

/** Soft-key labels at the bottom: left at x 3, right ending at x 125, top at y 111. */
export function softKeys(g: Gfx, left: string, right: string, color = C.menuKey, outline: number | null = null) {
  const y = 111;
  const draw = (s: string, x: number) =>
    outline === null ? text(g, Font.F16B, s, x, y, color) : outlined(g, Font.F16B, s, x, y, color, outline);
  if (left) draw(left, 3);
  if (right) draw(right, 125 - width(Font.F16B, right));
}

/** A menu screen's frame: background, the title centred on the first 16 rows, the soft-key bar. */
export function menuFrame(g: Gfx, title: string, left: string, right: string, titleLine = false) {
  g.fill(0, 0, W, H, C.menuBg);
  text(g, Font.F16B, title, (W - width(Font.F16B, title)) >> 1, 0, C.text);
  if (titleLine) g.hline(0, 16, W, C.menuLine);
  g.hline(0, 112, W, C.menuLine);
  softKeys(g, left, right);
}

/** The dimming under a popup: each 565 channel to floor(2/5 of it), rows y0 to y1. */
export function dimAll(g: Gfx, y0 = 0, y1 = H) {
  const p = g.px;
  for (let i = y0 * W; i < y1 * W; i++) {
    const c = p[i];
    const r = (((c >> 11) & 31) * 2 / 5) | 0, gg = (((c >> 5) & 63) * 2 / 5) | 0, b = ((c & 31) * 2 / 5) | 0;
    p[i] = (r << 11) | (gg << 5) | b;
  }
}

/** An alpha mask image (grey: white = colour, black = background) tinted with `color`:
 *  per channel (bg * (64 - a) + fg * a) >> 6, a = the mask's 6-bit green. */
export function blitMask(g: Gfx, name: string, x: number, y: number, color: number) {
  const m = img(name);
  const fr = (color >> 11) & 31, fg = (color >> 5) & 63, fb = color & 31;
  for (let yy = 0; yy < m.h; yy++)
    for (let xx = 0; xx < m.w; xx++) {
      const tx = x + xx, ty = y + yy;
      // inside the clip (the panel unless a screen clips: a list's rows; msg-multiple/09-down3)
      if (tx < g.cx0 || ty < g.cy0 || tx >= g.cx1 || ty >= g.cy1) continue;
      const a = (m.px[yy * m.w + xx] >> 5) & 63;
      if (!a) continue;
      const i = ty * W + tx, c = g.px[i];
      const r = ((((c >> 11) & 31) * (64 - a) + fr * a) >> 6);
      const gg = ((((c >> 5) & 63) * (64 - a) + fg * a) >> 6);
      const b = (((c & 31) * (64 - a) + fb * a) >> 6);
      g.px[i] = (r << 11) | (gg << 5) | b;
    }
}
