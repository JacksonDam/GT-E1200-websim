import { at, after, cancel, onWallSet, time, wall } from '../system/clock';
import { lockedHooks } from './lockhooks';
import { str } from '../gfx/res';
import { phone, STEP_DIM, STEP_LIT, STEP_LOGO, type Screen } from './phone';
import { settings } from '../apps/settings/store';
import { BRIGHTNESS_STEP } from '../apps/settings/forms';
import type { Key } from './keys';
import { Idle, nextWallpaper } from './screens/idle';
import { LockClock } from './screens/lockclock';
import { Popup, ICON, wrap } from './screens/popup';
import { Dialler } from './screens/dialler';
import { MainMenu } from './screens/menu';
import { openCell } from '../apps';
import { idleKey as appIdleKey } from '../apps/idle/idle';
import { boot, powerKey } from './power';
import { sound } from '../sound';
import { POPUP_LAG } from '../sound/tones';

/**
 * What the phone does by itself: power-on, the light and its timers, the automatic keypad lock,
 * waking, the keypad lock by `*`, and where the idle screen's keys go. Every time is measured on
 * e1200-hle (refs/hle/power-on, light, keylock and 1 ms polls).
 */

// ---- the light
const OFF_AFTER_DIM = 5013;    // ms from dim to the panel sleeping and the light off

/** ms from the last key (or the idle screen's first frame) to dim: Display > Backlight time (10
 *  secs, 30 secs, 1 min, 3 mins, 10 mins), counted by the firmware in TDMA frames as ceil(ms /
 *  4.615) frames of 120/26 ms, plus 9.46 ms: 10011 for 10 secs (1 ms polls), and
 *  30010-30020, 60010-60020, 180020-180030, 600060-600070 (refs/hle/settings-backlight-*, 10 ms
 *  polls; a plain 30000 + 11 would miss 600 s by 50 ms). The same count gives OFF_AFTER_DIM. */
const BACKLIGHT_S = [10, 30, 60, 180, 600];
export function dimAfter(): number {
  const ms = (BACKLIGHT_S[settings.backlight] ?? 10) * 1000;
  return (Math.ceil(ms / 4.615) * 120) / 26 + 9.46;
}
// waking: a key while the panel sleeps (the times from the key's press)
const WAKE_LCD = 112, WAKE_FRAME = 207, WAKE_LIGHT = 223, WAKE_DIM = 3239, WAKE_OFF = 5077;

let dimTimer = 0, offTimer = 0;

/** The light's lit step and whether it sleeps. The lit step follows Display > LCD brightness (1-5:
 *  steps 30, 24, 19, 15, 12) and Power saving mode (On: step 30), as apps/settings stores them;
 *  the start-up PIN entry keeps the logo's step 15 and only dims (mmi/power.ts: `pin`). */
export const lightCfg = { pin: false, sleeps: true, lit: litStep, low: false, hold: null as number | null };
export function litStep(): number {
  if (lightCfg.hold !== null) return lightCfg.hold;
  if (lightCfg.pin) return STEP_LOGO;
  return settings.powerSaving ? STEP_DIM : BRIGHTNESS_STEP[settings.brightness - 1] ?? STEP_LIT;
}

export function schedule(dimAt: number, offAt: number) {
  cancel(dimTimer);
  cancel(offTimer);
  if (lightCfg.hold !== null) return;   // a screen holds the light: no dimming (holdLight)
  dimTimer = at(dimAt, () => phone.setLight(STEP_DIM));
  offTimer = lightCfg.sleeps ? at(offAt, sleep) : 0;
}

/** A screen holds the light at `step`, `ms` from now, and keeps it from dimming (the Torch light
 *  holds step 12 while it is open: refs/hle/apps-torch), or (null) lets it go: the ordinary lit
 *  step `ms` from now, and the dim and sleep timers counted from then. */
