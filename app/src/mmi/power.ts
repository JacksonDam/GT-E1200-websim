import { after, at, cancel, setWall, time, wall } from '../system/clock';
import { QP } from '../system/qp';
import { currentLang, str } from '../gfx/res';
import { phone, STEP_DIM, STEP_FULL, STEP_LOGO } from './phone';
import type { Key } from './keys';
import { Picture } from './screens/picture';
import { idleHooks, WALLPAPER } from './screens/idle';
import { img } from '../gfx/res';
import type { Gfx } from '../gfx/fb';
import type { Screen } from './phone';
import { ICON, Popup } from './screens/popup';
import { PinScreen } from './screens/pin';
import { ChargingScreen } from './screens/charging';
import {
  activity, enterIdle, idleScreen, isWaking, lightCfg, litStep, makeScreens, minuteTicks, schedule, showLockScreen, stopLight,
  wakeAt,
} from './system';
import { batteryView, signalView } from './status';
import { battery, ANIM_STEP, FIRST_SAMPLE, levelOf, NO_BOOT_MV } from '../model/battery';
import { network, NO_SERVICE_ICON_AFTER, NO_SERVICE_NAME_AFTER, REGISTERED_AT } from '../model/network';
import { sim } from '../model/sim';
import { flash } from '../model/flash';
import { Emitter } from '../model/events';
import { sound } from '../sound';
import { POPUP_LAG } from '../sound/tones';
import { FRAME, setMachineOn, tickAfter, tickCeil, ticks } from '../model/time';

/**
 * The phone's power: switching on (three ways), the PIN at start-up, switching off (End held, or
 * the battery running out), the charger (plugged in while on, and the charging screen while
 * off), the status bar's battery (charging animation, low-battery blink) and what the network's
 * events change on screen. Every time is from refs/hle/model-*.
 *
 * Events for the sound and the window (1G): 'vibrator' (on/off), 'state' (the power state).
 */
export type PowerState = 'off' | 'booting' | 'on' | 'charging' | 'shutdown' | 'alarm';
class Power extends Emitter<{ vibrator: [boolean]; state: [PowerState] }> {
  state: PowerState = 'off';
  set(s: PowerState) {
    this.state = s;
    this.emit('state', s);
  }
}
export const power = new Power();

const SPLASH = 'cla/2cc016';
const LOGO = 'tfi/customer/images/power/pwron01';
const GREET = 'tfi/customer/images/GreetMsgImg/GreetImg';

/** A start-up's timeline, ms from its start (the power key's press; time 0 for the first).
 *
 *  What the starts' times are made of (e1200-hle main with its flash controller fix; E1200_TRACE_POST
 *  and E1200_TRACE_FILES probes):
 *  - The logo waits for the MMI's task, 0x0D, which it shares with the phonebook process SMPB. On a
 *    fresh phone SMPB creates /a/sbdata/smpb.dat then (model/flash.ts): 201 records from 3125 to
 *    3684 ms and FMM's flush until 3848, so the logo comes at 3887.2 although the SIM was ready
 *    (ACC's 0x150b) at 3499. On a flash that has the file SMPB reads it in 9 ms and the logo
 *    follows the SIM's ready message by 32.5 ms (WARM 2161 -> 2193.5, SAVED 2013 -> 2045.7).
 *  - Its light comes 21 ms after its frame and the vibrator 1.5 ms (`logo()`).
 *  - The greeting is the logo screen's timer (MMI 0x0020202f, 759 ticks at the logo), started again
 *    with the time left rounded up at every one of the logo's repaints, so each start gains its own
 *    few ticks: a constant per start here (the web draws the logo once).
 *  - The idle screen: a 434-tick timer from the greeting, then 90 ms of the MMI's work.
 *  - The battery's first regular sample (`hbat`, model/battery.ts) ends HBAT's start-up fill,
 *    whose samples wait while the start's flash writes run.
 *  Before the fix the 159th record failed and the file was deleted, so every start created it
 *  again: COLD's logo was 15.8 ms sooner and its greeting and idle screen 27.7 ms (3 ticks), the
 *  battery's grid 166.3 ms (18 ticks), WARM 648-655 ms and the charging screen 735 ms later. */
interface Timeline {
  splash?: number;
  full?: number;
  logo: number;
  /** the logo's light (default logo + LOGO_LIGHT) */
  logoLight?: number;
  greet: number;
  lit: number;
  idle: number;
  /** the battery's first regular sample (default FIRST_SAMPLE) */
  hbat?: number;
  /** the phonebook file written (only a fresh phone's start creates it) */
  created?: number;
  /** e1200-hle's --sim-pin card (the web's ?pin=) asks for its PIN: the logo, and the PIN entry in
   *  the greeting's place */
  pin?: { logo: number; entry: number };
  /** a PIN the phone enabled (Settings > Security > PIN lock): its entry (the logo as without one;
   *  default greet - PHONE_PIN_BEFORE_GREET) */
  phonePin?: number;
  /** the phone lock alone (Settings > Security > Phone lock): its entry (the logo as without one;
   *  default greet - LOCK_BEFORE_GREET) */
  lock?: number;
  /** a flat battery (level 0): the greeting */
  lowGreet?: number;
  /** a flat battery's start: the battery's first regular sample (default hbat) */
  lowHbat?: number;
  /** the phone lock on: the logo (default logo), and with the phone's own PIN lock as well the
   *  PIN entry (default phonePin) */
  lockLogo?: number;
  lockPin?: number;
}
/** The first start of a fresh phone (refs/hle/power-on; the light by 1 ms polls), which formats
 *  /sysv and creates the phonebook file. With a PIN (refs model-pin): the logo at 3880.2, the PIN
 *  entry at 10922.0. Low battery (refs model-batt-low): the greeting at 11184.1, two ticks later. */
