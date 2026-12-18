import { img, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, setWall, wall } from '../../system/clock';
import { W, type Gfx } from '../../gfx/fb';
import { phone, STEP_LIT } from '../../mmi/phone';
import { C } from '../../mmi/ui';
import { BoxField, EntryField, FormScreen, NoteField, PickerField, type EntryFormat } from '../../mmi/screens/form';
import { RadioList } from '../../mmi/screens/list';
import { ICON, Popup, POPUP_MS, Question, Wait, wrap } from '../../mmi/screens/popup';
import { Picker } from '../../mmi/screens/picker';
import { Slider } from '../../mmi/screens/slider';
import { WALLPAPERS } from '../../mmi/screens/idle';
import { settings } from './store';

/**
 * The Settings screens built on wave 1D's forms and fields (refs/hle/forms-*): Time and date,
 * Keypad light, Call time limit, LCD brightness, Wallpaper (Change password is in security.ts).
 * What a saved value changes elsewhere (the clock's format on the idle screen,
 * the light's level, the wallpaper) is the owning wave's; the values are kept in store.ts.
 */

/** "Save?" when a changed form is left with Cancel / Back (forms-timedate/15-cancel,
 *  forms-setting/10-cancel): Yes saves, No leaves; End leaves too (forms-timedate/17-idle is
 *  the Settings list, not the idle screen). */
function leave(form: FormScreen, changed: () => boolean, save: () => void) {
  if (!changed()) return phone.pop(form);
  phone.push(new Question([str(68)], save, () => phone.pop(form), () => phone.pop(form)));
}

// ---- Time and date

/** "am" and "pm" are not in the text tables (tools/fw/strings.py): as the form shows them after
 *  Time format is switched to 12 hours (forms-timedate/07-format-12); a form opened with 12 hours
 *  in force shows " AM" (the .cla's ASCII " AM" at 0x1B0228; settings-timedate-formats/04-form-
 *  again, probe fmt2) */
const AMPM = [' am', ' pm'], AMPM_OPEN = [' AM', ' PM'];

/** the entries' ranges: out of range typing gives the nearest end (form.ts EntryField) */
const daysIn = (m: number, y: number) => new Date(y, m, 0).getDate();
const TIME_RANGE = (twelve: () => boolean) => (p: number): [number, number] =>
  p === 0 ? (twelve() ? [1, 12] : [0, 23]) : [0, 59];
const DATE_RANGE = (ymd: () => boolean) => (p: number, v: number[]): [number, number] => {
  const [d, m, y] = ymd() ? [2, 1, 0] : [0, 1, 2];
  return p === y ? [1971, 2098] : p === m ? [1, 12] : p === d ? [1, daysIn(v[m], v[y])] : [0, 9999];
};

