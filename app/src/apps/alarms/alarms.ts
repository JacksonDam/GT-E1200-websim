import { W, type Gfx } from '../../gfx/fb';
import { currentLang, str, sstr } from '../../gfx/res';
import { Font, glyph, text, width } from '../../gfx/text';
import { after, at, cancel, onWallSet, time, wall } from '../../system/clock';
import { changed, keep } from '../../model/persist';
import { sound } from '../../sound';
import { soundIds, soundInfo } from '../../sound/streams';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, softKeys } from '../../mmi/ui';
import { T, theme } from '../../mmi/theme';
import { K } from '../../mmi/chrome';
import { activity, callHooks, isWaking, litStep, minuteCfg, removeLock, stopLight, wakeAt } from '../../mmi/system';
import { network } from '../../model/network';
import { alarmHooks, alarmPowerOff, power } from '../../mmi/power';
import { statusHooks } from '../../mmi/status';
import { CheckList, ListScreen, RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { dimBelow, ICON, Popup, POPUP_KEY } from '../../mmi/screens/popup';
import { TabList, type TabBody } from '../../mmi/screens/tabs';
import { BoxField, EntryField, FormScreen, label, PickerField, type FormField } from '../../mmi/screens/form';
import { settings } from '../settings/store';
import { Idle } from '../../mmi/screens/idle';

/**
 * Alarms (main menu 8), as the firmware does them on e1200-hle (refs/hle/alarms-*): five alarms,
 * each a form; the ringing popup with Confirm and Snooze; the alarm's sound and vibrator. Kept
 * in the phone's flash (model/persist.ts `e1200.nor`).
 *
 * - The list: "Alarms", five rows: the alarm clock icon (2aa1a4 on, 2aa256 crossed off) at
 *   (2, row + 2) and "Alarm" until the alarm is first saved, then its time; Select / Back. It
 *   opens on the first alarm; digits do nothing.
 * - The form ("Alarm", Save / Cancel; OK on a picker or the time saves too): Alarm activation
 *   (Off / On), Alarm time (HH:MM typed: an hour past 23 is 23, minutes past 59 are 59, and the
 *   part stays to be typed again; left / right move between the parts), Repeat (Once only,
 *   Weekly, Daily; Weekly adds Alarm day: the week's letters, the chosen days boxed, OK opens
 *   their checkbox list), Alarm type and Alarm tone (value boxes: OK opens the list, the left key
 *   reads Options: Change, Save), Alarm volume (seven bars and the level, 1-7, no arrows),
 *   Snooze duration (5, 10, 15, 30 mins, Off), Snooze repeat (1, 2, 3, 5, 10 times; greyed with
 *   no snooze), Auto power-up (On / Off). Save writes it (the list 500.3 ms after the key, no
 *   popup).
 * - Ringing (at the minute, on any screen): the popup "Alarm" (a grey band), the clock icon, the
 *   alarm's time and, once the minute has moved on, "Now 10:14"; Confirm / Snooze. It sounds for
 *   a minute, then falls silent with the popup left up; it rings again a snooze later, as many
 *   times in all as Snooze repeat says. Snooze (or End, which also goes home) waits for the next;
 *   Confirm ends it, and a Once only alarm turns itself off.
 */

export interface Alarm {
  /** saved at least once: the list shows the time */
  set: boolean;
  on: boolean;
  h: number;
  m: number;
  /** 0 Once only, 1 Weekly, 2 Daily */
  repeat: number;
  /** Monday first */
  days: boolean[];
  /** 0 Melody, 1 Vibration, 2 Melody and vibration */
  type: number;
  /** 'alarm' or a melody's sound id */
  tone: string;
  volume: number;
  /** index in SNOOZE (3, 5, 10, 15, 30 mins, Off) */
  snooze: number;
  /** index in REPEATS (1, 2, 3, 5, 10 times) */
  repeats: number;
  powerUp: boolean;
}

/** 3, 5, 10, 15, 30 mins, Off (alarms-form: 5 -> 10 -> 15 -> 30 -> Off; alarms-theme-skyline:
 *  5 <- 3); where Off goes round to is not seen */
const SNOOZE_MIN = [3, 5, 10, 15, 30, 0];
const SNOOZE_TEXT = [393, 22, 14, 16, 19, 45];
const SNOOZE_OFF = 5;
const REPEATS = [1, 2, 3, 5, 10];
const REPEAT_TEXT = [17, 18, 20, 21, 15];
/** Monday first: the day names (Alarm day's list) and the letters (as the Calendar's) */
const DAY_NAME = [48, 53, 54, 52, 47, 50, 51];
const DAY_LETTER = [304, 312, 313, 311, 302, 308, 310];
/** Melody, Vibration, Melody and vibration (the type list's order) */
const TYPE_TEXT = [36, 38, 37];

const fresh = (): Alarm => ({ set: false, on: false, h: 0, m: 0, repeat: 0, days: [false, false, false, false, false, false, false],
  type: 0, tone: 'alarm', volume: 4, snooze: 1, repeats: 2, powerUp: true });

export const alarms: Alarm[] = [fresh(), fresh(), fresh(), fresh(), fresh()];
keep('nor', 'alarms', (v) => (v as Alarm[]).forEach((a, i) => Object.assign(alarms[i], a)), () => alarms);

/** the status bar's alarm clock at (78, 0) while an alarm is on (alarms-time/18-idle) */
statusHooks.alarm = () => alarms.some((a) => a.on);

const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
/** a time as the Time format shows it: 24 hours, or 12 with "AM" (the list) or "am" (the ringing
 *  popup) after it (alarms-formats: "10:09AM", "10:09am", "Now 10:10am") */
function clock(h: number, m: number, lower = false): string {
  if (!settings.hours12) return hhmm(h, m);
  const s = h < 12 ? 'AM' : 'PM';
  return hhmm(h % 12 || 12, m) + (lower ? s.toLowerCase() : s);
}

/** the nine melodies of /a/sounds/default by file name, as the tone list sorts them */
function melodies(): string[] {
  return soundIds().filter((id) => soundInfo(id)?.name.endsWith('.mid'))
    .sort((a, b) => (soundInfo(a)!.name < soundInfo(b)!.name ? -1 : 1));
}
const toneName = (t: string) => (t === 'alarm' ? str(23) : soundInfo(t)?.name ?? t);

// ---- the list

class AlarmList extends ListScreen {
  constructor() {
    // opening 11.4 ms after the menu's digit frame (alarms-list open), a move 7.7, back 10.7
    super(str(29), [], (i) => phone.push(alarmForm(i)), { mark: 'none', lag: { enter: 11.4, update: 7.7, resume: 10.7 } });
    this.refresh();
  }

  refresh() {
    this.rows = alarms.map((a) => ({ text: a.set ? clock(a.h, a.m) : str(23), icon: a.on ? 'cla/2aa1a4' : 'cla/2aa256' }));
  }

  resume() {
    this.refresh();
    super.resume();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (k.length === 1) return;   // digits do nothing (alarms-list/06-digit)
    super.key(k, how);
  }
}

/** kept for the session: it opens on the row last highlighted (alarms-days/15-end-list: on
 *  alarm 2, the one saved last, minutes later), as the firmware's lists do */
let list: AlarmList | null = null;
export function alarmList(): ListScreen {
  if (list) list.refresh();
  return (list ??= new AlarmList());
}

// ---- the form's own fields

/** Alarm time: digits as the forms' entry fields, but an hour past 23 or minutes past 59 become
 *  23 or 59 and the part stays to be typed again (alarms-time: 2 9 is 23, 7 7 is 23); left and
 *  right move between the parts (alarms-form/31-34) */
class TimeField extends EntryField {
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return false;
    // 12 hours: AM / PM a part after the minutes (form.ts AmPm; alarms-ampm)
    if (this.ampmKey(k)) return true;
    if (k === 'left' || k === 'right') {
      this.blur();
      this.part = Math.max(0, Math.min(this.format.ampm ? 2 : 1, this.part + (k === 'right' ? 1 : -1)));
      phone.invalidate();
      return true;
    }
    if (k.length !== 1 || k < '0' || k > '9') return false;
    this.typed += k;
    if (this.typed.length === 2) {
      const max = this.part === 0 ? (this.format.left ? 12 : 23) : 59, v = +this.typed;
      this.typed = '';
      if (v > max) this.values[this.part] = max;
      else if (v === 0 && this.part === 0 && this.format.left) this.values[0] = 12;
      else {
        this.values[this.part] = v;
        // the minutes typed in full move onto AM / PM (alarms-ampm/05-m09)
        if (this.part === 0 || this.format.ampm) this.part++;
      }
    }
    this.changed?.();
    phone.invalidate();
    return true;
  }
}

