import { str, sstr } from '../../gfx/res';
import { after } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import { CheckList, RadioList, type ListScreen } from '../../mmi/screens/list';
import { ICON, Popup, POPUP_MS, wrap } from '../../mmi/screens/popup';
import { PasswordPopup } from '../../mmi/screens/password';
import { sim } from '../../model/sim';
import { noSim } from '../idle/idle';
import { menu } from './menus';
import { settings } from './store';
import { mobileTracker } from './tracker';
import { lockHooks } from '../../mmi/power';
import { sound } from '../../sound';
import { POPUP_LAG } from '../../sound/tones';
import { Cell } from '../../mmi/screens/menu';
import { guard } from '../entry';

/**
 * Settings > Security (wave 2K; refs/hle/settings-security-*): Phone lock, SIM lock, PIN lock,
 * Privacy lock, Change password, Change PIN, Mobile tracker, and without a SIM Fixed dialling
 * mode and Change PIN2 (which, like the SIM's own items, then answer "Insert SIM card").
 *
 * The exchanges are runs of popups the firmware draws each over the last without repainting
 * below (forms-password's rule: `Chain`): a prompt, an alert over it, the prompt again over the
 * alert's remains, and so on until the run ends and every popup of it closes at once.
 *
 * Times, all from OK's press (OK acts on its press in these prompts; e1200-hle presses for 120 ms):
 * - the phone's own checks (too short, does not match, a wrong phone password, the phone lock):
 *   the popup at +124 (CHECK_MS + its 12.4), the next prompt at +132-134 (CHECK_MS + 21.7);
 * - the SIM's (a PIN checked, enabled or changed): the popup at +157-160 (SIM_MS + 12.4);
 * - an alert's prompt again 2017-2021 ms after the alert's frame (AGAIN_LAG);
 * - a result popup ("Locked", "Unlocked", "PIN changed") 2017 ms, then the Security list.
 */

/** the phone's own checks: the answer framed 124.7 ms after OK (CHECK_MS + the popup's 12.4) */
export const CHECK_MS = 112.3;
/** the SIM's: the answer framed 160 ms after OK (settings-security-pinlock wrong, locked, off;
 *  -changepin wrong, changed: 157.2-160.7) */
const SIM_MS = 147.6;
/** a prompt again after an alert: framed 2017 ms after the alert's frame (2016.0-2023.3 in
 *  settings-security-*: short, mismatch, wrong) */
const AGAIN_LAG = 11.4;
/** a result popup's life: the Security list 2017.4 ms after its frame (phonelock off-gone,
 *  simlock locked, pinlock locked), the list's 10.8 after it closes */
const RESULT_MS = POPUP_MS + 1;

/** a popup's sound as it is drawn (1G's rule; refs/hle/settings-sound-security: "Password too
 *  short" and "Wrong password" the error sound, "New password saved", "Locked" and "Phone lock
 *  deactivated" the info sound, each 280-285 ms after OK) */
export function popupSound(icon: string, fast = false) {
  // raised by a timer rather than a key, the sound comes on the fast path (1G's FAST_LAG): "Locked"
  // 15.8 ms after its frame when a new password was saved first, "Not allowed" ~12
  sound.play(icon === ICON.alert ? 'error' : 'info', fast ? { fast: true } : { lag: POPUP_LAG });
}

/** A run of popups, each drawn over the last; `end` closes them all. */
export class Chain {
  list: Screen[] = [];
  /** a result popup ended the run (not Cancel or End) */
  finished = false;
  /** after the run ends, either way */
  ended?: () => void;
  /** after a result popup ends the run (before its own `then`) */
  onResult?: () => void;
  /** the prompts' right soft key with nothing typed, when not Cancel */
  emptyKey?: string;

  push(s: Screen) {
    this.list.push(s);
    phone.push(s);
  }

  /** the run is still on the screen (End or a timeout did not close it) */
  alive(): boolean {
    const last = this.list[this.list.length - 1];
    return !last || phone.stack.includes(last);
  }

  end() {
    while (this.list.length) phone.pop(this.list.pop()!);
    this.ended?.();
  }

