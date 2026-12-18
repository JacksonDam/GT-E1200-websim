import { str, sstr } from '../../gfx/res';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { Question, Wait, wrap } from '../../mmi/screens/popup';
import { BoxField, FormScreen, RowField, type FormField } from '../../mmi/screens/form';
import { changed } from '../../model/persist';
import { network } from '../../model/network';
import { sound, type AlertType, type Profile } from '../../sound';
import { volumeBars } from '../../sound/volume';
import { settings } from './store';

/**
 * Settings > Profiles (wave 2J; refs/hle/settings-profiles-*): the list, activating a profile
 * (its status-bar icon, its sounds through 1G's sound API, Offline's radio), each profile's
 * editor with its value lists, the ringtone and message tone previews, and Silent's question.
 *
 * The eight profiles' settings live in `settings.profiles` (store.ts, kept in the flash); the one
 * in force is also `sound.profile` (the same object), so key tones, the charger's tones and the
 * previews follow it at once.
 */

/** the profiles in the list's order, as 1G's sound/index.ts PROFILES names them */
export const PROFILE_IDS = ['normal', 'silent', 'driving', 'meeting', 'outdoor', 'offline', 'my1', 'my2'];
export const OFFLINE = 5;
const SILENT = 1;
/** names and list icons (lists-radio/10-12: Offline 294a8e, both My profiles 294b1e) */
export const PROFILES: Array<[number, string]> = [[866, 'cla/294744'], [896, 'cla/2947be'], [893, 'cla/294858'],
  [894, 'cla/29490c'], [895, 'cla/2949e4'], [430, 'cla/294a8e'], [888, 'cla/294b1e'], [889, 'cla/294b1e']];
/** Put profile i in force: its sounds, its status-bar icon (mmi/status.ts profileIcon, by
 *  `settings.profile`), the radio (Offline: off). Wave 2A's `#` held (apps/idle/profile.ts) goes
 *  through it too. */
export function useProfile(i: number) {
  settings.profile = i;
  sound.profile = settings.profiles[i];
  // leaving Offline: the signal icon 1516.1 ms after the Save key, the name 27.6 later (refs/hle/
  // settings-profiles-offline back): 903.8 after this, which runs at the Settings list's pop
  network.setOffline(i === OFFLINE, 1516.1 - (623.1 - 10.8));
}
// at start-up: the profile kept in the flash
sound.profile = settings.profiles[settings.profile] ?? settings.profiles[0];
network.offline = settings.profile === OFFLINE;

const vibrates = (a: AlertType | null) => !!a && a.startsWith('vibration');

// ---------------------------------------------------------------- the list

/** an options popup that remembers when its last key went down (the times below count from it) */
function options(items: number[], select: (i: number, keyAt: number) => void): OptionsPopup {
  let keyAt = 0;
  const o: OptionsPopup = new OptionsPopup(items.map((t) => ({ text: str(t) })), ([i]) => select(i, keyAt));
  const key = o.key.bind(o);
  o.key = (k: Key, how: 'down' | 'up' | 'long') => {
    if (how === 'down') keyAt = time();
    key(k, how);
  };
  return o;
}

/**
 * Profiles: a radio list with icons, Options / Back, opened with the highlight on the profile in
 * force every time (settings-profiles-activate/11-list-kept: not where it was left). Options:
 * Save (activate), Edit.
 *
 * Save, timed from its key to Settings' frame (settings-profiles-activate, -activate2; scratch
 * probes act2-act8): the profile in force 513.9 (chrome-wait); another 541.6 (Driving, My profile
 * 1 and 2 from Normal; 550-559 and 690.0 / 405.0 in other runs: NOT ESTABLISHED why, the flash's
 * write time is the likely cause); Silent and Outdoor, whose call alert vibrates, 1178.5, the
 * vibrator on for 517 ms from +335 (sampled on at 330-340, off at 850-860); Offline: "Please wait"
 * at +208 (200.0 and 215.9) and Settings at +1809 (1732.4 and 1886.2); leaving Offline: "Please
 * wait" at +10.3 and Settings at +623.1. No sound (recorded: only the key's tone).
 */
