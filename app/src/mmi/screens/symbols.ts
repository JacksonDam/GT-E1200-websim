import { W, type Gfx } from '../../gfx/fb';
import { img, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import { after } from '../../system/clock';
import type { Key } from '../keys';
import { C, softKeys } from '../ui';
import { SYMBOLS } from '../../text/tables';
import { badgeOf, keyTone, paintFrame, type EditorHost } from './editor';
import { sound } from '../../sound';
import { T } from '../theme';

/** The panel image's grey levels as the screen shows them (text-symbols p1-p5, every pixel of
 *  the five pages; the default theme's colours) */
const PANEL = (): Record<number, number> => ({
  0xce59: T.symCell, 0x0000: T.bg, 0xffff: T.symPanel, 0x0861: T.symDigit, 0x0841: T.symDigit, 0x2945: T.symCorner, 0x2124: T.symCorner,
});

/** Colours of the picker (text-symbols, measured as RGB565). */
const K = {
  entryLine: 0xad55,
  panel: 0x6334,
  cell: 0x4a93,
  corner: 0x088e,
  thumb: 0xad99,
};

/**
 * The symbol picker (`*` in the editor; text-symbols): the editor's title bar with the SYM
 * badge; a white band (rows 35-52) holding a one-line view of the text with its cursor, framed
 * in K.entryLine; a K.entryLine line at row 53; then a panel with a 2-px K.panel frame (rows
 * 54-109) holding a 3 x 3 grid of cells (33 x 16, 37 and 17 apart from (7, 57)), each with its
 * key's digit and its symbol, and a page scroll bar at x 117-121. Soft keys OK and Cancel (Clear
 * once the text is not empty).
 *
 * It edits the editor's own text: digits add their symbol, Clear deletes as in the editor, OK
 * keeps the result and Cancel puts the text back as it was when the picker opened (text-symbols:
 * Cancel after clearing brings the text back). Pages: down and up, wrapping.
 */
export class SymbolPicker implements Screen {
  /** frames 16.4 ms after opening and after a key (a first, partial frame comes 2.4 ms before
   *  it; text-symbols frames) */
  lag = { enter: 16.4, update: 16.4 };
  page = 0;
  private saved: { chars: string[]; cursor: number };

  constructor(public owner: EditorHost) {
    const ed = owner.ed;
    this.saved = { chars: ed.chars.slice(), cursor: ed.cursor };
  }

  /** the cursor blinks here as in the editor, from the picker's opening (text-symbols p1: off
   *  600 ms after) */
  enter() {
    this.owner.restartBlink();
  }

  paint(g: Gfx) {
    const ed = this.owner.ed;
    paintFrame(g, this.owner.title, ed.left, { ...badgeOf(ed), sym: true });
    g.fill(0, 17, W, 95, C.menuBg);
    // the entry band (the theme's highlight round it: settings-theme-text-skyline/05-symbols)
    g.fill(0, 35, W, 18, T.hi);
    g.fill(3, 37, 122, 14, C.white);
    g.rect(3, 37, 122, 14, K.entryLine);
    g.hline(0, 53, W, K.entryLine);
    // the text in bold 12 px from (6, 38), its cursor a black column of 12 rows at the pen
    // (text-symbols sel5, zero); new lines show as spaces
    const before = ed.chars.slice(0, ed.cursor).join('').replace(/\n/g, ' ');
    let shown = before;
    while (shown && width(Font.F12B, shown) > 114) shown = shown.slice(1);
    const w = text(g, Font.F12B, shown, 6, 38, C.black);
    const after = ed.chars.slice(ed.cursor).join('').replace(/\n/g, ' ');
    text(g, Font.F12B, after, 6 + w, 38, C.black);
    if (ed.cursorOn) g.vline(6 + w, 38, 12, C.black);
    // the panel: the firmware's image cla/267d55 (124 x 56, grey levels) at (2, 54), its
    // colours mapped as the screen shows them (text-symbols: the cells, their digits and
    // corners, the frame and the bar's arrows are all in it)
    const panel = img('cla/267d55'), PAL = PANEL();
    for (let y = 0; y < panel.h; y++)
      for (let x = 0; x < panel.w; x++) {
        const c = PAL[panel.px[y * panel.w + x]];
        if (c !== undefined) g.set(2 + x, 54 + y, c);
      }
    const syms = SYMBOLS[this.page];
    for (let i = 0; i < 9; i++) {
      const x = 7 + 37 * (i % 3), y = 57 + 17 * ((i / 3) | 0);
      // the symbol in bold 12 px, 2 down, centred on x 28.5 + 38 per column (text-symbols:
      // the centres step 38 while the cells step 37)
      const s = syms[i];
      if (s === '\n') text(g, Font.F12B, RETURN, x + 18, y + 2, C.black);
      else {
        const c = i % 3;
        text(g, Font.F12B, s, Math.floor((57 + 76 * c - width(Font.F12B, s)) / 2), y + 2, C.black);
      }
    }
    // the page's thumb on the bar: 8 rows a page from row 62
    g.fill(118, 62 + 8 * this.page, 4, 8, T.thumb);
    softKeys(g, sstr(4), sstr(ed.empty ? 2 : 9));
  }

  /** Keys (text-symbols frames): up / down turn the page on the press, as do Clear and the left
   *  soft key (OK); digits, 0 (a space, at once) and the centre key (OK) act on the release.
   *  Every change shows the cursor and restarts its blink. */
  key(k: Key, how: 'down' | 'up' | 'long') {
    const ed = this.owner.ed;
    // key tones: digits, * and # DTMF on the release; OK beeps on its release (text-keytones)
    keyTone(k, how);
    if (k === 'ok') {
      if (how === 'down') sound.cancelKeyTone();
      else if (how === 'up') sound.keyTone(k);
    }
    if (how === 'down') {
      if (k === 'down' || k === 'up') {
        this.page = (this.page + (k === 'down' ? 1 : SYMBOLS.length - 1)) % SYMBOLS.length;
        this.owner.restartBlink();
        phone.invalidate();
      } else if (k === 'lsk') {
        phone.pop(this);
      } else if (k === 'rsk') {
        if (ed.empty) {
          // Cancel: the text as it was when the picker opened, drawn in the picker first; the
          // editor 23.4 ms after the key (text-symbols frames)
          ed.chars = this.saved.chars;
          ed.cursor = this.saved.cursor;
          ed.commit();
          phone.invalidate();
          after(19, () => phone.pop(this));
        } else ed.clear();
      } else if (k === 'end') {
        phone.home();
      }
      return;
    }
    if (how !== 'up') return;
    if (k >= '1' && k <= '9' && k.length === 1) ed.put(SYMBOLS[this.page][+k - 1], false);
    else if (k === '0') ed.put(' ');
    else if (k === 'ok') phone.pop(this);
  }

}

/** the new line's symbol: the bold 12 px table's glyph at U+20AF, a return arrow, drawn 18 in
 *  (text-symbols page 1, key 9; not where the centring would put it) */
const RETURN = '\u20af';