  /** a prompt titled `title` (a text index), framed `lag` after it is pushed (default the
   *  password popup's); OK gives its digits to `done`; Cancel (nothing typed) ends the run */
  ask(title: number, done: (d: string) => void, lag?: number) {
    const p = new PasswordPopup(str(title), (d) => done(d), () => this.end());
    if (lag !== undefined) p.lag = { ...p.lag, enter: lag };
    if (this.emptyKey && title === 1005) p.emptyKey = this.emptyKey;
    this.push(p);
  }

  /** an alert `after_` ms from now (framed 12.4 later), lasting POPUP_MS from its push; then
   *  `then` (usually the prompt again, AGAIN_LAG after the alert closes) */
  alert(text: number | string[], after_: number, then: () => void, icon = ICON.alert) {
    after(after_, () => {
      if (!this.alive()) return;
      this.push(new Popup(icon, typeof text === 'number' ? wrap(str(text)) : text, 0));
      popupSound(icon);
      after(POPUP_MS, () => this.alive() && then());
    });
  }

  /** the run's last popup, `after_` ms from now (framed 12.4 later), lasting `ms` (0: until the
   *  run ends otherwise); then the run ends and `then` runs */
  result(text: number, icon: string, after_: number, then?: () => void, ms = RESULT_MS) {
    after(after_, () => {
      if (!this.alive()) return;
      const p: Popup = new Popup(icon, wrap(str(text)), ms, () => {
        this.finished = true;
        this.end();
        this.onResult?.();
        then?.();
      });
      // a key closes it at once, and does only that (settings-security-phonelock's first run: 1
      // during "Locked" gave the Security list 11.1 ms later)
      p.closeOnKey = ms > 0;
      this.push(p);
      popupSound(icon, after_ > 1000);
    });
  }
}

/** the phone password exists (none on a fresh phone: forms-password "Enter new password") */
export const hasPassword = () => settings.password !== null;

/**
 * A new phone password: "Enter new password" (at least 4 digits: "Password too short"), then
 * "Confirm new password" (a difference: "Password does not match", and the new one again); kept,
 * then `saved` runs CHECK_MS after OK (it shows its own popup: "New password saved", or "Password
 * changed" after Change password).
 */
export function newPassword(c: Chain, saved: () => void, lag?: number) {
  c.ask(978, (pw) => {
    if (pw.length < 4) return c.alert(367, CHECK_MS, () => newPassword(c, saved, AGAIN_LAG));
    after(CHECK_MS, () => c.alive() && c.ask(974, (again) => {
      if (again !== pw) return c.alert(528, CHECK_MS, () => newPassword(c, saved, AGAIN_LAG));
      settings.password = pw;
      saved();
    }));
  }, lag);
}

/** "Phone password": a wrong one answers "Wrong password" and asks again; the right one runs `ok`
 *  (its answer due CHECK_MS later). NOT ESTABLISHED: a password under 4 digits here (treated as
 *  wrong). */
export function phonePassword(c: Chain, ok: () => void, lag?: number) {
  c.ask(1005, (pw) => {
    if (pw !== settings.password) return c.alert(696, CHECK_MS, () => phonePassword(c, ok, AGAIN_LAG));
    ok();
  }, lag);
}

/**
 * The phone password, or a new one when there is none: `ok(created)` runs at the OK that ends it
 * (the caller frames its answer CHECK_MS later). A new password first shows "New password saved";
 * `created` is true then, and the feature's own answer comes later, after the flash is written
 * (`savedFor` ms after that popup's frame).
 */
export function withPassword(c: Chain, ok: (created: boolean) => void, lag?: number) {
  if (hasPassword()) return phonePassword(c, () => ok(false), lag);
  newPassword(c, () => {
    c.result(994, ICON.info, CHECK_MS, undefined, 0);
    ok(true);
  }, lag);
}

/** the result popup's push after "New password saved" (its frame + `ms` - 12.4) */
export function afterSaved(ms: number) {
  return CHECK_MS + ms;
}

// ---------------------------------------------------------------- the lock lists

/** a lock's radio list: Save marks the row (+4.1 ms), then the exchange's first prompt is
 *  framed at +22.3-24.7 (settings-security-phonelock save, -simlock save, -pinlock save) */
