import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, menuFrame, softKeys } from '../../mmi/ui';
import { T, theme } from '../../mmi/theme';
import { centreKey } from '../../mmi/chrome';
import { dimBelow, Popup, POPUP_KEY } from '../../mmi/screens/popup';
import { TICK, tickAfter } from '../../model/time';
import { AppTicker, hms } from './stopwatch';
import { sound } from '../../sound';
import { callHooks, holdLight, removeLock, wakeAt } from '../../mmi/system';
import { network } from '../../model/network';

/** the clock face with its hand at 12, 3, 6 and 9 o'clock: 56 x 56 alpha masks at (36, 17),
 *  tinted white (refs/hle/apps-timer; the firmware copies each to RAM before decoding it) */
const FACES = ['cla/26541d', 'cla/265757', 'cla/265a7d', 'cla/265dab'];
/** the face's tint by theme: white, 0x045F in Skyline (not its text colour), white in Emerald
 *  (apps-theme-skyline/11-timer, apps-theme-emerald/11-timer) */
const FACE_TINT = [0xffff, 0x045f, 0xffff];
/** the hand turns a quarter every 56 ticks (516.9 ms) from the key that starts the timer, drawn
 *  7.5 ms after the tick (apps-timer start: 29242.1, 29759.0, 30275.9 for Start at 28720) */
const HAND_TICKS = 56, HAND_LAG = 7.5;
/** the digits are refreshed every 12 ticks (110.8 ms) from that key, drawn 5.3 ms after the tick */
const DIGIT_TICKS = 12, DIGIT_LAG = 5.3;

type State = 'idle' | 'running' | 'paused';

/** The one timer: it runs on while its screen is closed and rings over whatever is shown. */
class TimerModel {
  state: State = 'idle';
  /** the time set, s */
  set = 0;
  /** what the screen shows: seconds left, and the hand's quarter */
  shownLeft = 0;
  hand = 0;
  readonly ticker = new AppTicker();
  private digitTimer = 0;
  private digits: ((at: number) => void) | null = null;

  /** the digits' timer alone, again from t */
  restartDigits(t: number) {
    if (this.state !== 'running' || !this.digits) return;
    cancel(this.digitTimer);
    this.digits(tickAfter(t, DIGIT_TICKS));
  }
  private handTimer = 0;
  private ringTimer = 0;
  screen: TimerScreen | null = null;

  left(t = time()): number {
    return Math.max(0, this.set - Math.floor(this.ticker.us(t) / 1e6));
  }

  start(seconds: number) {
    this.stopTimers();
    this.set = seconds;
    this.shownLeft = seconds;
    this.hand = 0;
    this.ticker.start(true);
    this.state = 'running';
    this.timers();
  }

  /** The digits' and the hand's timers, from now: started with the timer, and again when its
   *  screen is on top again (apps-timer set-back: the hand turns 516.9 ms after Back, at 36557).
   *  The digits show the time left as the count is at 3.4 ms past their tick (the Stopwatch's
   *  read); the refresh that shows 00:00:00 ends it, and the time-out comes 14 ticks after that
   *  tick (eight 3 s runs in a scratch probe, tmring: the popup 129.2-129.3 ms after the tick of
   *  the last digits, drawn 0.1 ms after its own tick; apps-timer: 42720.1). */
  timers(digitsFrom?: number) {
    cancel(this.digitTimer);
    cancel(this.handTimer);
    const t0 = time() + 1;
    const digits = (at: number) => {
      this.digitTimer = after(at + DIGIT_READ - time(), () => {
        // drawn at every refresh, changed or not, as the firmware does
        this.shownLeft = this.left();
        this.screen?.redraw(DIGIT_LAG - DIGIT_READ);
        const l = this.shownLeft;
        if (l === 0) {
          cancel(this.handTimer);
          this.ringTimer = after(at + RING_TICKS * TICK - time(), () => this.ring());
          return;
        }
        digits(at + DIGIT_TICKS * TICK);
      });
    };
    this.digits = digits;
    digits(tickAfter(digitsFrom ?? t0, DIGIT_TICKS));
    const hand = (at: number) => {
      this.handTimer = after(at - time(), () => {
        // the hand stands still while the Timer screen is closed (apps-timer-asleep/01-ringing:
        // at 3 o'clock, where it was when the panel slept)
        if (this.screen) this.hand = (this.hand + 1) % 4;
        this.screen?.redraw(HAND_LAG);
        hand(at + HAND_TICKS * TICK);
      });
    };
    hand(tickAfter(t0, HAND_TICKS));
  }

