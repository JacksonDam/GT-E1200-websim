import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import { after } from '../../system/clock';
import type { Key } from '../keys';
import { blitMask, C, menuFrame } from '../ui';
import { centreKey, fitText, icon, K, Marquee, MASK, scrollThumb } from '../chrome';

/** A list row: its text, and optionally a count at the right, greyed (cannot be chosen), an
 *  icon before the text. A plain string is a row with just its text. */
export interface Row {
  text: string;
  /** right-aligned to x 123, e.g. "[0/0]" (refs/hle/lists-counts) */
  count?: string;
  /** drawn grey and skipped by Select, OK and digits (lists-digits/08-callmanager) */
  greyed?: boolean;
  /** a 15 x 15 image at (17, row + 2), the text then at x 34 (lists-radio/10-profiles) */
  icon?: string;
}
export type RowLike = string | Row;

/** What leads each row: its number (menus), a radio button or a checkbox, or nothing (icon
 *  lists: Contacts' Add details, the icon at (2, row + 2) and the text at x 19). */
export type Mark = 'number' | 'radio' | 'check' | 'none';

export interface ListOpts {
  mark?: Mark;
  /** soft keys (default Select / Back) */
  keys?: [string, string];
  /** a centre soft key (mask name), e.g. MASK.tick on checkbox lists */
  centre?: string;
  /** drawing times (default: the Settings list's) */
  lag?: { enter: number; update: number; resume?: number };
}

export const ROWS = 5, ROW_H = 19, ROW_Y = 17;
/** the widest title shown centred and still */
const TITLE_FIT = 124;

export function asRow(r: RowLike): Row {
  return typeof r === 'string' ? { text: r } : r;
}

/**
 * A titled list with a highlight bar: the numbered menu, and with `mark` the radio and checkbox
 * lists (refs/hle/menu-open, lists-radio, lists-check, lists-counts, lists-digits).
 *
 * The menu frame with a C.menuLine line under the title; five rows of 19 px from y 17; the
 * highlighted row white with black text, the others white text on the background, greyed rows
 * 0x9D18 (0x5ACB on the highlight). A number is regular 16 px at x 5 and the text bold 16 px at
 * x 18; a radio button or checkbox (masks tinted with the text's colour) at (4, row + 4) and the
 * text at x 19 (x 34 after an icon at 17); one row below the row's top. A count is bold 16 px
 * ending at x 123. Text that does not fit before x (row width - 2) is cut with "..."; on the
 * highlighted row it scrolls instead (chrome.ts Marquee).
 *
 * More than five rows: the list scrolls a row at a time, with a scroll thumb at x 126 and the
 * rows 125 wide; moving past either end wraps. Digits 1-9 open that row (as Select) in a
 * numbered list (lists-digits: 9 in the main menu is Settings, 2 in Settings is Display, and the
 * highlight stays on it); a greyed row ignores them (11-greyed-2). Back pops, End goes home.
 */
