import { W, type Gfx } from '../../gfx/fb';
import { sstr, type Lang } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel } from '../../system/clock';
import { sound } from '../../sound';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { blitMask, C, softKeys } from '../ui';
import { fitText, Marquee } from '../chrome';
import { TextEditor, drawText, layout, type Case, type EditorOptions } from '../../text/editor';
import { SymbolPicker } from './symbols';
import { writingPopup } from './writing';
import { AddWordPopup } from './addword';
import { T } from '../theme';

const BLINK_FIRST = 510, BLINK = 516.9;

/** What the symbol picker and the writing options need of the screen that hosts a text editor */
export interface EditorHost extends Screen {
  ed: TextEditor;
  title: string;
  restartBlink(): void;
  /** the text changed (a key, a held key's repeat, a multi-tap letter) */
  textChanged?(): void;
}

/**
 * A text editor's keys and cursor, for any screen that hosts one (the editor's screen below, the
 * multi-field editor's message body: fields.ts). Keys: a digit types on its release (multi-tap,
 * T9 or 123), held it types the digit; `#` changes the mode, held it switches T9; `*` opens the
 * symbols, held the writing options; up / down pick T9's alternatives or move a line (`key`
 * answers false when the cursor cannot move, for the host to use); left / right move the
 * cursor; Clear deletes on the press and repeats while held.
 */
export class TextInput {
  ed: TextEditor;
  /** keys whose long press has acted: their release does nothing */
  private longDone = new Set<Key>();
  private blink = 0;

  constructor(o: EditorOptions, public host: EditorHost, public ends = true) {
    this.ed = new TextEditor(o, () => this.changed());
  }

  /** The cursor blinks while the host is on top: it changes 510 ms after the change that
   *  restarted it, then every 516.9 ms, 56 of the kernel's 9.23 ms ticks (text-modes and
   *  text-multitap frames: 507.7-512.4 first, then 516.3-517.6). */
  startBlink(first = BLINK_FIRST) {
    cancel(this.blink);
    const tick = (ms: number) => {
      this.blink = after(ms, () => {
        const top = phone.top as Screen & { owner?: Screen };
        if ((top === this.host || top?.owner === this.host) && !this.ed.composing) {
          this.ed.cursorOn = !this.ed.cursorOn;
          // in the symbol picker only the entry line is drawn again: 2.4 ms (text-symbols)
          phone.invalidate(top === this.host ? undefined : 2.4);
        }
        tick(BLINK);
      });
    };
    tick(first);
  }

  stopBlink() {
    cancel(this.blink);
    this.blink = 0;
  }

  restartBlink() {
    this.ed.cursorOn = true;
    this.startBlink();
  }

  private changed() {
    if (this.ed.blinkReset) this.startBlink();
    this.host.textChanged?.();
    phone.invalidate();
  }

  /** a key for the text; false when it is not the text's (lsk, ok, end, Clear on an empty
   *  field, up / down where the cursor cannot move) */
  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    const ed = this.ed;
    keyTone(k, how, this.longDone.has(k));
    if (how === 'long') {
      this.longDone.add(k);
      if (k.length === 1 && k >= '0' && k <= '9') {
        // the held digit's frame 9.7 ms after the long press (text-multitap long)
        ed.digit(k);
        phone.invalidate(9.7);
      } else if (k === 'hash') ed.toggleT9();
      else if (k === 'star') phone.push(writingPopup(this.host));
      return true;
    }
    if (how === 'up') {
      if (this.longDone.delete(k)) return true;
      if (k.length === 1 && k >= '0' && k <= '9') ed.type(k);
      else if (k === 'hash') ed.nextMode();
      else if (k === 'star') phone.push(new SymbolPicker(this.host));
      else return false;
      return true;
    }
    switch (k) {
      case 'up':
      case 'down':
        if (ed.cycle(k === 'down' ? 1 : -1)) return true;
        return ed.line(k === 'down' ? 1 : -1, layout(ed.chars, ed.box), this.ends);
      case 'left':
      case 'right':
        ed.move(k === 'right' ? 1 : -1);
        return true;
      case 'rsk':
        // Clear deletes on the press and repeats while held (text-multitap clearall); on an
        // empty field the press is the host's (Back)
        if (ed.empty) return false;
        ed.clear();
        repeat(k, () => {
          if (!ed.empty) ed.clear(true);
        });
        return true;
    }
    return false;
  }
}