/** Alarm volume (alarms-form/06-volume, 07-snooze): seven bars 11 px wide at x 6 + 14k, 2 + 2k
 *  tall, standing on the value line's row 14; filled to the level, the rest outlined, in the
 *  text's colour (on the highlight: its text's), round a colour of their own (VOL_IN); the
 *  level in bold 16 px at x 110. Left / right change it, 1-7, stopping at the ends. */
/** the empty bars' inside, by theme (Ocean, Skyline, Emerald), unfocused and focused
 *  (alarms-form, alarms-theme-skyline, -emerald: 09-volume, 10-snooze) */
const VOL_IN = [0x004e, 0xf7be, 0x0224], VOL_IN_HI = [0xf7be, 0x045f, 0xbfa0];

class VolumeField implements FormField {
  lines = 2;
  constructor(public label: string, public level: number) {}

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
    const y = top + 19, ink = on ? C.hiText : C.text;
    for (let k = 0; k < 7; k++) {
      const h = 2 + 2 * k, x = 6 + 14 * k, by = y + 15 - h;
      if (k < this.level) g.fill(x, by, 11, h, ink);
      else {
        g.rect(x, by, 11, h, ink);
        g.fill(x + 1, by + 1, 9, h - 2, (on ? VOL_IN_HI : VOL_IN)[theme()] ?? T.bg);
      }
    }
    text(g, Font.F16B, String(this.level), 110, y, ink);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down' || (k !== 'left' && k !== 'right')) return false;
    const l = Math.max(1, Math.min(7, this.level + (k === 'right' ? 1 : -1)));
    if (l !== this.level) {
      this.level = l;
      phone.invalidate();
    }
    return true;
  }
}

/** Alarm day (alarms-day): the week's letters in bold 16 px in 16 x 16 cells at x 2 + 17k, the
 *  chosen days boxed (a white outline; focused, 0x3186 round 0x94B2 with the letter black); the
 *  left key reads Options, a centre icon (26a84e) beside it; OK opens the days' list. */
/** a chosen day's box on the focused row, by theme: its edge and inside (alarms-day/02-day,
 *  alarms-theme-skyline, -emerald 06-day) */
