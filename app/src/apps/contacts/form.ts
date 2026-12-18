import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, softKeys } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { centreKey, ellipsis, icon, Marquee, MASK } from '../../mmi/chrome';
import { FormScreen, label, type FormField } from '../../mmi/screens/form';
import { TextInput, drawBadge, badgeOf, repeat, type EditorHost } from '../../mmi/screens/editor';
import { drawText, TEXT, type TextBox, type TextEditor, writingLang } from '../../text/editor';
import type { NumberType } from '../../model/stores';
import { CARD } from './view';
import { IMG, numberIcon } from './list';
import { typeName } from './view';
import { NumberCursor, cursorX, invertColumn, numberView } from '../../mmi/screens/numentry';

/**
 * The contact form (Create contact, Edit, Own numbers' Edit; contacts-create, contacts-sim): the
 * shared setting form (form.ts) with fields of two 19-px lines from y 17, five lines shown, the
 * scroll bar at x 126 and the rows 125 wide. A field's icon at (2, top + 2), its label in
 * regular 16 px at (20, top + 1); its value in bold 16 px at (20, top + 20), or focused, a black
 * entry box (x 17-122, rows top + 20 to top + 35) with the value in 0xDF1B and the cursor.
 *
 * - The name: a text editor (multi-tap Abc), 20 characters in the phone, 14 on the SIM. While
 *   it is focused the title is the editor's: the characters left, the title (scrolling between
 *   x 31 and 98 when it does not fit there) and the input mode's badge.
 * - Numbers: digits, `*`, `#` typed on the press; Clear deletes, held it repeats.
 * - Share contact (phone contacts): a checkbox, OK ticks it; the centre soft key is the tick.
 *
 * Soft keys Options and Cancel (Clear while the focused field has something). OK saves.
 */
const NAME_BOX: TextBox = { font: Font.F16B, x: 20, y: 0, rows: 1, fit: 1000, caret: 1000, get color() { return TEXT.color; }, wordDx: -1 };
/** the cursor never goes past x 111 in an entry box: a longer value is drawn further left */
const CURSOR_MAX = 111;

/** the title's place between the counter and the badge (contacts-create marquee: "Create contact"
 *  from x 31, clipped at 98) */
const TITLE_X = 31, TITLE_W = 67;
/** a title up to 70 px wide is centred and still ("Add channel", 70: refs/hle/msg-bcast-channels/
 *  07-title); a wider one scrolls ("Voice server", 74: msg-voiceserver/04-marquee) */
const TITLE_FITS = 70;

export class NameField implements FormField {
  lines = 2;
  labelX = 20;
  constructor(public form: ContactForm, public label = str(81), public iconName = CARD) {}

  get ed(): TextEditor {
    return this.form.input.ed;
  }

  get empty() {
    return this.ed.empty;
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    icon(g, this.iconName, 2, top + 2);
    label(g, this.label, top, on, false, rowW, 20);
    if (!on) {
      text(g, Font.F16B, ellipsis(Font.F16B, this.ed.text, rowW - 2 - 20), 20, top + 20, C.text);
      return;
    }
    g.fill(17, top + 20, 106, 16, T.entry);
    // a text that would put the cursor past x 111 is drawn further left (as the numbers)
    const w = width(Font.F16B, this.ed.chars.slice(0, this.ed.cursor).join(''));
    this.ed.box = { ...NAME_BOX, x: Math.min(20, CURSOR_MAX - w), y: top + 20 };
    const c = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(17, top + 20, 106, 16);
    drawText(g, this.ed, { first: 0 }, false);
    [g.cx0, g.cy0, g.cx1, g.cy1] = c;
  }

  /** leaving the name commits a letter still waiting (contacts-own down: the number's cursor
   *  blinks from the move) */
  blur() {
    this.ed.commit();
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    return this.form.input.key(k, how);
  }
}

export class NumberField implements FormField {
  lines = 2;
  labelX = 20;
  constructor(public form: ContactForm, public type: NumberType | 'sim' | 'own', public number = '', public max = 40) {}

  /** the default number has the starred icon: the first, unless the form was opened for a number
   *  of another type (contacts-create/08-telephone: Mobile starred, Telephone plain; contacts-copy
   *  /05-telephone: a copy's Telephone starred, Mobile plain) */
  get first(): boolean {
    return (this.form.defaultNumber ?? this.form.fields.find((f) => f instanceof NumberField)) === this;
  }

  get empty() {
    return !this.number;
  }

  get label(): string {
    return this.type === 'sim' || this.type === 'own' ? str(86) : typeName(this.type);
  }

