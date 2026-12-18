import { W, type Gfx } from '../../gfx/fb';
import { currentLang, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, wall } from '../../system/clock';
import { changed, keep } from '../../model/persist';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, menuFrame, softKeys } from '../../mmi/ui';
import { MASK } from '../../mmi/chrome';
import { RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { dimBelow, ICON, Popup, POPUP_KEY, wrap } from '../../mmi/screens/popup';
import { EntryField } from '../../mmi/screens/form';
import { MONTH } from '../../mmi/screens/idle';
import { T, theme } from '../../mmi/theme';
import { settings } from '../settings/store';

/**
 * The Calendar (main menu 3; the idle screen's down key opens it too: `calendar()`), as the
 * firmware draws it on e1200-hle (refs/hle/calendar-*). This build has a month view only: no
 * events (the event strings 307 and 318 are in the text table, but no screen creates one).
 *
 * The month view: the menu frame titled "Jun. 2012 / W24" (the month's short name, the year and
 * the cursor's week, "W%2d": "W 1"), C.menuLine at rows 16 and 17 (17 only in title mode); a
 * 0x6334 band over rows 18-32
 * with the weekday letters in bold 12 px white at y 19, and a white line at 33; the days in bold
 * 12 px 0xDF1D, rows 12 px apart from y 37, in cells 18 px wide from x 1, each number centred
 * in its cell. Today is a 16 x 11 box of 0x6334 at the cell's left (its number 0xE75D); the
 * cursor a 16 x 11 white outline one column further right (its number 0xF7DE).
 *
 * Keys: left / right a day, down a week, across months; up a week, but when that leaves the
 * month the title takes the focus instead: the month alone between two arrows, no cursor (the
 * "title mode"); there left / right move a month (the day kept), up goes on a week, down comes
 * back to the day. Past 1 January 1971 or 31 December 2098: "From 1971 to 2098 available". A
 * digit opens Go to date with it; Options (left soft key or OK): Go to (Today, Date), Starting
 * day. Back leaves; reopening starts on today.
 */

/** the weekday letters, Monday first (Polish: P W Ś C P S N tells the duplicates apart) */
const DAY_LETTER = [304, 312, 313, 311, 302, 308, 310];
/** the range the firmware accepts (string 321) */
const MIN = Date.UTC(1971, 0, 1), MAX = Date.UTC(2098, 11, 31);
const DAY = 86400000;

/** the starting day, kept in the phone's flash: Monday (the firmware's default) or Sunday */
export const calendarSettings = { sunday: false };
keep('nor', 'calendar', (v) => Object.assign(calendarSettings, v as object), () => calendarSettings);

/** a date as UTC midnight ms (the calendar's own arithmetic; no time zone in it) */
export type Day = number;
export const ymd = (d: Day) => {
  const t = new Date(d);
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
};
export const day = (y: number, m: number, d: number): Day => Date.UTC(y, m - 1, d);
export const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function today(): Day {
  const w = wall();
  return day(w.getFullYear(), w.getMonth() + 1, w.getDate());
}

/** ISO 8601 week number (Monday start). With Sunday as the starting day the firmware shows the
 *  ISO week of the next day (calendar-start: Sunday 27 Dec 2015 "W53", Monday 31 Dec 2012 "W 1",
 *  Sunday 3 June 2012 "W23"). */
export function week(d: Day, sunday = calendarSettings.sunday): number {
  const t = new Date(d + (sunday ? DAY : 0));
  const dow = (t.getUTCDay() + 6) % 7;   // Monday 0
  const thu = new Date(t.getTime() + (3 - dow) * DAY);
  const jan1 = Date.UTC(thu.getUTCFullYear(), 0, 1);
  return 1 + Math.floor((thu.getTime() - jan1) / DAY / 7);
}

/** "From 1971 to 2098 available": a message popup that any key closes, on its release, without
 *  doing anything else (calendar-limits close: the month 11.7 ms after the release; 02-left,
 *  03-close) */
function limit() {
  const p = new Popup(ICON.info, wrap(str(321)));
  p.anyKey = true;
  phone.push(p);
}

/** The calendar's own colours, by theme (Ocean, Skyline, Emerald: calendar-month, calendar-theme-
 *  skyline, -emerald): the weekday band (also today's box), the days, today's, the cursor's, the
 *  second line under the title; the band's lower edge is the theme's highlight. */
const CAL = {
  band: [0x6334, 0x967f, 0x4c62],
  day: [0xdf1d, 0x18c3, 0xdf5c],
  today: [0xe75d, 0x08a3, 0xe79b],
  cursor: [0xf7de, 0x0000, 0xf7de],
  line2: [0x7bf6, 0x7bef, 0x7cf1],
};
const cal = (k: keyof typeof CAL) => CAL[k][theme()] ?? CAL[k][0];

export class CalendarScreen implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-calendar missed) */
  backLag = 3.9;
  /** opening 14.8 ms after the menu's digit frame (calendar-month open: 15.2, then 30.0 after the
   *  3); a move 10.4-14.0 ms (calendar-month move 12.4, 11.1; calendar-cross 12.4, 10.4, 14.0,
   *  12.5); back from Options or a popup 11.7 */
  lag = { enter: 14.8, update: 12.0, resume: 11.7 };
  date: Day = today();
  /** the title has the focus (no cursor) */
  title = false;

  enter() {
    this.date = today();
    this.title = false;
  }

  paint(g: Gfx) {
    const [y, m] = ymd(this.date);
    // the year first with Date format YYYY/MM/DD (alarms-formats/06-goto: "2012 Jun. / W24")
    const name = settings.dateYMD ? `${y} ${str(MONTH[m - 1])}` : `${str(MONTH[m - 1])} ${y}`;
    // the week's letter is not in the text tables: "W" in English, "T" (tydzień) in Polish
    // (refs/hle-pl/calendar-month/01-month: "Cze. 2012 / T24")
    const wk = currentLang() === 'pl' ? 'T' : 'W';
    menuFrame(g, this.title ? name : `${name} / ${wk}${String(week(this.date)).padStart(2, ' ')}`, sstr(5), sstr(1), !this.title);
    // the arrows white, not the tabs' grey (calendar-cross/02-title)
    if (this.title) {
      blitMask(g, MASK.left, 2, 3, C.text);
      blitMask(g, MASK.right, 119, 3, C.text);
    }
    g.hline(0, 17, W, cal('line2'));
    g.fill(0, 18, W, 15, cal('band'));
    g.hline(0, 33, W, C.hi);
    const sunday = calendarSettings.sunday;
    for (let c = 0; c < 7; c++) {
      const s = str(DAY_LETTER[(c + (sunday ? 6 : 0)) % 7]);
      text(g, Font.F12B, s, 1 + 18 * c + ((18 - width(Font.F12B, s)) >> 1), 19, C.text);
    }
    const first = (new Date(day(y, m, 1)).getUTCDay() + (sunday ? 0 : 6)) % 7;
    const now = today(), [, , cur] = ymd(this.date);
    for (let d = 1; d <= daysIn(y, m); d++) {
      const i = first + d - 1, x = 1 + 18 * (i % 7), top = 37 + 12 * ((i / 7) | 0);
      const isToday = day(y, m, d) === now, isCursor = !this.title && d === cur;
      if (isToday) g.fill(x, top, 16, 11, cal('band'));
      if (isCursor) g.rect(x + 1, top, 16, 11, C.hi);
      const s = String(d);
      text(g, Font.F12B, s, x + ((18 - width(Font.F12B, s)) >> 1), top, cal(isCursor ? 'cursor' : isToday ? 'today' : 'day'));
    }
  }

  /** move to `d`, or say the range is over */
  private go(d: Day) {
    if (d < MIN || d > MAX) {
      limit();
      return;
    }
    this.date = d;
    this.title = false;
    phone.invalidate();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const [y, m, d] = ymd(this.date);
    switch (k) {
      case 'left':
      case 'right': {
        const dir = k === 'right' ? 1 : -1;
        if (!this.title) return this.go(this.date + dir * DAY);
        // a month each way, the day kept (in title mode the day is 1-7, so it always exists)
        const t = new Date(Date.UTC(y, m - 1 + dir, d));
        if (t.getTime() < MIN || t.getTime() > MAX) return limit();
        this.date = t.getTime();
        phone.invalidate();
        return;
      }
      case 'down':
        if (this.title) {
          this.title = false;
          phone.invalidate();
        } else this.go(this.date + 7 * DAY);
        return;
      case 'up': {
        const t = this.date - 7 * DAY;
        if (!this.title && ymd(t)[1] !== m) {
          this.title = true;
          phone.invalidate();
        } else this.go(t);
        return;
      }
      case 'lsk':
      case 'ok':
        return options(this);
      case 'rsk':
        return phone.pop(this);
      case 'end':
        return phone.home();
    }
    if (k.length === 1 && k >= '0' && k <= '9') phone.push(new GoToDate(this, k));
  }
}