const DAY_EDGE = [0x3186, 0x00c6, 0x2180], DAY_BOX = [0x94b2, 0x0292, 0x74a0];

class DayField implements FormField {
  lines = 2;
  lsk = sstr(5);
  constructor(public days: boolean[], public open: () => void, public options: () => void) {}

  paint(g: Gfx, top: number, on: boolean) {
    // the label bold while focused (alarms-day/02-day), as no other field's
    text(g, on ? Font.F16B : Font.F16, str(31), 5, top + 1, on ? C.hiText : C.text);
    const y = top + 19;
    for (let d = 0; d < 7; d++) {
      const x = 2 + 17 * d, s = str(DAY_LETTER[d]), [ink0, inkW] = ink(Font.F16B, s);
      if (this.days[d]) {
        if (on) {
          g.rect(x, y, 16, 16, DAY_EDGE[theme()] ?? DAY_EDGE[0]);
          g.fill(x + 1, y + 1, 14, 14, DAY_BOX[theme()] ?? DAY_BOX[0]);
        } else g.rect(x, y, 16, 16, C.hi);
      }
      // the letter's ink centred in its cell (alarms-day/01-weekly: W's ink at 39, T's at 23)
      text(g, Font.F16B, s, x + ((16 - inkW) >> 1) - ink0, y, on ? C.hiText : C.text);
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return false;
    if (k === 'ok') this.open();
    else if (k === 'lsk') this.options();
    else return false;
    return true;
  }
}

/** where a text's ink starts against its pen and how wide it is */
function ink(f: Font, s: string): [number, number] {
  let x = 0, lo = Infinity, hi = -1;
  for (const ch of s) {
    const gl = glyph(f, ch.codePointAt(0)!);
    if (!gl) continue;
    for (let c = 0; c < gl[0]; c++) if (gl[1 + c]) {
      lo = Math.min(lo, x + c);
      hi = Math.max(hi, x + c);
    }
    x += gl[0];
  }
  return hi < 0 ? [0, 0] : [lo, hi - lo + 1];
}

/** a value box whose left key reads Options (Change, Save) and whose OK changes it */
class OptionsBox extends BoxField {
  lsk = sstr(5);
  constructor(label: string, value: () => string, open: () => void, public options: () => void) {
    super(label, value, open);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return false;
    if (k === 'ok') this.open?.();
    else if (k === 'lsk') this.options();
    else return false;
    return true;
  }
}

// ---- the form

/** Save: the list 500.3 ms after the key (alarms-time save), its own 10.7 included */
const SAVE_MS = 500.3 - 10.7;

function alarmForm(i: number): FormScreen {
  const a = alarms[i], now = wall();
  const d: Alarm = { ...a, days: a.days.slice() };
  if (!a.set) {
    d.h = now.getHours();
    d.m = now.getMinutes();
  }
  const today = (now.getDay() + 6) % 7;
  let form: FormScreen;
  const save = () => {
    time.blur?.();
    Object.assign(a, d, { set: true, on: act.index === 1, h: hour(), m: time.values[1], repeat: rep.index,
      volume: vol.level, snooze: snooze.index, repeats: reps.index, powerUp: power.index === 0, days: d.days.slice() });
    changed();
    after(SAVE_MS, () => {
      if (phone.stack.includes(form)) {
        while (phone.top !== form) phone.pop();
        phone.pop(form);
      }
    });
  };
  const options = () => {
    const o: OptionsPopup = new OptionsPopup([{ text: sstr(41) }, { text: str(62) }], ([j]) => {
      phone.pop(o);
      if (j === 0) (form.field as OptionsBox | DayField).open?.();
      else save();
    });
    phone.push(o);
  };
  const act = new PickerField(str(30), [str(45), str(46)], a.on ? 1 : 0);
  // 12 hours: the hour 1-12 and " AM" / " PM" after it, the value at x 13 (alarms-formats/02-form);
  // an hour of 00 or past 12 gives 12 and stays; AM / PM is a part of its own after the minutes
  // (alarms-ampm)
  const h12 = settings.hours12;
  let pm = d.h >= 12;
  const time = new TimeField(str(32), {
    parts: [[2, ':'], [2, '']],
    ...(h12 ? { left: true, suffix: () => (pm ? ' PM' : ' AM'), ampm: { pm: () => pm, set: (v: boolean) => (pm = v) } } : {}),
  }, [h12 ? d.h % 12 || 12 : d.h, d.m]);
  const hour = () => (h12 ? (time.values[0] % 12) + (pm ? 12 : 0) : time.values[0]);
  const day = new DayField(d.days, () => {
    // the days' list: Monday-Sunday, OK / tick / Back (alarms-day/03-days)
    const c: CheckList = new CheckList(str(31), DAY_NAME.map(str), d.days.slice(), sstr(4), (ticked) => {
      if (!ticked.some(Boolean)) {
        // "No day selected" (string 67): NOT ESTABLISHED, not seen
        return phone.push(new Popup(ICON.alert, [str(67)]));
      }
      d.days.splice(0, 7, ...ticked);
      phone.pop(c);
    });
    c.keys = [sstr(4), sstr(1)];
    c.lag = { enter: 14.0, update: 7.3, resume: 17.0 };
    phone.push(c);
  }, options);
  const rep = new PickerField(str(56), [str(49), str(60), str(41)], a.repeat, (r) => {
    const at = form.fields.indexOf(day);
    if (r === 1 && at < 0) {
      // Weekly: the day row, today chosen (alarms-day/01-weekly; again after Daily and Once only)
      d.days.fill(false);
      d.days[today] = true;
      form.fields.splice(form.fields.indexOf(rep) + 1, 0, day);
    } else if (r !== 1 && at >= 0) form.fields.splice(at, 1);
    else return;
    // the form made again with the day row in or out: Repeat at the top (alarms-day/01-weekly,
    // 12-daily)
    form.topLine = Math.min(form.fields.indexOf(rep) * 2, form.lines - 5);
    phone.invalidate(15.4);   // alarms-day weekly
  });
  const type = new OptionsBox(str(1113), () => str(TYPE_TEXT[d.type]), () => {
    // Alarm type: a radio list, OK / Back, on the type chosen (alarms-type/04-types)
    // OK marks the row (+6.0 ms), then the form (+22.4: alarms-type chosen)
    const r: RadioList = new RadioList(str(1113), TYPE_TEXT.map(str), d.type, (j) => {
      d.type = j;
      r.chosen = j;
      phone.invalidate(6.0);
      after(22.4 - 16.1, () => phone.pop(r));
    }, { keys: [sstr(4), sstr(1)], lag: { enter: 7.7, update: 6.5, resume: 16.1 } });
    phone.push(r);
  }, options);
  const tone = new OptionsBox(str(33), () => toneName(d.tone), () => phone.push(toneList(d)), options);
  const vol = new VolumeField(str(34), a.volume);
  // a Snooze repeat change draws the form again from the start of the field at its top (refs/hle/
  // alarms-scroll/03-reps-r); Snooze duration's does not (alarms-theme-skyline/11-snooze-off), nor
  // Auto power-up's (alarms-form/35-act-on)
  const snooze = new PickerField(str(1161), SNOOZE_TEXT.map(str), a.snooze);
  const reps = new PickerField(str(1162), REPEAT_TEXT.map(str), a.repeats, () => form.snapTop(), () => snooze.index === SNOOZE_OFF);
  const power = new PickerField(str(40), [str(46), str(45)], a.powerUp ? 0 : 1);
  const fields: FormField[] = [act, time, rep, ...(a.repeat === 1 ? [day] : []), type, tone, vol, snooze, reps, power];
  form = new FormScreen(str(23), fields, { save, back: () => phone.pop(form), lag: { enter: 17.0, update: 12.4, resume: 16.1 } });
  // the day field's centre icon beside Options (alarms-day/02-day)
  const paint = form.paint.bind(form);
  form.paint = (g: Gfx) => {
    paint(g);
    if (form.field === day) blitMask(g, 'cla/26a84e', 56, 113, K.tick);
  };
  return form;
}

/** Alarm tone: two tabs of radio lists, "Default alarm" (Alarm) and "Default melodies" (the nine
 *  files); Select / Back; moving onto a melody plays it (alarms-tone) */
function toneList(d: Alarm): TabList {
  const mel = melodies();
  const lists = [['alarm'], mel];
  const body = (t: number): TabBody => {
    const ids = lists[t];
    const r = new RadioList('', ids.map(toneName), ids.indexOf(d.tone), () => undefined, { keys: [sstr(7), sstr(1)] });
    r.sel = Math.max(0, ids.indexOf(d.tone));
    return {
      keys: [sstr(7), sstr(1)],
      paint: (g) => r.paintRows(g),
      key: (k, how) => {
        if (how !== 'down') return;
        if (k === 'up' || k === 'down') {
          if (ids.length < 2) return;
          r.moveTo((r.sel + (k === 'down' ? 1 : ids.length - 1)) % ids.length);
          // the melody under the cursor, asked for 374 ms after the key
          if (t === 1) sound.play(ids[r.sel], { lag: 374 });
        } else if (k === 'lsk' || k === 'ok') {
          // Select marks the row (+12.4 ms), then the form (+31.4: alarms-tone chosen)
          d.tone = ids[r.sel];
          r.chosen = r.sel;
          sound.stop();
          phone.invalidate(12.4);
          after(31.4 - 16.1, () => phone.pop(tabs));
        }
      },
    };
  };
  let bodies = [body(0), body(1)];
  const tabs = new TabList([{ title: str(42), body: () => bodies[0] }, { title: str(43), body: () => bodies[1] }],
    d.tone === 'alarm' ? 0 : 1, () => sound.stop());
  tabs.lag = { enter: 7.4, update: 14.3, resume: 12.4 };
  // another tab starts again on its chosen row, or its first (alarms-tone/06-melodies-u)
  const key = tabs.key.bind(tabs);
  tabs.key = (k, how) => {
    if (how === 'down' && (k === 'left' || k === 'right')) bodies = [body(0), body(1)];
    key(k, how);
  };
  return tabs;
}

// ---- ringing

/**
 * The ringing popup (alarms-ring/03-ring-5s, alarms-snooze/03-ring2): with n lines, a white box
 * from P = 112 - 57 - 16 (n - 1) down to the soft keys, under a white row and a 0x9536 band of
 * 19 rows with "Alarm" in bold 16 px black centred; the clock icon (mask 26b00a, tinted
 * C.popupIcon) at (54, P + 5); the alarm's time in bold 16 px, and "Now 10:14" in regular 16 px
 * once the minute is another, centred, 16 rows apart from P + 28; Confirm / Snooze.
 */
class RingPopup implements Screen {
  overlay = true;
  /** the game under it pauses (it pauses for any screen it did not open: wave 3A) and its music
   *  ends 85.5 ms after */
  focusStop = 85.5;
  /** its frame after the screen below's own drawing time (alarms-over: over the list 286.2 ms
   *  after the minute; over the idle screen 313.9) */
  lag = { enter: 0, update: 12.4 };
  constructor(public ring: Ringing) {}