const COLD: Timeline = {
  splash: 1402, full: 1427, logo: 3887.2, greet: 11165.6, lit: 15263, idle: 15270.7, hbat: FIRST_SAMPLE, created: 3684,
  pin: { logo: 3880.2, entry: 10922.0 }, lowGreet: 11184.1,
};
/** End pressed while off (refs/hle/model-power, from the press; the flash has the file; wave 2K's
 *  settings-security-restart gave the same within 0.2 ms). With e1200-hle's --sim-pin card (refs
 *  idle-power-pin: its press at 27900): the logo at 2353.4, the PIN entry at 9393.7. With a PIN
 *  the phone enabled (wave 2K, refs settings-security-changepin on): the logo as without one, the
 *  entry at 9232.6; the phone lock alone (settings-security-boot on): its entry at 9473.2 (-boot-pin,
 *  both: the PIN's time, the phone lock asked first). Before the fix: 2983.6 and 10019.2 (the
 *  card), the lock 3.8 ms before the greeting. The battery's first sample 2911.1
 *  (E1200_TRACE_POST probe: HBAT's 6501-tick timer at 2913, as 4531 against COLD's 4529.1). */
const WARM: Timeline = {
  splash: 1403.2, full: 1430, logo: 2193.5, greet: 9458.3, lit: 13562.3, idle: 13563.3, hbat: 2911.1,
  pin: { logo: 2353.4, entry: 9393.7 }, phonePin: 9232.6, lock: 9473.2,
};
/** A phone with a saved flash switched on (the web opened again on its saved run folder; e1200-hle
 *  run twice on one run folder, the second without --fresh: probes saved2 and saved4, the light
 *  by 1 ms polls; the greeting moved a tick between the two, 9310.3 and 9320.4). With a PIN or a
 *  flat battery: NOT ESTABLISHED (WARM's offsets are used). */
const SAVED: Timeline = {
  splash: 1402, full: 1427, logo: 2045.7, greet: 9320.4, lit: 13424.5, idle: 13424.5, hbat: 2727.1,
  pin: { logo: 2045.7 + 159.9, entry: 9320.4 - 64.6 },
};
/** End held on the charging screen (refs/hle/model-charging, from the press: the machine keeps
 *  running, the logo's light changes with it). */
const FROM_CHARGING: Timeline = { logo: 1686.3, logoLight: 1690, greet: 8937.4, lit: 13037.5, idle: 13040.5 };

/**
 * The starts of a phone in Polish (wave 3D: a SIM listing Polish first, so Settings > Phone >
 * Language's Automatic starts it in Polish; refs/hle-pl). An English card loaded the same way gives
 * the English times (probe warmen), so the SIM's language is what moves them; why is NOT
 * ESTABLISHED. Measured:
 * - COLD (power-on boot): the logo 24.3 ms later, 3911.5; the greeting and the idle screen 27.7
 *   (3 ticks) later, 11193.3 and 15298.4; lit at 15292 (1 ms polls). The battery's first sample
 *   14 ticks sooner, 4399.8 (model-batt-drop: its five level changes 129.3 ms sooner); at a flat
 *   battery's start the blink's steps come 27.8 ms sooner and the other way round (model-batt-low:
 *   shown at 17701.3, hidden at 18716.4, where English hides at 17728.7): 3485.9, a blink period
 *   before 4501.3, fits both (which sample it is is NOT ESTABLISHED); its greeting 11202.9, the logo
 *   3910.9. With the card's PIN (model-pin): the logo 3895.4, the entry 10931.2.
 * - WARM: SAVED's times, 147.7 ms (16 ticks) sooner than English: the logo 2045.8, the greeting
 *   9310.4, the idle screen 13414.7 (model-power, settings-security-restart). The card's PIN: the
 *   logo 2048.9, the entry 9088.6 (idle-power-pin, its press at 27900: the harness's 3.1 ms);
 *   the phone's PIN lock: the entry 9085.5 (settings-security-changepin on); the phone lock:
 *   the logo 2331.9 and the entry 9612.5 (settings-security-boot on), with the PIN lock too the
 *   entry 9372.0 (-boot-pin on). Its battery sample: NOT ESTABLISHED (SAVED's used: GUESS).
 * - The charging screen (CHG_PL) 147.7 ms sooner from the screen on; the start from it as English
 *   but the greeting 1.0 ms sooner (model-charging chg, boot).
 */
const COLD_PL: Timeline = {
  ...COLD, logo: 3911.5, greet: 11193.3, lit: 15292, idle: 15298.4, hbat: 4399.8, lowHbat: 3485.9,
  pin: { logo: 3895.4, entry: 10931.2 }, lowGreet: 11202.9,
};
const WARM_PL: Timeline = {
  ...WARM, logo: 2045.8, greet: 9310.4, lit: 13413.7, idle: 13414.7, hbat: 2727.1,
  pin: { logo: 2048.9, entry: 9088.6 }, phonePin: 9085.5, lock: 9612.5, lockLogo: 2331.9, lockPin: 9372.0,
};
const FROM_CHARGING_PL: Timeline = { ...FROM_CHARGING, greet: 8936.4 };
const polish = () => currentLang() === 'pl';
const cold = () => (polish() ? COLD_PL : COLD);
const warm = () => (polish() ? WARM_PL : WARM);
/** the logo's light and the vibrator after its frame (every start measured: COLD 3909 by 1 ms
 *  polls and the vibrator at 3889 (e1200-hle's log), WARM 2210-2215 and 2195, SAVED 2067 and 2047,
 *  the PIN starts within their 5 ms sampling) */
const LOGO_LIGHT = 21, LOGO_VIBRATOR = 1.5;
/** a flat battery's greeting after the plain one's when the start has no measured `lowGreet` */
const LOW_GREET_LATE = 18.5;
/** End held this long while on switches the phone off (the vibrator starts then; refs model-power). */
const POWER_OFF_HOLD = 1515;
/** End must still be held this long after its press when the phone is off, or the firmware
 *  powers down again (e1200-hle DESIGN 13.4: a 200 ms tap powers up, then down at 1.3 s). */
const POWER_ON_HOLD = 1300;
/** a tap of End while off: the machine powers down again this long after the press */
const TAP_OFF = 1315;
/** The power-off, from its request: the logo 11.2 ms later, the panel asleep at 4150, the light
 *  off at 4155, the power cut at 4245 (refs model-power; the battery's own power-off is the same
 *  from its vibrator, e1200-hle's log of a 3300 mV run). */
const OFF = { logo: 11.2, asleep: 4150, dark: 4155, cut: 4245 };
/** A start without a measured PIN entry asks for the PIN this long before its greeting (COLD's
 *  243.6: 10922.0 against 11165.6). */
