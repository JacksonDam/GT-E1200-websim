import { W, type Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, at, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, softKeys } from '../../mmi/ui';
import { POPUP_KEY } from '../../mmi/screens/popup';
import { activity, litStep } from '../../mmi/system';
import { TICK } from '../../model/time';
import { sound } from '../../sound';
import { entry } from '../entry';
import { settings } from '../settings/store';
import { FAKE_TIMER_MS } from '../settings/calls';
import { BIG, bottom, CC, hms, ROW, top, RING_STEP } from './draw';
import { T } from '../../mmi/theme';

/**
 * The fake call (wave 3B; Settings > Applications > Call > Fake call; refs/hle/cross-fake,
 * cross-fake-cancel): with its hot key on, down held on the idle screen shows "Fake call
 * activated" (41.3 ms after the long press: a white box over rows 76-111 of the idle screen, not
 * dimmed, the text bold black centred at y 86, Cancel on the right); when Fake call timer runs out
 * (10000.6 ms after that frame for 10 seconds) a call from "Unknown" rings as a call does, its arc
 * stepping 309.9 ms after the ring screen and every 34 ticks. Nothing goes to the network, the
 * call log or the status bar. Accept: the call screen with its timer (20.1 ms after the key, the
 * first second 987.3 ms after that); Options does nothing; End there, Reject or End while it
 * rings: the idle screen at once. Cancel on the box: the idle screen.
 *
 * NOT ESTABLISHED: the ringtone (as an incoming call's: the profile's, from the ring screen on);
 * Hold and the other keys in the call; the box while the phone is asleep or locked; Fake call
 * voice (string 158: no screen reached it).
 */
const ACTIVATED = 41.3, FIRES = 0.6, RINGTONE_EARLY = 175, ARC_FIRST = 309.9, ACCEPT = 20.1, FIRST_SECOND = 987.3;

let waiting: Activated | null = null;
let timer = 0;

class Activated implements Screen {
  lag = { enter: ACTIVATED, update: ACTIVATED };
  overlay = true;

  region(): [number, number] {
    return [76, 128];
  }

  paint(g: Gfx) {
    g.fill(0, 76, W, 36, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    // too wide to centre in 120 px, from x 4 (Polish "Fałszywe połączenie włączone", 182, shows
    // "Fałszywe połączenie": refs/hle-pl/cross-fake/04-activated)
    const s = str(223), w = width(Font.F16B, s);
    text(g, Font.F16B, s, w > 120 ? 4 : (W - w) >> 1, 86, C.black);
    softKeys(g, '', sstr(2), POPUP_KEY);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'rsk' || k === 'end') {
      cancel(timer);
      waiting = null;
      phone.pop(this);
    }
  }
}

/** the fake call's screen: ringing, then connected */
class FakeCall implements Screen {
  lag = { enter: 0, update: 0, resume: 18.7 };
  ringing = true;
  ring: number | null = 0;
  seconds = 0;
  private arc = 0;
  private tick = 0;

  get name(): string {
    return str(162);
  }

  enter() {
    const first = time() + ARC_FIRST;
    const step = (t: number) => {
      this.arc = at(t, () => {
        this.ring = ((this.ring ?? 0) + 1) & 3;
        if (phone.top === this) phone.invalidate(0);
        step(t + RING_STEP);
      });
    };
    step(first);
  }

  leave() {
    cancel(this.arc);
    cancel(this.tick);
    sound.stop();
  }

  paint(g: Gfx) {
    const cc = CC();
    if (this.ringing) {
      top(g, BIG.in, this.ring);
      bottom(g, cc.low, sstr(17), sstr(20), false);
      text(g, Font.F16B, this.name, 7, 78, cc.lowText);
      return;
    }
    top(g, BIG.active, null);
    bottom(g, cc.row, sstr(5), sstr(18), false);
    g.blit(img(ROW.active), 2, 78);
    text(g, Font.F16B, this.name, 20, 78, C.black);
    g.fill(2, 95, 124, 16, T.optHi);
    const s = hms(this.seconds);
    text(g, Font.F16B, s, 123 - width(Font.F16B, s), 95, C.white);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (!(k.length === 1 || k === 'star' || k === 'hash')) sound.cancelKeyTone();
    if (this.ringing && (k === 'lsk' || k === 'call')) {
      cancel(this.arc);
      sound.stop();
      after(ACCEPT, () => {
        this.ringing = false;
        this.ring = null;
        phone.invalidate(0);
        const t0 = time();
        const step = (n: number) => {
          this.tick = at(t0 + FIRST_SECOND + (n - 1) * 109 * TICK, () => {
            this.seconds = n;
            if (phone.top === this && phone.lcd === 'on') phone.invalidate(0);
            step(n + 1);
          });
        };
        step(1);
      });
    } else if (k === 'end' || (this.ringing && k === 'rsk')) {
      phone.home();
    }
  }
}


/** down held with the hot key on (apps/idle/idle.ts): true when it acted */
entry.fakeCall = () => {
  if (!settings.calls.fakeHotKey) return false;
  if (waiting) return true;
  const a = new Activated();
  waiting = a;
  phone.push(a);
  timer = after(ACTIVATED + FAKE_TIMER_MS[settings.calls.fakeTimer] + FIRES, () => {
    waiting = null;
    phone.home(new FakeCall());
    activity();
    if (phone.light !== litStep()) phone.setLight(litStep());
  });
  // the ringtone is asked for before the ring screen is drawn: its sound 17.1 ms before the
  // screen's frame (cross-fake ring, one call)
  after(ACTIVATED + FAKE_TIMER_MS[settings.calls.fakeTimer] + FIRES - RINGTONE_EARLY, () => {
    if (!waiting) return;
    const tone = sound.profile.ringtone;
    if (tone && sound.profile.callAlert !== 'vibration' && sound.profile.callAlert !== 'mute') sound.play(tone, { loop: true });
  });
  return true;
};