  /** the time it shows as "Now": set when it is drawn for a ring and at each minute (309.3 ms
   *  after it: alarms-stop), not at the idle screen's own minute */
  now = '';

  lines(): string[] {
    const a = this.ring.alarm, t = clock(a.h, a.m, true);
    return this.now === t || !this.now ? [t] : [t, `${str(66)} ${this.now}`];
  }

  /** the wall clock's minute now, for "Now" */
  tickNow() {
    const w = wall();
    this.now = clock(w.getHours(), w.getMinutes(), true);
  }

  top(): number {
    return 112 - 57 - 16 * (this.lines().length - 1);
  }

  region(): [number, number] {
    return [this.top() - 20, 128];
  }

  /** the screen below as first drawn under it: the firmware does not draw it again while the
   *  popup is up (alarms-stop/02-ring-63s: the idle screen's 10:09 under "Now 10:10") */
  under: Uint16Array | null = null;

  paint(g: Gfx) {
    if (this.under) g.px.set(this.under);
    else {
      dimBelow(g, this);
      this.under = g.px.slice();
    }
    const P = this.top();
    g.fill(0, P - 20, W, 1, C.white);
    g.fill(0, P - 19, W, 19, T.band);
    const t = str(23);
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, P - 18, C.black);
    g.fill(0, P, W, 112 - P, C.white);
    blitMask(g, 'cla/26b00a', 54, P + 5, C.popupIcon);
    this.lines().forEach((s, i) => {
      const f = i ? Font.F16 : Font.F16B;
      text(g, f, s, (W - width(f, s)) >> 1, P + 28 + 16 * i, C.black);
    });
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    softKeys(g, sstr(27), sstr(39), POPUP_KEY);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (this.ring.boot) return this.ring.bootKey(k, how);
    if (how !== 'down') return;
    // no key tones over a ringing alarm (alarms-ring ring, alarms-snooze end)
    sound.cancelKeyTone();
    if (k === 'lsk') this.ring.confirm();
    else if (k === 'rsk') this.ring.snooze();
    else if (k === 'end') {
      // in a call End is the popup's alone: the call goes on (wave 3A, refs/hle/int-alarm-call)
      const inCall = network.calls.length > 0;
      this.ring.snooze();
      if (!inCall) phone.home();
    }
  }
}

