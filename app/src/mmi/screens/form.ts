import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import { after } from '../../system/clock';
import type { Key } from '../keys';
import { blitMask, C, menuFrame } from '../ui';
import { ellipsis, fitText, K, longTitle, Marquee, MASK, scrollThumb, TITLE_FIT } from '../chrome';
import { wrap } from './popup';
import { T } from '../theme';

/**
 * The setting form (wave 1D; refs/hle/forms-timedate, forms-setting, forms-volume): fields of
 * 19-px lines, most a label line over a value line, five lines shown from y 17 and scrolled by
 * lines as little as needed to show the focused field (as lists-twoline). The focused field is
 * white (125 wide when the form scrolls), its label black; the others' labels white, values
 * white; a greyed field (Call time limit's while it is off) 0x9D18 and skipped by up and down.
 * Labels are regular 16 px at (5, top + 1); values bold 16 px one line lower.
 *
 * Fields (each a class below): PickerField (left / right choose: Time format, Date format,
 * Activation), BoxField (a value that opens a list: Keypad light's Set time, the profile
 * editor), EntryField (time or date typed with digits), NoteField (a long text: Call time
 * limit's), RowField (a label alone that opens something: the profile editor's Volume).
 */
export interface FormField {
  /** 19-px lines it takes */
  lines: number;
  greyed?(): boolean;
  paint(g: Gfx, top: number, on: boolean, rowW: number): void;
  /** a key while focused; true if used */
  key?(k: Key, how: 'down' | 'up' | 'long'): boolean;
  focus?(): void;
  blur?(): void;
  /** the left and right soft keys while focused (default: the form's) */
  lsk?: string;
  rsk?: string;
  /** lines the highlight covers when focused, if not `lines` (a RowField's two: the scrolling
   *  still counts one; refs/hle/settings-profiles-editors/09-offline-2) */
  hiLines?: number;
  /** a label for the centre soft key while focused (EntryField's AM / PM) */
  centreLabel?(): string | undefined;
  /** drawn alone when focused or ticked (a checkbox line): the form is not drawn again, so its
   *  long title goes on scrolling (refs/hle-pl/msg-set-sendopts 18-23) */
  alone?: boolean;
  /** false when its last key changed nothing (the volume bars at an end: the label's marquee goes
   *  on, refs/hle-pl/forms-volume/13-min; a change draws it again, 06-right) */
  redrawn?: boolean;
}

const LINE = 19, LINES = 5, Y0 = 17;

/** label colour: focused black, greyed 0x9D18, else white */
function labelColour(on: boolean, greyed: boolean) {
  return greyed ? K.grey : on ? T.hiText : T.text;
}

/** the focused field's label marquee while a form paints (FormScreen.paint) */
let labelMarquee: Marquee | undefined;

/** a label line: regular 16 px at (5, top + 1). One that does not fit before x (row width - 5)
 *  is cut with "..." (refs/hle-pl/alarms-form/21-d1: "Czas trwania drze...", 115 px, beside the
 *  scroll bar; cross-reject-create/03-create: "Kryteria dopasow...", 112, and not
 *  "...dopasowa...", 119, without it) and, focused, clipped there (alarms-form/07-snooze: "Czas
 *  trwania drzem", the "k" at x 120 not drawn; forms-volume/01-editor; cross-reject-create/07-match
 *  drawn to x 120) and scrolled as a list's rows (a key the field takes starts it again) */
export function label(g: Gfx, s: string, top: number, on: boolean, greyed: boolean, rowW: number = W, x = 5) {
  fitText(g, Font.F16, s, x, top + 1, rowW - 5 - x, labelColour(on, greyed), on ? labelMarquee : undefined);
}

/**
 * A value chosen with left and right (refs/hle/forms-timedate/06-format, 07-format-12;
 * forms-setting/04-ctl): unfocused bold at x 13; focused, black and centred on the row's width
 * between two arrows (the tab arrows' masks, black, at (4, line + 4) and (row width - 10,
 * line + 4)). Left and right step through the choices and wrap.
 */