/**
 * The text editor's screen (Memo > Create; text-* flows): a title bar with the characters left
 * (bold 16 px, centred on x 14), the title (centred) and the input mode's badge; under it a
 * C.menuLine line at row 16, the text area (black, a white frame from row 17 to row 111) and the
 * soft keys: Options (Spell when T9 finds no word) and Back (Clear once there is text). Keys are
 * TextInput's; the left soft key, OK, End and Back on an empty text are the hooks'.
 */
export class EditorScreen implements EditorHost {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-memo 9.2, int-call-multitap 8.5) */
  backLag = 8.9;
  /** opening: the frame 20.0 ms after Create (text-memo open); a change's frame comes as its
   *  drawing ends, longer with more text: 4.3 ms with a letter, 9.9 with 70 (text-wrap typing) */
  get lag() {
    const update = 4.2 + 0.08 * this.ed.chars.length;
    // back from the symbol picker: as a change (text-symbols: 5.4 ms after OK)
    return { enter: 20.0, update, resume: update };
  }
  input: TextInput;
  scroll = { first: 0 };

  constructor(
    public title: string,
    o: EditorOptions,
    public hooks: {
      options?: (s: EditorScreen) => void;
      ok?: (s: EditorScreen) => void;
      end?: (s: EditorScreen) => void;
      back?: (s: EditorScreen) => void;
    } = {},
  ) {
    this.input = new TextInput(o, this);
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  /** a long title's marquee (2D's Text templates) */
  readonly titleMarquee = new Marquee();

  /** the first blink 510.9 ms after the opening frame (text-memo open) */
  enter() {
    this.input.startBlink(BLINK_FIRST + this.lag.enter - this.lag.update);
    this.titleMarquee.start(width(Font.F16B, this.title), TITLE_AREA, this.lag.enter, () => phone.top === this);
  }

  resume() {
    this.input.restartBlink();
  }

  leave() {
    this.input.stopBlink();
    this.titleMarquee.stop();
  }

  restartBlink() {
    this.input.restartBlink();
  }

  /** the text area as last drawn (rows 18-110), for a change that leaves it as it was */
  private area: Uint16Array | null = null;

  paint(g: Gfx) {
    paintFrame(g, this.title, this.ed.left, badgeOf(this.ed), this.titleMarquee);
    drawText(g, this.ed, this.scroll);
    if (this.ed.stale && this.area) g.px.set(this.area, 18 * W);
    else this.area = g.px.slice(18 * W, 111 * W);
    softKeys(g, sstr(this.ed.spell ? 40 : 5), sstr(this.ed.empty ? 1 : 9));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (this.input.key(k, how) || how !== 'down') return;
    switch (k) {
      case 'rsk':
        (this.hooks.back ?? (() => phone.pop(this)))(this);
        break;
      case 'lsk':
        // Spell when T9 found no word: the Add word popup (text-spell)
        if (this.ed.spell) phone.push(new AddWordPopup(this, (w) => this.ed.addWord(w)));
        else this.hooks.options?.(this);
        break;
      case 'ok':
        this.hooks.ok?.(this);
        break;
      case 'end':
        (this.hooks.end ?? (() => phone.home()))(this);
        break;
    }
  }
}

/** Key tones in a text editor (text-keytones): digits, * and # sound as DTMF, on their release or
 *  at their long press (none at the press, none at the release after a long press); the other
 *  keys beep on the press, as system.ts gives them. */
export function keyTone(k: Key, how: 'down' | 'up' | 'long', afterLong = false) {
  const dial = (k.length === 1 && k >= '0' && k <= '9') || k === 'star' || k === 'hash';
  if (!dial) return;
  if (how === 'down') sound.cancelKeyTone();
  else if (how === 'long' || !afterLong) sound.keyTone(k, { dtmf: true });
}

/** A held key repeats: 358.5 ms after the press, 212.3 ms later, then every 92.3 ms (ten of the
 *  kernel's ticks) for as long as it is held (text-multitap clearall, text-clear: Clear held
 *  deletes a character a time, faster and faster). */
export const REPEAT = [358.5, 212.3, 92.3];

const presses = new Map<Key, number>();