const MARK = 4.1, PROMPT_AFTER_MARK = 18.6;
/** Cancel at a lock's prompt: the list again, its old row marked, 7.2-7.7 ms after the key */
const CANCEL_LAG = 7.5;

/**
 * Phone lock, SIM lock, PIN lock: On / Off, opening on the row not chosen (two choices);
 * `act(on, chain)` runs the exchange once the row is marked; Cancel at its first prompt puts
 * the old mark back. NOT ESTABLISHED: Save on the row already chosen (the list is left).
 */
function lockList(title: number, on: () => boolean, act: (on: boolean, c: Chain) => void, lag = { enter: 7.8, update: 6.5 }) {
  const was = on();
  const r: RadioList = new RadioList(str(title), [str(46), str(45)], was ? 0 : 1, (i) => {
    if ((i === 0) === was) return phone.pop(r);
    r.chosen = i;
    phone.invalidate(MARK);
    after(MARK, () => {
      phone.flush();
      const c = new Chain();
      // Cancel or End: the old row marked again; a result: back to Security
      c.ended = () => {
        if (!c.finished && phone.stack.includes(r)) {
          r.chosen = was ? 0 : 1;
          phone.invalidate(CANCEL_LAG);
        }
      };
      c.onResult = () => phone.pop(r);
      act(i === 0, c);
    });
  }, { start: was ? 1 : 0, lag: { ...lag, resume: CANCEL_LAG } });
  phone.push(r);
}

/**
 * Phone lock: On asks for the phone password (with none yet: a new one, "New password saved",
 * then "Locked" 3022.5 ms after that popup, as the flash is written: settings-security-phonelock
 * saved); Off asks for it: "Phone lock deactivated". The phone then asks for the password at
 * power-on (mmi/power.ts `lockHooks`: settings-security-boot).
 */
function phoneLock() {
  lockList(897, () => settings.phoneLock, (on, c) => {
    if (!on) return phonePassword(c, () => {
      settings.phoneLock = false;
      c.result(1003, ICON.lock, CHECK_MS);
    }, PROMPT_AFTER_MARK);
    withPassword(c, (created) => {
      settings.phoneLock = true;
      c.result(527, ICON.lock, created ? afterSaved(3022.5) : CHECK_MS);
    }, PROMPT_AFTER_MARK);
  }, { enter: 7.3, update: 6.5 });   // settings-security-phonelock open: 7.3 ms after the 1 (no move)
}

/**
 * SIM lock: "SIM password" (at least 4 digits), then On "Confirm password" (a difference: "Password
 * does not match" and Confirm again): "Locked"; Off: the SIM password ("Wrong password" if not):
 * "SIM lock deactivated". The phone is then locked to this SIM (its IMSI); the test network's
 * card never changes, so nothing else shows it. Without a SIM: "Insert SIM card".
 */
function simLock() {
  if (!sim.present) return noSim();
  lockList(917, () => settings.simLock !== null, (on, c) => {
    const ask = (lag?: number) => c.ask(1031, (pw) => {
      if (pw.length < 4) return c.alert(367, CHECK_MS, () => ask(AGAIN_LAG));
      if (!on) {
        if (pw !== settings.simLock?.password) return c.alert(696, CHECK_MS, () => ask(AGAIN_LAG));
        settings.simLock = null;
        return c.result(1029, ICON.lock, CHECK_MS);
      }
      const confirm = (lag2?: number) => c.ask(612, (again) => {
        if (again !== pw) return c.alert(528, CHECK_MS, () => confirm(AGAIN_LAG));
        settings.simLock = { password: pw, imsi: sim.imsi };
        c.result(527, ICON.lock, CHECK_MS);
      }, lag2);
      after(CHECK_MS, () => c.alive() && confirm());
    }, lag);
    ask(PROMPT_AFTER_MARK);
  });
}

