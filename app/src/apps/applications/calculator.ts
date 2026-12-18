import { W, H, type Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, softKeys } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { ICON, Popup, wrap } from '../../mmi/screens/popup';
import { tickAfter } from '../../model/time';
import { sound } from '../../sound';
import { POPUP_LAG } from '../../sound/tones';
import { evaluate, numberAt, OPS } from './calc';

/** The keys drawn under the answer (alpha masks, white over the menu blue; tools/fw/images.py
 *  names), each at its place (refs/hle/apps-calc-keys/01-open, exact). */
const PAD: Record<string, [string, number, number]> = {
  up: ['cla/2ac3e0', 52, 61],      // x
  down: ['cla/2ac43c', 52, 97],    // divide
  left: ['cla/2ac490', 41, 72],    // -
  right: ['cla/2ac4ce', 77, 72],   // +
  ok: ['cla/2ac526', 52, 72],      // =
  hash: ['cla/2ac570', 99, 79],    // # >
  star: ['cla/2ac614', 5, 79],     // < *
};
const KEY_OP: Partial<Record<Key, string>> = { right: '+', left: '-', up: 'X', down: '/' };

/** the cursor blinks every 56 ticks from the last key, drawn 4.74 ms after its tick, and shows at
 *  every key's picture (apps-calc-keys blink: 22490.9, 23007.8, ... for 1 at 21460) */
const BLINK_TICKS = 56, BLINK_LAG = 4.74;
/** expression lines: bold 16 px 0xDF1B from x 4, at y 2 and 18; a line holds 120 px (17 digits
 *  and "X9" fill one: "123456789012345X9", 120; the next character goes on the next line) */
const LINE_W = 120, X0 = 4, Y0 = 2, LINE_H = 16;

/** The pressed key's look: its mask drawn with these alphas in place of its own, about 2/5 of
 *  them; every alpha the seven masks hold, each read back from the pressed keys in
 *  refs/hle/apps-calc-keys (star-start, hash-end, plus, times; = from its equals frames). No one
 *  formula gives them all (8 -> 3 and 62 -> 24 round down, 16 -> 7 and 24 -> 10 up), nor does any
 *  other tint over the same background. */
const DIM: Record<number, number> = { 8: 3, 16: 7, 22: 9, 24: 10, 25: 10, 26: 10, 27: 11, 30: 12, 35: 14,
  37: 15, 39: 16, 41: 16, 45: 18, 46: 18, 56: 22, 57: 22, 61: 24, 62: 24, 63: 25 };

/** The calculator's popups: a key while one is up closes it and is used up by it
 *  (apps-calc-errors/05-key-in-popup: + 400 ms into "Unable to divide by zero" closes it and types
 *  nothing); End goes home. */
class CalcPopup extends Popup {
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'end') return phone.home();
    phone.pop(this);
  }
}

/** an alpha mask tinted `color` over what is there; `dim`: pressed (DIM) */
function mask(g: Gfx, name: string, x: number, y: number, color: number, dim = false) {
  const m = img(name);
  const fr = (color >> 11) & 31, fg = (color >> 5) & 63, fb = color & 31;
  for (let yy = 0; yy < m.h; yy++)
    for (let xx = 0; xx < m.w; xx++) {
      let a = (m.px[yy * m.w + xx] >> 5) & 63;
      if (dim) a = DIM[a] ?? Math.round((a * 2) / 5);
      if (!a) continue;
      const i = (y + yy) * W + x + xx, c = g.px[i];
      const r = (((c >> 11) & 31) * (64 - a) + fr * a) >> 6;
      const gg = (((c >> 5) & 63) * (64 - a) + fg * a) >> 6;
      const b = ((c & 31) * (64 - a) + fb * a) >> 6;
      g.px[i] = (r << 11) | (gg << 5) | b;
    }
}

/**
 * The Calculator (Applications 1; refs/hle/apps-calc-*). The expression on black (rows 0-35, two
 * lines); the answer bar (white lines on rows 36 and 54 and columns 0 and 127, menu blue inside):
 * "Answer" (290) bold white ending at x 124, or after = "=" at (4, 38) and the answer bold white
 * ending at x 124, y 36; the keys' drawing; the menu line on row 112 and the soft keys ".()" (not
 * in the text tables: as the screen shows it) and Back, or Clear (short 9) once something is
 * typed.
 *
 * Keys: digits type at the cursor; * and # move it left and right; the 4-way key types + - X /
 * (an operator after an operator replaces it; none starts an expression but -); .() types a point,
 * or changes the point or parenthesis just before the cursor to the next of . ( ) (the point
 * skipped when its number has one); OK gives the answer; Clear deletes before the cursor, held it
 * deletes all before it; Back (Clear with nothing typed) leaves; End goes home. After an answer a
 * digit or .() starts again, an operator goes on from the answer as shown ("0.66667X3"
 * = 2.00001), Clear takes the expression's last character away, * and # move the cursor and the
 * answer stays (apps-calc-long). The key pressed shows dimmed
 * until the cursor's next blink.
 */