export class ListScreen implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-list) */
  backLag = 5.8;
  /** the first frame 10.8 ms after the key, a move 7.6 ms (menu-list-scroll frames) */
  lag = { enter: 10.8, update: 7.6 } as { enter: number; update: number; resume?: number };
  /** a move asks for its key tone 9 ms after the key, once the list is drawn; other keys at once
   *  (E1200_TRACE_POST: MEL's request; refs/hle/sound-keys) */
  toneLag = (k: Key) => (k === 'up' || k === 'down' ? 8 : 0);
  sel = 0;
  topRow = 0;
  rows: Row[];
  mark: Mark;
  keys: [string, string];
  centre?: string;
  /** a radio button's or checkbox's x, and the text's after it (Answering mode and Call status
   *  tones: 2 and 22, refs/hle/settings-calls-answer/01-open) */
  markX = 4;
  markText = 19;
  readonly marquee = new Marquee();

  constructor(public title: string, items: RowLike[], public select?: (i: number) => void, opts: ListOpts = {}) {
    this.rows = items.map(asRow);
    this.mark = opts.mark ?? 'number';
    this.keys = opts.keys ?? [sstr(7), sstr(1)];
    this.centre = opts.centre;
    if (opts.lag) this.lag = opts.lag;
  }

  /** for back-compatibility with Phase A: the rows' texts */
  get items(): string[] {
    return this.rows.map((r) => r.text);
  }

  /** a radio button's or checkbox's state; subclasses decide */
  marked(_i: number): boolean {
    return false;
  }

  get scrolls(): boolean {
    return this.rows.length > ROWS;
  }

  /** the row's text: left edge and room before the clip at row width - 2, or before its count
   *  (bold, ending at x 123) less 8 px (Polish Messages: "Skrzynka..." before "[0/0]", "Elementy
   *  w..." (78) before "[0]" and not "Elementy wy..." (85), "Skrzynka n..." (74) and not
   *  "Skrzynka na..." (81): a gap of 8 to 10, refs/hle-pl/idle-keys/03-messages) */
  textBox(i: number): [number, number] {
    const r = this.rows[i];
    const x = this.mark === 'number' ? 18 : r.icon && this.mark !== 'none' ? 34 : this.markText;
    const rowW = this.scrolls ? 125 : W;
    if (r.count) return [x, Math.min(rowW - 2, 123 - width(Font.F16B, r.count) - 8) - x];
    // the lists with the box at x 2 (Answering mode, Call status tones) end their rows 3 px sooner
    // (Polish "Sygnał minuto..." (93) and not "Sygnał minutow..." (104) from x 22: refs/hle-pl/
    // settings-calls-tones/01-open)
    if (this.markX === 2) return [x, rowW - 5 - x];
    return [x, rowW - 2 - x];
  }

  enter() {
    this.restartMarquee(this.lag.enter);
    this.startTitle(this.lag.enter);
  }

  resume() {
    this.restartMarquee(this.lag.resume ?? this.lag.enter);
    // covered again at once (a password prompt answered by a question) the list is not drawn: a
    // long title stays where it was (Polish: refs/hle-pl/settings-memory-clear/06-question)
    const drawn = this.lag.resume ?? this.lag.enter;
    after(0, () => {
      if (phone.top === this) this.startTitle(drawn);
    });
  }

  leave() {
    this.marquee.stop();
    this.titleMarquee.stop();
  }

  /** the highlighted row's text scrolls if it does not fit; from the start whenever the
   *  highlight moves or the list is on top again (chrome-marquee/03-back) */
  restartMarquee(drawn: number) {
    const r = this.rows[this.sel];
    if (!r) return this.marquee.stop();
    const [, area] = this.textBox(this.sel);
    this.marquee.start(width(Font.F16B, r.text), area, drawn, () => phone.top === this);
  }

  paintRows(g: Gfx) {
    const n = this.rows.length, scroll = this.scrolls;
    const rowW = scroll ? 125 : W;
    for (let k = 0; k < Math.min(ROWS, n); k++) {
      const i = this.topRow + k, y = ROW_Y + ROW_H * k, r = this.rows[i];
      const on = i === this.sel;
      if (on) g.fill(0, y, rowW, ROW_H, C.hi);
      const col = r.greyed ? (on ? K.greyOn : K.grey) : on ? C.hiText : C.text;
      if (this.mark === 'number') text(g, Font.F16, String(i + 1), 5, y + 1, col);
      else if (this.mark === 'none') {
        if (r.icon) icon(g, r.icon, 2, y + 2);
      } else {
        const m = this.mark === 'radio' ? (this.marked(i) ? MASK.radioOn : MASK.radioOff)
          : this.marked(i) ? MASK.checkOn : MASK.checkOff;
        blitMask(g, m, this.markX, y + 4, on ? C.hiText : C.text);
      }
      if (r.icon && this.mark !== 'none') icon(g, r.icon, 17, y + 2);
      const [x, area] = this.textBox(i);
      if (r.count) text(g, Font.F16B, r.count, 123 - width(Font.F16B, r.count), y + 1, col);
      fitText(g, Font.F16B, r.text, x, y + 1, area, col, on ? this.marquee : undefined);
    }
    if (scroll) scrollThumb(g, this.topRow, ROWS, n);
  }

  paint(g: Gfx) {
    const long = width(Font.F16B, this.title) > TITLE_FIT;
    menuFrame(g, long ? '' : this.title, this.keys[0], this.keys[1], true);
    if (long) {
      // clipped to x 2-125 (11-save-to: the "o"'s last column at 126 not drawn; 12: nothing
      // left of x 2 as it scrolls)
      g.clip(2, 0, TITLE_FIT, 16);
      text(g, Font.F16B, this.title, 2 + this.titleMarquee.pos, 0, C.text);
      g.unclip();
    }
    if (this.centre) centreKey(g, this.centre);
    this.paintRows(g);
  }

  /** A title wider than the screen's 124 px starts at x 2 and scrolls as a highlighted row does
   *  (contacts-mgmt/11-save-to, 12-save-to-marquee: "Save new contacts to", 126 px) */
  readonly titleMarquee = new Marquee();

  private startTitle(drawn: number) {
    const w = width(Font.F16B, this.title);
    // its first step 1216.6 ms after the list's frame (save-to frames), 9.7 sooner than a row's
    if (w > TITLE_FIT) this.titleMarquee.start(w, TITLE_FIT, drawn - 9.7, () => phone.top === this);
  }

  /** move the highlight to row i, scrolling as little as needed */
  moveTo(i: number) {
    this.sel = i;
    if (this.sel < this.topRow) this.topRow = this.sel;
    if (this.sel >= this.topRow + ROWS) this.topRow = this.sel - ROWS + 1;
    this.restartMarquee(this.lag.update);
    phone.invalidate();
  }

  /** Select / OK / a digit on row i */
  choose(i: number) {
    if (this.rows[i]?.greyed) return;
    this.select?.(i);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.rows.length;
    if (k === 'down' || k === 'up') {
      this.moveTo((this.sel + (k === 'down' ? 1 : n - 1)) % n);
    } else if (k === 'lsk' || k === 'ok') {
      this.choose(this.sel);
    } else if (k === 'rsk') {
      phone.pop(this);
    } else if (k === 'end') {
      phone.home();
    } else if (this.mark === 'number' && k >= '1' && k <= '9' && k.length === 1) {
      const i = +k - 1;
      if (i >= n || this.rows[i].greyed) return;
      // the highlight already there: no redraw, the row opens at once (apps-timer-bg reopen: the
      // Timer 8.1 ms after the 3; apps-torch: the light 7 ms after the 5, against 14.5 the first
      // time; contacts-empty open: the empty Contact list 6.3 ms after the 1)
      if (i === this.sel) return this.choose(i);
      this.moveTo(i);
      // the list is drawn with the highlight moved first, then the row opens: the next
      // screen's frame comes its own opening time after that one (lists-radio open: Display
      // with row 4 highlighted at +7.6 ms, Backlight time at +18.6)
      after(this.lag.update, () => {
        phone.flush();
        if (phone.top === this) this.choose(i);
      });
    }
  }
}

