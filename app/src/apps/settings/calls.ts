import { str, sstr } from '../../gfx/res';
import { after, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { CheckList, RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, POPUP_MS, Question, Wait } from '../../mmi/screens/popup';
import { activity, dimAfter, lightCfg, litStep, schedule, stopLight } from '../../mmi/system';
import { PAGE, TextViewer } from '../../mmi/screens/viewer';
import { entry } from '../entry';
import { markSaved, menu } from './menus';
import { callTimeLimit } from './forms';
import { settings } from './store';
import { Chain, popupSound } from './security';
import { PasswordPopup } from '../../mmi/screens/password';
import { autoReject } from './reject';

/**
 * Settings > Applications (wave 2K; refs/hle/settings-calls-*): Call (All calls, Voice calls,
 * Fake call), Messages and Contacts (the same lists as Messages > Settings and Contacts >
 * Management: 2D's and 2E's, opened through apps/entry.ts).
 *
 * What the settings change in calls is the call screens' (2B): they read `settings.calls`
 * (store.ts).
 */

/** a Help page with the soft key Back (Auto redial's: bold like an options popup's Help,
 *  settings-calls-redial/06-help) */
const HELP_BACK = { ...PAGE.help, ok: false };

/** Options > Help: the highlighted row's text, OK (or Back) returns to the list */
function help(text: number, back = false, closed?: () => void) {
  phone.push(new TextViewer(str(153), [str(text)], back ? HELP_BACK : PAGE.help, closed));
}

/**
 * A radio list with Options / Cancel whose Options are Save and Help (Alerts during calls, Auto
 * redial; Caller information's pattern, apps/settings/phone.ts): two choices, opening on the row
 * not chosen; Save keeps the highlighted row and returns to the list below `saveMs` after the 1;
 * Help shows `helps[row]`.
 */
function optionsRadio(title: number, rows: number[], chosen: number, save: (i: number) => void, helps: number[],
                      saveMs: number, helpBack = false) {
  const r: RadioList = new RadioList(str(title), rows.map(str), chosen, () => {
    const open = () => {
      const o: OptionsPopup = new OptionsPopup([{ text: str(62) }, { text: str(153) }], ([i]) => {
        if (i === 0) {
          save(r.sel);
          after(saveMs - 7.6 - 10.8, () => {
            phone.pop(o);
            phone.pop(r);
          });
        } else if (helpBack) {
          // Auto redial: its Help replaces the options; Back returns to the list with the saved
          // row marked again (settings-calls-redial help, cancelled)
          phone.pop(o);
          help(helps[r.sel], true, () => {
            r.chosen = chosen;
            phone.invalidate();
          });
        } else help(helps[r.sel], false, () => phone.pop(o));
      });
      if (helpBack) o.lag = { ...o.lag, enter: 11.9 };
      phone.push(o);
    };
    if (!helpBack) return open();
    // Auto redial's Options first marks the highlighted row (+4.1 ms), then the popup (+16.0:
    // settings-calls-redial options, help)
    r.chosen = r.sel;
    phone.invalidate(4.1);
    after(4.1, () => {
      phone.flush();
      open();
    });
  }, { keys: [sstr(5), sstr(2)], start: rows.length === 2 ? 1 - chosen : chosen, lag: { enter: 9.1, update: 6.5 } });
  phone.push(r);
}

/**
 * A checkbox list with Options (Save and more) and the tick: Answering mode and Call status
 * tones (their box at x 2 and text at x 22), Auto reject (the usual 4 and 19). Save keeps the
 * ticks and returns to All calls.
 */
class OptionsChecks extends CheckList {
  private readonly was: boolean[];
  /** Options > Save's work (the ticks kept), set by the owner: Back on changed ticks asks "Save?"
   *  first and Yes does the same (refs/hle/settings-calls-reject/08-back) */
  save: () => void = () => undefined;

  constructor(title: number, rows: number[], ticked: boolean[], right: string, options: (l: OptionsChecks) => void,
              wide = true) {
    super(str(title), rows.map(str), ticked, sstr(5), () => options(this), false);
    this.was = ticked.slice();
    this.keys = [sstr(5), right];
    if (wide) {
      this.markX = 2;
      this.markText = 22;
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'rsk' && this.ticked.some((t, i) => t !== this.was[i])) {
      phone.push(new Question([str(68)], () => this.save(), () => phone.pop(this)));
      return;
    }
    super.key(k, how);
  }
}

/** Options > Save in an OptionsChecks: `keep` the ticks, then the list below after `ms` */
function checksSaved(l: OptionsChecks, o: Screen | null, keep: () => void, ms: number) {
  keep();
  after(ms - (o ? 7.6 : 0) - 10.8, () => {
    if (o) phone.pop(o);
    phone.pop(l);
  });
}

// ---------------------------------------------------------------- All calls

/** Show my number: By network, Send, Hide (Save / Cancel; opens on the one chosen) */
function showNumber() {
  const r: RadioList = new RadioList(str(916), [1160, 9, 867].map(str), settings.calls.showNumber, (i) => {
    settings.calls = { ...settings.calls, showNumber: i };
    markSaved(r, i, SAVE_MS.showNumber);
  });
  phone.push(r);
}

/** Answering mode: Anykey answer, Automatic; Options: Save, Edit (Automatic's delay, 1-5 s),
 *  Help (the highlighted row's) */
function answeringMode() {
  const c = settings.calls;
  const keep = () => (settings.calls = { ...settings.calls, anykey: l.ticked[0], autoAnswer: l.ticked[1] });
  const l = new OptionsChecks(810, [811, 812], [c.anykey, c.autoAnswer], sstr(2), (list) => {
    // Edit (Automatic's delay) is offered only with Automatic highlighted (settings-theme2-*
    // answering-opts: Save, Help on Anykey answer; settings-calls-answer and a probe: Save, Edit,
    // Help on Automatic, ticked or not)
    const edit = list.sel === 1;
    const o: OptionsPopup = new OptionsPopup([{ text: str(62) }, ...(edit ? [{ text: str(103) }] : []), { text: str(153) }], ([n]) => {
      const i = edit || n === 0 ? n : 2;
      if (i === 0) checksSaved(list, o, keep, SAVE_MS.answering);
      else if (i === 1) {
        phone.pop(o);
        const r: RadioList = new RadioList(str(812), [806, 807, 808, 809, 801].map(str), settings.calls.autoAnswerDelay, (k) => {
          settings.calls = { ...settings.calls, autoAnswerDelay: k };
          markSaved(r, k, SAVE_MS.delay);
        });
        phone.push(r);
      } else help([900, 813][list.sel], false, () => phone.pop(o));
    });
    phone.push(o);
  });
  l.save = () => checksSaved(l, null, keep, SAVE_MS.answering);
  phone.push(l);
}

/** Call status tones: Call connect tone, Minute minder, Call end tone; Options: Save, Help */
function callStatusTones() {
  const c = settings.calls;
  const keep = () => (settings.calls = { ...settings.calls, connectTone: l.ticked[0], minuteMinder: l.ticked[1], endTone: l.ticked[2] });
  const l = new OptionsChecks(841, [1118, 883, 839], [c.connectTone, c.minuteMinder, c.endTone], sstr(2), (list) => {
    const o: OptionsPopup = new OptionsPopup([{ text: str(62) }, { text: str(153) }], ([i]) => {
      if (i === 0) checksSaved(list, o, keep, SAVE_MS.tones);
      else help([833, 834, 832][list.sel], false, () => phone.pop(o));
    });
    phone.push(o);
  });
  l.save = () => checksSaved(l, null, keep, SAVE_MS.tones);
  phone.push(l);
}

/** Alerts during calls: On / Off with Options (Save, Help) */
function alertsDuringCalls() {
  optionsRadio(1120, [46, 45], settings.calls.alertsInCall ? 0 : 1,
    (i) => (settings.calls = { ...settings.calls, alertsInCall: i === 0 }), [1108, 923], SAVE_MS.alerts);
}

// ---------------------------------------------------------------- Voice calls

/** the network's answer to a supplementary service request never comes from the test network:
 *  "Not allowed" 30018 ms after the wait popup's frame (30015.0-30021.7: settings-calls-divert,
 *  -barring, -waiting timeout), "Not available" 2013.7 ms later, the idle screen 2050 ms after
 *  that */
const SS_TIMEOUT = 30018, SS_NOT_AVAILABLE = 2013.7;

/** A wait popup that takes no keys, End included (settings-calls-voice's first capture: End at
 *  +26 s did nothing) */
class NetworkWait extends Wait {
  key(_k: Key, _how: 'down' | 'up' | 'long') {}
}

/**
 * A request to the network (call diverting, barring, waiting): "Please wait" (the turning
 * hourglass) framed `lag` after the key, then, as the test network never answers, "Not allowed",
 * "Not available" and the idle screen: e1200-hle has no supplementary services.
 * The light dims as usual meanwhile but the panel does not sleep; "Not allowed" lights it and
 * "Not available" restarts its timers (settings-calls-divert lights: lit at the first popup's
 * frame, dim 10011 ms after the second's).
 */
function networkRequest(lag = 10.8, dimLater = 0) {
  const w = new NetworkWait([str(127)]);
  w.lag = { enter: lag, update: 12.4 };
  phone.push(w);
  lightCfg.sleeps = false;
  schedule(time() + dimLater + dimAfter(), Infinity);
  after(lag - 12.4 + SS_TIMEOUT, () => {
    lightCfg.sleeps = true;
    if (!phone.stack.includes(w)) return;
    const a = new Popup(ICON.alert, [str(129)], SS_NOT_AVAILABLE, () => {
      activity();
      phone.push(new Popup(ICON.alert, [str(244)], POPUP_MS, () => phone.home()));
      popupSound(ICON.alert, true);
    });
    phone.push(a);
    popupSound(ICON.alert, true);   // both with the error sound (settings-sound-network)
    after(12.4, () => {
      stopLight();
      phone.setLight(litStep());
    });
  });
}

function callDiverting() {
  phone.push(menu('divert', 838, [70, 1158, 1127, 1159, 656], [0, 1, 2, 3, 4].map(() => () => networkRequest())));
}

/** Call barring: six rows, Options / Back; Options: Select (asks the network), Change password
 *  (NOT CAPTURED: opens nothing yet) */
function callBarring() {
  const l = menu('barring', 837, [823, 826, 825, 822, 824, 656], []);
  l.keys = [sstr(5), sstr(1)];
  l.select = () => {
    const o: OptionsPopup = new OptionsPopup([{ text: sstr(7) }, { text: str(948) }], ([i]) => {
      // the wait popup over the options (the list dimmed twice: settings-calls-barring/04-select)
      if (i === 0) networkRequest();
      else barringPassword(o);
    });
    phone.push(o);
  };
  phone.push(l);
}

/**
 * Call barring > Options > Change password (wave 3B, refs/hle/cross-barring-pw): "Enter password"
 * (18.4 ms after the options' move frame), "Enter new password" 133.0 ms after OK, "Confirmation"
 * 130.9 after the next, each a password popup with OK / Back; then the network is asked: "Please
 * wait" 124.7 ms after the last OK, over the options (the prompts gone), and as for Select the test
 * network never answers. NOT ESTABLISHED: a confirmation that differs; fewer than four digits.
 */
function barringPassword(o: OptionsPopup) {
  const c = new Chain();
  c.emptyKey = sstr(1);
  c.ended = () => phone.pop(o);
  const ask = (title: number, lag: number, then: () => void) => {
    const p = new PasswordPopup(str(title), () => then(), () => c.end());
    p.emptyKey = sstr(1);
    p.lag = { ...p.lag, enter: lag };
    c.push(p);
  };
  // the prompts and the wait come over the options, which stay (the list dimmed twice)
  ask(120, 18.4, () => after(133.0 - 21.7, () => ask(978, 21.7, () => after(130.9 - 21.7, () => ask(973, 21.7, () => {
    after(124.7 - 12.4, () => {
      c.ended = undefined;
      c.end();
      // its light dims 10011 ms after a moment 25 ms later than Select's (cross-barring-pw lights:
      // between 43980 and 43990 for the OK at 33840)
      networkRequest(12.4, 25);
    });
  })))));
}

/** Auto redial: On / Off with Options (Save, Help: a page with Back) */
function autoRedial() {
  optionsRadio(815, [46, 45], settings.calls.autoRedial ? 0 : 1,
    (i) => (settings.calls = { ...settings.calls, autoRedial: i === 0 }), [1107, 854], SAVE_MS.redial, true);
}

// ---------------------------------------------------------------- Fake call

/** Fake call hot key: On / Off (two choices: opens on the one not chosen) */
function fakeHotKey() {
  const on = settings.calls.fakeHotKey;
  const r: RadioList = new RadioList(str(1155), [str(46), str(45)], on ? 0 : 1, (i) => {
    settings.calls = { ...settings.calls, fakeHotKey: i === 0 };
    markSaved(r, i, SAVE_MS.fakeHotKey);
  }, { start: on ? 1 : 0 });
  phone.push(r);
}

/** Fake call timer: 5 seconds, 10 seconds, 30 seconds, 1 minute, 3 minutes (Save / Back) */
export const FAKE_TIMER_MS = [5000, 10000, 30000, 60000, 180000];
function fakeTimer() {
  const r: RadioList = new RadioList(str(863), [801, 792, 798, 139, 800].map(str), settings.calls.fakeTimer, (i) => {
    settings.calls = { ...settings.calls, fakeTimer: i };
    markSaved(r, i, SAVE_MS.fakeTimer);
  }, { keys: [sstr(6), sstr(1)] });
  phone.push(r);
}

/** Save to the list below, ms after the key (settings-calls-* save frames) */
const SAVE_MS = {
  // a radio list's Save: the row marked (+4.1-7.7), then the list below (save frames)
  showNumber: 483.7, delay: 174.6, fakeHotKey: 477.0, fakeTimer: 344.7,
  // Options > Save, from the 1 (the flash write's time varies)
  autoReject: 322.3, answering: 360.0, tones: 503.7, alerts: 476.0, redial: 472.4,
};

// ---------------------------------------------------------------- the menus

export function applications() {
  const help1 = () => phone.push(new TextViewer(str(153), [str(1154), str(1123)]));
  const fake = () => phone.push(menu('fakecall', 939, [1155, 863, 153], [fakeHotKey, fakeTimer, help1]));
  const all = () => phone.push(menu('allcalls', 166, [916, 816, 810, 841, 1120, 508],
    [showNumber, autoReject, answeringMode, callStatusTones, alertsDuringCalls, callTimeLimit]));
  const voice = () => phone.push(menu('voicecalls', 925, [838, 837, 842, 815],
    [callDiverting, callBarring, () => networkRequest(17.5 - 7.6), autoRedial]));
  const call = () => phone.push(menu('callsettings', 914, [166, 925, 862], [all, voice, fake]));
  phone.push(menu('applications', 373, [155, 106, 358],
    [call, () => entry.messageSettings?.(), () => entry.contactSettings?.()]));
}