  /** OK pressed while it runs: the count stops at the press; the picture changes at the release
   *  (apps-timer pause: 3 s left on the screen until the 4 s mark fell 854.7 ms after the release
   *  that went on, which needs the count stopped at the press at 31900 rather than the release) */
  hold() {
    if (this.state !== 'running') return;
    this.ticker.stop();
    cancel(this.ringTimer);
  }

  /** the refreshes go on until the release (apps-timer pause: one at 31934.5 between them) */
  pause() {
    this.stopTimers();
    this.state = 'paused';
    this.hand = 0;
  }

  resume() {
    this.ticker.start(false);
    this.state = 'running';
    this.timers();
  }

  private stopTimers() {
    cancel(this.digitTimer);
    cancel(this.handTimer);
    cancel(this.ringTimer);
  }

  /** the timer screen was left because the panel slept and the keypad locked itself */
  lockedOver = false;

  private ring() {
    this.stopTimers();
    this.ticker.stop();
    this.state = 'idle';
    this.shownLeft = 0;
    // the hand stays where it was under the popup (apps-timer-asleep/01-ringing) and is back at
    // 12 o'clock once the popup is closed (apps-timer/17-ok)
    const popup = new TimeOut(this.set);
    // in a call (wave 3A, refs/hle/int-timer-call, probe tcall): over the call's screen, its
    // light held; asleep, woken as below but the call's screen kept
    popup.inCall = network.calls.length > 0;
    if (popup.inCall) callHooks.hold?.();
    if (phone.lcd === 'on') {
      phone.push(popup);
      return;
    }
    // asleep (apps-timer-asleep): the keypad unlocks, the panel comes on 88.4 ms after the time
    // the popup would have been drawn, the popup over the Timer screen (the one the panel slept
    // on) 95.3 ms after that, the light 16.7 ms after the popup
    // the large clock goes, the screen under it (the Timer the panel slept on) stays
    if (!popup.inCall) removeLock();
    phone.locked = false;
    this.lockedOver = false;
    popup.lag = { enter: ASLEEP_FRAME, update: ASLEEP_FRAME };
    phone.push(popup);
    wakeAt(time() + ASLEEP_LCD, ASLEEP_FRAME + ASLEEP_LIGHT - ASLEEP_LCD, Infinity);
  }
}

const DIGIT_READ = 3.4;
const RING_TICKS = 14;
/** the alarm tone's request after the popup's frame (apps-timer-alert) */
const ALARM_LAG = 78.5;
const ALARM_STOP = 197;
const ASLEEP_LCD = 88.4, ASLEEP_FRAME = 183.7, ASLEEP_LIGHT = 16.7;

export const timer = new TimerModel();

/**
 * The Timer (Applications 3; refs/hle/apps-timer). The menu frame titled "Timer" (1097); the clock
 * face (FACES) at (36, 17); a white line on row 74; the time left "HH:MM:SS" in bold 16 px white
 * centred at y 84. Stopped: Set / Back (short 38, 1); running: Set / (pause) / Back; paused:
 * Set / (play) / Back. Set (or OK when stopped) opens "Set timer"; OK pauses and goes on.
 */