export function repeat(k: Key, fn: () => void) {
  // a press's repeats end with it: the next press of the key starts its own (apps-conv-rate-add
  // cleared: Clear pressed three times 330 ms apart deletes three characters, not four)
  const press = (presses.get(k) ?? 0) + 1;
  presses.set(k, press);
  const step = (i: number) => {
    after(REPEAT[Math.min(i, 2)], () => {
      if (!phone.isHeld(k) || presses.get(k) !== press) return;
      // the key sounds again at the second repeat and every fifth after it, deleting or not
      // (text-keytones repeat: tones 558.5, 1038.5, 1500, 1957 ms after the press)
      if (i % 5 === 1) sound.keyTone(k);
      fn();
      step(i + 1);
    });
  };
  step(0);
}

// ---- the frame and the badge

/** The editor's frame: title bar, lines and the text area's white frame (text-modes). */
export function paintFrame(g: Gfx, title: string, left: number | null, badge: Badge, m?: Marquee) {
  g.fill(0, 0, W, 128, C.menuBg);
  titleBar(g, title, left, badge, m);
  // by theme as the password popup's field (refs/hle/settings-theme-text-*: Skyline 0x045F round
  // white, Emerald 0xC7E0 round black)
  g.rect(0, 17, W, 95, T.fieldFrame);
  g.fill(1, 18, W - 2, 93, T.field);
  g.hline(0, 112, W, C.menuLine);
}

/** A text editor's title bar over the background: the characters left (bold 16 px, centred on
 *  x 14), the title centred, the input mode's badge, the C.menuLine line at row 16 (also the
 *  Contact list's search: contacts-list). */
export function titleBar(g: Gfx, title: string, left: number | null, badge: Badge, m?: Marquee) {
  if (left !== null) {
    const n = String(left);
    text(g, Font.F16B, n, 14 - (width(Font.F16B, n) >> 1), 0, C.text);
  }
  // a title too long for its place starts at x 31 and scrolls in x 31-97, up to the badge
  // (2D: refs/hle/msg-templates/09-create "Text templ", 10-title-scroll "templates" at x 33)
  if (m && width(Font.F16B, title) > TITLE_AREA) fitText(g, Font.F16B, title, 31, 0, TITLE_AREA, C.text, m);
  else text(g, Font.F16B, title, (W - width(Font.F16B, title)) >> 1, 0, C.text);
  drawBadge(g, badge);
  g.hline(0, 16, W, C.menuLine);
}

export const TITLE_AREA = 67;

export type Badge = { t9: boolean; kase: Case; num: boolean; lang: Lang; sym?: boolean };

export function badgeOf(ed: TextEditor): Badge {
  return { t9: ed.t9, kase: ed.kase, num: ed.num, lang: ed.lang };
}

/** The badge's pieces: alpha masks (tools/fw/images.py), the boxes tinted BOX and the letters
 *  white; over C.menuBg that gives the 0x10A3 box and 0xF7DE letters measured (text-modes). */
const M = {
  box24: 'cla/269766',
  ABC: 'cla/2697a8', Abc: 'cla/269828', abc: 'cla/26989e', n123: 'cla/269916', SYM: 'cla/2699a2',
  t9Left: 'cla/269a2c', t9: 'cla/269a60', langBox: 'cla/269ac4', t9Right: 'cla/26a186',
  AB: 'cla/26a1be', Ab: 'cla/26a22a', ab: 'cla/26a286',
  /** the writing language's letter in the T9 badge: E English, P Polski */
  en: 'cla/269c20', pl: 'cla/269e9c',
};

/** right-aligned to x 126: the T9 badge is 28 wide at x 98, the others 24 at x 102 */
export function drawBadge(g: Gfx, b: Badge, y = 0) {
  if (b.sym || b.num || !b.t9) {
    const x = 102;
    blitMask(g, M.box24, x, y, T.badgeBox);
    const t = b.sym ? M.SYM : b.num ? M.n123 : b.kase === 'AB' ? M.ABC : b.kase === 'Ab' ? M.Abc : M.abc;
    blitMask(g, t, x, y, T.badgeText);
    return;
  }
  const x = 98;
  blitMask(g, M.t9Left, x, y, T.badgeBox);
  blitMask(g, M.t9, x, y, T.badgeText);
  blitMask(g, M.langBox, x + 11, y, T.badgeBox);
  blitMask(g, M[b.lang], x + 11, y, T.badgeText);
  blitMask(g, M.t9Right, x + 17, y, T.badgeBox);
  blitMask(g, M[b.kase], x + 17, y, T.badgeText);
}