export class PickerField implements FormField {
  lines = 2;
  constructor(public label: string, public options: string[], public index: number,
              public changed?: (i: number) => void, public isGreyed?: () => boolean) {}

  greyed() {
    return this.isGreyed?.() ?? false;
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    const grey = this.greyed();
    label(g, this.label, top, on, grey, rowW);
    const v = this.options[this.index], y = top + LINE;
    if (on) {
      blitMask(g, MASK.left, 4, y + 4, T.pickArrow);
      blitMask(g, MASK.right, rowW - 10, y + 4, T.pickArrow);
      text(g, Font.F16B, v, (rowW - width(Font.F16B, v)) >> 1, y + 1, T.hiText);
    } else text(g, Font.F16B, v, 13, y + 1, grey ? K.grey : T.text);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down' || (k !== 'left' && k !== 'right')) return false;
    const n = this.options.length;
    this.index = (this.index + (k === 'right' ? 1 : n - 1)) % n;
    this.changed?.(this.index);
    phone.invalidate();
    return true;
  }
}

/** The bevelled grey box of a focused BoxField: x 8 to row width - 3 over the value line's 18
 *  rows; its top row and left two columns 0xEF7D, its bottom row and right two columns black,
 *  0xAD95 inside (refs/hle/forms-setting/01-keypadlight, forms-volume/01-editor). */
export function bevelBox(g: Gfx, y: number, rowW: number) {
  const x0 = 8, x1 = rowW - 3;   // inclusive
  g.fill(x0, y, x1 - x0, 1, T.boxLight);
  g.fill(x1, y, 1, 1, T.boxDark);
  g.fill(x0, y + 1, 2, 16, T.boxLight);
  g.fill(x0 + 2, y + 1, x1 - x0 - 3, 16, T.boxIn);
  g.fill(x1 - 1, y + 1, 2, 16, T.boxDark);
  g.fill(x0, y + 17, 1, 1, T.boxLight);
  g.fill(x0 + 1, y + 17, x1 - x0, 1, T.boxDark);
}

/**
 * A value that opens a list to change it (Keypad light's Set time; the profile editor's alert
 * types and tones): unfocused bold white at x 13, cut with "..." before row width - 7; focused
 * black in the bevelled box, clipped there too (forms-volume/02-editor-2: "Over_the_horizon.m"
 * shows two columns of its m) and scrolling. The form's left soft key reads
 * Change while one is focused; Change or OK calls `open`.
 */
export class BoxField implements FormField {
  lines = 2;
  lsk = sstr(41);
  rsk?: string;
  readonly marquee = new Marquee();
  constructor(public label: string, public value: () => string, public open?: () => void) {}

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
    const y = top + LINE, area = rowW - 7 - 13;
    if (on) {
      bevelBox(g, y, rowW);
      fitText(g, Font.F16B, this.value(), 13, y + 1, area, T.boxText, this.marquee);
    } else text(g, Font.F16B, ellipsis(Font.F16B, this.value(), area), 13, y + 1, T.text);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'lsk' || k === 'ok') && this.open) {
      this.open();
      return true;
    }
    return false;
  }
}

/** A label alone on one line that opens something (the profile editor's Volume). */
export class RowField implements FormField {
  lines = 1;
  hiLines = 2;
  lsk = sstr(41);
  constructor(public label: string, public open?: () => void) {}

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'lsk' || k === 'ok') && this.open) {
      this.open();
      return true;
    }
    return false;
  }
}

/** Parts of a typed value: digits fields with their sizes, and the text between them. */
export interface EntryFormat {
  /** each part: [digits, separator after it] */
  parts: Array<[number, string]>;
  /** text after the value (" am" / " pm") */
  suffix?: () => string;
  /** drawn at x 13 rather than centred (12-hour times: forms-timedate/08-time-12) */
  left?: boolean;
  /** each part's [lowest, highest] given the values (the day's highest is its month's last day) */
  range?: (part: number, values: number[]) => [number, number];
  /** 12 hours: AM / PM as a part after the numbers (`suffix` its text after a space) */
  ampm?: AmPm;
}

