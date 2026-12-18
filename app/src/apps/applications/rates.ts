import type { Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, menuFrame } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { ellipsis, K, Marquee, MASK, scrollThumb } from '../../mmi/chrome';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question } from '../../mmi/screens/popup';
import { sound } from '../../sound';
import { POPUP_LAG } from '../../sound/tones';
import { tickAfter, TICK } from '../../model/time';
import { repeat, TextInput, titleBar, badgeOf, TITLE_AREA, type EditorHost } from '../../mmi/screens/editor';
import { writingList } from '../../mmi/screens/writing';
import { drawText, TEXT, type TextBox, type TextEditor, writingLang } from '../../text/editor';
import { wrap } from '../../mmi/screens/popup';

/** the currencies' string ids in the Currency pickers' order (refs/hle/apps-conv-currency) */
export const CURRENCY_IDS = [451, 452, 454, 458, 449, 455, 456, 450, 447, 459];

/**
 * The exchange rates: one currency is the base and every other one's rate is how many of it one
 * base buys (the defaults all 1, EUR the base). x of currency a is x * rate(b) / rate(a) of b
 * (apps-conv-currency, the probe cur3: GBP 2.5 with EUR the base, 10 EUR = 25 GBP and 10 GBP =
 * 4 EUR). A new base divides every rate by its own (GBP 2.5 as the base: EUR and the others 0.4).
 *
 * The list holds the firmware's ten and up to fourteen more added by Rate settings > Add: 24 in
 * all, then Add answers "Unable to add rate. Exchange rate list full. Delete some items"
 * (apps-conv-rate-full/05-full); an added currency comes after KRW in the Currency converter's
 * pickers too (apps-conv-rate-add/39-added), in the order added. Kept for the session (NOT
 * ESTABLISHED: the firmware keeps them in its flash; not saved here).
 */
export const RATES_MAX = 24;

interface Currency {
  /** the firmware's string, or */
  id?: number;
  /** a name typed in Add */
  name?: string;
  rate: number;
}

class Rates {
  base = 0;
  list: Currency[] = CURRENCY_IDS.map((id) => ({ id, rate: 1 }));

  get n(): number {
    return this.list.length;
  }

  name(i: number): string {
    const c = this.list[i];
    return c.id !== undefined ? str(c.id) : c.name!;
  }

  /** added by Add (Options then has Delete: apps-conv-rate-add/20-new-opts) */
  added(i: number): boolean {
    return this.list[i].id === undefined;
  }

  /** the rate of currency i against the base */
  of(i: number): number {
    return this.list[i].rate;
  }

  setBase(i: number) {
    const r = this.list[i].rate;
    for (const c of this.list) c.rate /= r;
    this.list[i].rate = 1;
    this.base = i;
  }

  /** the rows below the base: every other currency, in the pickers' order */
  others(): number[] {
    return this.list.map((_, i) => i).filter((i) => i !== this.base);
  }

  /** a name already in the list ("Already exists": apps-conv-rate-add/26-exists, GBP typed) */
  has(name: string): boolean {
    return this.list.some((_, i) => this.name(i) === name);
  }

  add(name: string, rate: number) {
    this.list.push({ name, rate });
    this.changed();
  }

  remove(i: number) {
    this.list.splice(i, 1);
    if (this.base > i) this.base--;
    this.changed();
  }

  /** what follows a change of the list (the Currency converter's chosen units) */
  onChange: () => void = () => undefined;
  private changed() {
    this.onChange();
  }
}
export const rates = new Rates();

/** a rate as the list shows it (the Convertor's 15 characters) */
let fmt: (v: number) => string = (v) => String(v);
export function setRateFormat(f: (v: number) => string) {
  fmt = f;
}

const ROWS = 5, ROW = 19, Y0 = 17;
const BLINK_TICKS = 56, BLINK_LAG = 4.7;

/** a name in a list row: regular 16 px at (2, row + 1), cut with "..." to end by x 52 where the
 *  rate's box begins (apps-conv-rate-add/36-long-up: "ADGJM..." 46 px, not "ADGJMP..." 54) */
const NAME_AREA = 50;
/** a rate in a list row: bold, ending at x 120, cut with "..." to 65 px (36-long-up:
 *  "12345678..." from x 55); highlighted, one too wide starts at x 55 in its box and is cut at
 *  x 120 (35-long-saved: the "0" after "123456789" shows its first column only) */
const RATE_AREA = 65;

