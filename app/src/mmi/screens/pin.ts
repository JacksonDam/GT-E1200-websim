import { W, type Gfx } from '../../gfx/fb';
import { img, sstr, str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { tickAfter, ticks } from '../../model/time';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, dimAll, softKeys } from '../ui';
import { fitText, Marquee } from '../chrome';

const LOGO = 'tfi/customer/images/power/pwron01';
const BAND = 0x9536, KEYS = 0x4a49, STARS = 0xdf1b;
/** the cursor blinks every 56 kernel ticks (516.9 ms); after a key it shows at once and hides on
 *  the 56th tick counted from the key's (the tick in progress counts: refs model-pin frames) */
const BLINK_TICKS = 56;

/**
 * The PIN entry at start-up (and the PUK and new-PIN entries that follow a blocked PIN), measured
 * on refs/hle/model-pin and model-puk:
 *
 * - rows 0-65: the Samsung logo dimmed as under a popup (floor(2/5) of each channel);
 * - row 66 white; rows 67-85 the title band 0x9536 with the title in bold 16 px black, centred,
 *   at y 68; rows 86-90 white; the field black from x 3 to 124, rows 91-108; white below; the
 *   popup line 0x9CF3 at row 112; soft keys "OK" (short 4) and "SOS" / "Clear" in bold 16 px
 *   0x4A49 (left at x 3, right ending at x 125, y 111: ui.ts softKeys);
 * - the digits as "*", bold 16 px 0xDF1B, 8 px each, starting at x 62 - 4n, y 92; the cursor a
 *   white column at the text's end, rows 92-107.
 * - Keys: a digit adds one (at most 8) on its press, the right soft key deletes one (SOS when
 *   empty), OK or the left soft key on release checks it. Under 4 digits: "PIN too short"; a
 *   wrong PIN: "Incorrect PIN" with the attempts left; the third: "PIN blocked", then "Enter
 *   PUK". The frame comes 5.5 ms after the key.
 *
 * A popup over it dims only its box (its region), which the popup covers, so the logo is not
 * dimmed twice; when the popup closes, the rows the popup covered above this box are dimmed once
 * and the box is redrawn (the popup's top stays in the picture, grey: refs model-pin/06-after-short).
 */
export class PinScreen implements Screen {
  lag = { enter: 5.5, update: 5.5 };
  overlay = false;
  digits = '';
  cursor = true;
  /** the top of the popup that last covered this screen, to dim its remains */
  covered: number | null = null;
  private blink = 0;
  private painted = false;

  constructor(
    public title: number,
    public max: number,
    public onEnter: (digits: string, self: PinScreen) => void,
    public onSos?: () => void,
  ) {}

  /** the box: a popup over the entry dims only these rows (mmi/screens/popup.ts dimBelow) */
  region(): [number, number] {
    return [66, 128];
  }

  /** a title wider than 120 px starts at x 4 and scrolls in 120 px, as the password popup's
   *  (refs/hle-pl/model-puk/05-confirm: "Potwierdź nowy PIN", 121, at x 4); restarted by a key as
   *  there (GUESS: no Polish capture shows it scrolling) */
  readonly marquee = new Marquee();

  private startTitle(drawn: number) {
    this.marquee.start(width(Font.F16B, str(this.title)), 120, drawn, () => phone.top === this);
  }

  enter() {
    // its timer starts as the screen is drawn: 4.7 ms before its frame (refs model-pin/boot)
    this.restartBlink(time() - 4.7);
    this.startTitle(4.7);
  }

  leave() {
    cancel(this.blink);
    this.marquee.stop();
  }

  /** the cursor shows now and toggles on the kernel's ticks */
  restartBlink(from: number) {
    cancel(this.blink);
    this.cursor = true;
    const tick = (at: number) => {
      this.blink = after(at - time(), () => {
        if (phone.top === this) {
          this.cursor = !this.cursor;
          phone.invalidate(4.7);
        }
        tick(at + ticks(BLINK_TICKS));
      });
    };
    tick(tickAfter(from, BLINK_TICKS));
  }

  paint(g: Gfx) {
    if (!this.painted) {
      g.blit(img(LOGO), 0, 0, true);
      dimAll(g);
      this.painted = true;
    } else if (this.covered !== null) {
      // what a popup left above the box: dimmed once, as the firmware redraws only the box
      const p = g.px;
      for (let i = this.covered * W; i < 66 * W; i++) {
        const c = p[i];
        p[i] = ((((c >> 11) & 31) * 2 / 5) << 11) | ((((c >> 5) & 63) * 2 / 5) << 5) | (((c & 31) * 2 / 5) | 0);
      }
      this.covered = null;
    }
    g.hline(0, 66, W, C.white);
    g.fill(0, 67, W, 19, BAND);
    const t = str(this.title), tw = width(Font.F16B, t);
    if (tw <= 120) text(g, Font.F16B, t, (W - tw) >> 1, 68, C.black);
    else fitText(g, Font.F16B, t, 4, 68, 120, C.black, this.marquee);
    g.fill(0, 86, W, 26, C.white);
    g.fill(3, 91, 122, 18, C.black);
    const n = this.digits.length, x = 62 - 4 * n;
    text(g, Font.F16B, '*'.repeat(n), x, 92, STARS);
    if (this.cursor) g.vline(x + 8 * n, 92, 16, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    softKeys(g, sstr(4), n ? sstr(9) : sstr(44), KEYS);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k.length === 1 && k >= '0' && k <= '9') {
      if (this.digits.length < this.max) this.digits += k;
      this.restartBlink(time());
      this.startTitle(5.5);
      phone.invalidate();
    } else if (how === 'down' && k === 'rsk') {
      if (this.digits) {
        this.digits = this.digits.slice(0, -1);
        this.restartBlink(time());
        this.startTitle(5.5);
        phone.invalidate();
      } else this.onSos?.();
    } else if (how === 'up' && (k === 'ok' || k === 'lsk')) {
      this.onEnter(this.digits, this);
    }
  }
}