/**
 * The 12-hour form's AM / PM (refs/hle/settings-timedate-ampm, alarms-ampm): right from the
 * minutes focuses it (its letters in the typed part's block, a column left of them, the space
 * before them not); there right, OK and any digit switch it, left goes back to the minutes,
 * star and hash do nothing; the centre soft key shows the other one in bold 12 px C.menuKey
 * centred at y 114, in the case the suffix has ("PM", or "pm" after Time format was switched).
 * An hour of 00 or past 12 gives 12 and stays to be typed again.
 */
export interface AmPm {
  pm(): boolean;
  set(pm: boolean): void;
}

/**
 * A time or date typed with digits (refs/hle/forms-timedate: Time, Date; forms-setting: Time
 * limit). Unfocused: bold white (grey when greyed), centred: x = (129 - w) >> 1 for the value's
 * full width w ("09:45" at 49, "03/06/2012" at 29). Focused: a black box from x 10 to row width
 * - 3 over the value line's rows 1-16, the value at x = (127 - w) >> 1 for the width of the
 * text as shown, in 0xDF1B, and the part being typed as a white block (rows 2-15 of the line,
 * its digits' width) with its digits in 0x20E4. Focus starts on the first part. A digit
 * replaces the part (the rest shown as 4-px spaces until it is full: "0 :08" at 49, against
 * "10:08" at 48); a full part moves to the next, and the last part stays; leaving the field
 * keeps a part half typed.
 *
 * With `format.range` (refs/hle/settings-timedate-checks, scratch probes entry1, entry2): a part
 * typed out of range becomes its nearest end and the cursor stays on it, as if nothing were typed
 * ("25" gives 23, a day "35" in June 30, "19" months 12, year 1970 1971); in range it moves on.
 * Left and right go to the part before or after (none: it stays), keeping what was typed ("9" as
 * 09). No "Invalid time" popup was seen: the firmware's entries never hold an invalid value.
 */
export class EntryField implements FormField {
  lines = 2;
  part = 0;
  typed = '';

  constructor(public label: string, public format: EntryFormat, public values: number[],
              public isGreyed?: () => boolean, public changed?: () => void) {}

  greyed() {
    return this.isGreyed?.() ?? false;
  }

  focus() {
    this.part = 0;
    this.typed = '';
  }

  /** leaving it keeps what was typed: "3" in the day becomes 03 (forms-timedate/12-dateformat) */
  blur() {
    if (this.typed) {
      this.values[this.part] = +this.typed;
      this.changed?.();
    }
    this.typed = '';
  }

  /** the AM / PM part's index (after the numbers), or -1 */
  get ampmPart(): number {
    return this.format.ampm ? this.format.parts.length : -1;
  }

  /** the centre soft key while the AM / PM part is focused: the other one */
  centreLabel(): string | undefined {
    if (this.part !== this.ampmPart) return undefined;
    const s = (this.format.suffix?.() ?? '').trim();
    const other: Record<string, string> = { AM: 'PM', PM: 'AM', am: 'pm', pm: 'am' };
    return other[s];
  }

  /** a key on the AM / PM part: right, OK and the digits switch it, left goes back; true if used */
  protected ampmKey(k: Key): boolean {
    if (this.part !== this.ampmPart || !this.format.ampm) return false;
    if (k === 'left') this.part--;
    else if (k === 'right' || k === 'ok' || (k.length === 1 && k >= '0' && k <= '9')) {
      this.format.ampm.set(!this.format.ampm.pm());
      this.changed?.();
    } else return k === 'star' || k === 'hash';
    phone.invalidate();
    return true;
  }

  /** the parts as shown: typed digits then spaces in the part being typed */
  protected shown(): string[] {
    return this.format.parts.map(([n], i) =>
      i === this.part && this.typed ? this.typed.padEnd(n, ' ') : String(this.values[i]).padStart(n, '0'));
  }

