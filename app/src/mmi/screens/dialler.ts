import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { OptionsPopup } from './options';
import { Font, text } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { machineOn, TICK, ticks } from '../../model/time';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, softKeys, statusBar } from '../ui';
import { T } from '../theme';
import { repeat } from './editor';

/** what the dialler hands on (wave 2A's apps/idle/idle.ts sets them: codes, dialling, its options) */
export const diallerHooks: {
  /** after every character typed: true when a code took it (the IMEI popup...) */
  typed?: (d: Dialler) => boolean;
  /** a long press the dialler does not answer itself (speed dial, voicemail, the silent profile) */
  long?: (d: Dialler, k: Key) => boolean;
  /** Dial or OK */
  dial?: (d: Dialler) => void;
  /** Options > 1-5 */
  option?: (d: Dialler, i: number, o: OptionsPopup) => void;
} = {};

/** The cursor blinks on a kernel timer of 56 ticks started by what changed the number (a key, a
 *  Clear repeat, a popup closing): it fires on the 56th tick after that event and the change is
 *  drawn 4.75 ms into the tick (refs/hle/idle-dial-*, idle-long: twelve first changes, every one
 *  on that tick). */
const BLINK_TICKS = 56, BLINK_DRAW = 4.75, BLINK = ticks(56);

/**
 * The dialler (refs/hle/idle-dial-*): opened by a digit, `*` or `#` on the idle screen. The
 * background, the status bar, the 0x7BF6 line at 112, soft keys Options and Clear (Exit once
 * nothing is typed: the right soft key then leaves).
 *
 * The number: up to 18 characters in the 32-px digit font (logical 28: glyphs 20 wide), six a
 * line, lines 32 rows apart from (4, 14); from 19 on in the 24-px digit font (logical 27: 15
 * wide), eight a line, lines 24 apart, four shown. A longer number shows four lines round the
 * cursor (the view moves only when the cursor leaves it), the first shown line's first
 * character replaced by the font's "." (drawn as an ellipsis) when lines are hidden above, the
 * last shown line's last character when lines are hidden below.
 *
 * The cursor: a column the font's height, inverted (yellow 0xFFD1 on the blue, black where it
 * crosses a character), after the character before it; at the text's end at x 4 + w (at most
 * 123), inside it one column further left (a full line's end: 122; before the first character:
 * 3); for the view, a cursor at a line's end belongs to the next line. Left / right move it by one, up / down by a line (to the
 * start / end past either end); a key that moves nothing changes nothing (no redraw, the blink
 * goes on). Characters go in at the cursor on the key's press; `0` held turns the 0 just typed
 * into `+`, `*` held its `*` into `P`; other keys held type nothing more. Clear deletes the
 * character before the cursor on its press and again while held (text editor's `repeat`:
 * 358.5, 212.3, then every 92.3 ms).
 */