/** Options: 1 Go to (1 Today, 2 Date), 2 Starting day (calendar-goto/01-options, 03-goto) */
function options(cal: CalendarScreen) {
  const o = new OptionsPopup([{ text: str(104), sub: [{ text: str(316) }, { text: str(282) }] }, { text: str(309) }], (path) => {
    if (path[0] === 0 && path[1] === 1) {
      // Date opens over the options, which stay under it (dimmed again: calendar-goto/09-date)
      // and close with it
      phone.push(new GoToDate(cal, undefined, o));
      return;
    }
    phone.pop(o);
    if (path[0] === 0) {
      cal.date = today();
      cal.title = false;
      phone.invalidate(12.6);   // calendar-goto today: 12.6 ms after the 1
    } else startingDay();
  });
  phone.push(o);
}

/** Starting day: Monday / Sunday, Select / Back, opening on the one not chosen; Select writes it
 *  and the month comes back 483.3 ms after the key, with the radio dot moved first at +4.6
 *  (calendar-start save); no "Saved" popup */
function startingDay() {
  const r = new RadioList(str(309), [str(48), str(51)], calendarSettings.sunday ? 1 : 0, (i) => {
    calendarSettings.sunday = i === 1;
    changed();
    r.chosen = i;
    phone.invalidate(4.6);
    after(483.3 - r.lag.resume!, () => phone.pop(r));
  }, { keys: [sstr(7), sstr(1)], start: calendarSettings.sunday ? 0 : 1, lag: { enter: 8.7, update: 6.5, resume: 11.7 } });
  phone.push(r);
}