const PIN_BEFORE_GREET = 243.6;
/** After the PIN is accepted: the greeting, then the idle screen 4100.1 ms later (refs model-puk). */
const PIN_TO_IDLE = 4100.1;

/**
 * The phone lock at power-on (wave 2K, Settings > Security > Phone lock; refs/hle/
 * settings-security-boot, -boot-pin): apps/settings/security.ts sets these. `on()`: the lock is
 * set; `check(pw)`: the phone password.
 */
export const lockHooks = { on: () => false, check: (_pw: string) => false };

let screen: PinScreen | null = null;
let offTimer = 0;
let endDown = -1;

// ---------------------------------------------------------------- start-up

/** The first power-on (time 0), or straight to the idle screen with ?boot=0. A fresh phone
 *  starts as COLD, one whose flash was saved with the phonebook file as SAVED. */
export function boot() {
  makeScreens();
  wireModel();
  battery.mv = +(QP.get('battery') ?? battery.mv);
  if (QP.get('charger') === '1') {
    battery.charger = true;
    chargingMode(time());
    return;
  }
  if (QP.get('boot') === '0') {
    start(time());
    flash.created();
    power.set('on');
    phone.lcd = 'on';
    network.register();
    showService();
    enterIdle();
    phone.setLight(litStep());
    activity();
    minuteTicks();
    return;
  }
  startUp(flash.phonebook ? SAVED : cold(), 0);
}

/** The machine starts: the model's clocks, the card, the radio. */
function start(t0: number, hbat = FIRST_SAMPLE) {
  setMachineOn(t0);
  sim.reset();
  network.powerOn();
  battery.start(t0 + hbat - time());
  batteryView.bars = battery.charger ? batteryView.bars : battery.level;
  signalView.step = network.bars;
  signalView.service = true;
}

function startUp(T: Timeline, t0: number) {
  cancel(wakeTimer);
  alarmRun = 0;
  power.set('booting');
  stopLight();
  start(t0, levelOf(battery.mv, battery.charger) === 0 ? T.lowHbat ?? T.hbat : T.hbat);
  if (battery.mv < NO_BOOT_MV) return;   // never reaches the splash (a 3400 mV start)
  if (T.created !== undefined) at(t0 + T.created, () => flash.created());
  const low = battery.level === 0;
  if (T.splash !== undefined)
    at(t0 + T.splash, () => {
      phone.lcd = 'on';
      phone.stack = [new Picture(SPLASH)];
      phone.invalidate(0);
    });
  if (T.full !== undefined) at(t0 + T.full, () => phone.setLight(STEP_FULL));
  // a start that asks for the SIM's PIN or the phone lock (wave 2K) before the greeting
  if (sim.needsPin() || lockHooks.on()) {
    const card = !!sim.needsPin() && !!QP.get('pin');
    const lg = card ? T.pin?.logo ?? T.logo : lockHooks.on() ? T.lockLogo ?? T.logo : T.logo;
    logo(t0 + lg, t0 + (card || lg !== T.logo || T.logoLight === undefined ? lg + LOGO_LIGHT : T.logoLight));
    const entry = !sim.needsPin() ? T.lock ?? T.greet - LOCK_BEFORE_GREET
      : card ? T.pin?.entry ?? T.greet - PIN_BEFORE_GREET
      : (lockHooks.on() ? T.lockPin : undefined) ?? T.phonePin ?? T.greet - PHONE_PIN_BEFORE_GREET;
    at(t0 + entry, () => (lockHooks.on() ? askPhoneLock() : askPin()));
    return;
  }
  logo(t0 + T.logo, t0 + (T.logoLight ?? T.logo + LOGO_LIGHT));
  at(t0 + REGISTERED_AT, () => network.register());
  const greet = low ? T.lowGreet ?? T.greet + LOW_GREET_LATE : T.greet;
  greetThenIdle(t0 + greet, t0 + T.lit, t0 + T.idle, low ? t0 + (T.lowHbat ?? T.hbat ?? FIRST_SAMPLE) : null);
}

/** the start-up logo, its light and the vibrator */
function logo(t: number, light: number) {
  at(t, () => {
    phone.lcd = 'on';
    phone.stack = [new Picture(LOGO)];
    phone.invalidate(0);
  });
  at(light, () => phone.setLight(STEP_LOGO));
  vibrate(t + LOGO_VIBRATOR);
}

/** The greeting, then the idle screen. With a flat battery (`lowFrom`: the battery's first sample,
 *  when HBAT reports level 0) the light dims with the greeting and "Low battery" comes in the
 *  idle screen's place, 4065.2 ms after the greeting, and the idle screen after it, dim (refs
 *  model-batt-low: 15249.3 and 17305.7 after the greeting at 11184.1; before e1200-hle's flash
 *  controller fix 15212.4 and 17268.8 after 11147.2). */
function greetThenIdle(greet: number, lit: number, idle: number, lowFrom: number | null) {
  at(greet, () => {
    phone.stack = [new Picture(GREET)];
    phone.invalidate(0);
    if (lowFrom !== null) phone.setLight(STEP_DIM);
  });
  if (lowFrom !== null) {
    // the empty icon blinks from the level's report on, every 110 ticks (refs model-batt-low:
    // hidden at 17728.7 and shown at 18744.4, the 13th and 14th steps after the first sample at
    // 4529.1, as model-batt-drop's blink runs from its fall)
    startBlink(lowFrom + BLINK_PERIOD);
    at(greet + LOW.popupAfterGreet - 12.4, () =>
      phone.push(new Popup(ICON.alert, [str(64)], LOW.bootPopupMs, () => {
        lightCfg.low = true;
        onIdle();
        phone.setLight(STEP_DIM);
        const t = time();
        schedule(t, t + LOW.bootOff);
      })));
    return;
  }
  at(lit, () => phone.setLight(litStep()));
  at(idle, () => onIdle());
}

function onIdle() {
  power.set('on');
  showService();
  // started on the charger: the status bar's battery shows the charging animation's count, which
  // its timer, running since the charging screen, keeps stepping (chargingMode)
  if (battery.charger) batteryView.bars = battery.animBars(chgAnimCount);
  enterIdle();
  minuteTicks();
}

/** the MMI's view of the network: the operator's name and the signal icon */
function showService() {
  phone.coverage = network.coverage || network.registered;
  phone.registered = network.registered;
  signalView.service = network.registered || !sim.present ? true : network.coverage;
  signalView.step = network.bars;
}