export class Dialler implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-dialler dialler2) */
  backLag = 4.6;
  /** frames 5.9 ms after the key that opens it; a character about 1.7 ms + 0.34 ms per character
   *  shown (refs/hle/idle-dial-type: 2.4 for 2 characters to 7.8 for 18; some land on 6.2); a
   *  cursor move 2.3-3.1; a deletion 7.7-7.9 */
  get lag() {
    return { enter: 5.9, update: Math.min(7.8, 1.7 + 0.34 * this.digits.length), resume: 6.2 };
  }
  dtmf = true;
  /** its keys ask for their tones with the key, End 1 ms later (E1200_TRACE_POST: MEL's request) */
  toneLag = (k: Key) => (k === 'end' ? 0 : -1);
  digits: string;
  /** the cursor: characters before it */
  pos: number;
  cursor = true;
  /** the first line shown (24-px form) */
  first = 0;
  private blink = 0;

  constructor(first: string) {
    this.digits = first;
    this.pos = first.length;
  }

  enter() {
    this.restartBlink();
  }

  leave() {
    cancel(this.blink);
  }

  /** the cursor stays as it is (`#` held: the profile's popup is coming, refs/hle/idle-silent) */
  stopBlink() {
    cancel(this.blink);
  }

  /** uncovered (an options popup closed): the cursor shows and blinks again from then; the
   *  first change 508.5 ms after (lists-options back: the dialler 6.2 ms after Back, the cursor
   *  514.0) */
  resume() {
    this.restartBlink();
  }

  /** the cursor shows and blinks from now (the event that changed the number) */
  restartBlink() {
    cancel(this.blink);
    this.cursor = true;
    const t0 = machineOn + (Math.floor(((time() - machineOn) * 13) / 120 + 1e-9) + BLINK_TICKS) * TICK + BLINK_DRAW;
    const tick = (k: number) => {
      this.blink = after(t0 + k * BLINK - time(), () => {
        // under a popup the cursor stays as it was (refs/hle/keylock/01-locking)
        if (phone.top === this) {
          this.cursor = !this.cursor;
          phone.invalidate(0);
        }
        tick(k + 1);
      });
    };
    tick(0);
  }

  /** the form: 32-px digits six a line, or 24-px eight a line */
  private form() {
    return this.digits.length <= 18 ? { font: Font.D32, cw: 20, per: 6, lh: 32, rows: 3 } : { font: Font.D24, cw: 15, per: 8, lh: 24, rows: 4 };
  }

  /** the line the cursor is on: the line of the character before it */
  private cursorLine(per: number): number {
    return this.pos === 0 ? 0 : Math.floor((this.pos - 1) / per);
  }

  paint(g: Gfx) {
    g.fill(0, 0, W, 128, C.menuBg);
    statusBar(g);
    const f = this.form(), n = this.digits.length;
    const lines = Math.max(1, Math.ceil(n / f.per));
    const cl = this.cursorLine(f.per);
    // the view follows the cursor's place in the text, where a cursor at a line's end belongs
    // to the next line (refs/hle/idle-dial-cursor/29-down34-3: at 32 of 34 the view moves down,
    // the cursor drawn after the "8" ending the third line shown)
    const at = Math.min(Math.floor(this.pos / f.per), lines - 1);
    if (lines <= f.rows) this.first = 0;
    else {
      if (at < this.first) this.first = at;
      if (at > this.first + f.rows - 1) this.first = at - f.rows + 1;
      this.first = Math.max(0, Math.min(this.first, lines - f.rows));
    }
    for (let i = 0; i < f.rows && this.first + i < lines; i++) {
      const l = this.first + i;
      let s = this.digits.slice(l * f.per, (l + 1) * f.per);
      if (i === 0 && this.first > 0) s = '.' + s.slice(1);
      if (i === f.rows - 1 && l < lines - 1) s = s.slice(0, -1) + '.';
      text(g, f.font, s, 4, 14 + i * f.lh, T.dial);
    }
    if (this.cursor) {
      const w = this.pos === 0 ? 0 : ((this.pos - 1) % f.per + 1) * f.cw;
      let x = Math.min(4 + w, 123);
      if (this.pos < n) x -= 1;
      // the column inverted (by theme: T.dialXor): yellow 0xFFD1 on the background, black where it crosses a
      // character (refs/hle/idle-dial-cursor/28-down34-2: the "4" at x 122)
      const y0 = 14 + (cl - this.first) * f.lh;
      for (let y = y0; y < y0 + f.lh; y++) g.px[y * W + x] ^= T.dialXor;
    }
    g.hline(0, 112, W, C.menuLine);
    softKeys(g, sstr(5), n ? sstr(9) : sstr(11));
  }

  /** a change: drawn after the dialler's drawing time, the cursor shown and blinking from it */
  private changed() {
    phone.invalidate();
    this.restartBlink();
  }

  insert(ch: string) {
    this.digits = this.digits.slice(0, this.pos) + ch + this.digits.slice(this.pos);
    this.pos++;
    this.changed();
  }

  private move(to: number) {
    to = Math.max(0, Math.min(this.digits.length, to));
    if (to === this.pos) return;
    this.pos = to;
    this.changed();
  }

  private remove() {
    if (this.pos === 0) return;
    this.digits = this.digits.slice(0, this.pos - 1) + this.digits.slice(this.pos);
    this.pos--;
    this.changed();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'long') {
      // `0` held: "+"; `*` held: "P" (refs/hle/idle-dial-edit), in place of the one just typed
      const swap = k === '0' ? '+' : k === 'star' ? 'P' : '';
      const typed = k === 'star' ? '*' : k;
      if (diallerHooks.long?.(this, k)) return;
      if (swap && this.pos > 0 && this.digits[this.pos - 1] === typed) {
        this.digits = this.digits.slice(0, this.pos - 1) + swap + this.digits.slice(this.pos);
        this.changed();
      }
      return;
    }
    if (how !== 'down') return;
    const f = this.form();
    if (k.length === 1 || k === 'star' || k === 'hash') {
      this.insert(k === 'star' ? '*' : k === 'hash' ? '#' : k);
      diallerHooks.typed?.(this);
      return;
    }
    switch (k) {
      case 'left': this.move(this.pos - 1); break;
      case 'right': this.move(this.pos + 1); break;
      case 'up': this.move(this.pos - f.per); break;
      case 'down': this.move(this.pos + f.per); break;
      case 'rsk':
        if (!this.digits) {
          phone.pop(this);
          return;
        }
        this.remove();
        repeat(k, () => this.remove());
        break;
      case 'lsk': {
        // Options: Call, Send message, Create contact, Update existing, Exit (refs/hle/
        // idle-dial-options)
        const o: OptionsPopup = new OptionsPopup([377, 586, 545, 185, 283].map((i) => ({ text: str(i) })),
          ([i]) => diallerHooks.option?.(this, i, o));
        phone.push(o);
        break;
      }
      case 'ok': case 'call':
        diallerHooks.dial?.(this);
        break;
      case 'end':
        phone.pop(this);
        break;
    }
  }
}