/**
 * Rate settings (Currency > Options 2; refs/hle/apps-conv-currency): the menu frame titled 12; the
 * rows of 19 px from y 17 (five shown, a scroll thumb, rows 125 wide): the base currency, then the
 * others with their rates. The base row: its code bold white at (5, row + 1); focused, the row
 * white, the tab arrows black at (7, row + 4) and (112, row + 4) and the code centred at
 * (125 - w) >> 1 (EUR at 51, GBP at 50). A rate row: the code regular 16 px white at (2, row + 1), the rate bold white
 * ending at x 120; focused, the row white, the code black and the rate in a menu-blue box over
 * x 52-122, rows 1-16 of the row.
 *
 * Options / Back. Left and right on the base row choose the base. Options: on the base row Add
 * alone (apps-conv-rate-add/02-base-opts); on a rate row Edit, Add, and Delete for a currency
 * that was added (03-opts, 20-new-opts).
 * Edit turns the box black with the rate in 0xDF1B from x 55 and a blinking cursor, the rest of
 * the list grey (0x9D18); digits and * (the point) type, Clear deletes (Cancel with nothing left);
 * OK saves: "Saved" (69), then the list. Add: `AddRate`. Delete: "Delete?" (4), Yes: "Deleted"
 * (116), then the list on the base row at the top (apps-conv-rate-add/23-deleted, 24-deleted-list).
 */
export class RateSettings implements Screen {
  /** 10.7 ms after the options' digit frame (apps-conv-currency rates: 24004.7, 24015.4); back
   *  from Add's Cancel 10.8 after the key (apps-conv-rate-add cancel) */
  lag = { enter: 10.7, update: 7.6, resume: 12.4 };
  sel = 0;
  top = 0;
  editing: string | null = null;
  cursor = true;
  private blink = 0;
  /** the next return's drawing time, when it differs: 4.3 ms after "Deleted" closes
   *  (apps-conv-rate-add delete-yes), 9.4 after Add's "Saved" (save), 10.8 after Add's Cancel
   *  (cancel) */
  nextResume: number | null = null;

  constructor(public done: () => void) {}

  resume() {
    this.lag = { enter: 10.7, update: 7.6, resume: this.nextResume ?? 12.4 };
    this.nextResume = null;
  }

  leave() {
    cancel(this.blink);
    this.done();
  }

  get n(): number {
    return rates.n;
  }

  /** the currency index of row i (0: the base) */
  cur(i: number): number {
    return i === 0 ? rates.base : rates.others()[i - 1];
  }

  /** a rate row, not highlighted (also the Add screen's rows above the new one) */
  paintRow(g: Gfx, i: number, y: number, grey = false) {
    const code = rates.name(this.cur(i));
    text(g, Font.F16, ellipsis(Font.F16, code, NAME_AREA), 2, y + 1, grey ? K.grey : C.text);
    const r = ellipsis(Font.F16B, fmt(rates.of(this.cur(i))), RATE_AREA);
    text(g, Font.F16B, r, 120 - width(Font.F16B, r), y + 1, grey ? K.grey : C.text);
  }

  paint(g: Gfx) {
    const keys: [string, string] = this.editing === null ? [sstr(5), sstr(1)] : [sstr(5), this.editing ? sstr(9) : sstr(2)];
    menuFrame(g, str(12), keys[0], keys[1], true);
    const rowW = 125, grey = this.editing !== null;
    for (let k = 0; k < ROWS; k++) {
      const i = this.top + k, y = Y0 + ROW * k, on = i === this.sel;
      const code = rates.name(this.cur(i));
      if (on) g.fill(0, y, rowW, ROW, C.hi);
      if (i === 0) {
        if (on) {
          blitMask(g, MASK.left, 7, y + 4, T.pickArrow);
          blitMask(g, MASK.right, 112, y + 4, T.pickArrow);
          text(g, Font.F16B, code, (125 - width(Font.F16B, code)) >> 1, y + 1, C.hiText);
        } else text(g, Font.F16B, code, 5, y + 1, grey ? K.grey : C.text);
        continue;
      }
      if (!on) {
        this.paintRow(g, i, y, grey);
        continue;
      }
      // highlighted: the whole name, cut at x 50 (apps-conv-rate-add/35-long-saved "ADGJMPT":
      // x 50 and 51 stay white before the rate's box at 52)
      g.clip(0, y, 50, ROW);
      text(g, Font.F16, code, 2, y + 1, C.hiText);
      g.unclip();
      const r = fmt(rates.of(this.cur(i)));
      if (this.editing !== null) {
        g.fill(52, y + 1, 71, 16, T.field);
        const w = text(g, Font.F16B, this.editing, 55, y + 1, T.stars);
        if (this.cursor) g.fill(55 + w, y + 1, 1, 16, T.cursor);
      } else {
        g.fill(52, y + 1, 71, 16, C.menuBg);
        const w = width(Font.F16B, r);
        g.clip(52, y + 1, 120 - 52, 16);
        text(g, Font.F16B, r, w > RATE_AREA ? 55 : 120 - w, y + 1, C.text);
        g.unclip();
      }
    }
    scrollThumb(g, this.top, ROWS, this.n);
  }