/** "Incorrect PIN" and the attempts left (943 "%d attempts left"; 944 for one), or "PIN blocked" */
function pinRefused(c: Chain, again: () => void) {
  const left = sim.chv1.tries;
  if (left === 0) return c.result(529, ICON.alert, SIM_MS, undefined, POPUP_MS);   // NOT ESTABLISHED: what follows
  c.alert([str(123), str(left === 1 ? 944 : 943).replace('%d', String(left))], SIM_MS, again);
}

/**
 * PIN lock: "Enter PIN" (under 4 digits "PIN too short"); the SIM checks it (+160 ms): On "Locked",
 * Off "Unlocked"; a wrong PIN "Incorrect PIN / N attempts left" and the PIN again. The PIN is then
 * asked for at power-on (mmi/power.ts, the model's sim.chv1). Without a SIM: "Insert SIM card".
 */
function pinLock() {
  if (!sim.present) return noSim();
  lockList(910, () => sim.chv1.enabled, (on, c) => {
    const ask = (lag?: number) => c.ask(154, (pin) => {
      if (pin.length < 4) return c.alert(1012, CHECK_MS, () => ask(AGAIN_LAG));
      const r = sim.setPinEnabled(on, pin);
      if (r === 'ok') return c.result(on ? 527 : 533, ICON.lock, SIM_MS);
      pinRefused(c, () => ask(AGAIN_LAG));
    }, lag);
    ask(PROMPT_AFTER_MARK);
  });
}

// ---------------------------------------------------------------- passwords and PINs

/**
 * Change password: with no password yet, a new one and "New password saved" (forms-password);
 * else the phone password ("Wrong password" if not), a new one twice: "Password changed"
 * (settings-security-password). The Security list 2017 ms after the popup.
 */
export function changePassword() {
  const c = new Chain();
  if (!hasPassword()) return newPassword(c, () => c.result(994, ICON.info, CHECK_MS));
  phonePassword(c, () => after(CHECK_MS, () => c.alive() && newPassword(c, () => c.result(1000, ICON.info, CHECK_MS))));
}

/**
 * Change PIN: "PIN check must be enabled" while the PIN lock is off; else "Enter PIN" (the PIN in
 * use), "Enter new PIN", "Confirm new PIN" (each under 4 digits: "PIN too short" and the same
 * prompt again; a difference: "Password does not match" and the new PIN again), then the SIM:
 * "PIN changed", or "Incorrect PIN / N attempts left" and the PIN in use again
 * (settings-security-changepin). The prompt opens 18 ms after the digit's frame.
 */
function changePin() {
  if (!sim.present) return noSim();
  if (!sim.chv1.enabled) {
    const p = new Popup(ICON.alert, wrap(str(1011)));
    p.lag = { enter: 11.3, update: 11.3 };   // settings-security-changepin mustbe: 11.3 ms after the 6
    phone.push(p);
    return popupSound(ICON.alert);
  }
  const c = new Chain();
  const old = (lag?: number) => c.ask(154, (pin) => {
    if (pin.length < 4) return c.alert(1012, CHECK_MS, () => old(AGAIN_LAG));
    const fresh = (lag2?: number) => c.ask(524, (np) => {
      if (np.length < 4) return c.alert(1012, CHECK_MS, () => fresh(AGAIN_LAG));
      const confirm = (lag3?: number) => c.ask(523, (again) => {
        if (again.length < 4) return c.alert(1012, CHECK_MS, () => confirm(AGAIN_LAG));
        if (again !== np) return c.alert(528, CHECK_MS, () => fresh(AGAIN_LAG));
        const r = sim.changePin(pin, np);
        if (r === 'ok') return c.result(530, ICON.info, SIM_MS);
        pinRefused(c, () => old(AGAIN_LAG));
      }, lag3);
      after(CHECK_MS, () => c.alive() && confirm());
    }, lag2);
    after(CHECK_MS, () => c.alive() && fresh());
  }, lag);
  old(18.0);
}

// ---------------------------------------------------------------- Privacy lock

/** the apps Privacy lock can protect, in its list's order after All */
export const PRIVATE_APPS = ['calllog', 'contacts', 'messages', 'memo'] as const;
export type PrivateApp = typeof PRIVATE_APPS[number];

