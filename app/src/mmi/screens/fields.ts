import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone } from '../phone';
import type { Key } from '../keys';
import { blitMask, C, softKeys } from '../ui';
import { FormScreen, type FormField } from './form';
import { TextInput, drawBadge, badgeOf, repeat, type EditorHost } from './editor';
import { caret, drawText, layout, TEXT, TextEditor, type Measure, type TextBox, writingLang } from '../../text/editor';
import { T } from '../theme';
import { NumberCursor, invertColumn } from './numentry';

/**
 * The multi-field editor (Messages > Create message; text-fields), on the shared setting form
 * (form.ts, wave 1D): its fields are 19-px lines from y 17, up / down move between them. Here a
 * recipients field ("To", one line) and the message body (a text editor, four lines). The
 * title holds the focused field's characters left, the message's part ("1/6") and, on the body,
 * the input mode's badge; the form shows its scroll bar (x 126-127, all of it while the fields
 * fit) and draws its rows 125 wide.
 *
 * - To focused: the form's white row with "To" (regular 16 px, black at (5, 18)) and a black
 *   entry box (x 26-122, rows 18-33), the numbers in regular 16 px 0xDF1B from (29, 18), each
 *   followed by ";". Unfocused: "To" and the numbers white on the background.
 * - The body focused: a 2-px white frame (x 0-124, rows 36-111) round black, the text in regular
 *   16 px from (5, 39). Unfocused: "Message" in bold 16 px white at (5, 38), or the text in
 *   regular 16 px white from (5, 39).
 * - Soft keys Options / Back (Clear with something to clear); on the body the send icon between.
 */

/** The message body's text area (text-fields body-good: regular 16 px from (5, 39)); its line
 *  width, rows and scrolling are not measured yet (a long message is wave 2D's): Memo's less
 *  the frame. */
const BODY_BOX: TextBox = { font: Font.F16, x: 5, y: 39, rows: 4, fit: 113, caret: 107, color: TEXT.color, wordDx: 0, cursorDy: -1, pitch: 17, pendDy: -1 };

/** GSM 7-bit for the message counter: the default alphabet costs one, its extension two (918
 *  for six parts of 153; text-fields: "Good" leaves 914). */
const GSM_EXT = new Set(['^', '{', '}', '\\', '[', '~', ']', '|', '€', '\f']);
export const gsm: Measure = (ch) => (GSM_EXT.has(ch) ? 2 : 1);

/** the send icon: a mask at (56, 113), tinted as the centre tick (text-fields body) */
const SEND = 'cla/29e122';
const NUMBER_MAX = 20;

/** "To": numbers typed with the keypad (digits, * and #) on the press; Clear deletes and
 *  repeats while held, from the last number back into the ones before. */
export class ToField implements FormField {
  lines = 1;
  numbers: string[] = [];
  number = '';
  /** a recipient added from Contacts shows as the contact's name (wave 3B: refs/hle/cross-pick,
   *  cross-contacts-msg: "Bob;"), and Clear takes it off whole (cross-pick clear); numbers typed
   *  show as typed */
  labels = new Map<string, string>();

  /** a recipient added whole (from Contacts, the call log, a message), shown by `name` if given */
  add(number: string, name?: string | null) {
    this.numbers.push(number);
    if (name) this.labels.set(number, name);
  }

  constructor(public host: MessageEditor) {}

  get empty() {
    return !this.number && !this.numbers.length;
  }

  get text(): string {
    return [...this.numbers.map((n) => this.labels.get(n) ?? n), ...(this.number ? [this.number] : [])].map((n) => n + ';').join(' ');
  }

  /** leaving the field ends the number being typed: the next one starts after it */
  blur() {
    if (this.number) this.numbers.push(this.number);
    this.number = '';
    this.cur.reset();
  }

  /** the cursor in the number being typed (mmi/screens/numentry.ts: refs/hle/msg-create-to-cursor) */
  cur = new NumberCursor();