/** The vibrator from t (1G's sound.vibrate: the drawn phone shakes). It stops on a 110-tick
 *  kernel timer started 3 ms before the motor, one TDMA frame after that timer's tick
 *  (e1200-hle's log: 3889-4897 at COLD, 21514-22528 switching off, +2195 to +3207.7 at WARM,
 *  2047-3060 at SAVED, 1008 to 1014 ms; refs sound-vibration 3890 / 4900 by 10 ms polls). */
function vibrate(t: number) {
  const stop = tickAfter(t - VIBRATOR_TIMER_BEFORE, VIBRATOR_TICKS) + FRAME;
  sound.vibrate(stop - t, { start: t });   // `start` is a time (it was t - time(), right only at time 0)
  at(t, () => power.emit('vibrator', true));
  at(stop, () => power.emit('vibrator', false));
}
const VIBRATOR_TICKS = 110, VIBRATOR_TIMER_BEFORE = 3;

// ---------------------------------------------------------------- the PIN

function askPin() {
  lightCfg.pin = true;
  lightCfg.sleeps = false;
  const t = time();
  schedule(t + 10010, Infinity);
  screen = new PinScreen(154, 8, onPin, undefined);
  phone.stack = [new Picture(LOGO)];
  phone.push(screen);
  phone.invalidate(0);
}

/** For a start without its own measurement (WARM has them: `lock`, `phonePin`): the phone lock's
 *  entry 15.0 ms after the greeting would be (wave 2K, refs/hle/settings-security-boot on: 9473.2
 *  ms after End's press; 3.8 ms before it before e1200-hle's flash fix), a PIN the phone enabled
 *  225.5 ms before it (settings-security-changepin on: 9232.6). */
const LOCK_BEFORE_GREET = -15.0, PHONE_PIN_BEFORE_GREET = 225.5;
/** OK on its release: "Password too short" +7.7, "Wrong password" +6.7, "Phone lock passed" +6.8
 *  (-boot short, wrong, passed); after "Phone lock passed" the greeting (or the PIN entry, over
 *  the popup's remains) 1025.8 ms after its frame (-boot passed, -boot-pin: 1025.3). */
const LOCK_SHORT = 7.7, LOCK_WRONG = 6.7, LOCK_PASSED = 6.8, LOCK_NEXT = 1025.8;

/**
 * The phone lock at power-on: "Phone lock" (897) in the PIN entry's layout over the logo, OK /
 * SOS; the phone password: under 4 digits "Password too short", a wrong one "Wrong password"
 * (the entry again, emptied), the right one "Phone lock passed", then the greeting, or the PIN
 * entry when the SIM asks for its PIN (the phone lock comes first: -boot-pin).
 */
function askPhoneLock() {
  askPin();
  const s = screen!;
  s.title = 897;
  s.onEnter = (d) => {
    const clear = () => {
      s.digits = '';
    };
    if (d.length < 4) return pinPopup(ICON.alert, [str(367)], LOCK_SHORT, clear);
    if (!lockHooks.check(d)) return pinPopup(ICON.alert, [str(696)], LOCK_WRONG, clear);
    pinPopup(ICON.info, [str(1004)], LOCK_PASSED, undefined, 0, true);
    // the PIN entry frames 1029.8 ms after OK's release (-boot-pin passed), its own 5.5 included
    after(sim.needsPin() ? 1029.8 - 5.5 : LOCK_PASSED + LOCK_NEXT, () => {
      if (sim.needsPin()) {
        phone.pop();
        // the popup's own top (two lines in Polish: refs/hle-pl/settings-security-boot-pin/04-idle)
        s.covered = new Popup(ICON.info, [str(1004)], 0).top();
        s.onEnter = onPin;
        retitle(s, 154, 8);
        // its cursor's first blink a tick sooner than after a key (505.7 ms after its frame)
        s.restartBlink(time() - ticks(1));
      } else greetAfterPin(PIN_TO_IDLE + 3.2);
    });
  };
}

/** A popup over the PIN entry, its frame `delay` ms from now (it dims only the PIN box, the
 *  entry's region, which it then covers: so nothing is dimmed twice). It lasts 219
 *  kernel ticks counted from its frame (refs model-pin, model-puk: four popups, each ending on the
 *  tick, the box redrawn 5.1-6.6 ms after); when it closes, its remains are dimmed. */
function pinPopup(icon: string, lines: string[], delay: number, then?: () => void, extra = 0, stays = false) {
  const s = screen!;
  const push = Math.max(0, delay - POPUP_LAG);
  after(push, () => {
    const frame = time() + Math.min(delay, POPUP_LAG);
    // `stays`: its owner closes it (the phone lock's "Phone lock passed")
    const end = stays ? time() : tickAfter(frame - 4.7, PIN_POPUP_TICKS) + extra;
    // the popup's sound as it is drawn (1G's rule for popups: error for an alert, info for an
    // info; NOT RECORDED for these popups)
    sound.play(icon === ICON.info ? 'info' : 'error', { lag: Math.min(delay, POPUP_LAG) });
    const p: Popup = new Popup(icon, lines, end - time(), () => {
      s.covered = p.top();
      s.restartBlink(time());
      then?.();
    });
    phone.push(p);
    if (delay < POPUP_LAG) phone.invalidate(delay);
  });
}
const PIN_POPUP_TICKS = 219;
/** OK acts on its release; the frames follow after these (refs model-pin, model-puk) */
const PIN_SHORT = 4.8, PIN_CHECK = 40.3, PIN_BLOCKED = 37.7, PIN_NEXT = 11.2 - 5.5, PIN_UNBLOCK = 78.5, PIN_OK = 85.5;

let pukDigits = '';
let newPin = '';