  private full(): string {
    return this.format.parts.map(([n, sep], i) => String(this.values[i]).padStart(n, '0') + sep).join('')
      + (this.format.suffix?.() ?? '');
  }

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    const grey = this.greyed();
    label(g, this.label, top, on, grey, rowW);
    const y = top + LINE, w = width(Font.F16B, this.full());
    if (!on) {
      const x = this.format.left ? 13 : (129 - w) >> 1;
      text(g, Font.F16B, this.full(), x, y + 1, grey ? K.grey : T.text);
      return;
    }
    g.fill(10, y + 1, rowW - 3 - 10 + 1, 16, T.entry);
    this.paintValue(g, y);
  }

  /** the value as typed, on the line whose top is y, centred on `span` (shared with the
   *  Calendar's Go to date: 122) */
  paintValue(g: Gfx, y: number, span = 127) {
    const parts = this.shown();
    const shown = this.format.parts.map(([, sep], i) => parts[i] + sep).join('') + (this.format.suffix?.() ?? '');
    let x = this.format.left ? 13 : (span - width(Font.F16B, shown)) >> 1;
    this.format.parts.forEach(([, sep], i) => {
      const s = parts[i], pw = width(Font.F16B, s);
      if (i === this.part) {
        // the block starts a column left of a left-aligned value (forms-timedate/08-time-12)
        g.fill(this.format.left ? x - 1 : x, y + 2, pw, 14, T.entryPart);
        text(g, Font.F16B, s, x, y + 1, T.entryPartText);
      } else text(g, Font.F16B, s, x, y + 1, T.entryText);
      x += pw;
      x += text(g, Font.F16B, sep, x, y + 1, T.entryText);
    });
    const suffix = this.format.suffix?.() ?? '';
    if (this.part === this.ampmPart) {
      // the space, then the letters as the typed part (a column left of them)
      x += text(g, Font.F16B, ' ', x, y + 1, T.entryText);
      const s = suffix.trim(), sw = width(Font.F16B, s);
      g.fill(x - 1, y + 2, sw, 14, T.entryPart);
      // the letters in the block's colour inside it; the descender of "p" below it stays in the
      // text's (settings-timedate-ampm/03-toggle: row y + 16 0xDF1B)
      text(g, Font.F16B, s, x, y + 1, T.entryText);
      const c = [g.cx0, g.cy0, g.cx1, g.cy1];
      g.clip(x - 1, y + 2, sw, 14);
      text(g, Font.F16B, s, x, y + 1, T.entryPartText);
      [g.cx0, g.cy0, g.cx1, g.cy1] = c;
    } else if (suffix) text(g, Font.F16B, suffix, x, y + 1, T.entryText);
  }

  /** the typed part's value within its range: [value, whether it was in range] */
  private fit(v: number): [number, boolean] {
    if (this.format.ampm && this.part === 0 && v === 0) return [12, false];
    const r = this.format.range?.(this.part, this.values);
    if (!r) return [v, true];
    return v < r[0] ? [r[0], false] : v > r[1] ? [r[1], false] : [v, true];
  }

  /** the other parts kept in range after one changed: a day past the new month's end becomes its
   *  last day (settings-timedate-checks/22-y1970: 29/02/2012 to 28/02/1971 as the year is typed) */
  private refit() {
    const r = this.format.range;
    if (!r) return;
    this.format.parts.forEach((_, p) => {
      if (p === this.part && this.typed) return;
      const [lo, hi] = r(p, this.values);
      this.values[p] = Math.max(lo, Math.min(hi, this.values[p]));
    });
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return false;
    if (this.ampmKey(k)) return true;
    if ((k === 'left' || k === 'right') && this.format.range) {
      if (this.typed) {
        this.values[this.part] = this.fit(+this.typed)[0];
        this.typed = '';
        this.refit();
        this.changed?.();
      }
      const p = this.part + (k === 'right' ? 1 : -1);
      if (p >= 0 && p < this.format.parts.length + (this.format.ampm ? 1 : 0)) this.part = p;
      phone.invalidate();
      return true;
    }
    if (k.length !== 1 || k < '0' || k > '9') return false;
    const n = this.format.parts[this.part][0];
    this.typed += k;
    if (this.typed.length === n) {
      const [v, ok] = this.fit(+this.typed);
      this.values[this.part] = v;
      this.typed = '';
      this.refit();
      // the minutes typed in full move onto AM / PM (settings-timedate-ampm/11-m22)
      if (ok && this.part < this.format.parts.length - (this.format.ampm ? 0 : 1)) this.part++;
    }
    this.changed?.();
    phone.invalidate();
    return true;
  }
}