/**
 * Go to date (calendar-goto, calendar-date, calendar-digit): the month dimmed; from row 54 a white
 * box: a 0x9536 band over rows 55-73 with "Go to date" in bold 16 px black, centred at y 56; a
 * black field with a 0xAD95 border over x 2-125, rows 75-92, the date typed in it as the forms'
 * entry fields draw one (form.ts EntryField: the part being typed a white block); "(DD/MM/YYYY)"
 * regular 16 px POPUP_KEY centred at y 92; OK / Back on the white bar.
 *
 * It opens on the cursor's date with the day to type. Digits fill a part; a full part moves to
 * the next, and the year stays. A day past the month's last becomes its last and stays to be
 * typed again (31 in June: 30), 00 becomes 01 and stays; a month past 12 becomes 12 (stays); a
 * year is held to 1971-2098 (1969: 1971); once the year is typed the day is held to the month
 * (29/02/2013: 28). OK goes to the date: a part half typed counts ("7" is the 7th), but a value
 * that is no date (a day or month 0, a year not four digits) puts the date it opened with back
 * and starts again on the day. Back closes it; End goes home. A digit pressed on the month view
 * opens it with that digit: 0-3 typed ("3 "), 4-9 the day itself ("07"), still to be typed.
 */
class GoToDate implements Screen {
  /** the popup 15.6 ms after the digit on the month view (calendar-digit), 15.5 after the
   *  options' frame (calendar-goto date); a digit 2.0 ms (typing); OK that starts again 10.0 */
  lag = { enter: 15.5, update: 2.0 };
  overlay = true;
  field: EntryField;
  private opened: number[];

