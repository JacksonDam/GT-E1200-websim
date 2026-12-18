import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, menuFrame } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { centreKey, K } from '../../mmi/chrome';
import { TICK, tickAfter } from '../../model/time';

/**
 * The applications' tick (Timer and Stopwatch; e1200-hle's GP timer): the firmware's
 * routine 0x133E80 starts GP timer 0 cyclic with a reload of 0x5C2 = 1474 counts of 32768 Hz, and
 * its handler 0x112B58 adds 45000 us to the count at every interrupt. So the count goes up by
 * 45 ms every 44.982911 ms (e1200-hle schedules each reload at the next whole ns).
 */
export const APP_TICK_MS = 44.982911;
export const APP_TICK_US = 45000;

/** The screen shows the count on a kernel timer of 7 ticks (64.615 ms) started at the key; each
 *  picture is sent 5.42 ms after its tick (refs/hle/apps-stopwatch start: 22306.964, 22371.578,
 *  ... for Start at 22240) */
export const SHOW_TICKS = 7;
export const SHOW_LAG = 5.42;

/** The count is read 3.4 ms after the refresh's tick, the interrupts counted from the key that
 *  started them: in apps-stopwatch the refreshes 3.05 ms and less before an interrupt show it and
 *  those 3.84 ms and more before one do not (start, lap), so the read falls 3.05 to 3.84 ms after
 *  the tick (with the interrupts from the key; only the difference is seen). */
const SHOW_READ = 3.4;
/** a key's own picture (Record, Pause) shows the count as it is then */
const KEY_READ = 1;
/** Pause, go on and Stop are drawn 10.7-10.8 ms after the key (apps-stopwatch pause, resume, stop) */
const PAUSE_LAG = 10.8;
/** laps kept: the 50th stops the count (apps-stopwatch-laps) */
const LAPS_MAX = 50;