export function holdLight(step: number | null, ms = 0) {
  lightCfg.hold = step;
  if (step !== null) stopLight();
  else {
    const t = time() + ms;
    schedule(t + dimAfter(), t + dimAfter() + OFF_AFTER_DIM);
  }
  after(ms, () => {
    if (lightCfg.hold === step && phone.lcd === 'on') phone.setLight(litStep());
  });
}

/** no light timers (power off, booting) */
export function stopLight() {
  cancel(dimTimer);
  cancel(offTimer);
}

/** a key while the panel is on: full light again, timers from now */
export function activity() {
  const t = time();
  if (callHooks.activity) return callHooks.activity(t);
  if (lightCfg.low) {
    // a flat battery: dim at once, asleep 5010 ms later (mmi/power.ts lowBattery)
    if (phone.light !== STEP_DIM) phone.setLight(STEP_DIM);
    schedule(t, t + LOW_OFF);
    return;
  }
  if (phone.light !== litStep()) phone.setLight(litStep());
  schedule(t + dimAfter(), t + dimAfter() + OFF_AFTER_DIM);
}
/** at level 0 the panel sleeps this long after the light came on, dim (refs model-batt-drop,
 *  model-batt-off: 5010 ms after "Low battery"; a key then: asleep within 5 s, a 3300 mV probe) */
const LOW_OFF = 5010;

/** the panel sleeps and the light goes off; the keypad locks itself and the large clock is what
 *  a key will show */
function sleep() {
  // Keypad auto-lock Off: the panel sleeps on whatever it showed, the light off a moment later
  // (wave 3A: 1 ms later by 1 ms polls in probe nolock, 1-20 ms in refs/hle/int-lock-off by 10 ms
  // polls: 8 used), and a key wakes it there (wake())
  if (!settings.autoLock && !callHooks.sleep) {
    phone.setLight(phone.light, 'asleep');
    after(NOLOCK_DARK, () => phone.lcd === 'asleep' && phone.setLight(null));
    return;
  }
  phone.setLight(null, 'asleep');
  if (callHooks.sleep) return callHooks.sleep();
  phone.locked = true;
  nextWallpaper();   // Random: the next picture (mmi/screens/idle.ts)
  // the large clock over the screen the panel slept on, which comes back when the keypad is
  // unlocked (wave 3A, refs/hle/int-lock-calendar, -memo, -timer; from the idle screen the same)
  if (!phone.stack.includes(lockClock)) phone.push(lockClock);
}

/** The keypad's lock clock goes (an event unlocks it: a call, an alarm, the timer): the screen it
 *  covered is on top again, unless `replace` puts the idle screen there (the lock clock and what
 *  is above it go). */
export function removeLock() {
  phone.locked = false;
  const i = lockIndex();
  if (i < 0) return;
  while (phone.stack.length > i + 1) phone.pop(phone.top);
  // the screen it covered frames 1.6 ms later than after a call (int-lock-calendar, -memo,
  // -timer: 5.8, 10.4, 6.6 ms after the unlocked popup's end)
  const under = phone.below(phone.stack[i]);
  phone.pop(phone.stack[i], under?.backLag !== undefined ? under.backLag + 1.6 : undefined);
}

/** the lowest of the lock's screens in the stack (the large clock, the locked idle screen) */
function lockIndex(): number {
  return phone.stack.findIndex((s) => (s as { isLock?: boolean }).isLock);
}

/** An event shows the locked keypad's other screen (power.ts lockedIdle: a message or the
 *  charger wakes the panel to it) in the large clock's place, over the screen the panel slept on. */
export function showLockScreen(s: Screen) {
  const i = lockIndex();
  if (i >= 0) for (const gone of phone.stack.splice(i)) gone.leave?.();
  phone.push(s);
}

/** A call's own rules for the light and the sleeping panel (apps/calls sets them while its screens
 *  are up): `activity` in place of a key's light timers; `sleep` in place of the keypad lock when
 *  the panel sleeps; `wake` takes a key that arrives while the panel sleeps (it wakes the panel
 *  itself; true: handled). */