export class Calculator implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-calc) */
  backLag = 8.5;
  /** opening 10.0 ms after the 1 (apps-calc-keys open: 21470.0 for 21460), a key 6.5 (digit,
   *  .()) or 7.7 ms (the others); on top again after a popup 22.6 ms after it closed, the blink
   *  from 15 ms after it closed (apps-calc-errors popup: 28580.6 and 29090.9 for 28558) */
  lag = { enter: 10.0, update: 6.5, resume: 22.6 };
  expr = '';
  cursor = 0;
  answer: string | null = null;
  pressed: Key | null = null;
  showCursor = true;
  /** the first line shown */
  top = 0;
  private blink = 0;

  enter() {
    this.restartBlink();
  }

  leave() {
    cancel(this.blink);
  }

  resume() {
    // back from a call: the blink from the call's last frame (wave 3A, refs/hle/int-call-calc:
    // its first blink 516.3 ms after it, on the 56th tick); after its own popups 15 ms later
    this.restartBlink(this.interrupted ? 0 : 15);
    this.interrupted = false;
  }

  private interrupted = false;
  coveredBy(by: Screen) {
    this.interrupted = !!by.interrupts;
  }

  private restartBlink(from = 0) {
    cancel(this.blink);
    this.showCursor = true;
    const step = (at: number) => {
      this.blink = after(at - time(), () => {
        this.showCursor = !this.showCursor;
        this.pressed = null;
        if (phone.top === this) phone.invalidate(BLINK_LAG);
        step(at + BLINK_TICKS * (120 / 13));
      });
    };
    step(tickAfter(time() + from, BLINK_TICKS));
  }

  /** the expression as lines (character wrap at LINE_W), with each line's first index */
  private lines(): Array<[number, string]> {
    const out: Array<[number, string]> = [];
    let start = 0, w = 0;
    for (let i = 0; i < this.expr.length; i++) {
      const cw = width(Font.F16B, this.expr[i]);
      if (w + cw > LINE_W && i > start) {
        out.push([start, this.expr.slice(start, i)]);
        start = i;
        w = 0;
      }
      w += cw;
    }
    out.push([start, this.expr.slice(start)]);
    return out;
  }

  paint(g: Gfx) {
    g.fill(0, 0, W, H, C.menuBg);
    g.fill(0, 0, W, 36, T.field);
    // the expression: two lines, the cursor's line shown (NOT ESTABLISHED: how the view moves back
    // when the cursor goes up a line; here as little as needed)
    const lines = this.lines();
    // a cursor after a full line stands at the start of the next (apps-calc-errors/06-overflow:
    // after "999999999999999+1", 119 px; after "7890+12345", 70 px, it stays: GUESS between)
    const last = lines[lines.length - 1];
    if (this.cursor === this.expr.length && width(Font.F16B, last[1]) >= 119) lines.push([this.expr.length, '']);
    let cl = lines.length - 1;
    while (cl > 0 && lines[cl][0] > this.cursor) cl--;
    if (cl < this.top) this.top = cl;
    if (cl > this.top + 1) this.top = cl - 1;
    if (this.top > Math.max(0, lines.length - 2)) this.top = Math.max(0, lines.length - 2);
    for (let k = 0; k < 2 && this.top + k < lines.length; k++) {
      const [, s] = lines[this.top + k];
      text(g, Font.F16B, s, X0, Y0 + LINE_H * k, T.stars);
    }
    if (this.showCursor) {
      const [first, s] = lines[cl];
      // before a character the cursor stands a column left, in the gap after the one before it
      // (apps-calc-keys: "|123" at x 3, "19|23" at 17; "123|" at 25)
      const x = X0 + width(Font.F16B, s.slice(0, this.cursor - first)) - (this.cursor < this.expr.length ? 1 : 0);
      g.fill(x, Y0 + LINE_H * (cl - this.top), 1, 16, T.cursor);
    }
    // the answer bar
    g.hline(0, 36, W, T.fieldFrame);
    g.hline(0, 54, W, T.fieldFrame);
    g.vline(0, 37, 17, T.fieldFrame);
    g.vline(127, 37, 17, T.fieldFrame);
    const a = this.answer ?? str(290);
    // the = in the frame's colour (Skyline 0x045F, Emerald 0xC7E0: apps-theme-*/03-calc-answer)
    if (this.answer !== null) text(g, Font.F16, '=', 4, 38, T.fieldFrame);
    text(g, Font.F16B, a, 124 - width(Font.F16B, a), 36, C.text);
    // the keys
    for (const [k, [name, x, y]] of Object.entries(PAD)) mask(g, name, x, y, C.text, k === this.pressed);
    g.hline(0, 112, W, C.menuLine);
    softKeys(g, '.()', this.expr ? sstr(9) : sstr(1));
  }

  /** a popup over the calculator: the alert icon, its sound, any key closes it and is
   *  used up by it (NOT ESTABLISHED for keys other than OK: apps-calc-errors) */
  /** A typing limit's popup (a digit) frames 11.5 ms after the key, its sound on the short path
   *  (apps-calc-sound digits: 24.4 ms after the key); OK's answers (syntax, zero, overflow) frame
   *  26.7 ms after the key, after its own picture (divide: 24906.7 for 24880), the sound asked
   *  for then (one block later than a plain popup's). */
  private alert(text: number, onOk = false) {
    const p = new CalcPopup(ICON.alert, wrap(str(text)));
    if (onOk) {
      p.lag = { enter: 26.7, update: 26.7 };
      sound.play('error', { lag: POPUP_LAG + 26.7 - 12.4 });
    } else {
      p.lag = { enter: 11.5, update: 11.5 };
      sound.play('error', { fast: true });
    }
    phone.push(p);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'long' && k === 'rsk') {
      // Clear held: everything before the cursor (apps-calc-keys clear-held)
      this.expr = this.expr.slice(this.cursor);
      this.cursor = 0;
      return this.changed(7.7);
    }
    if (how !== 'down') return;
    const digit = k.length === 1;
    this.pressed = k in PAD ? k : null;
    if (k === 'end') return phone.home();
    if (k === 'rsk') {
      if (!this.expr) return phone.pop(this);
      if (this.answer !== null) {
        this.answer = null;
        this.expr = this.expr.slice(0, -1);
        this.cursor = this.expr.length;
      } else if (this.cursor > 0) {
        this.expr = this.expr.slice(0, this.cursor - 1) + this.expr.slice(this.cursor);
        this.cursor--;
      }
      return this.changed(7.7);
    }
    if (k === 'star' || k === 'hash') {
      this.cursor = Math.max(0, Math.min(this.expr.length, this.cursor + (k === 'star' ? -1 : 1)));
      return this.changed(7.7);
    }
    if (k === 'ok') {
      // the key's own picture shows = as it was; the answer's, 9.2 ms later, shows it pressed
      // (apps-calc-keys equals)
      this.pressed = null;
      if (!this.expr) return this.changed(7.7);
      const r = evaluate(this.expr);
      this.changed(7.7);
      if (r.ok) {
        after(7.7, () => {
          phone.flush();
          this.answer = r.text;
          this.pressed = 'ok';
          phone.invalidate(9.2);
        });
      } else this.alert(r.error === 'syntax' ? 296 : r.error === 'zero' ? 1163 : 295, true);
      return;
    }
    const op = KEY_OP[k];
    if (op) {
      if (this.answer !== null) {
        this.expr = this.answer + op;
        this.cursor = this.expr.length;
        this.answer = null;
        return this.changed(7.7);
      }
      const before = this.expr[this.cursor - 1];
      if (before !== undefined && OPS.includes(before)) {
        this.expr = this.expr.slice(0, this.cursor - 1) + op + this.expr.slice(this.cursor);
      } else if (before === undefined && op !== '-') {
        return this.changed(7.7);
      } else this.insert(op);
      return this.changed(7.7);
    }
    if (digit || k === 'lsk') {
      if (this.answer !== null) {
        this.answer = null;
        this.expr = '';
        this.cursor = 0;
      }
      if (digit) {
        const num = numberAt(this.expr, this.cursor) + k;
        if (num.length > 15) return this.alert(323);
        const dot = num.indexOf('.');
        if (dot >= 0 && num.length - dot - 1 > 5) return this.alert(1164);
        this.insert(k);
        return this.changed(6.5);
      }
      // .(): cycle the character before the cursor, or type a point (a parenthesis where the
      // number has a point already)
      const before = this.expr[this.cursor - 1];
      const hasDot = numberAt(this.expr, before === '.' ? this.cursor - 1 : this.cursor).includes('.');
      const choices = before === '.' || !hasDot ? ['.', '(', ')'] : ['(', ')'];
      if (before !== undefined && '.()'.includes(before)) {
        const all = ['.', '(', ')'];
        let next = all[(all.indexOf(before) + 1) % 3];
        if (next === '.' && numberAt(this.expr.slice(0, this.cursor - 1) + this.expr.slice(this.cursor), this.cursor - 1).includes('.')) next = '(';
        this.expr = this.expr.slice(0, this.cursor - 1) + next + this.expr.slice(this.cursor);
      } else this.insert(choices[0]);
      return this.changed(6.5);
    }
  }

  private insert(s: string) {
    this.expr = this.expr.slice(0, this.cursor) + s + this.expr.slice(this.cursor);
    this.cursor += s.length;
  }

  /** a key's picture: the cursor shown, its blink from the key again */
  private changed(lag: number) {
    this.restartBlink();
    phone.invalidate(lag);
  }
}