export function profilesList(fromIdle = false) {
  // from the idle screen's up key (or its shortcut): 12.5 ms after the key's release (wave 2A's
  // refs/hle/idle-keys up; settings-phone-shortcuts up: 132.5 after the press)
  const list: RadioList = new RadioList(str(902), PROFILES.map(([t, icon]) => ({ text: str(t), icon })),
    settings.profile, () => phone.push(opts), { keys: [sstr(5), sstr(1)], lag: { enter: fromIdle ? 12.5 : 18.6, update: 6.5 } });
  const opts = options([62, 103], (i, keyAt) => {
    if (i === 1) {
      phone.pop(opts);
      return profileEditor(list.sel);
    }
    const to = list.sel, from = settings.profile;
    const done = (at: number) => after(keyAt + at - 10.8 - time(), () => {
      while (phone.top === wait || phone.top === opts || phone.top === list) phone.pop(phone.top);
      if (to !== from) useProfile(to);
    });
    let wait: Screen | null = null;
    const waitAt = (at: number) => after(Math.max(0, keyAt + at - 12.4 - time()), () => {
      wait = new Wait([str(127)]);
      if (keyAt + at < time() + 12.4) wait.lag = { enter: Math.max(0, keyAt + at - time()), update: 12.4 };
      phone.push(wait);
    });
    if (to === from) done(513.9);
    else if (to === OFFLINE) {
      waitAt(208);
      done(1809);
    } else if (from === OFFLINE) {
      waitAt(10.3);
      done(623.1);
    } else if (vibrates(settings.profiles[to].callAlert)) {
      sound.vibrate(517, { start: keyAt + 335 });
      done(1178.5);
    } else done(541.6);
  });
  phone.push(list);
}

// ---------------------------------------------------------------- the editor

/** the alert types' rows (Call alert type: 7, Message alert type: 5; Silent's: Vibration, Mute) */
const CALL_ALERTS: Array<[AlertType, number]> = [['melody', 36], ['increasing', 35], ['vibration', 38],
  ['vibration-then-melody', 39], ['vibration-and-melody', 803], ['vibration-and-increasing', 58], ['mute', 821]];
const MSG_ALERTS: Array<[AlertType, number]> = [['melody', 36], ['vibration', 38], ['vibration-then-melody', 39],
  ['vibration-and-melody', 803], ['mute', 821]];
const SILENT_ALERTS: Array<[AlertType, number]> = [['vibration', 38], ['mute', 821]];
/** the melodies of /a/sounds/default, by file name (the list shows them so: not text-table strings) */
export const RINGTONES: Array<[string, string]> = [['basic-bell', 'Basic bell.mid'], ['basic-tone', 'Basic tone.mid'],
  ['calm-tone', 'Calm tone.mid'], ['chiming-tone', 'Chiming tone.mid'], ['elegant-arrival', 'Elegant arrival.mid'],
  ['mirage-tone', 'Mirage tone.mid'], ['over-the-horizon', 'Over_the_horizon.mid'], ['tripping', 'Tripping.mid'],
  ['twinkling-bell', 'Twinkling bell.mid']];
const MSG_TONES = ['msg1', 'msg2', 'msg3', 'msg4'];
const KEYPAD: Array<['beep' | 'mute', number]> = [['beep', 872], ['mute', 821]];

/** Ms from the Save key to the editor's frame, and from Change to the list's (settings-profiles-
 *  lists, -tones: frames). The saves vary between runs (Message alert type 165.0 once, 32.2 in
 *  another: the flash's write time, NOT ESTABLISHED); the first run's are used. */
const SAVE = { callAlert: 206.0, messageAlert: 165.0, keypadTone: 181.9, ringtone: 201.9, messageTone: 171.1 };
const OPEN = { callAlert: 12.9, messageAlert: 11.6, keypadTone: 7.9, ringtone: 16.3, messageTone: 12.5 };
/** the editor's frame after a list's Cancel or Save: its drawing time, counted in SAVE */
const EDITOR_RESUME = 12;

/**
 * A profile's editor (title = its name; Change / Back): Call alert type, Call ringtone, Message
 * alert type, Message alert tone, Keypad tone, Volume for Normal, Driving, Outdoor and My profile
 * 1 and 2; the ringtone row only while the call alert type is not Vibration or Mute, the message
 * tone row likewise (settings-profiles-lists/07-editor-vibration, 17-editor-mute: Meeting's are
 * gone for its Mutes). Silent: the two alert types only (Vibration / Mute); Offline: Keypad tone
 * and Volume (refs settings-profiles-editors). It opens on its first row every time (18-editor-
 * kept). Its values are saved as each list's Save is pressed.
 */