/** "HH:MM:SS:cc" for a count in us (the handler keeps seconds and us apart; cc = us / 10000) */
export function hms(us: number, cc = true): string {
  const s = Math.floor(us / 1e6);
  const p = (n: number) => String(n).padStart(2, '0');
  const out = `${p(Math.floor(s / 3600) % 100)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
  return cc ? `${out}:${p(Math.floor((us % 1e6) / 10000))}` : out;
}

/** The count the GP timer's handler keeps: started, stopped (and started again from the count it
 *  had, with the timer's phase new) and read. */
export class AppTicker {
  /** interrupts counted before the current run */
  private base = 0;
  private t0 = 0;
  running = false;

  start(fresh: boolean) {
    if (fresh) this.base = 0;
    this.t0 = time();
    this.running = true;
  }

  stop() {
    this.base = this.ticks();
    this.running = false;
  }

  /** interrupts by time t (default now) */
  ticks(t = time()): number {
    if (!this.running) return this.base;
    return this.base + Math.max(0, Math.floor((t - this.t0) / APP_TICK_MS + 1e-9));
  }

  us(t = time()): number {
    return this.ticks(t) * APP_TICK_US;
  }

  /** ms from now to the interrupt that makes the count n */
  msUntil(n: number): number {
    return this.t0 + (n - this.base) * APP_TICK_MS - time();
  }
}

type State = 'reset' | 'running' | 'paused' | 'stopped';
const ROWS = 3, ROW_H = 19, ROW_Y = 55;

/**
 * The Stopwatch (Applications 4; refs/hle/apps-stopwatch). The menu frame titled "Stopwatch"
 * (1044); the count "HH:MM:SS:cc" in bold 16 px white centred at y 28; a white line on row 54; the
 * laps below it, newest first, as a list of three 19-px rows from y 55 (the lap's number in regular
 * 16 px centred on x 9, the time bold at x 18; the highlighted row white with black text, 125 wide
 * with the scroll thumb at x 126 on rows 55-111 when there are more than three).
 *
 * Start (or OK) starts it from zero: Record / (pause) / Stop. Record adds the count shown as a lap,
 * highlighted at the top; up and down move through the laps and wrap. OK pauses: Reset / (play) /
 * Back, and OK goes on (the count stays still meanwhile). Stop adds the count as the last lap and
 * stops: Reset / Back. Reset clears it all. Back leaves (stopping it: it is at zero when it is
 * opened again, apps-stopwatch/18-reopened); End goes home.
 */
export class Stopwatch implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-stopwatch) */
  backLag = 3.8;
  /** opening 5.2 ms after the list's digit frame (apps-stopwatch open: 21466.7, 21471.9) */
  lag = { enter: 5.2, update: 6.2 };
  state: State = 'reset';
  laps: number[] = [];
  sel = 0;
  top = 0;
  /** the count on the screen (us): it changes only at the refresh */
  shown = 0;
  private readonly ticker = new AppTicker();
  private refresh = 0;

  leave() {
    cancel(this.refresh);
  }

  /** A call covers it: the shown count stays as it was (no refresh while covered); on top again
   *  the refresh starts again, its first on the 4th kernel tick after the call's last frame
   *  (wave 3A, refs/hle/int-call-stopwatch: the stale count drawn 3.8 ms after that frame, the
   *  next at +36.9, then every 7 ticks; one observation) */
  private interrupted = false;
  coveredBy(by: Screen) {
    if (!by.interrupts || this.state !== 'running') return;
    this.interrupted = true;
    cancel(this.refresh);
  }

  resume() {
    if (!this.interrupted) return;
    this.interrupted = false;
    if (this.state === 'running') this.startRefresh(4);
  }

  private startRefresh(first = SHOW_TICKS) {
    cancel(this.refresh);
    const loop = (at: number) => {
      // the count is taken at the read, so a key just after the tick still sees the old one
      this.refresh = after(at + SHOW_READ - time(), () => {
        this.shown = this.ticker.us();
        phone.invalidate(SHOW_LAG - SHOW_READ);
        loop(at + SHOW_TICKS * TICK);
      });
    };
    // from the key's handling, a moment after it: a key on a tick starts it at the next one
    // (apps-stopwatch resume: OK at 31320.0, on tick 3393, refreshes from tick 3400)
    loop(tickAfter(time() + 1, first));
  }

  paint(g: Gfx) {
    const keys: Record<State, [string, string]> = {
      reset: [sstr(15), sstr(1)], running: [sstr(47), sstr(16)], paused: [sstr(46), sstr(1)], stopped: [sstr(46), sstr(1)],
    };
    const [l, r] = keys[this.state];
    menuFrame(g, str(1044), l, r, true);
    if (this.state === 'running') centreKey(g, 'cla/2b4ce4');
    else if (this.state === 'paused') centreKey(g, 'cla/2b4c78');
    const t = hms(this.shown);
    // the count in the dialler's colour (white, Skyline 0x045F, Emerald 0xC7E0: apps-theme-*)
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 28, T.dial);
    g.hline(0, 54, W, C.text);
    const n = this.laps.length, scroll = n > ROWS, rowW = scroll ? 125 : W;
    for (let k = 0; k < Math.min(ROWS, n); k++) {
      const i = this.top + k, y = ROW_Y + ROW_H * k, on = i === this.sel, col = on ? C.hiText : C.text;
      if (on) g.fill(0, y, rowW, ROW_H, C.hi);
      const num = String(n - i);
      text(g, Font.F16, num, (18 - width(Font.F16, num)) >> 1, y + 1, col);
      text(g, Font.F16B, hms(this.laps[i]), 18, y + 1, col);
    }
    if (scroll) {
      // the thumb is at least 5 rows (apps-stopwatch-laps/01-lap48: rows 55-59 for 48 laps,
      // where 57 * 3 / 48 gives 3; 05-wrap at the bottom: 107-111)
      const track = ROWS * ROW_H, h = Math.max(5, Math.floor((track * ROWS) / n));
      g.fill(126, ROW_Y + Math.floor(((track - h) * this.top) / (n - ROWS)), 2, h, K.thumb);
    }
  }

  /** a move's picture 8.9 ms after the key (apps-stopwatch up: the old row is redrawn first, at
   *  +6.6, which the web does not draw on its own) */
  private moveTo(i: number) {
    this.sel = i;
    if (this.sel < this.top) this.top = this.sel;
    if (this.sel >= this.top + ROWS) this.top = this.sel - ROWS + 1;
    phone.invalidate(8.9);
  }

  private addLap(us: number) {
    this.laps.unshift(us);
    this.sel = this.top = 0;
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.laps.length;
    if (k === 'end') return phone.home();
    if ((k === 'up' || k === 'down') && n) return this.moveTo((this.sel + (k === 'down' ? 1 : n - 1)) % n);
    switch (this.state) {
      case 'reset':
        if (k === 'lsk' || k === 'ok') {
          this.ticker.start(true);
          this.shown = 0;
          this.state = 'running';
          this.startRefresh();
          phone.invalidate();
        } else if (k === 'rsk') phone.pop(this);
        break;
      case 'running':
        // Record: the lap is the count shown, and the picture (8.4 ms after the key) shows the
        // count as it is (apps-stopwatch lap: lap 02:61, the count 02:65); the refresh's 7 ticks
        // start again from the key (the next picture 24983.9 for Record at 24920)
        // the 50th Record stops it, as Stop does: lap 50 is the count shown and stays shown,
        // Reset / Back (apps-stopwatch-laps lap50: the picture 10.5 ms after the key)
        if (k === 'lsk' && this.laps.length === LAPS_MAX - 1) {
          this.addLap(this.shown);
          this.ticker.stop();
          cancel(this.refresh);
          this.state = 'stopped';
          phone.invalidate(10.5);
        } else if (k === 'lsk') {
          this.addLap(this.shown);
          this.shown = this.ticker.us(time() + KEY_READ);
          this.startRefresh();
          phone.invalidate(8.4);
        } else if (k === 'ok') {
          this.shown = this.ticker.us(time() + KEY_READ);
          this.ticker.stop();
          cancel(this.refresh);
          this.state = 'paused';
          this.sel = this.top = 0;
          phone.invalidate(PAUSE_LAG);
        } else if (k === 'rsk') {
          // Stop: the count shown is the last lap and stays shown (apps-stopwatch/12-stopped)
          this.addLap(this.shown);
          this.ticker.stop();
          cancel(this.refresh);
          this.state = 'stopped';
          phone.invalidate(PAUSE_LAG);
        }
        break;
      case 'paused':
        if (k === 'ok') {
          this.ticker.start(false);
          this.state = 'running';
          this.sel = this.top = 0;
          this.startRefresh();
          phone.invalidate(PAUSE_LAG);
        } else if (k === 'lsk') this.reset();
        else if (k === 'rsk') phone.pop(this);
        break;
      case 'stopped':
        if (k === 'lsk') this.reset();
        else if (k === 'rsk') phone.pop(this);
        break;
    }
  }

  private reset() {
    this.state = 'reset';
    this.laps = [];
    this.sel = this.top = 0;
    this.shown = 0;
    phone.invalidate();
  }
}