  moveTo(i: number) {
    this.sel = i;
    if (this.sel < this.top) this.top = this.sel;
    if (this.sel >= this.top + ROWS) this.top = this.sel - ROWS + 1;
    phone.invalidate();
  }

  private restartBlink() {
    cancel(this.blink);
    this.cursor = true;
    const step = (at: number) => {
      this.blink = after(at - time(), () => {
        if (phone.top !== this || this.editing === null) return;
        this.cursor = !this.cursor;
        phone.invalidate(BLINK_LAG);
        step(at + BLINK_TICKS * TICK);
      });
    };
    step(tickAfter(time(), BLINK_TICKS));
  }

  private edit() {
    this.editing = fmt(rates.of(this.cur(this.sel)));
    this.restartBlink();
    phone.invalidate();
  }

  /** Options > Add with the list full: its popup over the options, which close with it
   *  (apps-conv-rate-full/05-full: the title dimmed twice; 13.9 ms after the options' digit
   *  frame) */
  private full(o: OptionsPopup) {
    const p = new Popup(ICON.alert, wrap(str(492)), undefined, () => phone.pop(o));
    p.lag = { enter: 13.9, update: 13.9 };
    phone.push(p);
    sound.play('error', { lag: POPUP_LAG });
  }

  /** Options > Add: the Add screen */
  private add() {
    phone.push(new AddRate(this));
    // the options' digit is not typed when it is let go (apps-conv-rate-add/04-add)
    phone.swallowHeld();
  }

  /** Options > Delete: "Delete?" (10.2 ms after the options' digit frame: apps-conv-rate-add
   *  delete); Yes: "Deleted" 4.3 ms after the key, the list (on the base row, at the top) as it
   *  closes (delete-yes) */
  private remove(o: OptionsPopup) {
    const i = this.cur(this.sel);
    // over the options, which stay under it and under "Deleted" (21-delete-ask, 23-deleted:
    // the list dimmed twice)
    const q = new Question([str(4)], () => {
      // the list under the options is drawn as it was until "Deleted" closes (23-deleted)
      const p = new Popup(ICON.info, [str(116)], undefined, () => {
        rates.remove(i);
        this.sel = 0;
        this.top = 0;
        this.nextResume = 4.3;
        phone.pop(o);
      });
      p.lag = { enter: 4.3, update: 4.3 };
      phone.push(p);
      sound.play('info', { lag: POPUP_LAG });
    }, () => phone.pop(o));
    q.lag = { enter: 10.2, update: 10.2 };
    phone.push(q);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'end') return phone.home();
    if (this.editing !== null) return this.editKey(k);
    if (k === 'up' || k === 'down') return this.moveTo((this.sel + (k === 'down' ? 1 : this.n - 1)) % this.n);
    if (this.sel === 0 && (k === 'left' || k === 'right')) {
      rates.setBase((rates.base + (k === 'right' ? 1 : this.n - 1)) % this.n);
      return phone.invalidate();
    }
    if (k === 'rsk') return phone.pop(this);
    if (k === 'lsk') {
      // Options: Add on the base row; Edit, Add (and Delete for an added currency) on a rate row
      // (apps-conv-currency/10-rate-options, apps-conv-rate-add/02-base-opts, 20-new-opts)
      const what = this.sel === 0 ? ['add'] : rates.added(this.cur(this.sel)) ? ['edit', 'add', 'delete'] : ['edit', 'add'];
      const label: Record<string, string> = { edit: str(103), add: str(98), delete: str(99) };
      const o: OptionsPopup = new OptionsPopup(what.map((w) => ({ text: label[w] })), ([i]) => {
        if (what[i] === 'delete') return this.remove(o);
        if (what[i] === 'add' && this.n >= RATES_MAX) return this.full(o);
        phone.pop(o);
        if (what[i] === 'edit') this.edit();
        else this.add();
      });
      phone.push(o);
    }
  }

  private editKey(k: Key) {
    const v = this.editing ?? '';
    if (k === 'rsk') {
      if (!v) {
        this.editing = null;
        return phone.invalidate();
      }
      const del = () => {
        if (this.editing) this.editing = this.editing.slice(0, -1);
        this.restartBlink();
        phone.invalidate();
      };
      del();
      repeat('rsk', del);
      return;
    }
    if (k === 'ok') {
      const r = parseFloat(v);
      if (!v || !(r > 0)) {
        phone.push(new Popup(ICON.alert, [str(126)]));
        sound.play('error', { lag: POPUP_LAG });
        return;
      }
      rates.list[this.cur(this.sel)].rate = r;
      this.cursor = false;   // not under the popup (apps-conv-currency/14-rate-ok)
      // "Saved" over the list as it was being edited; the list again once it has gone
      // (apps-conv-currency/14-rate-ok)
      phone.push(new Popup(ICON.info, [str(69)], undefined, () => {
        this.editing = null;
        phone.invalidate();
      }));
      sound.play('info', { lag: POPUP_LAG });
      return;
    }
    let nv: string | null = null;
    if (k.length === 1 && k >= '0' && k <= '9') nv = v + k;
    else if (k === 'star' && !v.includes('.')) nv = v + '.';
    if (nv === null || nv.length > 15) return;
    this.editing = nv;
    this.restartBlink();
    phone.invalidate();
  }
}