/**
 * A long text in a form (Call time limit's "Call time can be longer than ..."; refs/hle/
 * forms-setting/04-ctl, 08-ctl-note): it takes five lines of the form. Unfocused, only its first
 * line shows: the text cut with "..." in bold white at (5, top + 3), within 117 px. Focused, the
 * five lines are a white frame (5 rows at the top and bottom, 2 columns at the sides) round the
 * background, with the text wrapped in bold white at x 5, lines 16 px apart from top + 5.
 */
export class NoteField implements FormField {
  lines = 5;
  /** `isGreyed`: drawn grey with the field it explains (forms-setting/04-ctl: with the limit
   *  off; it can still be focused) */
  constructor(public text: string, public isGreyed?: () => boolean) {}

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    if (!on) {
      const col = this.isGreyed?.() ? K.grey : T.text;
      text(g, Font.F16B, ellipsis(Font.F16B, this.text, 117), 5, top + 3, col);
      return;
    }
    g.fill(2, top + 5, rowW - 4, LINE * 5 - 10, C.menuBg);
    // the lines past the box's five not drawn (Polish "sieci": refs/hle-pl/forms-setting/09-ctl-note)
    g.clip(2, top + 5, rowW - 4, 16 * 5);
    // wrapped within 112-116 px (Polish "Czas połączeń może", 117, wraps and "niż ustawiony czas",
    // 109, fits: refs/hle-pl/forms-setting/09-ctl-note; English agrees from 112): 115 used
    const lines = wrap(this.text, 115, Font.F16B);
    lines.forEach((s, i) => text(g, Font.F16B, s, 5, top + 5 + 16 * i, T.text));
    g.clip(0, Y0, W, LINE * LINES);
    // more than five lines: a bar inside the box's right side, x (row width - 5) and a 2-px thumb
    // beside it, over the box's 85 rows, floor(85 x 5 / lines) (Polish, six lines: 70 rows,
    // refs/hle-pl/forms-setting/09-ctl-note). NOT BUILT: scrolling it.
    if (lines.length > 5) {
      g.fill(rowW - 5, top + 5, 3, LINE * 5 - 10, C.menuBg);
      g.fill(rowW - 4, top + 5, 2, Math.floor(((LINE * 5 - 10) * 5) / lines.length), K.thumb);
    }
  }
}

export interface FormOpts {
  /** the soft keys (default Save / Cancel); a focused field's `lsk` replaces the left one */
  keys?: [string, string];
  /** left soft key or OK on a field that does not use them */
  save?: () => void;
  /** right soft key (default: close) */
  back?: () => void;
  lag?: { enter: number; update: number; resume?: number };
}