/** a ring of alarm `i`, from its first minute to Confirm or the last repeat */
class Ringing {
  popup = new RingPopup(this);
  /** rings so far, and the timers of the next ring and of this ring's end */
  count = 0;
  private next = 0;
  private end = 0;
  sounding = false;
  /** the popup was left up by a ring that ended by itself */
  left = false;
  readonly first: number;

  /** the ring that switched the phone on (mmi/power.ts alarmHooks): its keys switch it off */
  boot = false;
  /** the popup came over the locked keypad's large clock (it gives way to the idle screen) */
  overLock = false;
  /** it rang over the idle screen (its sound then starts later) */
  overIdle = true;
  private beepTimer = 0;

  /** the alarm's alert in a call: a pair of beeps at t, and again every CALL_BEEP.every */
  private callBeeps(t: number) {
    sound.beep(t - CALL_BEEP.ahead, 1046, 0x0980, CALL_BEEP.frames);
    sound.beep(t + CALL_BEEP.second - CALL_BEEP.ahead, 1046, 0x0980, CALL_BEEP.frames);
    this.beepTimer = at(t + CALL_BEEP.every - CALL_BEEP.ahead, () => this.sounding && this.callBeeps(t + CALL_BEEP.every));
  }
  /** the wall time (ms) of the next ring (a snooze), or null: what the RTC is armed with when
   *  the phone switches off */
  nextAt: number | null = null;

  constructor(public i: number) {
    this.first = minuteOfDay(wall());
  }

  get alarm(): Alarm {
    return alarms[this.i];
  }