export function timeAndDate() {
  const now = wall();
  let h24 = now.getHours(), changed = false;
  const twelve = () => fmt.index === 1;
  let upper = settings.hours12;
  const timeFormat = (): EntryFormat => twelve()
    ? { parts: [[2, ':'], [2, '']], suffix: () => (upper ? AMPM_OPEN : AMPM)[h24 >= 12 ? 1 : 0], left: true, range: TIME_RANGE(twelve),
      // AM / PM is a part of its own (form.ts AmPm; settings-timedate-ampm)
      ampm: { pm: () => h24 >= 12, set: (pm: boolean) => (h24 = (h24 % 12) + (pm ? 12 : 0)) } }
    : { parts: [[2, ':'], [2, '']], range: TIME_RANGE(twelve) };
  const ymd = () => dfmt.index === 1;
  const dateFormat = (): EntryFormat => ({ parts: ymd() ? [[4, '/'], [2, '/'], [2, '']] : [[2, '/'], [2, '/'], [4, '']],
    range: DATE_RANGE(ymd) });
  const dmy = [now.getDate(), now.getMonth() + 1, now.getFullYear()];

  const time: EntryField = new EntryField(str(405), { parts: [[2, ':'], [2, '']] }, [h24, now.getMinutes()], undefined, () => {
    changed = true;
    h24 = twelve() ? (time.values[0] % 12) + (h24 >= 12 ? 12 : 0) : time.values[0];
  });
  const fmt: PickerField = new PickerField(str(924), [str(398), str(609)], settings.hours12 ? 1 : 0, () => {
    changed = true;
    upper = false;
    time.format = timeFormat();
    time.values[0] = twelve() ? (h24 % 12 || 12) : h24;
  });
  const date: EntryField = new EntryField(str(282), { parts: [] }, [...dmy], undefined, () => {
    changed = true;
    const v = date.values;
    [dmy[0], dmy[1], dmy[2]] = ymd() ? [v[2], v[1], v[0]] : [v[0], v[1], v[2]];
  });
  const dfmt: PickerField = new PickerField(str(848), [str(378), str(390)], settings.dateYMD ? 1 : 0, () => {
    changed = true;
    date.format = dateFormat();
    date.values = ymd() ? [dmy[2], dmy[1], dmy[0]] : [...dmy];
  });
  time.format = timeFormat();
  if (twelve()) time.values[0] = h24 % 12 || 12;
  date.format = dateFormat();
  if (ymd()) date.values = [dmy[2], dmy[1], dmy[0]];

  // Save (or OK): "Saving" 160.4 ms after the key, Settings again 2494.0 ms after it
  // (chrome-saving frames; the popup's hourglass turns meanwhile). The clock is set to the form's
  // time with the seconds at 0, changed or not (chrome-end/11-idle: still 10:08 a minute after a
  // Save at 10:08), 35.4 ms after the key: the idle screen's next minute is drawn 60207.7 ms after
  // it (four scratch probes clk0-750 with the key 250 ms apart, three more with the time or date
  // typed, all within 0.3 ms: the minute's own 172.3 ms after the clock's)
  const save = () => {
    after(35.4, () => setWall(new Date(dmy[2], dmy[1] - 1, dmy[0], h24, time.values[1], 0)));
    after(160.4 - 12.4, () => {
      const w = new Wait([str(289)]);
      phone.push(w);
      after(2494.0 - 160.4 + 12.4 - 10.8, () => {
        settings.hours12 = twelve();
        settings.dateYMD = ymd();
        phone.pop(w);
        phone.pop(form);
      });
    });
  };
  const form: FormScreen = new FormScreen(str(382), [time, fmt, date, dfmt],
    { save, back: () => leave(form, () => changed, save) });
  phone.push(form);
}

// ---- Phone > Keypad light

/**
 * Phone > Keypad light: Set time (Always on, Always off, Custom); with Custom the form adds Start
 * and End (17:00 and 09:00 on a fresh phone) as time entries (refs/hle/settings-phone-
 * keypadlight). The soft keys are Change / Back on Set time and Save / Cancel on the times;
 * Cancel leaves without asking (the Phone list 10.9 ms after the key: Back); Save keeps the times
 * (the Phone list 340.0 ms after it). "End" is string 855 (or 171: the same English text; NOT
 * ESTABLISHED which one the Polish screen shows). The emulator draws no keypad light, so nothing
 * else shows the setting.
 */
export function keypadLight() {
  const LIGHT = [280, 805, 147];
  const from = new EntryField(str(921), { parts: [[2, ':'], [2, '']] }, [...settings.keypadLightFrom]);
  const to = new EntryField(str(855), { parts: [[2, ':'], [2, '']] }, [...settings.keypadLightTo]);
  const box: BoxField = new BoxField(str(871), () => str(LIGHT[settings.keypadLight]), () => {
    // Save marks the row (6.2 ms), the form is back 172.4 ms after the key (forms-setting
    // light-save; settings-phone-keypadlight custom: 173.5)
    const r = new RadioList(str(871), LIGHT.map(str), settings.keypadLight, (i) => {
      settings.keypadLight = i;
      r.chosen = i;
      phone.invalidate();
      after(172.4 - 17.1, () => {
        form.fields = fields();
        phone.pop(r);
      });
    });
    phone.push(r);
  });
  box.rsk = sstr(1);
  const fields = () => (settings.keypadLight === 2 ? [box, from, to] : [box]);
  const form: FormScreen = new FormScreen(str(873), fields(), {
    keys: [sstr(6), sstr(2)],
    save: () => {
      from.blur();
      to.blur();
      settings.keypadLightFrom = [...from.values];
      settings.keypadLightTo = [...to.values];
      after(340.0 - 10.8, () => phone.pop(form));
    },
  });
  phone.push(form);
}