/**
 * Privacy lock: a checkbox list (All, Call log, Contacts, Messages, Memo; Save / tick / Cancel)
 * with the apps protected; Save asks for the phone password (or a new one: "New password saved",
 * then "Locked", with the info icon, 3168.8 ms after it: settings-security-privacy saved), then
 * the Security list. Reopened, it shows the ticks without asking. NOT ESTABLISHED: Save with
 * nothing ticked, and Save with a password already set (the same answer used).
 */
function privacyLock() {
  const ticked = [PRIVATE_APPS.every((a) => settings.privacy[a]), ...PRIVATE_APPS.map((a) => settings.privacy[a])];
  const l: CheckList = new CheckList(str(911), [0, 328, 358, 106, 303].map(str), ticked, sstr(6), (t) => {
    const c = new Chain();
    withPassword(c, (created) => {
      settings.privacy = Object.fromEntries(PRIVATE_APPS.map((a, i) => [a, t[i + 1]])) as typeof settings.privacy;
      c.result(527, ICON.info, created ? afterSaved(3168.8) : CHECK_MS, () => phone.pop(l));
    }, 20.2);   // settings-security-privacy save: the prompt 20.2 ms after Save
  }, true, { lag: { enter: 13.1, update: 7.9 } });   // -privacy open: 13.1 after the digit's frame; a tick 7.9
  phone.push(l);
}

/**
 * The privacy lock in front of an app (`open`): with the app protected, "Phone password" first (a
 * wrong one: "Wrong password" and again; Cancel: back where it was), then the app, every time it
 * is opened (settings-security-privacy: the main menu's Call log and Memo, the idle screen's Call
 * key). The app's first frame comes 130.7 / 126.6 / 131.4 / 124.4 ms after OK (Call log, Recent
 * contacts, Messages, Memo).
 */
export function privacyCheck(app: PrivateApp, open: () => void, lag = 18.8): void {
  // the apps frame 8 ms later than their own opening after the check (Call log 130.7, Recent
  // contacts 126.6, Messages 131.4 ms after OK against their 10.8 and 6.1)
  if (!settings.privacy[app] || !hasPassword()) return open();
  const c = new Chain();
  phonePassword(c, () => after(CHECK_MS + OPEN_AFTER, () => {
    if (!c.alive()) return;
    c.end();
    open();
  }), lag);
}

const OPEN_AFTER = 8;

/** the main menu's cells the privacy lock can protect */
const CELLS: Partial<Record<Cell, PrivateApp>> = {
  [Cell.CallLog]: 'calllog', [Cell.Contacts]: 'contacts', [Cell.Messages]: 'messages', [Cell.Memo]: 'memo',
};

/** a main menu cell's screen, after the phone password when its app is protected (apps/index.ts
 *  openCell): the prompt 18.8-19.4 ms after the menu's frame (-privacy calllog, memo; -privacy-all
 *  menu-2, menu-5) */
export function privacyCell(cell: Cell, open: () => void) {
  const app = CELLS[cell];
  if (!app) return open();
  privacyCheck(app, open, 19.0);
}

// the other apps' entry points (apps/entry.ts): the prompt 20.1 ms after the idle screen's key
// (-privacy call; -privacy-all left, right, rsk, card-view)
guard.check = (app, open) => privacyCheck(app as PrivateApp, open, 20.1);

// the phone lock at power-on (mmi/power.ts asks for it before the PIN)
lockHooks.on = () => settings.phoneLock && hasPassword();
lockHooks.check = (pw) => pw === settings.password;

// ---------------------------------------------------------------- the menu

/** Fixed dialling mode and Change PIN2 are listed only without a SIM, and then answer "Insert
 *  SIM card" (settings-security-nosim); with the test SIM they are hidden (its FDN service off). */
export function security(): ListScreen {
  if (sim.present)
    return menu('security', 90, [897, 917, 910, 911, 948, 522, 884],
      [phoneLock, simLock, pinLock, privacyLock, changePassword, changePin, mobileTracker]);
  return menu('security-nosim', 90, [897, 917, 910, 911, 909, 948, 522, 908, 884],
    [phoneLock, simLock, pinLock, privacyLock, noSim, changePassword, changePin, noSim, mobileTracker]);
}