function onPin(d: string, s: PinScreen) {
  const stage = s.title;
  const clear = () => {
    s.digits = '';
  };
  if (stage === 154) {
    // Enter PIN
    if (d.length < 4) return pinPopup(ICON.alert, [str(1012)], PIN_SHORT, clear);
    const r = sim.verifyPin(d);
    if (r === 'ok') return pinAccepted(PIN_OK);
    if (r === 'wrong') {
      const left = sim.chv1.tries;
      return pinPopup(ICON.alert, [str(123), str(left === 1 ? 944 : 943).replace('%d', String(left))], PIN_CHECK, clear);
    }
    return pinPopup(ICON.alert, [str(529)], PIN_BLOCKED, () => retitle(s, 938, 8));
  }
  if (stage === 938) {
    // Enter PUK
    if (d.length < 8) return pinPopup(ICON.alert, [str(1018)], PIN_SHORT, clear);
    pukDigits = d;
    return after(PIN_NEXT, () => retitle(s, 524, 8));
  }
  if (stage === 524) {
    // Enter new PIN
    if (d.length < 4) return pinPopup(ICON.alert, [str(1012)], PIN_SHORT, clear);
    newPin = d;
    return after(PIN_NEXT, () => retitle(s, 523, 8));
  }
  // Confirm new PIN. NOT ESTABLISHED: the popup for a confirmation that differs ("Password does
  // not match", 528, is the phone password's) and a wrong PUK's ("Incorrect PUK", 985): no run
  // has typed them yet.
  if (d !== newPin) return pinPopup(ICON.alert, [str(528)], PIN_CHECK, () => retitle(s, 524, 8));
  const r = sim.unblockPin(pukDigits, newPin);
  if (r === 'ok') return pinPopup(ICON.info, [str(1013)], PIN_UNBLOCK, () => greetAfterPin(PIN_TO_IDLE), UNBLOCKED_GREET);
  pinPopup(ICON.alert, [str(r === 'blocked' ? 1017 : 985)], PIN_CHECK, () => retitle(s, 938, 8));
}
/** after "PIN unblocked" the greeting is drawn 10 ms past the popup's last tick (refs model-puk) */
const UNBLOCKED_GREET = 10;

function retitle(s: PinScreen, title: number, max: number) {
  s.title = title;
  s.max = max;
  s.digits = '';
  s.restartBlink(time());
  phone.invalidate();
}

/** the right PIN: the greeting 85.5 ms after OK's release, the idle screen 4176.9 ms after it
 *  (refs model-pin; after "PIN unblocked" it is 4100.1) */
function pinAccepted(delay: number) {
  after(delay, () => greetAfterPin(PIN_OK_TO_IDLE));
}
const PIN_OK_TO_IDLE = 4176.9;

function greetAfterPin(toIdle: number) {
  lightCfg.pin = false;
  lightCfg.sleeps = true;
  screen = null;
  const t = time();
  network.register();
  phone.stack = [new Picture(GREET)];
  phone.invalidate(0);
  at(t + toIdle, () => {
    phone.setLight(litStep());
    onIdle();
  });
}

// ---------------------------------------------------------------- switching off

function powerOff(r: number) {
  if (power.state === 'off' || power.state === 'shutdown') return;
  power.set('shutdown');
  stopLight();
  stopBlink();
  stopAnim();
  vibrate(r);
  at(r + OFF.logo, () => {
    phone.stack = [new Picture(LOGO)];
    phone.invalidate(0);
  });
  at(r + OFF.asleep, () => phone.setLight(phone.light, 'asleep'));
  at(r + OFF.dark, () => phone.setLight(null, 'asleep'));
  at(r + OFF.cut, () => switchedOff());
}

function switchedOff() {
  power.set('off');
  network.powerOff();
  battery.stop();
  stopLight();
  lightCfg.hold = null;
  phone.stack = [];
  phone.lcd = 'off';
  phone.setLight(null);
  alarmHooks.off();
  // the RTC keeps its seconds and its alarm through the time off (wave 3A, below)
  rtcOff = { t: time(), secs: Math.floor(wall().getTime() / 1000) };
  if (battery.charger) chargingMode(time());
  else armAlarm();
}

// ---------------------------------------------------------------- the alarm that switches it on

/**
 * The alarm with Auto power-up (wave 3A; refs/hle/int-alarm-poweron*, e1200-hle main ee7754e and
 * its DESIGN 13.4): as the phone switches off the firmware arms the RTC with the next ring that
 * may switch it on (+0x10, in the RTC's seconds); e1200-hle powers the phone on when the RTC
 * reaches it, and the boot reads the power-on reason 2. That start shows only the model splash
 * and the ringing alarm over a black screen: no logo, no vibrator, no greeting, no network (the
 * test network sees no location updating). Confirm, Snooze and every other key, and the ring's
 * own minute, switch the phone off again (no question, no frame); Snooze, and a ring left alone,
 * leave the next ring armed, which switches it on again.
 *
 * e1200-hle carries the RTC across the time off in whole seconds: it is due `n` RTC seconds after
 * the power cut at cut + n s - 0.5 s, and the new machine's RTC reads exactly the alarm's second
 * then (the wall clock is set to it here). The real phone's RTC wakes it at the second itself.
 */
export const alarmHooks: {
  /** the wall time (ms) of the next ring that may switch the phone on, or null */
  next: () => number | null;
  /** the phone switches off: the rings' own timers stop */
  off: () => void;
  /** switched on by the alarm due at `due` (wall ms): its ring screen, drawn now */
  ring: (due: number) => void;
} = { next: () => null, off: () => undefined, ring: () => undefined };

/** the RTC's seconds as the phone switched off, and when */
let rtcOff: { t: number; secs: number } | null = null;
let wakeTimer = 0;
/** alarm starts in a row since the last ordinary one */
let alarmRun = 0;

/** The alarm's start, from the moment the machine powers on (refs/hle/int-alarm-poweron, -snooze,
 *  -timeout; 1 ms polls in probe ap-precise): the panel on and the splash at +623.0 (622.7-623.5),
 *  the light's step 0 at +647; the ring screen at +4324.4 for the first alarm start after an
 *  ordinary one, +4182.4 for the second (4182.2-4182.6 in three runs) and +4318.1 for the third
 *  (int-alarm-poweron-snooze 10:19): the flash's work at each start differs with its state, as
 *  the saves' does (NOT ESTABLISHED: a rule; later starts use the third's). Its light (step
 *  15) 21 ms after its frame, as the logo's, held while it rings. */
const ALARM_START = { splash: 623.0, full: 647, ring: [4324.4, 4182.4, 4318.1] };
/** In Polish (wave 3D, refs/hle-pl/int-alarm-poweron, -snooze, -timeout wake): the first alarm
 *  start's ring 310.3 ms later, 4634.7 (the flash's state: alarms.ts PL_RING). The later starts move
 *  by -290 to +450 ms with their histories (and with them the power cuts and the RTC's wakes): NOT
 *  MODELLED, the English times are used. */
