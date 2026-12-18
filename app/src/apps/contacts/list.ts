import { W, H, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, softKeys } from '../../mmi/ui';
import { T, theme } from '../../mmi/theme';
import { centreKey, ellipsis, icon, K, Marquee, MARQUEE_FIRST, MASK, scrollThumb } from '../../mmi/chrome';
import { tickCeil } from '../../model/time';
import { TextInput, titleBar, badgeOf, TITLE_AREA, type EditorHost } from '../../mmi/screens/editor';
import { drawText, TEXT, type TextBox, type TextEditor, writingLang } from '../../text/editor';
import type { Contact } from '../../model/stores';
import { entries, search } from './book';

/** Images (tools/fw/images.py names; contacts-list, whereimg): the search field's magnifier,
 *  the SIM's and the phone's storage icons (15 x 15, a white edge round them). */
export const IMG = {
  magnifier: 'cla/25b424',
  sim: 'cla/25bdc2',
  /** Own numbers' Number (contacts-own/06-number, 11-view): the plain mobile */
  own: 'cla/25b564',
};

/** Colours (contacts-list/01-list, RGB565): the search band's background. */
/** by theme: Ocean 0x31B1, Skyline 0xC658, Emerald 0x3349 (contacts-theme-skyline and -emerald, 04-typed) */
const BAND = [0x31b1, 0xc658, 0x3349];

/** "No number" under a phone contact saved without one (contacts-create-ask/09-list) */
export const NO_NUMBER = 243;

/** The search field's text (contacts-search/04-daw: bold 16 px 0xDF1B from (23, 18), the cursor
 *  a white column at the pen; a waiting multi-tap letter inverted from its own left). How a text
 *  wider than the field scrolls is NOT ESTABLISHED (one line, clipped at x 126). */
const SEARCH_BOX: TextBox = { font: Font.F16B, x: 23, y: 18, rows: 1, fit: 1000, caret: 1000, get color() { return TEXT.color; }, wordDx: 0 };

/** The list's rows: from y 36, 19-px lines, four of them; the highlighted contact takes two
 *  (its number on the second), so three contacts show (contacts-list). */
const Y0 = 36, LINE = 19;

/** The first frame after a search key: the field redrawn at once, the list's highlight 20.8 ms
 *  later (contacts-search type: 5.4 and 26.2 ms after the key's release). */
const SEARCH_MOVE = 20.8;
/** a move's frame 20.0 ms after the key (contacts-list move) */
const MOVE_LAG = 20.0;

/**
 * The Contact list (Contacts 1, the idle screen's right soft key; contacts-list, contacts-search):
 * a text editor's title bar ("20 Contact list" with the characters left and the input mode's
 * badge, multi-tap Abc) over a search field (the band at rows 17-35, the magnifier at (3, 19),
 * the black field x 21-125, rows 18-33), then the contacts in their order: names in bold 16 px
 * white at (2, top), the storage icon at (110, top + 3); the highlighted one white (125 wide
 * beside the scroll bar), its name black and its number under it in bold black at (16, top +
 * 18). The scroll bar: 2 px at x 126 on the 76 rows of the list, K.thumb, three contacts of n.
 *
 * Up and down move the highlight and wrap; the list scrolls so the highlighted contact is in the
 * three shown. Letters typed into the field move the highlight to the first name from there
 * (book.ts search), 20.8 ms after the field is drawn again. Soft keys Options and Back (Clear
 * while the field has text). With no contacts: "No contacts", Create / Back.
 */