export class FormScreen implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-form: Time and date) */
  backLag = 17.8;
  /** opening 17.1 ms after the digit's frame (forms-timedate open: 24.7 after the 3) */
  lag = { enter: 17.1, update: 7.6 } as { enter: number; update: number; resume?: number };
  sel = 0;
  topLine = 0;
  keys: [string, string];

  constructor(public title: string, public fields: FormField[], public opts: FormOpts = {}) {
    this.keys = opts.keys ?? [sstr(6), sstr(2)];
    if (opts.lag) this.lag = opts.lag;
  }

  get field(): FormField {
    return this.fields[this.sel];
  }

  enter() {
    this.field.focus?.();
    this.startMarquee(this.lag.enter);
    this.startFormTitle(this.lag.enter);
  }

  resume() {
    this.startMarquee(this.lag.resume ?? this.lag.enter);
    // covered again at once (a question replaced by its answer's popup) the form is not drawn: its
    // title stays where it was (refs/hle-pl/msg-sos-off/01-no)
    const drawn = this.lag.resume ?? this.lag.enter;
    after(0, () => {
      if (phone.top === this) this.startFormTitle(drawn);
    });
  }

  leave() {
    this.stopMarquee();
    this.formTitle.stop();
  }

  /** a title wider than 124 px scrolls from x 2 (Polish "Podświetlenie klawiatury"): its first
   *  step 1207.5 ms after the form's frame (refs/hle-pl/settings-phone-keypadlight custom; 3B's
   *  reject form measured 1209.9) */
  readonly formTitle = new Marquee();

  private startFormTitle(drawn: number) {
    this.formTitle.start(width(Font.F16B, this.title), TITLE_FIT, drawn - 18.8, () => phone.top === this);
  }

  /** the focused field's label, when it is too long for its row (refs/hle-pl/alarms-form) */
  readonly labelMarquee = new Marquee();

  private startMarquee(drawn: number) {
    const f = this.field;
    const rowW = this.lines > LINES ? 125 : W;
    if (f instanceof BoxField) {
      f.marquee.start(width(Font.F16B, f.value()), rowW - 7 - 13, drawn, () => phone.top === this);
    }
    this.startLabel(drawn);
  }

  /** the focused field's label from its start (also when the field takes a key: its redraw,
   *  refs/hle-pl/alarms-checks/01-off, the label still at rest after rights 580 ms apart) */
  private startLabel(drawn: number) {
    const f = this.field, rowW = this.lines > LINES ? 125 : W;
    const l = (f as { label?: unknown }).label, x = (f as { labelX?: number }).labelX ?? 5;
    if (typeof l === 'string') this.labelMarquee.start(width(Font.F16, l), rowW - 5 - x, drawn, () => phone.top === this);
  }

  private stopMarquee() {
    for (const f of this.fields) if (f instanceof BoxField) f.marquee.stop();
    this.labelMarquee.stop();
  }

  get lines(): number {
    return this.fields.reduce((n, f) => n + f.lines, 0);
  }

  private first(i: number): number {
    let n = 0;
    for (let k = 0; k < i; k++) n += this.fields[k].lines;
    return n;
  }

  paint(g: Gfx) {
    const left = this.field.lsk ?? this.keys[0];
    const long = width(Font.F16B, this.title) > TITLE_FIT;
    menuFrame(g, long ? '' : this.title, left, this.field.rsk ?? this.keys[1], true);
    if (long) longTitle(g, this.title, this.formTitle);
    const total = this.lines, scroll = total > LINES, rowW = scroll ? 125 : W;
    g.clip(0, Y0, W, LINE * LINES);
    labelMarquee = this.labelMarquee;
    let line = 0;
    this.fields.forEach((f, i) => {
      const top = Y0 + LINE * (line - this.topLine), on = i === this.sel;
      line += f.lines;
      if (top + LINE * f.lines <= Y0 || top >= Y0 + LINE * LINES) return;
      if (on) g.fill(0, top, rowW, LINE * (f.hiLines ?? f.lines), T.hi);
      f.paint(g, top, on, rowW);
    });
    labelMarquee = undefined;
    g.unclip();
    if (scroll) scrollThumb(g, this.topLine, LINES, total);
    const c = this.field.centreLabel?.();
    if (c) text(g, Font.F12B, c, (W - width(Font.F12B, c)) >> 1, 114, C.menuKey);
  }

  /** focus field i, scrolling as little as needed */
  focusOn(i: number) {
    this.field.blur?.();
    this.stopMarquee();
    this.sel = i;
    const a = this.first(i), b = a + this.fields[i].lines;
    if (a < this.topLine) this.topLine = a;
    if (b > this.topLine + LINES) this.topLine = b - LINES;
    this.field.focus?.();
    this.startMarquee(this.lag.update);
    // a move draws the form again, its long title from the start, but onto a checkbox line
    // (refs/hle-pl/settings-phone-keypadlight 02-04; msg-set-sendopts 18-24)
    if (this.titleAgain(this.field)) this.startFormTitle(this.lag.update);
    phone.invalidate();
  }

  /** whether focusing field f, or a key it takes, draws the whole form again (its long title from
   *  the start): the Settings forms' fields but a checkbox line do (refs/hle-pl/
   *  settings-phone-keypadlight 02-06); Messages' forms override it */
  protected titleAgain(f: FormField): boolean {
    return !f.alone;
  }

  /** the view's top back to the start of the field it is in (a form drawn again: the Alarm
   *  form's Snooze repeat, refs/hle/alarms-scroll/03-reps-r) */
  snapTop() {
    let f = 0;
    while (f < this.fields.length - 1 && this.first(f + 1) <= this.topLine) f++;
    this.topLine = this.first(f);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (this.field.key?.(k, how)) {
      if (how === 'down') {
        if (this.field.redrawn !== false) this.startLabel(this.lag.update);
        // the form drawn again: a long title from its start (17-t3: a picker's change; 25: a
        // digit typed; keypad light's entries, refs/hle-pl/settings-phone-keypadlight 05, 06)
        if (this.titleAgain(this.field)) this.startFormTitle(this.lag.update);
      }
      return;
    }
    if (how !== 'down') return;
    const n = this.fields.length;
    if (k === 'down' || k === 'up') {
      let i = this.sel;
      do i = (i + (k === 'down' ? 1 : n - 1)) % n;
      while (i !== this.sel && this.fields[i].greyed?.());
      // the only field that can be focused: nothing is drawn (its long title goes on scrolling:
      // refs/hle-pl/forms-setting/02-keypadlight-down)
      if (i === this.sel) return;
      this.focusOn(i);
    } else if (k === 'lsk' || k === 'ok') this.opts.save?.();
    else if (k === 'rsk') (this.opts.back ?? (() => phone.pop(this)))();
    else if (k === 'end') phone.home();
  }
}