// ---- Applications > Call > All calls > Call time limit

export function callTimeLimit() {
  let changed = false;
  const act = new PickerField(str(543), [str(45), str(46)], settings.callLimit ? 1 : 0, () => (changed = true));
  const limit = new EntryField(str(161), { parts: [[2, ':'], [2, '']] }, [...settings.callLimitTime],
    () => act.index === 0, () => (changed = true));
  // On with no time: "Set call time limit" (alert, 10.7 ms after Save), then the time limit is
  // focused (forms-setting/13-ctl-saved, 14-idle: End closes the popup, the form stays)
  const save = () => {
    if (act.index === 1 && !limit.values[0] && !limit.values[1]) {
      const a = new Popup(ICON.alert, [str(263)], POPUP_MS, () => form.focusOn(1));
      a.lag = { enter: 10.7, update: 10.7 };
      return phone.push(a);
    }
    settings.callLimit = act.index === 1;
    settings.callLimitTime = [...limit.values];
    phone.pop(form);
  };
  const form: FormScreen = new FormScreen(str(508), [act, limit, new NoteField(str(507), () => act.index === 0)],
    { keys: [sstr(6), sstr(1)], save, back: () => leave(form, () => changed, save) });
  phone.push(form);
}

// ---- Display > LCD brightness

/** the backlight step for each brightness level, 1-5 (forms-slider lights: set at once) */
export const BRIGHTNESS_STEP = [30, 24, 19, 15, 12];

export function brightness() {
  const s: Slider = new Slider(str(875), settings.brightness, (v) => phone.setLight(BRIGHTNESS_STEP[v - 1]),
    (v) => {
      // written in 467.2 ms: Display frames 478.0 ms after Save (forms-slider save)
      settings.brightness = v;
      after(467.2, () => phone.pop(s));
    },
    () => {
      phone.setLight(STEP_LIT);
      phone.pop(s);
    });
  phone.push(s);
}

// ---- Display > Wallpaper


export function wallpaper() {
  const names = [`${str(516)} 1`, `${str(516)} 2`, str(548)];
  const p: Picker = new Picker(names, settings.wallpaper, (g: Gfx, i: number) => {
    if (i < 2) return g.blit(img(WALLPAPERS[i]), 0, 0, true);
    // Random: the text in bold 12 px white on the menus' blue, centred, lines 12 px apart
    // round y 64, wrapped between 102 px (Polish "Wyświetlaj losowo" fits: refs/hle-pl/
    // settings-wallpaper-idle/09-picker-random) and 106 ("default wallpapers" does not): 104 used
    // (forms-wallpaper/03-random)
    g.fill(0, 0, W, 128, C.menuBg);
    const lines = wrap(str(903), 104, Font.F12B);
    lines.forEach((s, k) => text(g, Font.F12B, s, (W - width(Font.F12B, s)) >> 1, 64 - 6 * lines.length + 12 * k, C.text));
  }, (i) => {
    // "Saved" (info), then Display 2746.4 ms after Save (forms-wallpaper save)
    settings.wallpaper = i;
    const s = new Popup(ICON.info, [str(69)], 2746.4 - 10.8, () => phone.pop(p));
    s.lag = { enter: 15.1, update: 15.1 };
    phone.push(s);
  });
  phone.push(p);
}