export class TimerScreen implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-timer) */
  backLag = 5.2;
  /** opening 8.8 ms after the list's digit frame (apps-timer open: 21466.7, 21475.5); on top again
   *  after "Set timer" 11.0 ms after the key (apps-timer start: 28731.0 for Start at 28720) */
  lag = { enter: 8.8, update: 10.8, resume: 11.0 };

  /** opened while the timer runs: the hand from 12 o'clock and both timers from the key
   *  (apps-timer-bg reopen: the hand at tick 5351 and the digits on ticks 5307 + 12k for 3 at
   *  48880) */
  enter() {
    timer.screen = this;
    if (timer.state === 'running') {
      timer.hand = 0;
      timer.timers();
    }
  }

  leave() {
    if (timer.screen === this) timer.screen = null;
    timer.lockedOver = phone.locked && timer.state === 'running';
  }

  /** on top again (after "Set timer" was closed with Back): the hand's timer starts again from
   *  the key and the digits' from its release, as its picture is drawn 11 ms after it
   *  (apps-timer timeout: the hand at tick 3960 for Back at 36040, the digits at tick 3990, which
   *  is 12 ticks from 36166-36175: one observation, GUESS for other keys) */
  private digitsOnRelease = false;
  resume() {
    timer.screen = this;
    if (timer.state === 'running' && this.interrupted) {
      // back from an interruption (a call: wave 3A, refs/hle/int-call-timer, probe tmr): as when
      // it is opened, the hand from 12 o'clock and its timer from now (its step 514.6 ms after
      // the screen's frame), the digits' 12 ticks from 3 ticks later (every change of the
      // seconds 27.6 ms later than from now, five in a row)
      timer.hand = 0;
      timer.timers(time() + 3 * TICK);
    } else if (timer.state === 'running') {
      timer.timers();
      this.digitsOnRelease = true;
    }
    this.interrupted = false;
  }

  /** covered by a screen it did not open itself (a call, an alarm) */
  private interrupted = false;
  coveredBy(by: Screen) {
    this.interrupted = !!by.interrupts;
    // under anything but its own popups the hand stands still (the large clock as the panel
    // sleeps: apps-timer-asleep/01-ringing, where it was when the panel slept)
    if (!(by instanceof SetTimer) && !(by instanceof TimeOut) && timer.screen === this) timer.screen = null;
  }

  redraw(lag: number) {
    if (phone.top === this) phone.invalidate(lag);
  }

  paint(g: Gfx) {
    menuFrame(g, str(1097), sstr(38), sstr(1), true);
    if (timer.state === 'running') centreKey(g, 'cla/2b4ce4');
    else if (timer.state === 'paused') centreKey(g, 'cla/2b4c78');
    blitMask(g, FACES[timer.hand], 36, 17, FACE_TINT[theme()] ?? C.text);
    g.hline(0, 74, W, C.text);
    const t = hms(timer.shownLeft * 1e6, false);
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 84, C.text);
  }

  /** OK pauses and goes on when it is let go (apps-timer pause: the picture 6.3 ms after the
   *  release at 32020, resume 2.7 ms after the release at 33700) */
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'up' && this.digitsOnRelease) {
      this.digitsOnRelease = false;
      timer.restartDigits(time() + 11);
    }
    if (k === 'ok' && how === 'down' && timer.state === 'running') {
      timer.hold();
      return;
    }
    if (k === 'ok' && how === 'up' && timer.state === 'running') {
      timer.pause();
      phone.invalidate(6.3);
      return;
    }
    if (k === 'ok' && how === 'up' && timer.state === 'paused') {
      timer.resume();
      phone.invalidate(2.7);
      return;
    }
    if (how !== 'down') return;
    if (k === 'lsk' || (k === 'ok' && timer.state === 'idle')) phone.push(new SetTimer());
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}