  get iconName(): string {
    return this.type === 'sim' ? IMG.sim : this.type === 'own' ? OWN_ICON : numberIcon(this.type, this.first);
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    icon(g, this.iconName, 2, top + 2);
    label(g, this.label, top, on, false, rowW, 20);
    if (!on) {
      // cut with "..." before row width - 2 (contacts-sim/07-name-again: "5550012345678...")
      text(g, Font.F16B, ellipsis(Font.F16B, this.number, rowW - 2 - 20), 20, top + 20, C.text);
      return;
    }
    g.fill(17, top + 20, 106, 16, T.entry);
    // a number too long for the box shows its end, the cursor at x 111 (contacts-sim/
    // 06-number-full: 22 digits, the cursor at 111, the box clipping at 17); with the cursor
    // moved back into it, the digit before the cursor stays in view (mmi/screens/numentry.ts)
    const at = this.cur.at(this.number);
    const v = numberView(Font.F16B, this.number, at, 20, CURSOR_MAX, 103);
    const c = [g.cx0, g.cy0, g.cx1, g.cy1];
    g.clip(20, top + 20, 103, 16);
    text(g, Font.F16B, v.text, v.tx, top + 20, TEXT.color);
    [g.cx0, g.cy0, g.cx1, g.cy1] = c;
    if (this.form.ed.cursorOn) invertColumn(g, cursorX(Font.F16B, this.number, at, v.x), top + 20, 16, T.entry, TEXT.cursor);
  }

  /** the cursor (mmi/screens/numentry.ts), at the end whenever the field is focused again */
  cur = new NumberCursor();

  blur() {
    this.cur.reset();
  }

  /** a number entry (mmi/screens/numentry.ts) */
  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (how !== 'down') return k.length === 1 || k === 'star' || k === 'hash' || k === 'left' || k === 'right';
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      this.number = this.cur.insert(this.number, ch, this.max);
      this.changed();
      return true;
    }
    if (this.cur.move(this.number, k)) {
      this.changed();
      return true;
    }
    if (k === 'rsk' && this.number) {
      const del = () => {
        this.number = this.cur.del(this.number);
        this.changed();
      };
      del();
      repeat(k, del);
      return true;
    }
    return false;
  }

  private changed() {
    this.form.restartBlink();
    phone.invalidate();
  }
}

/** Caller ringtone (wave 3B, refs/hle/cross-ringtone chosen): its icon (cla/25bca4) at (2, top +
 *  2), the label regular at (20, top + 1), the file's name bold at (20, top + 20) */
export class RingtoneField implements FormField {
  lines = 2;
  file = '';
  labelX = 20;

  get empty() {
    return true;
  }

  /** Caller ringtone: a label as the others (Polish "Dzwonek kontaktu" scrolls focused:
   *  refs/hle-pl/cross-ringtone/04-chosen) */
  get label(): string {
    return str(544);
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    const col = on ? C.hiText : C.text;
    icon(g, 'cla/25bca4', 2, top + 2);
    // clipped, not cut with "...", when not focused too (Polish "Dzwonek kontakt":
    // refs/hle-pl/cross-ringtone/05-form-down)
    if (on) label(g, this.label, top, on, false, rowW, 20);
    else {
      g.clip(20, top, rowW - 5 - 20, 19);
      text(g, Font.F16, this.label, 20, top + 1, col);
      g.clip(0, 17, W, 95);
    }
    text(g, Font.F16B, this.file, 20, top + 20, col);
  }

  key(): boolean {
    return false;
  }
}

/** Share contact: a checkbox and its label in bold 16 px at (20, top + 1), the box at (2, top + 4)
 *  (contacts-create/09-share, 10-share-ticked) */
export class ShareField implements FormField {
  lines = 2;
  on = false;

  get empty() {
    return true;
  }

  paint(g: Gfx, top: number, focused: boolean, rowW: number) {
    const col = focused ? C.hiText : C.text;
    blitMask(g, this.on ? MASK.checkOn : MASK.checkOff, 2, top + 4, col);
    // clipped before x (row width - 3) focused, cut with "..." otherwise (Polish "Udostępnij
    // kontak", drawn to x 121 beside the scroll bar: refs/hle-pl/contacts-create/09-share)
    const s = str(1135), end = rowW - 3;
    if (focused) {
      g.clip(20, top, end - 20, 19);
      text(g, Font.F16B, s, 20, top + 1, col);
      g.unclip();
      g.clip(0, 17, W, 95);
    } else text(g, Font.F16B, ellipsis(Font.F16B, s, end - 20), 20, top + 1, col);
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (k !== 'ok') return false;
    if (how === 'down') {
      this.on = !this.on;
      phone.invalidate();
    }
    return true;
  }
}

/** Own numbers' number icon (contacts-own) */
export const OWN_ICON = IMG.own;

export type ContactField = NameField | NumberField | ShareField;

export class ContactForm extends FormScreen implements EditorHost {
  input: TextInput;
  name: NameField;
  readonly titleMarquee = new Marquee();
  /** the default number's field, when not the first */
  defaultNumber?: NumberField;
  /** a copy (Copy to phone): saved as a new phone contact, "Copy completed"; gets its id */
  copying?: (id: string | null) => void;