  /** a ring, at the minute (t0 = now) */
  start() {
    const a = this.alarm, t0 = time();
    this.count++;
    // the last ring of a Once only alarm turns it off at once (Confirm then writes nothing:
    // alarms-snooze confirm 62.7 ms, against 198.3 on a first ring)
    if (a.repeat === 0 && (this.count >= REPEATS[a.repeats] || SNOOZE_MIN[a.snooze] === 0) && a.on) {
      // written once the popup is up: the status bar under it still shows the alarm
      // (alarms-snooze/06-ring3)
      after(1300, () => {
        a.on = false;
        changed();
      });
    }
    const inCall = network.calls.length > 0;
    // NOT ESTABLISHED: the sound's start over the large clock and asleep (the idle screen's used)
    this.overIdle = phone.top instanceof Idle || phone.locked || phone.lcd !== 'on';
    // locked and lit (wave 3A, refs/hle/int-alarm-locked): the keypad unlocks, but the popup
    // comes over the large clock, which is drawn again with the new minute only at +803.1 (its
    // minute's own redraw does not come), the popup at +941.6; the idle screen when it goes
    this.overLock = phone.locked && phone.lcd === 'on' && !isWaking();
    // else a locked keypad unlocks: the popup comes over the idle screen, not the large clock
    // (asleep: alarms-snooze/03-ring2, alarms-tone/11-ring)
    if (phone.locked) {
      phone.locked = false;
      if (!this.overLock) removeLock();
    }
    const pl = currentLang() === 'pl';
    if (this.overLock) {
      minuteCfg.skip = true;
      after(803.1, () => phone.invalidate(0));
      after(pl ? PL_RING.lock : 941.6, () => this.show(0));
    } else if (phone.lcd !== 'on' || isWaking()) {
      // asleep: the panel on 490 ms after the minute, the popup at +581.6, the light at +600
      // (alarms-snooze ring2); with the last ring's popup still up the panel on at +930, the
      // popup at +1015.4, the light at +1040 (alarms-timeout ring2)
      // (in Polish, the popup left up: on at +470, the popup at +553.9, the light at +580: PL_RING)
      const [on, pop] = this.left ? (pl ? [PL_RING.leftOn, PL_RING.leftPop] : [930, 1015.4]) : [490, 581.6];
      wakeAt(t0 + on, 110, Infinity);
      after(pop, () => this.show(0));
    } else if (inCall) {
      // in a call (wave 3A, refs/hle/int-alarm-call, -off): the popup over the call screen at
      // +286.2 with Settings' Alerts during calls On, +444.3 with it Off, and the light (held,
      // the call's own timer stopped) 3.8 / 6 ms after it
      callHooks.hold?.();
      const pop = pl ? (settings.calls.alertsInCall ? PL_RING.callOn : PL_RING.callOff)
        : settings.calls.alertsInCall ? 286.2 : 444.3;
      after(pop, () => this.show(0));
      after(pop + (pop > 400 ? 6 : 3.8), () => phone.setLight(litStep()));
    } else {
      // the popup's frame at +286.2 over any screen but the idle screen, which draws itself again
      // first: +313.9 (alarms-over, alarms-ring; wave 3A: the Calendar, Memo's editor, the game)
      const idle = phone.top instanceof Idle;
      // in Polish (PL_RING): over the idle screen 452.8 ms later, over another screen 453.9, over
      // the game 158.3 (the idle screen's own redraw comes the same 44.2 ms before the popup)
      const late = !pl ? 0 : idle ? PL_RING.idle : (phone.top as { isGame?: boolean } | undefined)?.isGame ? PL_RING.game : PL_RING.screen;
      after((idle ? 269.7 : 286.2) + late, () => this.show(idle ? undefined : 0));
      // until the popup the MMI waits for the flash: keys wait for it (phone.busy)
      if (late) phone.busy(time() + (idle ? 269.7 : 286.2) + late);
      // the screen under it loses the focus well before the popup is drawn: the game's tick due
      // 152 ms after the minute is not drawn, its music ends at +235.5 (refs/hle/int-alarm-game)
      if (!idle) after(COVER, () => phone.top?.coveredBy?.(this.popup));
      after(320 + late, () => phone.setLight(litStep()));
    }
    stopLight();
    this.sounding = true;
    // the sound's mode switch 1315.4 ms after the minute; the vibrator 1300
    // (a melody's 23.1 ms sooner: alarms-tone ring). In a call no melody: with Alerts during
    // calls On two beeps of 1046 Hz at the in-call level (0x0980), 36 frames each, 281.5 ms
    // apart, from +1352.3 and again every 10020.1 ms (probe acall: 20 s); Off, nothing. NOT
    // ESTABLISHED: the vibration types in a call (no vibrator here)
    if (inCall) {
      if (settings.calls.alertsInCall) this.callBeeps(t0 + CALL_BEEP.first);
    } else {
      // over a screen other than the idle screen 41.6 ms sooner (wave 3A, refs/hle/int-alarm-memo,
      // -game: both 41.6)
      const early = this.overIdle ? 0 : 41.6;
      if (a.type !== 1) sound.play(a.tone, { loop: true, start: t0 - early + (a.tone === 'alarm' ? 1315.39 : 1292.3) });
      if (a.type !== 0) after(1300, () => this.sounding && sound.vibrator(true));
    }
    // a minute on it falls silent, the popup left up showing "Now" (alarms-stop: 60309.3 ms)
    // the sound's last frame 65 ms after the popup's (alarms-stop stop: 60374.2)
    this.end = after(60309.3, () => this.silence(true, 57));
    const snooze = SNOOZE_MIN[a.snooze];
    this.nextAt = null;
    if (snooze && this.count < REPEATS[a.repeats]) {
      this.nextAt = minuteStart(wall()) + snooze * 60000;
      this.next = after(snooze * 60000, () => this.start());
    }
  }