  /** `under`: the options popup it was opened from, closed with it */
  /** the parts' order: day, month, year, or with Date format YYYY/MM/DD year, month, day
   *  (alarms-formats/06-goto); D, M, Y are their places */
  readonly D: number;
  readonly M = 1;
  readonly Y: number;

  constructor(public cal: CalendarScreen, digit?: string, public under?: Screen) {
    const [y, m, d] = ymd(cal.date), ymdOrder = settings.dateYMD;
    this.D = ymdOrder ? 2 : 0;
    this.Y = ymdOrder ? 0 : 2;
    this.opened = ymdOrder ? [y, m, d] : [d, m, y];
    this.field = new EntryField('', { parts: ymdOrder ? [[4, '/'], [2, '/'], [2, '']] : [[2, '/'], [2, '/'], [4, '']] },
      this.opened.slice());
    this.field.focus();
    // 0-3 can start a day: typed ("3 "); 4-9 cannot: the day itself ("07") (calendar-digit); a
    // year first (YYYY/MM/DD) takes the digit as typed (NOT ESTABLISHED)
    if (digit && (+digit <= 3 || ymdOrder)) this.field.typed = digit;
    else if (digit) this.field.values[0] = +digit;
  }

  region(): [number, number] {
    return [54, 128];
  }

  paint(g: Gfx) {
    dimBelow(g, this);
    g.fill(0, 54, W, 1, C.white);
    g.fill(0, 55, W, 19, T.band);
    const t = str(315);
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 56, C.black);
    g.fill(0, 74, W, 38, C.white);
    g.rect(2, 75, 124, 18, 0xad95);
    g.fill(3, 76, 122, 16, T.entry);
    this.field.paintValue(g, 75, 122);
    const f = '(' + str(settings.dateYMD ? 390 : 378) + ')';
    text(g, Font.F16, f, (W - width(Font.F16, f)) >> 1, 92, POPUP_KEY);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    softKeys(g, sstr(4), sstr(1), POPUP_KEY);
  }

  /** the day held to the month and year in the field */
  private holdDay() {
    const v = this.field.values;
    v[this.D] = Math.min(v[this.D], daysIn(v[this.Y], v[this.M]));
  }

  private type(digit: string) {
    const f = this.field, v = f.values, part = f.part;
    const n = f.format.parts[part][0];
    f.typed += digit;
    if (f.typed.length < n) return;
    let x = +f.typed;
    f.typed = '';
    if (part !== this.Y) {
      const max = part === this.D ? daysIn(v[this.Y], v[this.M]) : 12;
      if (x === 0 || x > max) {
        v[part] = x === 0 ? 1 : max;   // stays on the part
        return;
      }
      v[part] = x;
    } else {
      const y = Math.max(1971, Math.min(2098, x));
      v[part] = y;
      this.holdDay();
      if (y !== x) return;   // held to the range: stays (a year first: NOT ESTABLISHED)
    }
    if (part < 2) f.part++;
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const f = this.field;
    if (k.length === 1 && k >= '0' && k <= '9') {
      this.type(k);
      phone.invalidate();
    } else if (k === 'lsk' || k === 'ok') {
      const v = f.values.slice();
      if (f.typed) v[f.part] = +f.typed;
      const ok = v[this.D] >= 1 && v[this.M] >= 1 && v[this.M] <= 12 && (f.part !== this.Y || !f.typed || f.typed.length === 4);
      if (!ok) {
        // no date: the one it opened with again, the day to type (calendar-goto go, calendar-date
        // zero-went)
        f.values.splice(0, 3, ...this.opened);
        f.focus();
        phone.invalidate(10.0);
        return;
      }
      const [dd, mm, yy] = [v[this.D], v[this.M], v[this.Y]];
      this.close();
      this.cal.date = day(yy, mm, Math.min(dd, daysIn(yy, mm)));
      this.cal.title = false;
    } else if (k === 'rsk') this.close();
    else if (k === 'end') phone.home();
  }

  private close() {
    if (this.under) phone.pop(this.under);
    phone.pop(this);
  }
}

/** The Calendar: for the main menu and the idle screen's down key. */
let screen: CalendarScreen | null = null;
export function calendar(): CalendarScreen {
  screen ??= new CalendarScreen();
  return screen;
}