// ---------------------------------------------------------------- Add

/** the new currency's name: the text editor's multi-tap in ABC, ten characters (the counter
 *  "10": apps-conv-rate-add/04-add; the 11th and 12th keys of 30-long-name do nothing) */
const NAME_MAX = 10;
const NAME_BOX: TextBox = { font: Font.F16B, x: 5, y: 75, rows: 1, fit: 10000, caret: 10000, get color() { return TEXT.color; }, wordDx: -1 };
/** a field shows the characters from its view's first that fit in this many pixels, the view
 *  moved to keep the cursor in it (apps-conv-rate-add long: "ADGJ"+M shows "DGJM" (32 px),
 *  "GJMP"+T "MPT" (27: "JMPT" is 33); left moves keep one character before the cursor:
 *  32-long-left5 "MPT" with the cursor after M); the rate's the same with 42 (34-long-rate:
 *  "012345", 42 px, of 15 digits): both end 9 px inside their boxes */
const NAME_VIEW = 32, RATE_VIEW = 42;
/** the unfocused name, cut with "..." to end by x 52 (33-long-name-off "ADGJ...", 39 px; not
 *  "ADGJM...", 49; the exact limit between them is NOT ESTABLISHED) */
const NAME_SHOWN = 47;
/** the rate: digits and the point, 15 characters (34-long-rate: 16 keys typed, 15 kept) */
const RATE_MAX = 15;

/**
 * Rate settings > Add (apps-conv-rate-add, apps-conv-rate-full): the list's last three rows at
 * y 17, 36, 55 and a new row at y 74 with the name and the rate; the "* ." hint (2abdf8) at (7, 95);
 * the thumb on a 76-row track for 4 rows of the list and the new one (66-92 with 11 rows, 81-92
 * with 24). The name focused: a C.hi-coloured frame over x 0-51 rows 74-91 round a T.field box
 * x 2-46, the name bold in the editor's colour from (5, 75) with the editor's cursor; the title
 * bar the editor's (the characters left, "Rate settings" scrolling, the ABC badge); Options
 * (Save, Writing options) and Cancel / Clear. The rate focused: the frame over x 55-119 round
 * the box x 60-114, the rate bold from x 63; the plain title; Save and Cancel / Clear. Down and
 * up move between them.
 *
 * Save (the rate's left soft key, OK, the name's Options > Save): no name or no rate "Invalid
 * entry value" (126), a name in the list "Already exists" (3), both for 2018 ms with the focus
 * kept; else "Saved" (69), then the list on the new row, the last. Cancel on an empty name: the
 * list, on its last row (29-cancelled: KRW at the bottom).
 */
