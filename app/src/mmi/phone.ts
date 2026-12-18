import { Gfx } from '../gfx/fb';
import { after, cancel, time, onSettle } from '../system/clock';
import { QP } from '../system/qp';
import type { Key } from './keys';

/**
 * The phone: what is on its screen, its light, its SIM and network, and where key presses go.
 *
 * Screens form a stack, as the firmware's MMI windows do. paint() draws the top screen, and
 * screens below it when it is an overlay (a popup paints the screen under it first, darkened).
 * A screen's paint() always draws its whole picture: the firmware sends the panel whole frames
 * (e1200-hle: "the MMI always sends whole 128 x 128 frames"), and a still is one frame.
 *
 * Every number here was measured on e1200-hle.
 */
export interface Screen {
  /** an overlay paints over the screen below it (popups) */
  overlay?: boolean;
  /** the rows it covers, [top, bottom) (default the whole panel): a popup dims only the region
   *  of the screen directly below it (mmi/screens/popup.ts) */
  region?(): [number, number];
  /** ms from what changes the screen (a key, a timer) to the firmware's frame: the time it takes
   *  to draw it (measured from e1200-hle frame records). `enter` for the first
   *  frame after it opens, `update` for later ones, `resume` (default `enter`) when it is on
   *  top again after the screen above it closes. */
  lag?: { enter: number; update: number; resume?: number };
  paint(g: Gfx): void;
  /** a key: down, up, or long (held past the long-press time) */
  key?(k: Key, how: 'down' | 'up' | 'long'): void;
  enter?(): void;
  leave?(): void;
  /** key tones (sound/index.ts keyTone): digits here are dialled, so they sound as DTMF (else the
   *  1046 Hz beep); `toneLag` ms of the screen's own key work before the MMI asks for the tone
   *  (more or less than sound/index.ts KEY_REQ), for every key or for each */
  dtmf?: boolean;
  toneLag?: number | ((k: Key) => number);
  /** on top again: the screen above it closed (marquees and cursors restart) */
  resume?(): void;
  /** while true, going home stops at this screen (a call in progress: End in an app opened from
   *  the call's options returns to the call, wave 3B) */
  keepHome?(): boolean;
  /** another screen opened over it (the game pauses for an interruption: apps/game/screen.ts) */
  coveredBy?(by: Screen): void;
  /** an interruption (a call's screen: wave 3A): what it covers pauses its own timers and, when
   *  it is on top again, frames `backLag` ms after the interruption's last frame */
  interrupts?: boolean;
  backLag?: number;
}

/** Light levels as the backlight driver's pulse step (e1200-hle `status`): lower is brighter. */
export const STEP_FULL = 0, STEP_LOGO = 15, STEP_LIT = 19, STEP_DIM = 30;

/** How long a key must be held for its long press: `*` locks at 955.8 and unlocks at 951.6 ms
 *  (the popup's frame 12.4 ms later; refs/hle/keylock frames). */
export const LONG_MS = 954;

class Phone {
  stack: Screen[] = [];
  g = new Gfx();
  dirty = true;
  /** frames sent to the panel: [time, copy of the pixels], for flows' `frames` */
  recording: Array<[number, Uint16Array]> | null = null;

  // the panel and the light
  // as e1200-hle reports it: "asleep" whenever the panel shows nothing (also before it is first on)
  lcd: 'off' | 'on' | 'asleep' = 'asleep';
  light: number | null = null;   // step, or null when off

  // the SIM, the network
  sim = QP.get('sim') !== '0';
  coverage = QP.get('net') !== '0';
  /** hle `signal N`, 0-5 */
  signal = 5;
  registered = false;
  /** the keypad lock */
  locked = false;

  private held = new Map<Key, number>();   // key -> long-press timer id
  private listeners: Array<() => void> = [];

  constructor() {
    onSettle(() => this.flush());
  }

  // ---- the stack
  get top(): Screen | undefined {
    return this.stack[this.stack.length - 1];
  }

  push(s: Screen) {
    const below = this.top;
    this.stack.push(s);
    s.enter?.();
    below?.coveredBy?.(s);
    this.entered = true;
    this.invalidate();
    this.entered = false;
  }

  /** Remove a screen. Only removing the top one repaints: the firmware redraws when the active
   *  window changes, so a popup that times out under another popup stays in the picture until
   *  something repaints (refs/hle/keylock/05-unlocking: the nag's box above "Keypad unlocked"). */
  pop(s?: Screen, lag?: number) {
    const i = s ? this.stack.lastIndexOf(s) : this.stack.length - 1;
    if (i < 0) return;
    const top = i === this.stack.length - 1;
    const [gone] = this.stack.splice(i, 1);
    gone.leave?.();
    if (top) {
      const now = this.top;
      now?.resume?.();
      // (a screen whose resume opens another over it has had that one's frame timed by push)
      if (this.top !== now) return;
      this.entered = true;
      this.invalidate(lag ?? now?.lag?.resume);
      this.entered = false;
    }
  }

