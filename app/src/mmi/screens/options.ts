import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import { after, time } from '../../system/clock';
import type { Key } from '../keys';
import { blitMask, C, dimAll, softKeys } from '../ui';
import { fitText, K, Marquee, MASK, scrollThumb } from '../chrome';
import { dimBelow, POPUP_KEY } from './popup';

/** a row with a submenu: its text ends this far from the row's end, 10 px before the arrow
 *  (Polish "Dodaj odbiorców" clipped before x 112: refs/hle-pl/cross-pick/01-opts) */
const SUB_END = 16;

/** An options row: its text; `sub` rows open a submenu over the popup; greyed rows cannot be
 *  chosen. */
export interface Option {
  text: string;
  sub?: Option[];
  greyed?: boolean;
}

const ROW_H = 18, SHOWN = 5;
const GREY_ON: Record<number, number> = { 0x010a: 0x9d77, 0x03ff: 0x9e7f, 0x0220: 0x9dd3 };

/**
 * The options popup (refs/hle/chrome-question/02-options, the dialler's and the Calendar's in
 * scratch probes): the screen below dimmed, a white list rising from the soft-key line: one white
 * row, then rows of 18 px (at most five shown: top = 111 - 18 * shown), the number in regular
 * 16 px at x 5 and the text in bold 16 px at x 18, one row below the row's top; the highlighted
 * row C.popupIcon (0x010A) with white text, the others black on white. A row with a submenu has
 * an arrow at (122, row + 6). The C.popupLine line at 112 and soft keys Select / Back in
 * POPUP_KEY on white. More than five rows scroll, with the rows 125 wide and a 0x7BEF thumb at
 * x 126 on the 90 rows of the list.
 *
 * Keys: up / down move and wrap (dialler options: Exit -> Call); Select or OK chooses; a
 * submenu row opens with Select, OK or right; Back at the top level closes the popup; End goes
 * home.
 *
 * A submenu is a second options popup over the first (2D: refs/hle/msg-inbox-opts/07-sub-delete:
 * the Inbox's "Delete multiple" opens Multiple, All at the bottom, the parent's rows above it
 * dimmed; 2B's in-call Message submenu of five rows covers its parent whole): it dims only the
 * parent popup's rows (from the parent's white top row down; what the parent dimmed above them
 * stays dimmed once) and frames 10.4 ms after its key (after the digit's own frame, 6.6 ms).
 * Left or Back in it returns to the parent, whose row stays highlighted (09-sub-left,
 * 11-sub-back); closing the parent closes it.
 *
 * It covers the whole panel (it draws the dimmed parent itself), so a popup opened over it dims
 * everything again (chrome-question/03-question). `select` gets the path of row indices (one
 * index at the top level, two in a submenu) and leaves the popup open: the owner closes it
 * (phone.pop: a submenu over it goes with it) or opens something over it.
 */