  paint(g: Gfx, top: number, on: boolean) {
    const ed = this.host.body.input.ed;
    text(g, Font.F16, str(145), 5, top + 1, on ? C.hiText : C.text);
    if (!on) {
      text(g, Font.F16, this.text, 29, top + 1, C.text);
      return;
    }
    g.fill(26, top + 1, 97, 16, T.field);
    const w = width(Font.F16, this.text);
    // after a finished number the cursor stands where the next one starts, past "; " (2D:
    // refs/hle/msg-drafts/11-viewer, x 85 after "5550003;")
    const gap = !this.number && this.numbers.length ? width(Font.F16, ' ') : 0;
    // while a number is typed the cursor stands after its digits, under its ";" (wave 3B:
    // refs/hle/cross-incall/12-typed, "555" with the cursor at x 50, the ";" drawn over it)
    const semi = this.number ? width(Font.F16, ';') : 0;
    text(g, Font.F16, this.text, 29, top + 1, TEXT.color);
    // the cursor inverts what is under it (the ";" there turns 0x20E4: cross-incall/12-typed);
    // moved back into the number, after the digits before it, as at the end (msg-create-to-
    // cursor: not a pixel to the left, as the number boxes' is)
    const at = this.cur.at(this.number);
    const cx = 29 + w + gap - semi - width(Font.F16, this.number.slice(at));
    if (ed.cursorOn) invertColumn(g, cx, top + 1, 16, T.field, T.cursor);
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (how !== 'down') return k.length === 1 || k === 'star' || k === 'hash' || ((k === 'left' || k === 'right') && !!this.number);
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      this.number = this.cur.insert(this.number, ch, NUMBER_MAX);
      this.changed();
      return true;
    }
    // left and right within the number being typed (into the numbers before it: NOT ESTABLISHED)
    if (this.number && this.cur.move(this.number, k)) {
      this.changed();
      return true;
    }
    if (k === 'rsk' && !this.empty) {
      this.clear();
      // every repeat draws the field again, with nothing left to delete too (text-fields
      // to-cleared)
      repeat(k, () => {
        this.clear();
        this.changed();
      });
      return true;
    }
    return false;
  }

  private clear() {
    if (this.number) {
      // the digit before the cursor; none at the number's start (as contacts-number-cursor's)
      if (!this.cur.at(this.number)) return;
      this.number = this.cur.del(this.number);
    }
    else if (this.numbers.length && this.labels.has(this.numbers[this.numbers.length - 1])) this.labels.delete(this.numbers.pop()!);
    else if (this.numbers.length) this.number = this.numbers.pop()!.slice(0, -1);
    else return;
    this.changed();
  }

  private changed() {
    this.host.restartBlink();
    phone.invalidate();
  }
}

/** the message body: a text editor; up on its first line goes to the field above */
export class BodyField implements FormField {
  input: TextInput;
  scroll = { first: 0 };
  focused = false;

  constructor(host: MessageEditor) {
    this.input = new TextInput({ lang: writingLang(), max: 918, measure: gsm, box: BODY_BOX }, host, false);
  }

  /** the text's lines as laid out, the cursor's line among them */
  textLines(): number {
    const ed = this.input.ed;
    const L = layout(ed.chars, ed.box);
    return Math.max(L.lines.length, caret(L, ed.chars, ed.cursor, ed.box).line + 1);
  }

  /** Focused, the box grows to five of the form's lines once the text has four (the To row then
   *  scrolls away) and shows five of the text's, the cursor's last (wave 3C: refs/hle/
   *  msg-long-send, probe body1: 3 lines in the 76-row box under To, 4 and more in a 95-row box
   *  from row 17); unfocused, four */
  get lines(): number {
    return this.focused && this.textLines() >= 4 ? 5 : 4;
  }

  blur() {
    this.focused = false;
  }

  paint(g: Gfx, top: number, on: boolean) {
    const ed = this.input.ed;
    if (on) {
      const h = 19 * this.lines;
      g.fill(0, top, 125, h, T.fieldFrame);
      g.fill(2, top + 2, 121, h - 4, T.field);
      ed.box = { ...BODY_BOX, y: top + 3, rows: this.lines };
      drawText(g, ed, this.scroll, false);
    } else if (ed.empty) text(g, Font.F16B, str(176), 5, top + 2, C.text);
    else {
      // unfocused, the text's first lines as the focused field lays them out (2D: msg-reply/
      // 05-forward, "Second 5551234" over "call me", 17 rows apart)
      const L = layout(ed.chars, ed.box);
      L.lines.slice(0, 4).forEach((l, i) =>
        text(g, Font.F16, ed.chars.slice(l.start, l.end).join(''), 5, top + 3 + 17 * i, C.text));
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    return this.input.key(k, how);
  }

  /** back on the body the case is the one chosen again (text-fields down-body: T9 Ab after
   *  "Good ") */
  focus() {
    this.focused = true;
    const ed = this.input.ed;
    if (!ed.num) ed.kase = ed.mode;
  }
}

export class MessageEditor extends FormScreen implements EditorHost {
  to: ToField;
  body: BodyField;