  /** replace everything above the bottom screen (the idle screen) with `s`, or just go home */
  home(s?: Screen) {
    // a call in progress is home while it lasts (refs/hle/cross-incall contacts-end: End in the
    // Contacts menu opened from the call's Options returns to the call screen)
    const k = s ? -1 : this.stack.findIndex((x, i) => i > 0 && !!x.keepHome?.());
    if (k > 0) {
      while (this.stack.length > k + 2) this.stack.pop()!.leave?.();
      if (this.stack.length > k + 1) this.pop();
      return;
    }
    while (this.stack.length > 1) this.pop();
    if (s) this.push(s);
    this.entered = true;
    this.invalidate();
    this.entered = false;
  }

  replace(old: Screen, s: Screen) {
    const i = this.stack.indexOf(old);
    if (i < 0) return this.push(s);
    old.leave?.();
    this.stack[i] = s;
    s.enter?.();
    this.entered = true;
    this.invalidate();
    this.entered = false;
  }

  private dueAt = 0;
  private flushTimer = 0;
  private entered = false;

  /** Something changed: the next frame comes after the top screen's drawing time (or `lag`). */
  invalidate(lag?: number) {
    const top = this.top;
    const l = lag ?? (top?.lag ? (this.entered ? top.lag.enter : top.lag.update) : 0);
    const due = time() + l;
    // a new top screen's own drawing time decides; otherwise the earliest pending frame does
    if (!this.dirty || this.entered || due < this.dueAt) this.dueAt = due;
    this.dirty = true;
  }

  // ---- painting
  private paintFrom(i: number) {
    const s = this.stack[i];
    if (!s) return;
    if (s.overlay) this.paintFrom(i - 1);
    s.paint(this.g);
  }

  /** paint now if anything changed (after every batch of work: system/clock settle) */
  flush() {
    if (!this.dirty) return;
    if (time() < this.dueAt) {
      cancel(this.flushTimer);
      this.flushTimer = after(this.dueAt - time(), () => undefined);   // settle() flushes then
      return;
    }
    this.dirty = false;
    if (!this.stack.length) return;
    this.g.unclip();
    this.paintFrom(this.stack.length - 1);
    this.g.unclip();
    if (this.recording && this.lcd !== 'off') this.recording.push([time(), this.g.px.slice()]);
    this.emit();
  }

  /** what the panel shows: black while it is off or asleep */
  visible(): boolean {
    return this.lcd === 'on';
  }

  onChange(fn: () => void) {
    this.listeners.push(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  setLight(step: number | null, lcd?: 'on' | 'asleep') {
    this.light = step;
    if (lcd) this.lcd = lcd;
    this.emit();
  }

  // ---- keys
  /** keys reach the light first (a key wakes a sleeping screen), then the top screen */
  keyHandler: ((k: Key, how: 'down' | 'up' | 'long') => boolean) | null = null;

  /** keys pressed while another was held: the firmware's keypad driver takes one key at a time,
   *  and one pressed while another is down is not seen at all, its release included, even if it
   *  outlasts the other (refs/hle/sound-keys-slot rolled: 1, 2, 3, 4 rolled type "13") */
  private unseen = new Set<Key>();

  key(k: Key, down: boolean) {
    if (down) {
      if (this.held.has(k) || this.unseen.has(k)) return;
      if (this.held.size) {
        this.unseen.add(k);
        return;
      }
      this.held.set(k, after(LONG_MS, () => {
        this.held.set(k, 0);
        this.dispatch(k, 'long');
      }));
      this.dispatch(k, 'down');
    } else {
      if (this.unseen.delete(k)) return;
      if (!this.held.has(k)) return;
      cancel(this.held.get(k));
      this.held.delete(k);
      this.dispatch(k, 'up');
    }
  }

  /** the screen directly below `s` in the stack */
  below(s: Screen): Screen | undefined {
    const i = this.stack.lastIndexOf(s);
    return i > 0 ? this.stack[i - 1] : undefined;
  }

  isHeld(k: Key) {
    return this.held.has(k);
  }

  /** Keys whose release and long press no screen gets: a screen opened by a key's press that
   *  acts on releases (the text editor) must not take the release of the key that opened it
   *  (refs/hle/idle-dial-options send: 2 in the dialler's Options opens Create message, empty). */
  private swallowed = new Set<Key>();
  swallowHeld() {
    for (const k of this.held.keys()) this.swallowed.add(k);
  }

  /** The MMI is busy until this time (waiting for the flash: a Polish ring's popup, apps/alarms):
   *  keys wait in its queue and are handled then, in order (refs/hle-pl/alarms-snooze: Snooze
   *  pressed 233 ms before the popup snoozed it 51.3 ms after the popup's frame). */
  private busyUntil = 0;
  private queued: Array<[Key, 'down' | 'up' | 'long']> = [];
  busy(until: number) {
    this.busyUntil = until;
    after(until - time(), () => {
      const q = this.queued;
      this.queued = [];
      for (const [k, how] of q) this.dispatch(k, how);
    });
  }

  private dispatch(k: Key, how: 'down' | 'up' | 'long') {
    if (time() < this.busyUntil) {
      this.queued.push([k, how]);
      return;
    }
    if (this.keyHandler && this.keyHandler(k, how)) return;
    if (how === 'down') this.swallowed.delete(k);
    else if (this.swallowed.has(k)) {
      if (how === 'up') this.swallowed.delete(k);
      return;
    }
    this.top?.key?.(k, how);
  }
}

export const phone = new Phone();