  /**
   * The ring that switched the phone on (wave 3A; refs/hle/int-alarm-poweron*): the popup over
   * black with no "Now" until the minute has moved on (10:14's shows "Now 10:14"), drawn once and
   * never again (no "Now" at the next minute); its light held at the logo's step (power.ts). Its
   * sound's first sample 862.8 ms after the popup's frame (refs int-alarm-poweron ring, probe
   * ap-precise). Left alone, the sound ends 59940.8 ms after the frame and the power is cut at
   * +60494.6 (probe ap-timeout2, 1 ms polls), the next ring (a snooze) still armed.
   */
  startBoot(due: number) {
    const a = this.alarm, p = time();
    this.boot = true;
    this.count++;
    if (a.repeat === 0 && (this.count >= REPEATS[a.repeats] || SNOOZE_MIN[a.snooze] === 0) && a.on) {
      a.on = false;
      changed();
    }
    this.popup.under = null;
    this.popup.tickNow();
    this.left = false;
    this.popup.lag = { enter: 0, update: 12.4 };
    phone.push(this.popup);
    this.sounding = true;
    if (a.type !== 1) sound.play(a.tone, { loop: true, start: p + BOOT.sound - (a.tone === 'alarm' ? 0 : 23.1) });
    // the vibration types: NOT ESTABLISHED at this start (as a ring's: 15.4 ms before its sound)
    if (a.type !== 0) after(BOOT.sound - 15.4, () => this.sounding && sound.vibrator(true));
    this.end = after(BOOT.silent, () => {
      this.silence(false, BOOT.stopIn);
      alarmPowerOff(p + BOOT.cut);
    });
    const snooze = SNOOZE_MIN[a.snooze];
    this.nextAt = snooze && this.count < REPEATS[a.repeats] ? due + snooze * 60000 : null;
  }

  /** A key on the ring that switched the phone on: Confirm (the left soft key's press, OK's
   *  release) or Snooze (any other key: on its press, Up and Down on their release); either
   *  switches the phone off, the sound stopped (its last sample 106.2 ms after Confirm, 82.1 after
   *  Snooze: refs int-alarm-poweron ring, -snooze snooze; one recording each), the power cut 644.5 ms
   *  (Confirm, which writes the alarm) or 626.5 ms (Snooze) after it (refs int-alarm-poweron
   *  Confirm 644; -snooze Snooze 628, End 622, OK 640 after its release; -timeout a digit 628;
   *  probes ap-*: 625-628 and 643-646). */
  bootKey(k: Key, how: 'down' | 'up' | 'long') {
    if (!this.sounding && !this.left) return;
    const late = k === 'ok' || k === 'up' || k === 'down';
    if (how !== (late ? 'up' : 'down')) return;
    const confirm = k === 'lsk' || k === 'ok';
    cancel(this.end);
    this.silence(false, confirm ? BOOT.confirmStop : BOOT.snoozeStop);
    if (confirm) {
      const a = this.alarm;
      if (a.repeat === 0 && a.on) {
        a.on = false;
        changed();
      }
      this.nextAt = null;
      this.done();
    } else if (this.nextAt === null) this.done();
    alarmPowerOff(time() + (confirm ? BOOT.confirmCut : BOOT.snoozeCut));
  }

  /** the phone switched off: the ring's timers stop (the RTC keeps `nextAt`) */
  suspend() {
    cancel(this.next);
    cancel(this.end);
    this.next = 0;
    if (this.sounding) {
      sound.stop();
      sound.vibrator(false);
    }
    this.sounding = false;
    this.left = false;
  }

  private show(lag?: number) {
    // still up from the last ring (even through the panel's sleep): drawn again over the same
    // picture (alarms-timeout/02-ring2)
    if (phone.stack.includes(this.popup)) phone.pop(this.popup);
    if (!this.left) this.popup.under = null;
    this.popup.tickNow();
    this.left = false;
    const below = phone.top;
    this.popup.lag = { enter: lag ?? below?.lag?.update ?? 12.4, update: 12.4 };
    phone.push(this.popup);
  }

  /** the sound stopped (`stopIn` ms from now: the stop asked for after the key's own work) */
  private silence(timeout = false, stopIn = 0) {
    if (!this.sounding) return;
    this.sounding = false;
    cancel(this.end);
    cancel(this.beepTimer);
    // a ring snoozed before its sound began never sounds (alarms-snooze snooze: 0.5 s in)
    sound.cancelPending();
    sound.stop({ start: time() + stopIn });
    sound.vibrator(false);
    if (timeout) {
      this.left = true;
      this.popup.tickNow();
      phone.invalidate(0);
      activity();
    }
  }

  /** Snooze (or End): silent, the popup gone; the next ring stays due */
  snooze() {
    this.left = false;
    // the sound's last frame 94.5 ms after the key (alarms-snooze end)
    this.silence(false, 88);
    phone.pop(this.popup, backLag(this.popup));
    if (this.overLock) removeLock();
    this.overLock = false;
    if (!this.next) this.done();
  }

  /** Confirm: the ring is over; a Once only alarm turns itself off (the write: its screen
   *  198.3 ms after the key, 62.7 when there is nothing to write) */
  confirm() {
    const a = this.alarm, write = a.repeat === 0 && a.on;
    this.left = false;
    // the stop as on e1200-hle: 213.8-220.2 ms after the key (alarms-ring ring)
    this.silence(false, 219);
    cancel(this.next);
    this.next = 0;
    if (write) {
      a.on = false;
      changed();
    }
    const over = this.overLock;
    this.overLock = false;
    after(write ? 198.3 - 44.2 : 62.7 - 44.2, () => {
      phone.pop(this.popup, backLag(this.popup));
      if (over) removeLock();
    });
    this.done();
  }

  private done() {
    if (ringing === this) ringing = null;
  }
}

let ringing: Ringing | null = null;

const minuteOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
/** the wall time (ms) of the minute `d` is in */
/** The screen under the popup frames again 2.2 ms later than after a call (wave 3A: the Calendar
 *  6.2 ms after Confirm's 154.1, refs/hle/int-alarm-calendar; Memo's editor 11.0 after Snooze,
 *  int-alarm-memo); a screen without a measured `backLag` its own resume time. */
