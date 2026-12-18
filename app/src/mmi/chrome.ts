import { W, type Gfx } from '../gfx/fb';
import { img } from '../gfx/res';
import { Font, text, width } from '../gfx/text';
import { after, cancel, time } from '../system/clock';
import { phone } from './phone';
import { blitMask, C } from './ui';
import { TICK_212 } from './screens/popup';
import { T } from './theme';

/**
 * Chrome shared by the list, form and popup screens (wave 1B/1C): the markers and arrows (alpha
 * masks tinted at drawing time, like the popups' icons), the marquee that scrolls a text too
 * long for its place, rows with their highlight, and titles. Every number is from refs/hle; the
 * flow and shot are named beside it.
 */

/** Masks (tools/fw/images.py names), all binary: white = ink, drawn with ui.ts blitMask. */
export const MASK = {
  /** radio buttons, 11 x 11 at (4, row + 4) (refs/hle/lists-radio) */
  radioOn: 'cla/2690e2',
  radioOff: 'cla/269158',
  /** checkboxes, 11 x 11 at (4, row + 4) (refs/hle/lists-check) */
  checkOn: 'cla/2691be',
  checkOff: 'cla/269222',
  /** the title's arrows on a tabbed screen, 7 x 11 at (2, 3) and (119, 3) (lists-tabs) */
  left: 'cla/2681f9',
  right: 'cla/268237',
  /** an options row that opens a submenu: 4 x 7 at (122, row + 6) (the Calendar's "Go to") */
  sub: 'cla/269640',
  /** the centre soft key of checkbox lists: the tick box, 11 x 11 at (58, 115) (lists-check) */
  tick: 'cla/2691be',
};

/** Colours measured as RGB565 (the capture each comes from in brackets). */
export const K = {
  /** text of a greyed row, and on the highlight (lists-digits/08-callmanager, 09-greyed) */
  get grey() { return T.grey; },
  get greyOn() { return T.greyOn; },
  /** the scroll thumb (menu-list-scroll; by theme: mmi/theme.ts) */
  get thumb() { return T.thumb; },
  /** the tabbed title's arrows: their mask tinted this over C.menuBg gives the 0xDEFC seen */
  get arrow() { return T.arrow; },
  /** the centre tick: tinted this over C.menuBg gives the 0xCE9C seen (soft-key text is 0xD6BC) */
  get tick() { return T.tick; },
  /** the options popup's highlight (chrome-question/02-options) */
  get optOn() { return T.optHi; },
  /** the options popup's scroll thumb (the 7-row Sentbox options, 3x shots) */
  optThumb: 0x7bef,
};

// ---- the marquee

/** Text that does not fit scrolls left 6 px a step. 1014 ms after its row was drawn
 *  highlighted the row is drawn again unmoved, then every TICK_212 it moves (refs/hle/
 *  chrome-marquee row: the move's frame at +7.6 ms after the key, the redraw at +1021.6, the
 *  first step at +1233.9; forms-password: the band's first step 1221 ms after its frame). Once
 *  the text has left (its right end at or before the area's left), it comes back in from the
 *  right edge, 6 px inside (row: x 18, 12, ..., -102 for a 116 px text, then 120, 114, ...), and
 *  goes round again without stopping (the second round in the same capture). */
export const MARQUEE_START = 1014;
export const MARQUEE_FIRST = MARQUEE_START + TICK_212;
export const MARQUEE_PX = 6;

export class Marquee {
  /** the text's x from the area's left */
  pos = 0;
  private timer = 0;

  /** (Re)start from the beginning: text `w` wide in an area `area` wide; scrolls only if it
   *  does not fit. `drawn` is when the picture with the text at its start is sent (ms from
   *  now); `alive` stops it when false (e.g. the screen is no longer on top). */
  start(w: number, area: number, drawn: number, alive: () => boolean = () => true) {
    this.stop();
    if (w <= area) return;
    const t0 = time() + drawn;
    const step = (k: number) => {
      this.timer = after(t0 + MARQUEE_START + k * TICK_212 - time(), () => {
        if (!alive()) {
          this.timer = 0;
          return;
        }
        if (k) this.pos = this.pos + w <= 0 ? area - MARQUEE_PX : this.pos - MARQUEE_PX;
        phone.invalidate(0);
        step(k + 1);
      });
    };
    step(0);
  }

  stop() {
    cancel(this.timer);
    this.timer = 0;
    this.pos = 0;
  }
}