/**
 * A radio list (refs/hle/lists-radio): one row is chosen (its radio button filled). It opens
 * with the highlight on `start` (the chosen row unless the opener says otherwise: Keypad
 * auto-lock and Power saving mode open on the row that is not chosen, Network on the chosen
 * one). Save (left soft key or OK) calls `save` with the highlighted row; Cancel pops.
 * Soft keys Save / Cancel unless `keys` (Profiles: Options / Back).
 */
export class RadioList extends ListScreen {
  constructor(title: string, items: RowLike[], public chosen: number, public save: (i: number) => void,
              opts: ListOpts & { start?: number } = {}) {
    super(title, items, undefined, { keys: [sstr(6), sstr(2)], ...opts, mark: 'radio' });
    this.lag = opts.lag ?? { enter: 11.0, update: 6.5 };   // lists-radio open (after the digit's frame), move
    this.sel = opts.start ?? chosen;
    if (this.sel >= ROWS) this.topRow = this.sel - ROWS + 1;
  }

  marked(i: number) {
    return i === this.chosen;
  }

  choose(i: number) {
    if (!this.rows[i]?.greyed) this.save(i);
  }
}

/**
 * A checkbox list (refs/hle/lists-check): OK ticks or unticks the highlighted row; with `all`
 * the first row ticks or unticks every row, and is ticked exactly when every other row is.
 * Soft keys: `action` / the tick / Cancel; the action calls `act` with the ticks (Reset: with
 * none ticked it answers "Nothing selected", which is the owner's to show).
 */
export class CheckList extends ListScreen {
  constructor(title: string, items: RowLike[], public ticked: boolean[], action: string,
              public act: (ticked: boolean[]) => void, public all = false, opts: ListOpts = {}) {
    super(title, items, undefined, { keys: [action, sstr(2)], centre: MASK.tick, ...opts, mark: 'check' });
    this.lag = opts.lag ?? { enter: 12.9, update: 8.3, resume: 17.5 };   // lists-check open, tick, nothing
    while (this.ticked.length < this.rows.length) this.ticked.push(false);
  }

  marked(i: number) {
    return this.ticked[i];
  }

  toggle(i: number) {
    const on = !this.ticked[i];
    if (this.all && i === 0) this.ticked.fill(on);
    else {
      this.ticked[i] = on;
      if (this.all) this.ticked[0] = this.ticked.slice(1).every(Boolean);
    }
    // the ticked row is drawn again from its start: a long one's marquee starts again (Polish
    // "Odbiór dowolnym klawiszem": refs/hle-pl/settings-calls-answer tick)
    if (i === this.sel) this.restartMarquee(this.lag.update);
    phone.invalidate();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'ok') this.toggle(this.sel);
    else if (k === 'lsk') this.act(this.ticked.slice());
    else super.key(k, how);
  }
}
