import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, softKeys } from '../ui';
import { fitText, Marquee } from '../chrome';
import { dimBelow, POPUP_KEY } from './popup';
import { T } from '../theme';
import { sound } from '../../sound';

/** the cursor blinks every 56 kernel ticks (refs/hle/forms-password open: 537.0, 1054.0,
 *  1570.9, 2087.8 ms after the key); its first change 507.7 ms after the popup's frame */
export const CURSOR_MS = 516.9;
const CURSOR_FIRST = 507.7;

/**
 * The password popup (refs/hle/forms-password: Settings > Security > Change password): the
 * screen below dimmed; from row 66 down a white box: a 0x9536 band over rows 67-85 with the
 * title in bold 16 px black at (4, 68), scrolling (chrome.ts Marquee) when it does not fit in
 * 120 px ("Enter new password", 122, scrolls); a black field over x 3-124, rows 91-108 with a
 * star per digit in bold 16 px 0xDF1B at x (124 - w) >> 1, y 92, and a 1-px white cursor after
 * them over rows 92-107, blinking; the C.popupLine line and soft keys OK / Cancel (Clear while
 * there are digits) in POPUP_KEY.
 *
 * Digits add a star (at most `max`); Clear takes the last one away, Cancel (nothing typed)
 * closes it and runs `cancelled`; OK runs `done` with the digits (the owner checks them and
 * answers: "Password too short", "Password does not match"...). End goes home.
 */
export class PasswordPopup implements Screen {
  /** opening 21.7 ms after the digit's frame (forms-password open: 29.3 ms after the 5); a digit
   *  6.4 ms (forms-password type) */
  lag = { enter: 21.7, update: 6.4 } as { enter: number; update: number; resume?: number };
  overlay = true;
  digits = '';
  cursor = true;
  /** the right soft key while nothing is typed: Cancel, or Back where the firmware says so (the
   *  phone password asked by Clear phone memory and Reset: refs/hle/settings-memory-clear/
   *  08-again, settings-reset/11-all-pw) */
  emptyKey = sstr(2);
  readonly marquee = new Marquee();
  private blink = 0;

  constructor(public title: string, public done: (pw: string) => void, public cancelled: () => void = () => undefined,
              public max = 8) {}

  region(): [number, number] {
    return [66, 128];
  }

  enter() {
    this.restart(this.lag.enter);
    this.marquee.start(width(Font.F16B, this.title), 120, this.lag.enter, () => phone.top === this);
  }

  resume() {
    this.enter();
  }

  leave() {
    cancel(this.blink);
    this.marquee.stop();
  }

  /** the cursor shows, then blinks from `drawn` ms from now */
  private restart(drawn: number) {
    cancel(this.blink);
    this.cursor = true;
    const t0 = time() + drawn;
    const tick = (k: number) => {
      this.blink = after(t0 + CURSOR_FIRST + (k - 1) * CURSOR_MS - time(), () => {
        if (phone.top === this) {
          this.cursor = !this.cursor;
          phone.invalidate(0);
        }
        tick(k + 1);
      });
    };
    tick(1);
  }

  paint(g: Gfx) {
    dimBelow(g, this);
    g.fill(0, 66, W, 1, C.white);
    g.fill(0, 67, W, 19, T.band);
    // a title that fits is centred (refs/hle/settings-security-phonelock/14-again-save: "Phone
    // password"; the PIN entry's rule), a longer one starts at x 4 and scrolls
    const tw = width(Font.F16B, this.title);
    if (tw <= 120) text(g, Font.F16B, this.title, (W - tw) >> 1, 68, C.black);
    else fitText(g, Font.F16B, this.title, 4, 68, 120, C.black, this.marquee);
    g.fill(0, 86, W, 26, C.white);
    // the field: a frame in the theme's highlight (white, so unseen, in Ocean) round its inside
    // (refs/hle/settings-theme-skyline/22-password: 0x045F round white)
    g.fill(2, 90, 124, 20, T.fieldFrame);
    g.fill(3, 91, 122, 18, T.field);
    const stars = '*'.repeat(this.digits.length), w = width(Font.F16B, stars), x = (124 - w) >> 1;
    text(g, Font.F16B, stars, x, 92, T.stars);
    if (this.cursor) g.fill(x + w, 92, 1, 16, T.cursor);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    softKeys(g, sstr(4), this.digits ? sstr(9) : this.emptyKey, POPUP_KEY);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k.length === 1 && k >= '0' && k <= '9') {
      if (this.digits.length >= this.max) return;
      this.digits += k;
    } else if (k === 'rsk') {
      if (!this.digits) {
        phone.pop(this);
        this.cancelled();
        return;
      }
      this.digits = this.digits.slice(0, -1);
    } else if (k === 'lsk' || k === 'ok') {
      // no key tone for OK (refs/hle/settings-sound-security: the digits beep, OK does not)
      sound.cancelKeyTone();
      this.done(this.digits);
      return;
    } else if (k === 'end') {
      phone.home();
      return;
    } else return;
    // a digit or Clear redraws the popup: the title and the cursor start again
    // (forms-password/02-typed-1: the title back at its start, the cursor shown)
    this.restart(this.lag.update);
    this.marquee.start(width(Font.F16B, this.title), 120, this.lag.update, () => phone.top === this);
    phone.invalidate();
  }
}