  constructor(public title: string, public nameMax: number, name: string, public hooks: {
    options?: (f: ContactForm) => void;
    save?: (f: ContactForm) => void;
    cancel?: (f: ContactForm) => void;
    end?: (f: ContactForm) => void;
  } = {}) {
    const fields: FormField[] = [];
    super(title, fields, { keys: [sstr(5), sstr(2)] });
    this.input = new TextInput({ lang: writingLang(), max: nameMax, box: NAME_BOX, t9: false, kase: 'Ab' }, this, false);
    for (const ch of name) this.input.ed.put(ch);
    this.name = new NameField(this);
    fields.push(this.name);
    this.opts.save = () => this.hooks.save?.(this);
    this.opts.back = () => this.hooks.cancel?.(this);
    // the form 35.5 ms after Create (contacts-create open: the Contacts menu's frame at +7.7, the
    // form 27.7 later), a field 12.4 ms after up or down (down)
    this.lag = { enter: 27.7, update: 12.4, resume: 27.7 };
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  add(f: FormField) {
    this.fields.push(f);
  }

  restartBlink() {
    this.input.restartBlink();
  }

  /** the cursor's first blink 512.3 ms after the form's frame (contacts-create open), 504.6 after
   *  a move's (down) */
  firstBlink = 512.3;

  enter() {
    super.enter();
    this.input.startBlink(this.firstBlink + this.lag.enter - this.lag.update);
    this.startTitle(this.lag.enter);
  }

  resume() {
    super.resume();
    this.input.restartBlink();
    this.startTitle(this.lag.resume ?? this.lag.enter);
  }

  leave() {
    super.leave();
    this.input.stopBlink();
    this.titleMarquee.stop();
  }

  focusOn(i: number) {
    super.focusOn(i);
    this.ed.cursorOn = true;
    this.input.startBlink(504.6);
    this.startTitle(this.lag.update);
  }

  /** the title scrolls while the name is focused and it does not fit (contacts-create marquee:
   *  the first step 1215.4 ms after the form's frame, 10.9 sooner than a list row's) */
  private startTitle(drawn: number) {
    if (this.field === this.name && width(Font.F16B, this.title) > TITLE_FITS) this.titleMarquee.start(width(Font.F16B, this.title), TITLE_W, drawn - 10.9, () => phone.top === this);
    else this.titleMarquee.stop();
  }

  /** what the focused field holds: Clear or Cancel */
  get fieldEmpty(): boolean {
    const f = this.field as ContactField;
    return f.empty;
  }

  /** nothing typed anywhere */
  get blank(): boolean {
    return this.fields.every((f) => (f as ContactField).empty);
  }

  /** the picture as last drawn on top: the firmware draws only the window in front, so a change
   *  under a popup (a multi-tap letter committing under "Save?") does not show until the form is
   *  in front again (contacts-create-ask/07-end) */
  private snap: Uint16Array | null = null;

  paint(g: Gfx) {
    if (phone.top !== this && this.snap) {
      g.px.set(this.snap);
      return;
    }
    this.paintNow(g);
    this.snap = phone.top === this ? g.px.slice() : null;
  }

  private paintNow(g: Gfx) {
    const share = this.field instanceof ShareField;
    this.keys = [sstr(5), sstr(this.fieldEmpty ? 2 : 9)];
    super.paint(g);
    g.fill(0, 0, W, 16, C.menuBg);
    if (this.field === this.name) {
      const n = String(this.ed.left);
      text(g, Font.F16B, n, 14 - (width(Font.F16B, n) >> 1), 0, C.text);
      const w = width(Font.F16B, this.title);
      if (w <= TITLE_FITS) text(g, Font.F16B, this.title, (W - w) >> 1, 0, C.text);
      else {
        g.clip(TITLE_X, 0, TITLE_W, 16);
        text(g, Font.F16B, this.title, TITLE_X + this.titleMarquee.pos, 0, C.text);
        g.unclip();
      }
      drawBadge(g, badgeOf(this.ed));
    } else text(g, Font.F16B, this.title, (W - width(Font.F16B, this.title)) >> 1, 0, C.text);
    if (share) centreKey(g);
  }

  private pressed = new Set<Key>();

  key(k: Key, how: 'down' | 'up' | 'long') {
    // the key that opened the form (Contacts' 2) is not typed when it is let go here
    if (how === 'down') this.pressed.add(k);
    else if (!this.pressed.has(k)) return;
    else if (how === 'up') this.pressed.delete(k);
    if (how === 'down' && k === 'lsk') {
      this.hooks.options?.(this);
      return;
    }
    if (how === 'down' && k === 'end') {
      (this.hooks.end ?? (() => phone.home()))(this);
      return;
    }
    super.key(k, how);
  }

  /** the numbers typed, with their types */
  numbers(): Array<{ type: NumberType | 'sim' | 'own'; number: string }> {
    return this.fields.filter((f): f is NumberField => f instanceof NumberField).map((f) => ({ type: f.type, number: f.number }));
  }
}

export { softKeys };