const ALARM_FIRST_PL = 4634.7;
function alarmStartIndex(): number {
  return Math.min(alarmRun, ALARM_START.ring.length) - 1;
}

function armAlarm() {
  cancel(wakeTimer);
  const due = alarmHooks.next();
  if (due === null || !rtcOff) return;
  const r = rtcOff;
  const n = Math.round(due / 1000) - r.secs;
  const w = n <= 0 ? time() : r.t + n * 1000 - 500;
  wakeTimer = at(w, () => alarmStart(w, due));
}

/** the screen behind the ringing alarm at its start: black */
const BLACK: Screen = { paint: (g: Gfx) => g.fill(0, 0, 128, 128, 0) };

function alarmStart(w: number, due: number) {
  const r = rtcOff!;
  // the new machine's RTC: the seconds at the cut plus the time off rounded to whole seconds
  setWall(new Date((r.secs + Math.floor((w - r.t + 500) / 1000)) * 1000));
  alarmRun++;
  power.set('booting');   // a new machine (the game's RAM goes)
  power.set('alarm');
  stopLight();
  start(w);
  phone.lcd = 'asleep';
  phone.emit();
  at(w + ALARM_START.splash, () => {
    phone.lcd = 'on';
    phone.stack = [new Picture(SPLASH)];
    phone.invalidate(0);
  });
  at(w + ALARM_START.full, () => phone.setLight(STEP_FULL));
  const ring = w + (polish() && alarmStartIndex() === 0 ? ALARM_FIRST_PL : ALARM_START.ring[alarmStartIndex()]);
  at(ring, () => {
    phone.stack = [BLACK];
    alarmHooks.ring(due);
    phone.invalidate(0);
  });
  at(ring + LOGO_LIGHT, () => phone.setLight(STEP_LOGO));
}

/** The alarm's start ends: the power cut at `cut`, the panel asleep 95 ms and the light off 90 ms
 *  before it, as at End's power-off (refs/hle/int-alarm-poweron: asleep at 67591, dark 67601 by
 *  10 ms polls, the cut at 67685). alarms.ts asks for it. */
export function alarmPowerOff(cut: number) {
  if (power.state !== 'alarm') return;
  power.set('shutdown');
  at(cut - (OFF.cut - OFF.asleep), () => phone.setLight(phone.light, 'asleep'));
  at(cut - (OFF.cut - OFF.dark), () => phone.setLight(null, 'asleep'));
  at(cut, () => switchedOff());
}

// ---------------------------------------------------------------- keys

/** Keys reach the power first (system.ts keyHandler); true when taken here. */
export function powerKey(k: Key, how: 'down' | 'up' | 'long'): boolean {
  const s = power.state;
  if (k === 'end' && how === 'down') endDown = time();
  if (k === 'end' && how === 'up') {
    endDown = -1;
    cancel(offTimer);
  }
  if (s === 'off') {
    if (k === 'end' && how === 'down') {
      // the machine powers up at once (e1200-hle: power on, panel asleep); released too soon, the
      // firmware powers it down again 1315 ms after the press (refs model-power)
      const t0 = time();
      phone.lcd = 'asleep';
      phone.emit();
      after(POWER_ON_HOLD, () => {
        if (endDown >= 0) startUp(warm(), t0);
        else
          after(TAP_OFF - POWER_ON_HOLD, () => {
            if (power.state !== 'off') return;
            phone.lcd = 'off';
            phone.setLight(null);
          });
      });
    }
    return true;
  }
  if (s === 'charging') {
    if (k === 'end' && how === 'down') {
      const t0 = time();
      after(CHARGING_HOLD, () => endDown >= 0 && power.state === 'charging' && fromCharging(t0));
    }
    return true;
  }
  if (s === 'shutdown') return true;
  // the alarm's start: its ring screen takes every key (alarms.ts), nothing else does
  if (s === 'alarm') {
    if (phone.lcd === 'on') phone.top?.key?.(k, how);
    return true;
  }
  if (s === 'booting') return !(phone.top instanceof PinScreen) && !(phone.top instanceof Popup && screen);
  // on
  if (k === 'end' && how === 'down') {
    const t0 = time();
    offTimer = after(POWER_OFF_HOLD, () => endDown >= 0 && powerOff(t0 + POWER_OFF_HOLD));
  }
  return false;
}
/** NOT ESTABLISHED: how long End must be held on the charging screen (refs held it 2 s; the
 *  logo came 1686.3 ms after the press, so it is less). */
const CHARGING_HOLD = 1300;

// ---------------------------------------------------------------- the charger

/** The charging screen while off (refs/hle/model-charging, from the plug): the model splash at
 *  623.1, full light at 650, dim at 1290-1295 (5 ms sampling), the charging screen at 1320.9 and
 *  lit at 1324.6; the ring turns at 1648.3 and then every 34 ticks (its MMI timer 0x0020201f
 *  started 10 ms after the screen); the bars at 4961.6, with HBAT's 17th charging sample (22 ticks
 *  apart from 1342 ms). The charging start reads the phonebook file (1116-1125 ms); before
 *  e1200-hle's flash controller fix it created it again and the screen came at 2056.3, the ring at
 *  2359.1, the bars at 5053.9. NOT ESTABLISHED: the start of a fresh phone on the charger
 *  (?charger=1), which would create the file first. Unplugged: "Charger unplugged" 125 ms later,
 *  the panel asleep at 2115, dark at 2120, off at 2215. */
const CHG_EN = { splash: 623.1, full: 650, dim: 1293, screen: 1320.9, lit: 1324.6, ring1: 1648.3, bars: 4961.6, ringAfterBars: 305.2 };
/** in Polish (wave 3D, refs/hle-pl/model-charging chg; 5 ms light polls): the screen and all after
 *  it 147.7 ms sooner, the bars 146.4 sooner, the ring's restart after them 303.9 ms */