export const callHooks: { activity?: (t: number) => void; sleep?: () => void; wake?: (k: Key) => boolean; hold?: () => void } = {};
/** the minute's redraw is skipped once (an alarm over the locked keypad's large clock redraws it
 *  itself, later: apps/alarms) */
export const minuteCfg = { skip: false };

let waking = false;
/** Keypad auto-lock Off: the light off 8 ms after the panel sleeps; a key wakes the panel at +45,
 *  the screen it slept on drawn at +140.1, the light at +156, and the ordinary timers from the
 *  key (wave 3A, probe nolock by 1 ms polls: still lit 9 s on; refs/hle/int-lock-off) */
const NOLOCK_DARK = 8, NOLOCK_LCD = 45, NOLOCK_FRAME = 140.1, NOLOCK_LIGHT = 156;
function wake() {
  waking = true;
  const t = time();
  if (!phone.locked) {
    at(t + NOLOCK_LCD, () => phone.setLight(null, 'on'));
    at(t + NOLOCK_FRAME, () => phone.invalidate(0));
    at(t + NOLOCK_LIGHT, () => {
      phone.setLight(litStep());
      waking = false;
    });
    schedule(t + dimAfter(), t + dimAfter() + OFF_AFTER_DIM);
    return;
  }
  at(t + WAKE_LCD, () => phone.setLight(null, 'on'));
  at(t + WAKE_FRAME, () => phone.invalidate(0));
  at(t + WAKE_LIGHT, () => {
    phone.setLight(litStep());
    waking = false;
  });
  schedule(t + WAKE_DIM, t + WAKE_OFF);
}

/** Something other than a key wakes the sleeping panel (a call, a message, the charger): the
 *  panel on at `lcdAt`, the light `light` ms later; the light's timers from then as `dim` and
 *  `off` ms after the panel (defaults: a key's, measured from its panel-on). The caller paints
 *  what it shows. */
export function wakeAt(lcdAt: number, light: number, dim = WAKE_DIM - WAKE_LCD, off = WAKE_OFF - WAKE_LCD) {
  waking = true;
  at(lcdAt, () => phone.setLight(null, 'on'));
  at(lcdAt + light, () => {
    phone.setLight(litStep());
    waking = false;
  });
  if (dim === Infinity) stopLight();
  else schedule(lcdAt + dim, lcdAt + off);
}

export function isWaking() {
  return waking;
}

// ---- the screens the system owns
let idle: Idle;
let lockClock: LockClock;

function idleKey(k: Key, how: 'down' | 'up' | 'long') {
  // the idle screen's keys and shortcuts: apps/idle/idle.ts (wave 2A)
  appIdleKey(k, how, menu);
}

/** One main menu for the session: it opens where it was left (refs/hle/menu-list-scroll/
 *  10-menu-again: Settings still focused after Back to the idle screen). Its cells open the
 *  apps (apps/index.ts), whose lists reopen where they were left too. */
let mainMenu: MainMenu | null = null;
function menu(): Screen {
  mainMenu ??= new MainMenu(openCell);
  return mainMenu;
}

// ---- the keypad lock
/** a popup's time from the event that raised it to the event that removes it */
const POPUP_MS = 2018;
const LOCKED_DIM = 3093, LOCKED_OFF = 5088;

function lockKeypad() {
  phone.locked = true;
  phone.push(new Popup(ICON.info, [str(512)], POPUP_MS, () => {
    phone.home(lockClock);
    // the light then as briefly as a locked keypad's (wave 3A, probe kl by 5 ms polls: dim 3093
    // and asleep 5088 ms after the popup's end; before, the ordinary 10 s from the key went on)
    const t = time();
    schedule(t + LOCKED_DIM, t + LOCKED_OFF);
  }));
  sound.play('info', { lag: POPUP_LAG });   // the info popup's sound (refs/hle/sound-keylock)
}