export class OptionsPopup implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-options) */
  backLag = 3.8;
  /** the popup 11.7 ms after the key (chrome-question options), a move 3.4 ms (calendar-goto
   *  sub: up 3.5; date: a digit 3.1; calendar-start list: 3.7) */
  lag = { enter: 11.7, update: 3.4 } as { enter: number; update: number; resume?: number };
  overlay = true;
  sel = 0;
  topRow = 0;
  rows: Option[];
  /** a submenu: the popup it opened from; `child`: the submenu open over this one */
  parent: OptionsPopup | null = null;
  child: OptionsPopup | null = null;

  /** the highlighted row's text scrolls when it does not fit (2C's refs/hle/calls-log options:
   *  "Copy to dialling scr" clipped on the highlight, cut with "..." elsewhere) */
  readonly marquee = new Marquee();

  constructor(public items: Option[], public select: (path: number[]) => void) {
    this.rows = items;
  }

  /** the white row above the first row (the popup's top) */
  top(): number {
    return 111 - ROW_H * Math.min(SHOWN, this.rows.length);
  }

  private restartMarquee(drawn: number) {
    const r = this.rows[this.sel];
    if (!r) return this.marquee.stop();
    const rowW = this.rows.length > SHOWN ? 125 : W;
    this.marquee.start(width(Font.F16B, r.text), (r.sub ? rowW - SUB_END : rowW) - 18, drawn, () => phone.top === this);
  }

  enter() {
    this.restartMarquee(this.lag.enter);
  }

  resume() {
    this.restartMarquee(this.lag.resume ?? this.lag.enter);
  }

  leave() {
    this.marquee.stop();
    // the parent closed under its submenu: the submenu goes too
    const c = this.child;
    this.child = null;
    if (c && phone.stack.includes(c)) phone.pop(c);
  }

  region(): [number, number] {
    return [0, 128];
  }

  paint(g: Gfx) {
    if (this.parent) dimAll(g, this.parent.top(), 128);
    else dimBelow(g, this);
    const n = this.rows.length, shown = Math.min(SHOWN, n), scroll = n > SHOWN;
    const top = 111 - ROW_H * shown;
    g.fill(0, top, W, 112 - top, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    const rowW = scroll ? 125 : W;
    for (let k = 0; k < shown; k++) {
      const i = this.topRow + k, y = top + 1 + ROW_H * k, r = this.rows[i];
      const on = i === this.sel;
      if (on) g.fill(0, y, rowW, ROW_H, K.optOn);
      // greyed: 0x5ACB, on the highlight 0x9D77 / 0x9E7F / 0x9DD3 by theme (the in-call options'
      // Release time limit: 2B's refs/hle/calls-options, calls-theme-skyline, -emerald)
      const col = r.greyed ? (on ? GREY_ON[K.optOn] ?? 0x9d77 : 0x5acb) : on ? C.white : C.black;
      // two-digit numbers start at x 2 (the in-call options' 10 and 11: 2B's refs/hle/calls-options);
      // the submenu arrow 6 px in from the row's right end (119 beside the scroll bar, same flow)
      text(g, Font.F16, String(i + 1), i >= 9 ? 2 : 5, y + 1, col);
      // a long text is cut to end by the row's end (2C's refs/hle/calls-log 14: "Copy to dialling
      // s..." ends at x 125 beside the scroll bar)
      fitText(g, Font.F16B, r.text, 18, y + 1, (r.sub ? rowW - SUB_END : rowW) - 18, col, on ? this.marquee : undefined);
      if (r.sub) blitMask(g, MASK.sub, rowW - 6, y + 6, on ? C.white : C.black);
    }
    if (scroll) scrollThumb(g, this.topRow, SHOWN, n, top + 1, ROW_H * SHOWN, K.optThumb);
    softKeys(g, sstr(7), sstr(1), POPUP_KEY);
  }

  private moveTo(i: number) {
    this.sel = i;
    if (this.sel < this.topRow) this.topRow = this.sel;
    if (this.sel >= this.topRow + SHOWN) this.topRow = this.sel - SHOWN + 1;
    this.restartMarquee(this.lag.update);
    phone.invalidate();
  }

  private open(i: number) {
    const r = this.rows[i];
    if (!r || r.greyed) return;
    if (r.sub) {
      const sub = new OptionsPopup(r.sub, (path) => this.select([i, ...path]));
      sub.parent = this;
      sub.lag = { enter: 10.4, update: this.lag.update };
      this.child = sub;
      phone.push(sub);
    } else this.select([i]);
  }

  /** a submenu returns to its parent */
  private up(): boolean {
    if (!this.parent) return false;
    this.parent.child = null;
    phone.pop(this);
    return true;
  }

  /** when the key that chose a row was pressed (wave 3B: a call made from the options times its
   *  screens from it, apps/calls dial) */
  keyAt = 0;

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    this.keyAt = time();
    const n = this.rows.length;
    if (k === 'down' || k === 'up') this.moveTo((this.sel + (k === 'down' ? 1 : n - 1)) % n);
    else if (k === 'lsk' || k === 'ok') this.open(this.sel);
    else if (k === 'right') {
      if (this.rows[this.sel]?.sub) this.open(this.sel);
    } else if (k === 'left') this.up();
    else if (k === 'rsk') {
      if (!this.up()) phone.pop(this);
    } else if (k === 'end') phone.home();
    else if (k.length === 1 && k >= '1' && k <= '9') {
      // a digit chooses its row (scratch probe p_saves: 2 in Profiles' Options is Edit); drawn
      // with the highlight moved first, as in the lists
      const i = +k - 1;
      if (i >= n || this.rows[i].greyed) return;
      // the row already highlighted opens at once (contacts-create save: "Saved" 172.1 ms after
      // the 1, as after OK)
      if (i === this.sel) return this.open(i);
      this.moveTo(i);
      after(this.lag.update, () => {
        phone.flush();
        if (phone.top === this) this.open(i);
      });
    }
  }
}