export class AddRate implements EditorHost {
  /** 23.1 ms after the options' digit frame (apps-conv-rate-add add: 27803.1, 27826.2); a field
   *  7.5 (down) and 17.2 (up: the title bar too); a digit of the rate 6.2 */
  lag = { enter: 23.1, update: 6.2, resume: 10.8 };
  title = str(12);
  input: TextInput;
  rate = '';
  field = 0;
  view = 0;
  readonly titleMarquee = new Marquee();
  private rateCursor = true;
  private blink = 0;

  /** the list's length when Add opened: its rows stay as they were under "Saved" (18-saving) */
  private n0: number;

  constructor(public list: RateSettings) {
    this.n0 = list.n;
    this.input = new TextInput({ lang: writingLang(), max: NAME_MAX, box: NAME_BOX, t9: false, kase: 'AB' }, this, false);
    list.sel = list.n - 1;
    list.top = Math.max(0, list.n - ROWS);
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  restartBlink() {
    if (this.field === 0) this.input.restartBlink();
    else this.restartRateBlink();
  }

  /** the cursor's first blink 507.8 ms after the screen's frame (add: 28334.0), 507.2 after a
   *  move's (rate) */
  enter() {
    this.input.startBlink(507.8 + this.lag.enter - this.lag.update);
    this.startTitle(this.lag.enter - 6.2);
  }

  /** back from a popup: the cursor's first blink 506.2 ms after the frame on the name
   *  (ok-empty), 505.8 on the rate (rate-ok-empty) */
  resume() {
    if (this.field === 0) {
      this.input.restartBlink();
      this.startTitle(this.lag.resume);
    } else this.restartRateBlink(505.8 + this.lag.resume - BLINK_LAG);
  }

  leave() {
    this.input.stopBlink();
    cancel(this.blink);
    this.titleMarquee.stop();
  }

  private startTitle(drawn: number) {
    this.titleMarquee.start(width(Font.F16B, this.title), TITLE_AREA, drawn, () => phone.top === this && this.field === 0);
  }

  private restartRateBlink(first = 507.2) {
    cancel(this.blink);
    this.rateCursor = true;
    const step = (ms: number) => {
      this.blink = after(ms, () => {
        if (phone.top === this && this.field === 1) {
          this.rateCursor = !this.rateCursor;
          phone.invalidate(BLINK_LAG);
        }
        step(BLINK_TICKS * TICK);
      });
    };
    step(first);
  }

  /** the name's view: from the first character shown, those that fit in NAME_VIEW */
  private nameView(): [number, number] {
    const ch = this.ed.chars, c = this.ed.cursor;
    if (c - 1 < this.view) this.view = Math.max(0, c - 1);
    while (this.view < c && width(Font.F16B, ch.slice(this.view, c).join('')) > NAME_VIEW) this.view++;
    let e = this.view;
    while (e < ch.length && width(Font.F16B, ch.slice(this.view, e + 1).join('')) <= NAME_VIEW) e++;
    return [this.view, e];
  }

  paint(g: Gfx) {
    const onName = this.field === 0, list = this.list;
    const right = (onName ? this.ed.empty : !this.rate) ? sstr(2) : sstr(9);
    menuFrame(g, onName ? '' : this.title, onName ? sstr(5) : sstr(6), right, true);
    if (onName) titleBar(g, this.title, this.ed.left, badgeOf(this.ed), this.titleMarquee);
    const n = this.n0;
    // the list's rows above the new one, grey (apps-conv-rate-add/04-add)
    for (let k = 0; k < 3; k++) list.paintRow(g, n - 3 + k, Y0 + ROW * k, true);
    const y = Y0 + ROW * 3;
    if (onName) {
      g.fill(0, y, 52, 18, T.fieldFrame);
      g.fill(2, y + 1, 45, 16, T.field);
      const [s, e] = this.nameView();
      const before = width(Font.F16B, this.ed.chars.slice(0, s).join(''));
      const shown = width(Font.F16B, this.ed.chars.slice(s, e).join(''));
      this.ed.box = { ...NAME_BOX, x: 5 - before };
      // the cursor after the last character shown is in the clip, the next character not
      // (32-long-left5: "MPT" and none of the W after it)
      g.clip(5, y + 1, shown + (this.ed.cursor === e ? 1 : 0), 16);
      drawText(g, this.ed, { first: 0 }, false);
      g.unclip();
    } else {
      text(g, Font.F16B, ellipsis(Font.F16B, this.ed.text, NAME_SHOWN), 5, y + 1, C.text);
      g.fill(55, y, 65, 18, T.fieldFrame);
      g.fill(60, y + 1, 55, 16, T.field);
    }
    // the rate: the last characters that fit (typed at the end only)
    let r = this.rate;
    while (width(Font.F16B, r) > RATE_VIEW) r = r.slice(1);
    const w = text(g, Font.F16B, r, 63, y + 1, onName ? C.text : T.stars);
    if (!onName && this.rateCursor) g.fill(63 + w, y + 1, 1, 16, T.cursor);
    blitMask(g, 'cla/2abdf8', 7, 95, C.text);
    scrollThumb(g, n - 3, 4, n + 1, Y0, 76);
  }

  /** move the focus: down 7.5 ms, up 17.2 (the title bar drawn) after the key */
  private focus(f: number, lag: number) {
    this.field = f;
    if (f === 0) {
      this.ed.cursorOn = true;
      // the first blink 509.8 ms after the frame (up: 41707.2, 42217.0)
      this.input.startBlink(509.8 + lag - 6.2);
      this.startTitle(lag);
    } else {
      this.ed.commit();
      this.titleMarquee.stop();
      this.restartRateBlink(507.2 + lag - BLINK_LAG);
    }
    phone.invalidate(lag);
  }

  private popup(icon: string, s: number, lag: number) {
    const p = new Popup(icon, [str(s)]);
    p.lag = { enter: lag, update: lag };
    phone.push(p);
    sound.play(icon === ICON.info ? 'info' : 'error', { lag: POPUP_LAG });
  }

  /** Save: the checks, "Saved" (11.1 ms after Save's press; OK's 10.4 after its release), the
   *  list as it closes (apps-conv-rate-add save, ok-save) */
  private save(lag: number) {
    this.ed.commit();
    const name = this.ed.text, r = parseFloat(this.rate);
    if (!name || !this.rate || !(r >= 0)) return this.popup(ICON.alert, 126, lag);
    if (rates.has(name)) return this.popup(ICON.alert, 3, lag);
    rates.add(name, r);
    const list = this.list;
    list.sel = list.n - 1;
    list.top = Math.max(0, list.n - ROWS);
    const p = new Popup(ICON.info, [str(69)], undefined, () => {
      list.nextResume = 9.4;
      phone.pop(this);
    });
    p.lag = { enter: lag, update: lag };
    phone.push(p);
    sound.play('info', { lag: POPUP_LAG });
  }

  private options() {
    const o: OptionsPopup = new OptionsPopup([{ text: str(62) }, { text: str(317) }], ([i]) => {
      phone.pop(o);
      if (i === 0) this.save(11.1);
      else phone.push(writingList(this));
    });
    phone.push(o);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'end') return phone.home();
    if (this.field === 0) {
      // OK on the name acts on its release (ok-empty: "Invalid entry value" 10.8 ms after it)
      if (k === 'ok') {
        if (how === 'up') this.save(10.8);
        return;
      }
      if (this.input.key(k, how) || how !== 'down') return;
      if (k === 'lsk') return this.options();
      if (k === 'rsk') {
        this.list.nextResume = 10.8;
        return phone.pop(this);
      }
      if (k === 'down' || k === 'up') return this.focus(1, 7.5);
      return;
    }
    // the rate: OK refuses an empty rate on its press (rate-ok-empty: 11.6 ms after it) and
    // saves on its release (ok-save: "Saved" 10.4 ms after it)
    if (k === 'ok') {
      if (how === 'down' && !this.rate) this.popup(ICON.alert, 126, 11.6);
      else if (how === 'up' && this.rate) this.save(10.4);
      return;
    }
    if (how !== 'down') return;
    if (k === 'lsk') return this.save(11.1);
    if (k === 'up' || k === 'down') return this.focus(0, 17.2);
    if (k === 'rsk') {
      if (!this.rate) {
        this.list.nextResume = 10.8;
        return phone.pop(this);
      }
      const del = () => {
        this.rate = this.rate.slice(0, -1);
        this.restartRateBlink();
        phone.invalidate();
      };
      del();
      repeat('rsk', del);
      return;
    }
    let nv: string | null = null;
    if (k.length === 1 && k >= '0' && k <= '9') nv = this.rate + k;
    else if (k === 'star' && !this.rate.includes('.')) nv = this.rate + '.';
    if (nv === null || nv.length > RATE_MAX) return;
    this.rate = nv;
    this.restartRateBlink();
    phone.invalidate();
  }
}