function backLag(p: Screen): number | undefined {
  const b = phone.below(p)?.backLag;
  return b === undefined ? undefined : b + 2.2;
}

/** the screen under a ringing alarm loses the focus this long after the minute (Ringing.start) */
const COVER = 150;

/**
 * A ring on a phone in Polish (wave 3D: the SIM's language; refs/hle-pl). The ring writes the
 * flash, and the Polish start has written one settings block more (mmi/power.ts), so the flash's
 * journal cleans up other sectors here first (e1200-hle E1200_TRACE_FLASH: three sector erases
 * before the popup against one after it in English): the popup comes later. Measured after the
 * flows' one alarm save from a fresh phone, as the English times are (flash-bound
 * times hold for the history they were measured on): over the idle screen +452.8 ms (alarms-ring,
 * -snooze, -type: 766.7), over another screen +453.9 (alarms-over, int-alarm-memo, -calendar:
 * 740.1), over the game +158.3 (int-alarm-game: 444.5), over the locked large clock 1394.4
 * (int-alarm-locked), in a call 444.5 with Alerts during calls On and 286.2 with it Off (the
 * English times swapped; int-alarm-call, -off; their histories save that setting too); asleep
 * with the last ring's popup left up, the panel on at +470, the popup +553.9, the light +580
 * (alarms-timeout ring2; English 930, 1015.4, 1040). Until the popup the MMI waits (keys wait:
 * phone.busy). The sound and the vibrator are left at the English times (not recorded in Polish).
 * NOT MODELLED: the alarm's power-on after the first (int-alarm-poweron-snooze, -timeout:
 * mmi/power.ts ALARM_FIRST_PL).
 */
const PL_RING = { idle: 452.8, screen: 453.9, game: 158.3, lock: 1394.4, callOn: 444.5, callOff: 286.2, leftOn: 470, leftPop: 553.9 };

/** the alarm's alert in a call (above, Ringing.start) */
const CALL_BEEP = { first: 1352.3, second: 281.5, every: 10020.1, frames: 34, ahead: 4 };
const minuteStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()).getTime();

/** The ring that switched the phone on (wave 3A): times from its popup's frame (probes ap-*) */
const BOOT = {
  sound: 862.8 - 12.7, silent: 59940.8 - 57, stopIn: 50.3, cut: 60494.6, confirmStop: 94.7, snoozeStop: 75.1,
  confirmCut: 644.5, snoozeCut: 626.5,
};

/** The next time alarm `a` rings after `from` (wall ms), or null: Once only and Daily every day,
 *  Weekly on its days */
function nextRing(a: Alarm, from: number): number | null {
  const d = new Date(from);
  for (let day = 0; day < 8; day++) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, a.h, a.m).getTime();
    if (t <= from) continue;
    const wd = (new Date(t).getDay() + 6) % 7;
    if (a.repeat !== 1 || a.days[wd]) return t;
  }
  return null;
}

// The RTC alarm the firmware arms as the phone switches off (mmi/power.ts): the soonest of a
// ring's snooze and every alarm that is on with Auto power-up (refs/hle/int-alarm-poweron-off:
// Auto power-up Off, the phone stays off). NOT ESTABLISHED: whether a snooze is armed for an
// alarm whose Auto power-up is Off (not armed here).
alarmHooks.next = () => {
  const now = wall().getTime();
  let best: number | null = null;
  if (ringing?.nextAt != null && ringing.alarm.powerUp && ringing.nextAt > now) best = ringing.nextAt;
  for (const a of alarms) {
    if (!a.on || !a.powerUp) continue;
    const t = nextRing(a, now);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
};
alarmHooks.off = () => {
  if (ringing) {
    ringing.suspend();
    if (ringing.nextAt === null) ringing = null;
  }
};
alarmHooks.ring = (due) => {
  if (ringing?.nextAt === due) ringing.startBoot(due);
  else {
    const d = new Date(due);
    const i = alarms.findIndex((a) => due_(a, d));
    if (i < 0) return;
    ringing = new Ringing(i);
    ringing.startBoot(due);
  }
};

/** At every minute: an alarm on for this minute (and today, if Weekly) rings. */
function due_(a: Alarm, d: Date): boolean {
  if (!a.on || a.h !== d.getHours() || a.m !== d.getMinutes()) return false;
  return a.repeat !== 1 || a.days[(d.getDay() + 6) % 7];
}

let minute = 0;
function tick() {
  cancel(minute);
  const w = wall();
  const toNext = 60000 - (w.getSeconds() * 1000 + w.getMilliseconds());
  minute = after(toNext, () => {
    const d = wall();
    const i = power.state === 'on' ? alarms.findIndex((a) => due_(a, d)) : -1;
    if (i >= 0 && ringing?.i !== i) {
      ringing?.snooze();
      ringing = new Ringing(i);
      ringing.start();
    } else if (ringing && !ringing.boot && phone.stack.includes(ringing.popup)) {
      // the popup's "Now" follows the minute (alarms-stop: redrawn 309.3 ms after it)
      after(309.3, () => {
        const r = ringing;
        if (!r || phone.top !== r.popup) return;
        r.popup.tickNow();
        phone.invalidate(0);
      });
    }
    tick();
  });
}

tick();
onWallSet(() => tick());

/** For other screens: whether an alarm is sounding, and the popup's lag below an Idle. */
export function alarmRinging(): boolean {
  return !!ringing?.sounding;
}