const CHG_PL = { ...CHG_EN, dim: 1150, screen: 1173.3, lit: 1175, ring1: 1500.6, bars: 4815.2, ringAfterBars: 303.9 };
const UNPLUG = { screen: 125, asleep: 2115, dark: 2120, cut: 2215 };
/** The charging animation's timer (MMI 0x00202030, 110 ticks: E1200_TRACE_POST probe of
 *  model-charging) starts 1.1 ms after the charging screen's frame and starts again 13.6 ms
 *  before the bars', counting on; it keeps running through a start from the charging screen,
 *  whose status bar battery shows the count's picture (`battery.animBars`), each step 0.9 ms
 *  after the timer (refs model-charging boot: three steps before the bars and 17 after them, the
 *  20th picture at the idle screen, +13040.5, the 21st at +13625.9; before the fix two steps
 *  came before the bars and the idle screen showed the 19th). */
const CHG_ANIM = { start: 1.1, restart: -13.6, draw: 0.9 };
let charging: ChargingScreen | null = null;
let ringTimer = 0;
let chgAnimCount = 0;

function chargingMode(p: number) {
  const CHG = polish() ? CHG_PL : CHG_EN;
  // NOT ESTABLISHED: an alarm due while the phone charges switched off (not armed here)
  cancel(wakeTimer);
  alarmRun = 0;
  power.set('charging');
  start(p);
  flash.created();
  phone.lcd = 'asleep';
  phone.emit();
  charging = new ChargingScreen();
  const cs = charging;
  at(p + CHG.splash, () => {
    phone.lcd = 'on';
    phone.stack = [new Picture(SPLASH)];
    phone.invalidate(0);
  });
  at(p + CHG.full, () => phone.setLight(STEP_FULL));
  at(p + CHG.dim, () => phone.setLight(STEP_DIM));
  at(p + CHG.screen, () => {
    phone.stack = [cs];
    phone.invalidate(0);
  });
  at(p + CHG.lit, () => phone.setLight(litStep()));
  chgAnimCount = 0;
  at(p + CHG.screen + CHG_ANIM.start, () => chargingAnim(time()));
  const turn = (t: number) => {
    ringTimer = at(t, () => {
      cs.ring++;
      phone.invalidate(0);
      turn(t + ticks(34));
    });
  };
  turn(p + CHG.ring1);
  at(p + CHG.bars, () => {
    // the battery's level as measured on the charger (model/battery.ts: 4 bars at 3900 mV).
    // The screen is drawn again with the ring at its first picture, and the ring's timer restarts:
    // its next step 305.2 ms later (refs model-charging: 35021.6, then 35326.8 + 313.85 k)
    cs.bars = battery.level;
    cs.ring = 0;
    cancel(ringTimer);
    turn(time() + CHG.ringAfterBars);
    chargingAnim(time() + CHG_ANIM.restart);
    phone.invalidate(0);
  });
}

/** the charging animation's timer from `origin` (its start or restart), every 110 ticks */
function chargingAnim(origin: number) {
  stopAnim();
  const step = (k: number) => {
    animTimer = at(origin + k * ANIM_STEP + CHG_ANIM.draw, () => {
      chgAnimCount++;
      if (power.state === 'on') {
        batteryView.bars = battery.animBars(chgAnimCount);
        phone.invalidate(0);
      }
      step(k + 1);
    });
  };
  step(1);
}

function fromCharging(t0: number) {
  at(t0 + FROM_CHARGING.logo, () => cancel(ringTimer));
  charging = null;
  power.set('booting');
  stopLight();
  setMachineOn(t0);
  startUpFrom(polish() ? FROM_CHARGING_PL : FROM_CHARGING, t0);
}

/** a start from the charging screen: the machine runs on (the battery, the charging animation) */
function startUpFrom(T: Timeline, t0: number) {
  logo(t0 + T.logo, t0 + (T.logoLight ?? T.logo + LOGO_LIGHT));
  sim.reset();
  network.powerOn();
  if (sim.needsPin()) {
    at(t0 + T.greet - PIN_BEFORE_GREET, () => askPin());
    return;
  }
  at(t0 + REGISTERED_AT, () => network.register());
  greetThenIdle(t0 + T.greet, t0 + T.lit, t0 + T.idle, null);
}

function unplugCharging(u: number) {
  cancel(ringTimer);
  stopAnim();
  const cs = charging;
  at(u + UNPLUG.screen, () => {
    if (cs) cs.unplugged = true;
    phone.invalidate(0);
  });
  at(u + UNPLUG.asleep, () => phone.setLight(phone.light, 'asleep'));
  at(u + UNPLUG.dark, () => phone.setLight(null, 'asleep'));
  at(u + UNPLUG.cut, () => {
    charging = null;
    switchedOff();
  });
}

/** Plugged or unplugged while on (refs/hle/model-charger): the screen repainted 137 ms later
 *  (unplugged: with the level again), the light's timers restarted from then. Asleep: the panel
 *  on 170 ms after, its first frame at 265.1 (the battery as it was), the light at 285. Plugged:
 *  the animation's first picture (five bars) at 139.6 (310.4 when it woke the panel), then a step
 *  every 110 ticks from the tick at 128 ms. */
const PLUG = { repaint: 137, first: 139.6, tickFrom: 128, lcd: 170, frame: 265.1, wokenFirst: 310.4, light: 285 };
const UNPLUG_LEVEL = 137;
let animTimer = 0;

function chargerWhileOn(on: boolean, p: number) {
  const asleep = phone.lcd !== 'on';
  if (asleep) {
    wakeAt(p + PLUG.lcd, PLUG.light - PLUG.lcd, CHARGER_WAKE_DIM, CHARGER_WAKE_OFF);
    at(p + PLUG.frame, () => {
      // with the keypad locked the panel shows the idle screen without its soft keys, not the
      // large clock a key shows (refs model-charger/07-plugged-asleep)
      if (phone.locked) showLockScreen(lockedIdle);
      phone.invalidate(0);
    });
  } else
    at(p + PLUG.repaint, () => {
      phone.invalidate(0);
      if (!isWaking()) activity();
    });
  if (on) {
    lightCfg.low = false;
    stopBlink();
    at(p + (asleep ? PLUG.wokenFirst : PLUG.first), () => {
      batteryView.bars = battery.animBars(0);
      phone.invalidate(0);
    });
    const t0 = tickCeil(p + PLUG.tickFrom);
    const step = (k: number) => {
      animTimer = at(t0 + k * ANIM_STEP + ANIM_DRAW, () => {
        batteryView.bars = battery.animBars(k);
        phone.invalidate(0);
        step(k + 1);
      });
    };
    cancel(animTimer);
    step(1);
  } else {
    stopAnim();
    at(p + UNPLUG_LEVEL, () => {
      restBattery();
      phone.invalidate(0);
    });
  }
}
/** the status bar's battery is drawn 5.9 ms after its tick */
const ANIM_DRAW = 5.9;
/** the light's timers after a charger wakes the panel, from the panel's coming on (refs
 *  model-charger, plugged and unplugged: dim 3130, asleep 8150 ms after it, 5 ms sampling) */