function unlockKeypad() {
  phone.locked = false;
  activity();   // the ordinary light again (refs/hle/keylock/06-unlocked is lit 3.5 s on)
  // the screen the large clock covered again (the idle screen, or the app the panel slept on:
  // wave 3A, refs/hle/int-lock-calendar, -memo, -timer)
  phone.push(new Popup(ICON.info, [str(513)], POPUP_MS, () => removeLock()));
  // sooner than other sounds (tones.ts FAST_LAG): 978.6 and 981.0 ms after `*` went down
  // (refs/hle/sound-keylock), against 1115-1120 for the lock's
  sound.play('info', { lag: -131 });
}

let nag: Popup | null = null;
function lockedKey(k: Key, how: 'down' | 'up' | 'long') {
  if (lockedHooks.key?.(k, how)) return;
  if (k === 'star' && how === 'long') {
    unlockKeypad();
    return;
  }
  // `*` too: its press shows the nag, its long press then unlocks over it (wave 3A,
  // refs/hle/int-lock-calendar unlock: `*` after a key woke the panel)
  if (how !== 'down') return;
  if (nag && phone.stack.includes(nag)) return;
  nag = new Popup(ICON.info, wrap(str(988)), 4500);
  phone.push(nag);
}

// ---- keys first pass: the light and the lock
phone.keyHandler = (k, how) => {
  if (powerKey(k, how)) return true;
  if (phone.lcd !== 'on' || waking) {
    if (how === 'down' && phone.lcd === 'asleep' && !waking && !callHooks.wake?.(k) && !(phone.locked && lockedHooks.wake?.(k))) wake();
    return true;
  }
  if (phone.locked) {
    // while locked a key lights the screen only as briefly as waking does (keylock/04-nag-gone
    // is dimmed 3.5 s after the key)
    if (how === 'down') {
      if (phone.light !== litStep()) phone.setLight(litStep());
      const t = time();
      schedule(t + WAKE_DIM, t + WAKE_OFF);
    }
    lockedKey(k, how);
    return true;
  }
  if (how === 'down') {
    activity();
    // the key tone, for every key an awake, unlocked phone takes (none for a key that wakes the
    // panel, for keys while locked, or for the long presses so far: refs/hle/sound-keys)
    const tl = phone.top?.toneLag;
    sound.keyTone(k, { dtmf: !!phone.top?.dtmf, lag: typeof tl === 'function' ? tl(k) : tl });
  }
  // only `*` held on the idle screen: held in the dialler it types "P" (refs/hle/idle-dial-edit)
  if (k === 'star' && how === 'long' && phone.top instanceof Dialler && phone.top.digits === '*') {
    lockKeypad();
    return true;
  }
  return false;
};

// ---- the screens the power-on ends on (mmi/power.ts runs the power-on itself)
export function makeScreens() {
  idle = new Idle(idleKey);
  lockClock = new LockClock(lockedKey);
}

/** The idle screen comes up (the end of a power-on): its frame now, the light's timers from it. */
export function enterIdle() {
  phone.stack = [idle];
  phone.invalidate(0);
  const t = time();
  schedule(t + dimAfter(), t + dimAfter() + OFF_AFTER_DIM);
}

export function idleScreen(): Idle {
  return idle;
}

/** Power-on (main.tsx): mmi/power.ts. */
export function powerOn() {
  boot();
}

/** The idle screen and the large clock repaint when the wall clock's minute changes (MINUTE_LAG
 *  ms after it, as the firmware's CLK minute message reaches the MMI). */
const MINUTE_LAG = 128.1;   // the 10:09 frame is 172.3 ms after the minute: 128.1 + the idle screen's 44.2
let minuteTimer = 0;
export function minuteTicks() {
  cancel(minuteTimer);
  const w = wall();
  const toNext = 60000 - (w.getSeconds() * 1000 + w.getMilliseconds());
  minuteTimer = after(toNext + MINUTE_LAG, () => {
    if (!minuteCfg.skip) phone.invalidate();
    minuteCfg.skip = false;
    minuteTicks();
  });
}
// Time and date's Save sets the clock: the minutes count from the new time
onWallSet(() => {
  cancel(minuteTimer);
  minuteTicks();
});