/**
 * "Set timer" (refs/hle/apps-timer set, typed-*): the screen below dimmed; from row 54 down a white
 * box: a 0x9536 band over rows 55-73 with the title (1098) in bold 16 px black centred at y 56; a
 * 0xAD95 frame over x 2-125, rows 75-92, black inside; the time "HH:MM:SS" in 0xDF1B at x
 * (122 - w) >> 1, y 76, the part being typed a white block (rows 77-90) with its digits 0x20E4,
 * the rest of a part half typed shown as a 4-px space ("1 :00:00"); "(HH:MM:SS)" (1096) in regular
 * 16 px 0x4A49 centred at y 92; the popup line and Start / Back (short 15, 1). It opens at
 * 00:00:00 with the hours to type. Digits fill a part and move to the next; the last part starts
 * again (12:34:56 then 7 gives "12:34:7 "). Start starts the timer with what is shown; Back
 * closes it (also with digits typed).
 */
export class SetTimer implements Screen {
  /** 15.5 ms after the key (apps-timer set: 22255.5 for Set at 22240); a digit 1.8 ms (type) */
  lag = { enter: 15.5, update: 1.8 };
  overlay = true;
  values = [0, 0, 0];
  part = 0;
  typed = '';

  region(): [number, number] {
    return [54, 128];
  }

  /** the screen above the popup as first drawn: the firmware draws only the popup's window
   *  again, so the hand there stands still (apps-timer-max/08-10: at 3 o'clock for 4 s while the
   *  timer runs on) */
  private above: Uint16Array | null = null;

  paint(g: Gfx) {
    if (this.above) g.px.set(this.above);
    else {
      dimBelow(g, this);
      this.above = g.px.slice(0, 54 * W);
    }
    g.hline(0, 54, W, C.white);
    g.fill(0, 55, W, 19, T.band);
    const t = str(1098);
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 56, C.black);
    g.fill(0, 74, W, 38, C.white);
    g.rect(2, 75, 124, 18, 0xad95);
    g.fill(3, 76, 122, 16, T.field);
    const parts = this.values.map((v, i) => (i === this.part && this.typed ? this.typed.padEnd(2, ' ') : String(v).padStart(2, '0')));
    const shown = parts.join(':');
    let x = (122 - width(Font.F16B, shown)) >> 1;
    parts.forEach((p, i) => {
      const pw = width(Font.F16B, p);
      if (i === this.part) {
        g.fill(x, 77, pw, 14, T.entryPart);
        text(g, Font.F16B, p, x, 76, T.entryPartText);
      } else text(g, Font.F16B, p, x, 76, T.stars);
      x += pw;
      if (i < 2) x += text(g, Font.F16B, ':', x, 76, T.stars);
    });
    const hint = str(1096);
    text(g, Font.F16, '(' + hint + ')', (W - width(Font.F16, '(' + hint + ')')) >> 1, 92, POPUP_KEY);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    softKeys(g, sstr(15), sstr(1), POPUP_KEY);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    // OK starts it on its release (apps-timer-max started2: the hand's quarters from the
    // release), Start on its press
    if (k === 'ok' && how === 'up') return this.start();
    if (how !== 'down' || k === 'ok') return;
    if (k.length === 1 && k >= '0' && k <= '9') {
      this.typed += k;
      if (this.typed.length === 2) {
        // hours up to 99; minutes and seconds past 59 give 59 and stay to be typed again
        // (apps-timer-max/04-m99: "99" in the minutes shows 59, still inverted)
        const v = +this.typed;
        this.typed = '';
        if (this.part > 0 && v > 59) this.values[this.part] = 59;
        else {
          this.values[this.part] = v;
          if (this.part < 2) this.part++;
        }
      }
      phone.invalidate();
    } else if (k === 'lsk') this.start();
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }

  private start() {
    if (this.typed) this.values[this.part] = +this.typed;
    const [h, m, s] = this.values;
    // nothing set: Start does nothing, the popup drawn again 1.6 ms after the key
    // (apps-timer-max zero)
    if (!h && !m && !s) return phone.invalidate(1.6);
    // the firmware draws the popup again first (+1.6; not drawn here), then the timer screen.
    // NOT ESTABLISHED: in apps-timer-max start (the key 1.6 ms before a tick) the hand's kernel
    // timer counts from the tick after the key, a tick later than this model's (the hand 10 ms
    // late); in apps-theme-* (the key at the same phase) from the one before, as here
    phone.pop(this);
    timer.start(h * 3600 + m * 60 + s);
    timer.screen?.redraw(START_LAG);
  }
}