/**
 * A level shown as seven bars (the profile editor's Volume: refs/hle/forms-volume): bar k is
 * 10 px wide at x 18 + 13k and 4 + 2k rows tall, standing on the value line's row 16; the bars
 * up to the level are filled (black focused, white otherwise), the rest are 1-px outlines
 * (0x4A69 focused, 0xAD99 otherwise). Focused, the picker's arrows show and left / right change
 * the level, 1 to 7, stopping at the ends (forms-volume/13-min: 1 after seven lefts from 6).
 */
export class BarsField implements FormField {
  lines = 2;
  redrawn = true;
  constructor(public label: string, public level: number, public changed?: (level: number) => void,
              public min = 1, public max = 7) {}

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    label(g, this.label, top, on, false, rowW);
    const y = top + LINE;
    if (on) {
      blitMask(g, MASK.left, 4, y + 4, T.pickArrow);
      blitMask(g, MASK.right, rowW - 10, y + 4, T.pickArrow);
    }
    // the seven bars (88 px) centred on the row: x 18 beside a scroll bar, 20 without one
    // (refs/hle/settings-profiles-editors/10-offline-volume: Offline's two bars do not scroll)
    for (let k = 0; k < 7; k++) {
      const h = 4 + 2 * k, x = ((rowW - 88) >> 1) + 13 * k, by = y + 17 - h;
      if (k < this.level) g.fill(x, by, 10, h, on ? T.barOnHi : T.barOn);
      else g.rect(x, by, 10, h, on ? T.barOffHi : T.barOff);
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down' || (k !== 'left' && k !== 'right')) return false;
    const l = Math.max(this.min, Math.min(this.max, this.level + (k === 'right' ? 1 : -1)));
    this.redrawn = l !== this.level;
    if (l !== this.level) {
      this.level = l;
      this.changed?.(l);
      phone.invalidate();
    }
    return true;
  }
}