  constructor() {
    const fields: FormField[] = [];
    super(str(170), fields, { keys: [sstr(5), sstr(1)] });
    this.to = new ToField(this);
    this.body = new BodyField(this);
    fields.push(this.to, this.body);
    this.opts.back = () => phone.pop(this);
    // drawing times: 14.7 ms with an empty message, about 0.6 ms more a character of it
    // (text-fields bodyclear: 14.7-19.4); opening not measured (as the memo editor's)
    Object.defineProperty(this, 'lag', {
      get: () => {
        const update = 14.7 + 0.6 * Math.min(this.ed.chars.length, 8);
        return { enter: 20.0, update, resume: update };
      },
    });
  }

  get ed(): TextEditor {
    return this.body.input.ed;
  }

  restartBlink() {
    this.body.input.restartBlink();
  }

  enter() {
    super.enter();
    this.body.input.startBlink();
  }

  resume() {
    super.resume();
    this.body.input.restartBlink();
  }

  leave() {
    super.leave();
    this.body.input.stopBlink();
  }

  focusOn(i: number) {
    super.focusOn(i);
    this.restartBlink();
  }

  paint(g: Gfx) {
    // the view follows the body as it grows (as little as needed: FormScreen.focusOn's rule)
    const onBody0 = this.sel === 1;
    if (onBody0 && 1 + this.body.lines > this.topLine + 5) this.topLine = 1 + this.body.lines - 5;
    super.paint(g);
    const ed = this.ed, onBody = this.sel === 1;
    // the title row and soft keys are this editor's, over the form's
    g.fill(0, 0, W, 16, C.menuBg);
    const n = String(onBody ? ed.left : NUMBER_MAX - this.to.number.length);
    text(g, Font.F16B, n, 14 - (width(Font.F16B, n) >> 1), 0, C.text);
    // parts of 160 / 153 GSM characters, or 70 / 67 UCS2 ones (2D's Character support: the
    // editor's max is then 402)
    const ucs2 = ed.max === 402;
    const part = ed.used <= (ucs2 ? 70 : 160) ? 1 : Math.ceil(ed.used / (ucs2 ? 67 : 153));
    text(g, Font.F16B, `${part}/6`, 53, 0, C.text);
    if (onBody) drawBadge(g, badgeOf(ed));
    g.fill(125, 17, 1, 95, C.menuBg);
    // the scroll bar by pixels: To's 19 rows, the body's box (76 or 95), 17 a text line past
    // five; the thumb floor(95 * 95 / all) rows (probe body1: 79 for 4-5 lines, 68 for 6, 60 for
    // 7, all at the bottom; with To shown the whole bar)
    const tl = onBody ? this.body.textLines() : 0;
    const all = 19 + 19 * (onBody ? this.body.lines : 4) + 17 * Math.max(0, tl - 5);
    if (all <= 95) g.fill(126, 17, 2, 95, T.thumb);
    else {
      g.fill(126, 17, 2, 95, C.menuBg);
      const h = Math.floor((95 * 95) / all), at = 19 * this.topLine + 17 * this.body.scroll.first;
      g.fill(126, 17 + Math.floor(((95 - h) * at) / (all - 95)), 2, h, T.thumb);
    }
    g.fill(0, 113, W, 15, C.menuBg);
    const empty = onBody ? ed.empty : this.to.empty;
    softKeys(g, sstr(ed.spell && onBody ? 40 : 5), sstr(empty ? 1 : 9));
    if (onBody) blitMask(g, SEND, 56, 113, T.tick);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    // the soft keys' row is this editor's; the form moves between the fields
    super.key(k, how);
  }
}