export function profileEditor(i: number) {
  const p = settings.profiles[i];
  const silent = i === SILENT, offline = i === OFFLINE;
  let form: FormScreen;
  /** a sound setting of another profile while Silent is in force asks first (settings-profiles-
   *  silent): Yes, its previews sound; No, the list opens without them */
  const ask = (open: (sounds: boolean) => void) => {
    if (settings.profile !== SILENT || silent) return open(true);
    const q = new Question(wrap(str(131)), () => open(true), () => open(false));
    q.lag = { enter: 12.4, update: 12.4 };
    phone.push(q);
  };
  const saved = (list: RadioList, ms: number, set: () => void) => {
    set();
    changed();
    after(ms - EDITOR_RESUME, () => {
      phone.pop(list);
      rebuild();
    });
  };
  const radio = (label: number, rows: string[], chosen: number, open: number, save: number, set: (k: number) => void,
    start = chosen) => {
    const r: RadioList = new RadioList(str(label), rows, chosen, (k) => saved(r, save, () => set(k)),
      { start, lag: { enter: open, update: 6.5, resume: 10.8 } });
    phone.push(r);
  };
  const alertList = (label: number, cur: AlertType | null, open: number, save: number, set: (a: AlertType) => void) => {
    const rows = silent ? SILENT_ALERTS : label === 836 ? CALL_ALERTS : MSG_ALERTS;
    const k = Math.max(0, rows.findIndex(([a]) => a === cur));
    // Silent's two-row lists open on the row not chosen (settings-profiles-editors probe ed1:
    // 11-silent-calltype)
    radio(label, rows.map(([, t]) => str(t)), k, open, save, (j) => set(rows[j][0]), silent ? 1 - k : k);
  };

  const fields = (): FormField[] => {
    const out: FormField[] = [];
    if (!offline) {
      out.push(new BoxField(str(836), () => str(CALL_ALERTS.find(([a]) => a === p.callAlert)?.[1] ?? 36),
        () => alertList(836, p.callAlert, OPEN.callAlert, SAVE.callAlert, (a) => (p.callAlert = a))));
      if (!silent && p.callAlert !== 'vibration' && p.callAlert !== 'mute')
        out.push(new BoxField(str(840), () => RINGTONES.find(([id]) => id === p.ringtone)?.[1] ?? '',
          () => ask((sounds) => phone.push(previewList(str(43), RINGTONES, p.ringtone, sounds, OPEN.ringtone, SAVE.ringtone,
            (id) => (p.ringtone = id))))));
      out.push(new BoxField(str(886), () => str(MSG_ALERTS.find(([a]) => a === p.messageAlert)?.[1] ?? 36),
        () => alertList(886, p.messageAlert, OPEN.messageAlert, SAVE.messageAlert, (a) => (p.messageAlert = a))));
      if (!silent && p.messageAlert !== 'vibration' && p.messageAlert !== 'mute')
        out.push(new BoxField(str(885), () => str(1146 + Math.max(0, MSG_TONES.indexOf(p.messageTone ?? 'msg1'))),
          () => ask((sounds) => phone.push(previewList(str(885), MSG_TONES.map((id, k) => [id, str(1146 + k)]), p.messageTone,
            sounds, OPEN.messageTone, SAVE.messageTone, (id) => (p.messageTone = id))))));
    }
    if (!silent) {
      out.push(new BoxField(str(874), () => str(p.keypadTone === 'mute' ? 821 : 872),
        () => ask(() => radio(874, KEYPAD.map(([, t]) => str(t)), p.keypadTone === 'mute' ? 1 : 0, OPEN.keypadTone,
          SAVE.keypadTone, (k) => (p.keypadTone = KEYPAD[k][0])))));
      out.push(new RowField(str(519), () => ask((sounds) => volume(p, offline, sounds))));
    }
    return out;
  };
  /** the rows again after a value changed, the focus kept on its row */
  const rebuild = () => {
    const label = (form.field as { label?: string }).label;
    form.fields = fields();
    const k = form.fields.findIndex((f) => (f as { label?: string }).label === label);
    form.sel = Math.max(0, k);
    form.focusOn(form.sel);
  };
  form = new FormScreen(str(PROFILES[i][0]), fields(), { keys: [sstr(41), sstr(1)] });
  phone.push(form);
}

