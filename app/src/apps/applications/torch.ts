import { W, H, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, softKeys } from '../../mmi/ui';
import { holdLight } from '../../mmi/system';
import { after } from '../../system/clock';

/** the brightest backlight step (LCD brightness 5): the Torch light's, open or off */
const TORCH_STEP = 12;

/**
 * The Torch light (Applications 5; refs/hle/apps-torch). Off: the panel black, "Light off" (1104)
 * in bold 12 px white centred at y 58, soft keys On / Back (short 48, 1) plain white. On: the
 * panel white, "Light on" (1105) in black, Off / Back (short 49, 1) white with a black outline.
 * On or Off (or OK) switches it; the real phone lights its LED, the panel only shows it.
 *
 * While it is open the backlight is at step 12 (LCD brightness 5) and never dims or sleeps
 * (apps-torch: still 12 after 11 s and 16 s with no key), off or on; it is at 12 about 2 ms after
 * the first frame (21474.6 against 21472.6).
 */
export class Torch implements Screen {
  /** frames 5.9 ms after the list's digit frame, a switch 6.8 ms after the key
   *  (apps-torch open: 21466.7 then 21472.6; on: 33246.8 for the key at 33240) */
  lag = { enter: 5.9, update: 6.8 };
  on = false;

  enter() {
    holdLight(TORCH_STEP, this.lag.enter + 2);
  }

  /** the light is let go about 2.5 ms after the frame of the screen left on top (Back: the list's
   *  at +14.7, the light +17; End: the idle screen's at +44.2, the light +47), and dims 10011 ms
   *  after that (apps-torch: 65945 for End at 55880) */
  leave() {
    after(0, () => {
      const l = phone.top?.lag;
      holdLight(null, (l ? l.resume ?? l.enter : 0) + 2.5);
    });
  }

  paint(g: Gfx) {
    g.fill(0, 0, W, H, this.on ? C.white : C.black);
    const s = str(this.on ? 1105 : 1104);
    text(g, Font.F12B, s, (W - width(Font.F12B, s)) >> 1, 58, this.on ? C.black : C.white);
    if (this.on) softKeys(g, sstr(49), sstr(1), C.white, C.black);
    else softKeys(g, sstr(48), sstr(1), C.white);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'lsk' || k === 'ok') {
      this.on = !this.on;
      phone.invalidate();
    } else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}