export class ContactList implements EditorHost {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-contacts) */
  backLag = 10.9;
  /** the list 31.0 ms after the key that opens it (contacts-list open: the digit 1; from the idle
   *  screen's right soft key +32.0, a scratch probe), the empty one 6.3 (contacts-empty); the field (a
   *  letter, the cursor's blink) at +5.4 after its key's release (contacts-search type); a move:
   *  MOVE_LAG; back from the Options popup +30.0 (contacts-list-opts back) */
  get lag() {
    return { enter: this.list.length ? 31.0 : 6.3, update: 5.4, resume: this.back[0] };
  }
  title = str(660);
  input: TextInput;
  list: Contact[] = [];
  sel = 0;
  top = 0;
  private searchTimer = 0;
  /** a list to tick contacts in (Copy all; contacts-copy-all): one line each, a checkbox at (2,
   *  top + 3), the name at x 19, OK ticks, the tick between the soft keys */
  ticks: Set<string> | null = null;
  /** one line a contact, no number under the highlight (wave 3B: the picker other apps open,
   *  refs/hle/cross-pick/03-pick: names at (2, top), the SIM's icon at (110, top + 3), four shown) */
  plain = false;

  /** contacts shown: three (the highlighted one takes two lines), four when ticking or picking */
  get shown(): number {
    return this.ticks || this.plain ? 4 : 3;
  }
  private pressed = new Set<Key>();
  private searched = '';

  constructor(public hooks: {
    /** the left soft key (default the list's Options) */
    options?: (l: ContactList) => void;
    /** OK on a contact (default View) */
    ok?: (l: ContactList, c: Contact) => void;
    /** Create on the empty list */
    create?: (l: ContactList) => void;
  } = {}, public only?: 'sim' | 'phone') {
    this.input = new TextInput({ lang: writingLang(), max: 20, box: SEARCH_BOX, t9: false, kase: 'Ab' }, this, false);
    this.reload();
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  get current(): Contact | undefined {
    return this.list[this.sel];
  }

  /** read the contacts again (after a change), keeping the highlight on the same contact if it is
   *  still there, else on the same place */
  reload(keep?: string) {
    const id = keep ?? this.current?.id;
    this.list = entries().filter((c) => !this.only || c.storage === this.only);
    const i = id ? this.list.findIndex((c) => c.id === id) : -1;
    this.moveTo(i >= 0 ? i : Math.min(this.sel, Math.max(0, this.list.length - 1)), false);
  }

  restartBlink() {
    this.input.restartBlink();
  }

  /** every change of the field draws the title from its start (a letter typed, pending or not,
   *  Clear and its repeats: refs/hle-pl/contacts-search/01-d-pending, 11-clear-held,
   *  int-call-contacts/01-search) */
  textChanged() {
    this.startTitle(this.lag.update);
  }

  /** a title too long for the title bar scrolls (Polish "Lista kontaktów"). Its steps are drawn
   *  6.3 ms into a kernel tick (every marquee capture: 6.3-7.6), the first on the first tick at
   *  least 1211 ms after the list's frame: 1219.7 after it in refs/hle-pl/contacts-list open, and
   *  not before 30855.5 for the frame at 29631 in contacts-theme-skyline/02-list (the range that
   *  fits both: 1209.0-1213.4) */
  readonly titleMarquee = new Marquee();

  private startTitle(drawn: number) {
    const first = tickCeil(time() + drawn + 1211) + 6.3;
    this.titleMarquee.start(width(Font.F16B, this.title), TITLE_AREA, first - MARQUEE_FIRST - time(), () => phone.top === this);
  }

  /** the cursor's first blink 507.6 ms after the list's first frame (contacts-list open) */
  enter() {
    this.input.startBlink(507.6 + this.lag.enter - this.lag.update);
    this.startTitle(this.lag.enter);
  }

  /** on top again: drawn `back[0]` ms later with the cursor on, its first blink `back[1]` ms
   *  after that frame: 30.0 and 504.0 from the Options popup (contacts-list-opts back), 30.8 and
   *  507.8 from a contact's view (contacts-view back); the screen that closes sets them */
  back: [number, number] = [30.0, 504.0];
  /** after a call: 10.9 and 505.3 (wave 3A, refs/hle/int-call-contacts) */
  coveredBy(by: Screen) {
    if (by.interrupts) this.back = [this.backLag, 505.3];
  }

  resume() {
    this.reload();
    this.ed.cursorOn = true;
    this.input.startBlink(this.back[1] + this.back[0] - this.lag.update);
    this.startTitle(this.back[0]);
  }

  leave() {
    this.input.stopBlink();
    this.titleMarquee.stop();
    cancel(this.searchTimer);
  }

  paint(g: Gfx) {
    g.fill(0, 0, W, H, C.menuBg);
    if (!this.list.length) {
      // no contacts: the title alone, "No contacts" regular 16 px centred at y 56
      // (contacts-empty/01-empty)
      text(g, Font.F16B, this.title, (W - width(Font.F16B, this.title)) >> 1, 0, C.text);
      g.hline(0, 16, W, C.menuLine);
      const s = str(718);
      text(g, Font.F16, s, (W - width(Font.F16, s)) >> 1, 56, C.text);
      g.hline(0, 112, W, C.menuLine);
      softKeys(g, sstr(29), sstr(1));
      return;
    }
    titleBar(g, this.title, this.ed.left, badgeOf(this.ed), this.titleMarquee);
    g.fill(0, 17, W, 19, BAND[theme()] ?? BAND[0]);
    icon(g, IMG.magnifier, 3, 19);
    g.fill(21, 18, 105, 16, T.entry);
    g.clip(21, 18, 105, 16);
    drawText(g, this.ed, { first: 0 }, false);
    g.unclip();
    this.paintRows(g);
    g.hline(0, 112, W, C.menuLine);
    softKeys(g, sstr(5), sstr(this.ed.empty ? 1 : 9));
    if (this.ticks) centreKey(g);
  }

  paintRows(g: Gfx) {
    if (this.ticks || this.plain) return this.paintTicks(g);
    const SHOWN = this.shown;
    const n = this.list.length, scroll = n > SHOWN, rowW = scroll ? 125 : W;
    let y = Y0;
    for (let i = this.top; i < Math.min(n, this.top + SHOWN); i++) {
      const c = this.list[i], on = i === this.sel;
      if (on) g.fill(0, y, rowW, 2 * LINE, C.hi);
      const col = on ? C.hiText : C.text;
      text(g, Font.F16B, c.name, 2, y, col);
      // a SIM contact has the SIM's icon at the right; a phone contact none, and its number
      // follows its type's icon (contacts-create/23-list: the icon at (13, top + 20), the number
      // at x 29); a number too long is cut before row width - 2 (contacts-sim/10-list)
      if (c.storage === 'sim') icon(g, IMG.sim, 110, y + 3);
      if (on) {
        const n = c.numbers[this.shownNumber(c)];
        if (c.storage === 'phone' && n) {
          icon(g, numberIcon(n.type), 13, y + 20);
          // several numbers: "< number >", the arrows (the tab arrows' masks, black) either side;
          // left / right show the others (wave 3B: refs/hle/cross-log-create list-zed, right)
          if (c.numbers.length > 1) {
            blitMask(g, MASK.left, 4, y + 21, C.hiText);
            blitMask(g, MASK.right, 116, y + 21, C.hiText);
          }
          text(g, Font.F16B, ellipsis(Font.F16B, n.number, rowW - 2 - 29), 29, y + 18, C.hiText);
        } else text(g, Font.F16B, ellipsis(Font.F16B, n ? n.number : str(NO_NUMBER), rowW - 2 - 16), 16, y + 18, C.hiText);
      }
      y += on ? 2 * LINE : LINE;
    }
    if (scroll) scrollThumb(g, this.top, SHOWN, n, Y0, 4 * LINE, K.thumb, 126, 5);
  }

  private paintTicks(g: Gfx) {
    const n = this.list.length, scroll = n > 4, rowW = scroll ? 125 : W;
    for (let k = 0; k < Math.min(4, n - this.top); k++) {
      const i = this.top + k, c = this.list[i], on = i === this.sel, y = Y0 + LINE * k;
      if (on) g.fill(0, y, rowW, LINE, C.hi);
      const col = on ? C.hiText : C.text;
      if (this.ticks) blitMask(g, this.ticks.has(c.id) ? MASK.checkOn : MASK.checkOff, 2, y + 3, col);
      text(g, Font.F16B, c.name, this.ticks ? 19 : 2, y, col);
      if (c.storage === 'sim') icon(g, IMG.sim, 110, y + 3);
    }
    if (scroll) scrollThumb(g, this.top, 4, n, Y0, 4 * LINE, K.thumb, 126, 5);
  }

  /** a phone contact's other numbers, round (cross-log-create right, right2, left: drawn 30.1 ms
   *  after the key, the field's cursor on and blinking from that frame) */
  private otherNumber(k: Key) {
    const c = this.current!;
    const m = c.numbers.length;
    this.numberIndex.set(c.id, (this.shownNumber(c) + (k === 'right' ? 1 : m - 1)) % m);
    this.ed.cursorOn = true;
    this.input.startBlink(505.4 + 30.1 - this.lag.update);
    this.startTitle(30.1);
    phone.invalidate(30.1);
  }

  /** the number shown under a highlighted phone contact (left / right); the default first */
  private numberIndex = new Map<string, number>();
  shownNumber(c: Contact): number {
    return Math.min(this.numberIndex.get(c.id) ?? 0, c.numbers.length - 1);
  }

  /** the highlight to contact i, the list scrolled as little as needed */
  moveTo(i: number, draw = true) {
    this.sel = i;
    if (this.sel < this.top) this.top = this.sel;
    if (this.sel >= this.top + this.shown) this.top = this.sel - this.shown + 1;
    this.top = Math.max(0, Math.min(this.top, this.list.length - this.shown));
    if (draw) {
      // the whole screen is drawn again, the field's cursor on and blinking from that frame
      // (contacts-list downs1: on 460 ms after a move made 480 ms after another)
      this.ed.cursorOn = true;
      this.input.startBlink(510 + MOVE_LAG - this.lag.update);
      // the title too starts again (Polish "Lista kontaktów": refs/hle-pl/contacts-list/03-down1)
      this.startTitle(MOVE_LAG);
      phone.invalidate(MOVE_LAG);
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (!this.list.length) {
      if (how !== 'down') return;
      if (k === 'lsk') this.hooks.create?.(this);
      else if (k === 'rsk') phone.pop(this);
      else if (k === 'end') phone.home();
      return;
    }
    // a key pressed on the screen before (the digit that opened the list) is not typed when it is
    // let go here
    if (how === 'down') this.pressed.add(k);
    else if (!this.pressed.has(k)) return;
    else if (how === 'up') this.pressed.delete(k);
    // left / right on a phone contact with several numbers show them, before the search field
    // takes them (NOT ESTABLISHED with text in the field)
    const multi = (this.current?.numbers.length ?? 0) > 1 && !this.ticks && !this.plain;
    if (multi && (k === 'left' || k === 'right')) {
      if (how === 'down') this.otherNumber(k);
      return;
    }
    const was = this.ed.text;
    const used = this.input.key(k, how);
    if (used) {
      if (this.ed.text !== was) this.searchSoon();
      return;
    }
    if (how !== 'down') return;
    const n = this.list.length;
    switch (k) {
      case 'up':
      case 'down':
        this.moveTo((this.sel + (k === 'down' ? 1 : n - 1)) % n);
        break;
      case 'lsk':
        this.hooks.options?.(this);
        break;
      case 'ok':
        if (this.ticks && this.current) {
          const id = this.current.id;
          if (!this.ticks.delete(id)) this.ticks.add(id);
          // drawn again as after a move, the cursor on (contacts-copy-all/03-untick)
          this.moveTo(this.sel);
          break;
        }
        if (this.current) this.hooks.ok?.(this, this.current);
        break;
      case 'rsk':
        phone.pop(this);
        break;
      case 'end':
        phone.home();
        break;
    }
  }

  /** the search follows the field's text, after the field's own frame */
  private searchSoon() {
    cancel(this.searchTimer);
    const s = this.ed.text;
    this.searchTimer = after(this.lag.update + SEARCH_MOVE, () => {
      this.searchTimer = 0;
      if (s === this.searched || !s) {
        this.searched = s;
        return;
      }
      this.searched = s;
      // a contact found outside the three shown comes to the top (as far as the list goes):
      // "D" from Adam shows Dave, Eve, Frank; "Daw" then moves to Eve without scrolling
      // (contacts-search)
      const i = search(this.list, s);
      if (i >= 0) {
        if (i < this.top || i >= this.top + this.shown) this.top = i;
        this.moveTo(i, false);
      }
      phone.invalidate(0);
    });
  }
}

/** the icon a contact's row shows: the SIM's, or for a phone contact its first number's type
 *  (on e1200-hle a phone contact's row shows the mobile icon) */
export function storageIcon(c: Contact): string {
  return c.storage === 'sim' ? IMG.sim : numberIcon(c.numbers[0]?.type ?? 'mobile');
}

/** a phone number's type icon (Mobile, Telephone, Fax, Etc.); the default number's has a star */
export function numberIcon(t: string, starred = false): string {
  return (starred ? STARRED : TYPE_ICONS)[t] ?? TYPE_ICONS.mobile;
}

/** the number types' icons, 15 x 15 (contacts-create/15-add-details: Mobile 25b564, Telephone
 *  25b5ea, Fax 25b734, Etc. 25b7da), and with the default number's star (08-telephone: Mobile
 *  25b85c; the others are the images next to it, each the plain one with the star) */
export const TYPE_ICONS: Record<string, string> = {
  mobile: 'cla/25b564',
  telephone: 'cla/25b5ea',
  fax: 'cla/25b734',
  etc: 'cla/25b7da',
};
const STARRED: Record<string, string> = {
  mobile: 'cla/25b85c',
  telephone: 'cla/25b912',
  fax: 'cla/25baa6',
  etc: 'cla/25bb76',
};