/** the Volume screen: four bars (Call alert, Message alert, Keypad tone, Alert tone), Offline's
 *  last two (settings-profiles-editors/10-offline-volume). Save writes the levels: the editor
 *  frames 200.7 ms after it (forms-volume save), 11.5 when nothing changed (settings-profiles-
 *  lists save-keypad) */
function volume(p: Profile, offline: boolean, sounds: boolean) {
  const v = p.volume;
  const levels = [v.call ?? 0, v.message ?? 0, v.keypad ?? 0, v.alert ?? 0];
  const rows = offline ? [2, 3] : [0, 1, 2, 3];
  const bars = volumeBars([835, 882, 874, 804].map(str), levels, rows, sounds);
  // Volume is 519 here, row and title (Polish "Głośność"; 475 is "Objętość", the Convertor's: refs/hle-pl/
  // settings-profiles-editors/10-offline-volume)
  const f: FormScreen = new FormScreen(str(519), bars, {
    lag: { enter: 12.5, update: 7.6 },   // forms-volume open: 12.5 ms after Change
    save: () => {
      const now = bars.map((b) => b.level);
      const same = rows.every((r, k) => levels[r] === now[k]);
      rows.forEach((r, k) => (levels[r] = now[k]));
      if (!offline) [v.call, v.message] = [levels[0], levels[1]];
      [v.keypad, v.alert] = [levels[2], levels[3]];
      changed();
      after(same ? 0 : 183.6, () => phone.pop(f));
    },
  });
  phone.push(f);
}

// ---------------------------------------------------------------- the previews

/** a request for a preview 374 ms after the key that moved the cursor (refs/hle/sound-melodies:
 *  all thirteen fit 373.3-374.7) */
const PREVIEW_AFTER = 374;
/** a preview is stopped this long after the key that leaves it (the Volume screen's 85: 1G) */
const STOP_AFTER = 85;
/** the ringtone list's Save asks for its key tone this much later (settings-profiles-tones
 *  save-ringtone, probe snd1: its tone 180.0 ms later than an ordinary key's) */
const RINGTONE_SAVE_TONE = 180;

/**
 * Call ringtone ("Default melodies") and Message alert tone: radio lists that play the row under
 * the cursor once, PREVIEW_AFTER the key that moved there (never on opening: probe snd1); a move
 * makes no key tone (the preview takes its place), a move before the preview started cancels it
 * (settings-profiles-tones ringtone: two ups 480 ms apart play only the second's); Save and
 * Cancel stop it; with Silent in force and "No" to its question, nothing plays.
 */
function previewList(title: string, rows: Array<[string, string]>, chosen: string | null, sounds: boolean,
  open: number, save: number, set: (id: string) => void): RadioList {
  const k = Math.max(0, rows.findIndex(([id]) => id === chosen));
  let timer = 0, playing = false;
  const stop = () => {
    cancel(timer);
    sound.cancelPending();
    if (playing || sound.playing()) {
      sound.cancelKeyTone();
      sound.stop({ start: time() + STOP_AFTER });
    }
    playing = false;
  };
  const r: RadioList = new RadioList(title, rows.map(([, t]) => t), k, (j) => {
    stop();
    if (title === str(43)) {
      sound.cancelKeyTone();
      sound.keyTone('lsk', { lag: RINGTONE_SAVE_TONE });
    }
    set(rows[j][0]);
    changed();
    after(save - EDITOR_RESUME, () => phone.pop(r));
  }, { start: k, lag: { enter: open, update: 6.5, resume: 10.8 } });
  const key = r.key.bind(r);
  r.key = (kk: Key, how: 'down' | 'up' | 'long') => {
    if (how === 'down' && (kk === 'up' || kk === 'down')) {
      sound.cancelKeyTone();
      cancel(timer);
      sound.cancelPending();
      if (sound.playing()) sound.stop({ start: time() + STOP_AFTER });
      key(kk, how);
      if (sounds) {
        const id = rows[r.sel][0];
        timer = after(PREVIEW_AFTER, () => {
          playing = true;
          sound.play(id);
        });
      }
      return;
    }
    if (how === 'down' && (kk === 'rsk' || kk === 'end')) stop();
    key(kk, how);
  };
  return r;
}