const CHARGER_WAKE_DIM = 3130, CHARGER_WAKE_OFF = 8150;

function stopAnim() {
  cancel(animTimer);
  animTimer = 0;
}

function restBattery() {
  if (battery.level === 0 && !battery.charger) startBlink(time() + BLINK_PERIOD);
  else batteryView.bars = battery.level;
}

/** The idle screen while the keypad is locked, as an event other than a key wakes the panel to
 *  it: the idle screen with the wallpaper where the soft keys were (rows 110-127: their outline
 *  starts at row 110, the network's name's ends at 109). Its keys are the keypad lock's. */
export const lockedIdle: Screen & { isLock: boolean } = {
  isLock: true,
  lag: { enter: 0, update: 44.2 },
  paint(g: Gfx) {
    idleScreen().paint(g);
    // a notification card has no soft keys while locked (refs/hle/idle-card-locked)
    if (!idleHooks.card?.(g, false)) g.blitPart(img(WALLPAPER), 0, 110, 128, 18, 0, 110);
  },
  key(k: Key, how: 'down' | 'up' | 'long') {
    idleScreen().key(k, how);
  },
};

// ---------------------------------------------------------------- low battery

/** The empty icon blinks: hidden and shown in turn every 110 ticks (1015.4 ms), from the level's
 *  fall to 0 (refs model-batt-low: hidden first 3046.2 ms after it, under the popup the steps are
 *  not drawn). "Low battery" 120.8 ms after the fall, for 2052.6 ms. */
const BLINK_PERIOD = ANIM_STEP;
const LOW = { dim: 124.4, popup: 120.8, popupMs: 2053.7 - 44.2 + 12.4, popupAfterGreet: 4065.2, bootPopupMs: 2068.8, bootOff: 5011 };
let blinkTimer = 0;

function startBlink(first: number) {
  stopBlink();
  let shown = true;
  batteryView.bars = 0;
  const step = (t: number) => {
    blinkTimer = at(t, () => {
      shown = !shown;
      batteryView.bars = shown ? 0 : null;
      // not drawn under a popup, nor before the idle screen (a flat start's steps from 4.5 s)
      if (power.state === 'on' && !(phone.top instanceof Popup)) phone.invalidate(0);
      step(t + BLINK_PERIOD);
    });
  };
  step(first);
}

function stopBlink() {
  cancel(blinkTimer);
  blinkTimer = 0;
}

function lowBattery(s: number) {
  batteryView.bars = 0;
  phone.invalidate(0);
  startBlink(s + BLINK_PERIOD);
  after(LOW.popup - 12.4, () => phone.push(new Popup(ICON.alert, [str(64)], LOW.popupMs)));
  // the light dims with the popup and the panel sleeps 5010 ms later; keys light it as briefly
  // (refs model-batt-drop: dim 124.4 ms after the level's fall, asleep 5010 ms after that).
  // NOT ESTABLISHED: the popup's sound (1G did not record low-battery warnings)
  lightCfg.low = true;
  at(s + LOW.dim, () => {
    if (phone.lcd === 'on' && !isWaking()) activity();
  });
}

// ---------------------------------------------------------------- the model's events

let wired = false;
function wireModel() {
  if (wired) return;
  wired = true;
  battery.on('level', (l) => {
    if (power.state !== 'on' || battery.charger) return;
    if (l === 0) lowBattery(time());
    else {
      batteryView.bars = l;
      phone.invalidate(0);
    }
  });
  battery.on('shutdown', () => {
    if (power.state === 'on') powerOff(time());
  });
  battery.on('charger', (on) => {
    const t = time();
    // the charger's two tones (1G: sound.chargerTone takes the event's time and adds its own
    // delays). NOT ESTABLISHED: whether they sound while the phone is off or charging
    if (power.state === 'on') sound.chargerTone(on, { at: t });
    if (power.state === 'on') chargerWhileOn(on, t);
    else if (power.state === 'off' && on) chargingMode(t);
    else if (power.state === 'charging' && !on) unplugCharging(t);
  });
  network.hooks = {
    asleep: () => phone.lcd !== 'on',
    wake: (lcd, light, ringing) => (ringing ? wakeAt(lcd, light, Infinity, Infinity) : wakeAt(lcd, light)),
  };
  network.on('bars', (step) => {
    signalView.step = step;
    if (power.state === 'on') phone.invalidate(0);
  });
  network.on('service', (on) => {
    if (power.state !== 'on') return;
    if (!on) {
      after(NO_SERVICE_ICON_AFTER, () => {
        signalView.service = false;
        phone.invalidate(0);
      });
      after(NO_SERVICE_ICON_AFTER + NO_SERVICE_NAME_AFTER, () => {
        phone.coverage = false;
        phone.registered = false;
        phone.invalidate(0);
      });
    } else {
      signalView.service = true;
      phone.invalidate(0);
      after(SERVICE_NAME_AFTER, () => {
        phone.coverage = true;
        phone.registered = true;
        phone.invalidate(0);
      });
    }
  });
  network.on('sms', () => {
    // the screen drawn again (no change but the idle screen's), as after a call: its `backLag`
    // (wave 3A, refs/hle/int-sms-list: Settings' list 5.8 ms after the message, the Calendar 6.3,
    // int-sms-memo: Memo's editor 10.3)
    if (power.state === 'on') phone.invalidate(phone.top?.backLag ?? 0);
  });
  network.on('call', () => {
    if (power.state === 'on') phone.invalidate(0);
  });
}
/** the network's name comes back 28.3 ms after the signal icon (refs covlit; 34.6 from a start
 *  without coverage) */
const SERVICE_NAME_AFTER = 28.3;