/** Text in a box [x, x + area): as is if it fits; else scrolled by `m` when given (marquee),
 *  or cut with "..." so that the rest and the dots fit (lists-digits/02-display: "Power saving
 *  m..." in 108 px). */
export function fitText(g: Gfx, font: Font, s: string, x: number, y: number, area: number, color: number, m?: Marquee) {
  const w = width(font, s);
  if (w <= area) return text(g, font, s, x, y, color);
  if (m) {
    const [cx0, cy0, cx1, cy1] = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(Math.max(cx0, x), cy0, Math.min(cx1, x + area) - Math.max(cx0, x), cy1 - cy0);
    text(g, font, s, x + m.pos, y, color);
    g.cx0 = cx0; g.cy0 = cy0; g.cx1 = cx1; g.cy1 = cy1;
    return area;
  }
  return text(g, font, ellipsis(font, s, area), x, y, color);
}

/** s cut so that it and "..." fit `area` px (the firmware's lists and form values). */
export function ellipsis(font: Font, s: string, area: number): string {
  if (width(font, s) <= area) return s;
  const chars = [...s];
  while (chars.length && width(font, chars.join('') + '...') > area) chars.pop();
  return chars.join('') + '...';
}

// ---- titles and soft keys

/** A tabbed screen's title: the name centred as usual, an arrow each side (refs/hle/lists-tabs). */
export function tabArrows(g: Gfx) {
  blitMask(g, MASK.left, 2, 3, K.arrow);
  blitMask(g, MASK.right, 119, 3, K.arrow);
}

/** The centre soft key: an icon between the two labels (refs/hle/lists-check: the tick box). */
export function centreKey(g: Gfx, mask = MASK.tick, tint: number = K.tick) {
  blitMask(g, mask, 58, 115, tint);
}

/** The scroll thumb of a list: 2 px wide at x 126 on the track rows 17-111, floor(95 * shown /
 *  n) rows long, stepping evenly with the first shown row (menu-list-scroll). */
export function scrollThumb(g: Gfx, top: number, shown: number, n: number, y0 = 17, track = 95, color: number = K.thumb, x = 126,
                            min = 0) {
  // `min`: the Contact list's thumb is never under 5 rows (wave 3B: refs/hle/cross-full/04-copy,
  // 250 contacts)
  const h = Math.max(min, Math.floor((track * shown) / n));
  const y = y0 + Math.floor(((track - h) * top) / (n - shown));
  g.fill(x, y, 2, h, color);
}

/** The widest title shown centred and still; a wider one starts at x 2 and scrolls as a
 *  highlighted row does, clipped to x 2-125 (contacts-mgmt/11-save-to; Polish forms and two-line
 *  lists: refs/hle-pl/settings-phone-keypadlight, lists-twoline) */
export const TITLE_FIT = 124;

/** a frame's title: centred (menuFrame), or wider than TITLE_FIT drawn here scrolled by `m`;
 *  call after menuFrame with '' for the long one */
export function longTitle(g: Gfx, s: string, m: Marquee, color: number = C.text) {
  g.clip(2, 0, TITLE_FIT, 16);
  text(g, Font.F16B, s, 2 + m.pos, 0, color);
  g.unclip();
}

/** a menu title in bold 16 px white, centred on the first 16 rows */
export function title(g: Gfx, s: string, color: number = C.text) {
  text(g, Font.F16B, s, (W - width(Font.F16B, s)) >> 1, 0, color);
}

/** an image by name, at (x, y), drawn over what is there (magenta transparent) */
export function icon(g: Gfx, name: string, x: number, y: number) {
  g.blit(img(name), x, y);
}

/** An image drawn semi-transparent: per 565 channel (img * a + below * (256 - a)) >> 8, magenta
 *  skipped (the wallpaper picker's arrows at a = 229: refs/hle/forms-wallpaper, 57 of 57 pixels). */
export function blitBlend(g: Gfx, name: string, x: number, y: number, a = 229) {
  const m = img(name);
  for (let yy = 0; yy < m.h; yy++)
    for (let xx = 0; xx < m.w; xx++) {
      const tx = x + xx, ty = y + yy, c = m.px[yy * m.w + xx];
      if (c === 0xf81f || tx < g.cx0 || ty < g.cy0 || tx >= g.cx1 || ty >= g.cy1) continue;
      const i = ty * W + tx, b = g.px[i];
      const mix = (s: number, mask: number) => ((((c >> s) & mask) * a + ((b >> s) & mask) * (256 - a)) >> 8) << s;
      g.px[i] = mix(11, 31) | mix(5, 63) | mix(0, 31);
    }
}