/** Start's picture: the timer screen 11.0 ms after the key (apps-timer start: 28731.0 for 28720) */
const START_LAG = 11.0;

/**
 * "Time-out" (136; refs/hle/apps-timer timeout): a message popup with a title band (row 35 white,
 * 0x9536 rows 36-54, the title bold black centred at y 37) over the box, the clock icon (mask
 * 26b00a) and the time that was set in bold black, OK (short 4) on the left. It stays until OK; the
 * alarm tone plays in a loop meanwhile and the light stays on (apps-timer-asleep: lit 20 s on).
 */
export class TimeOut extends Popup {
  /** drawn 0.1 ms after its tick (tmring) */
  lag = { enter: 0.1, update: 0.1 };
  constructor(public seconds: number) {
    super('cla/26b00a', [hms(seconds * 1e6, false)], 0);
    this.keys = [sstr(4), ''];
  }

  region(): [number, number] {
    return [this.top() - 20, 128];
  }

  /** it came in a call: two beeps in place of the alarm tone, End closes it */
  inCall = false;

  enter() {
    super.enter();
    holdLight(19 /* NOT ESTABLISHED: the step is the ordinary lit one */);
    // in a call no alarm tone: two beeps of 1046 Hz at the in-call level, 105.4 and 382.3 ms
    // after its frame, once (wave 3A, probe tcall: 15 s recorded)
    const f = time() + this.lag.enter;
    if (this.inCall) for (const d of [105.4, 382.3]) sound.beep(f + d - 4, 1046, 0x0980, 34);
    else sound.play('alarm', { loop: true, lag: ALARM_LAG });
  }

  leave() {
    super.leave();
    if (!this.stopping) sound.stop();
    holdLight(null);
  }

  paint(g: Gfx) {
    super.paint(g);
    const top = this.top();
    g.hline(0, top - 20, W, C.white);
    g.fill(0, top - 19, W, 19, T.band);
    const t = str(136);
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, top - 18, C.black);
  }

  /** OK (the soft key or the centre) closes it when it is let go: the timer screen 10.0 ms after
   *  the release (apps-timer ok: 45950.0 for the key down at 45820) */
  private stopping = false;
  key(k: Key, how: 'down' | 'up' | 'long') {
    // no key tone while it rings (apps-timer-alert: nothing at OK); OK's press stops the alarm,
    // its sound ending 206.8 ms after the press (as the Alarms' Confirm)
    if (how === 'down') sound.cancelKeyTone();
    if (how === 'down' && (k === 'lsk' || k === 'ok') && !this.stopping) {
      this.stopping = true;
      sound.stop({ start: time() + ALARM_STOP });
    }
    if (how === 'up' && (k === 'lsk' || k === 'ok')) {
      timer.hand = 0;
      // the screen under it 10.0 ms after the release, whichever it is (wave 3A: Memo's editor,
      // refs/hle/int-timer-memo ok, as the Timer's own)
      phone.pop(this, 10.0);
    }
    // in a call End closes it and the call goes on: the call's screen 18.7 ms later (wave 3A,
    // refs/hle/int-timer-call end). NOT ESTABLISHED: End on it outside a call (nothing here)
    if (how === 'down' && k === 'end' && this.inCall) {
      timer.hand = 0;
      phone.pop(this);
    }
  }
}

