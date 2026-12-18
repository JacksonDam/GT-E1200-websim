import type { Gfx } from '../gfx/fb';
import type { Lang } from '../gfx/res';
import { Font, text, width } from '../gfx/text';
import { after, cancel } from '../system/clock';
import { KEY0, MULTITAP, SENTENCE_END } from './tables';
import { t9Core, learn } from './t9';
import type { Core } from './t9core';
import { T } from '../mmi/theme';

/**
 * The phone's text editor: the text, the cursor, the input mode and what is being composed, as
 * the genuine MMI keeps them (e1200-hle; the text-* flows). Screens own one (mmi/screens/editor.ts
 * draws the frame around it) and pass it their keys; it calls `changed` when the picture changes.
 *
 * Input modes, as `#` cycles them (text-modes): T9 Ab -> T9 ab -> T9 AB -> 123 -> T9 Ab, and
 * with T9 off (long `#` toggles it, keeping the case) Abc -> abc -> ABC -> 123 -> Abc.
 *
 * What is being composed is drawn inverted: a multi-tap character waiting for the time-out, or
 * the T9 word (and key 0's space, which waits like a multi-tap character in every mode).
 */
export type Case = 'Ab' | 'ab' | 'AB';

/** ms from a multi-tap key's release to the character being committed: the frames come 758.8,
 *  766.1 and 766.1 ms after the key's own frame (text-multitap frames; the kernel's 9.23 ms tick
 *  moves it). */
export const MT_TIMEOUT = 762;

/** A new editor's writing language: English whatever the phone's language (Memo's badge "T9 E"
 *  and "Inn" for 466 with the phone in Polish, by the SIM's Automatic and with Polski chosen:
 *  refs/hle-pl/memo-edit, probes memoauto and memopolski). Writing options > Writing language
 *  changes it for that editor; whether the phone keeps the choice for later editors is NOT
 *  ESTABLISHED. */
export function writingLang(): Lang {
  return 'en';
}

/** What a character costs against the field's size. Memo counts UTF-8 bytes (text-symbols-all:
 *  ASCII 1, "£" or "«" 2, "€" 3); messages will count GSM septets. */
export type Measure = (ch: string) => number;
export const utf8: Measure = (ch) => {
  const c = ch.codePointAt(0)!;
  return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
};

export interface EditorOptions {
  lang: Lang;
  max: number;
  box?: TextBox;
  measure?: Measure;
  t9?: boolean;
  kase?: Case;
}

/** A key's multi-tap list in place of the language's, already in its case (2D: the message
 *  body with Character support GSM alphabet; apps/messages/charset.ts) */
export type KeyList = (key: string, upper: boolean) => string[];

/** a character being typed by multi-tap: its key and place in the key's list */
interface Pending {
  key: string;
  i: number;
  upper: boolean;
}

export class TextEditor {
  chars: string[] = [];
  cursor = 0;
  lang: Lang;
  max: number;
  measure: Measure;
  box: TextBox;
  t9: boolean;
  /** 123: digits only */
  num = false;
  kase: Case;
  /** the case as last chosen (by `#` or the input methods), whatever the text has made of it
   *  since: the input method list opens on it (text-options pl-input-method: T9 Abc with the
   *  badge at T9 ab after a capital) */
  mode: Case;
  /** a multi-tap character at chars[cursor - 1] waiting for the time-out */
  pending: Pending | null = null;
  /** the T9 word at chars[word.start .. cursor): the core's text (its last `core.word`
   *  characters still being composed, drawn inverted) */
  word: { start: number; core: Core } | null = null;
  /** the last T9 key found no word: the left soft key reads Spell */
  spell = false;
  /** the cursor's blink phase (drawn when true) */
  cursorOn = true;
  /** the last change restarts the cursor's blink (most do; a case change by `#` does not) */
  blinkReset = true;
  /** the last change left the text area as it was (see multitap) */
  stale = false;
  private staleSet = false;
  private timer = 0;

  constructor(o: EditorOptions, public changed: () => void = () => undefined) {
    this.lang = o.lang;
    this.max = o.max;
    this.measure = o.measure ?? utf8;
    this.box = o.box ?? MEMO_BOX;
    this.t9 = o.t9 ?? true;
    this.kase = o.kase ?? 'Ab';
    this.mode = this.kase;
  }

  get text(): string {
    return this.chars.join('');
  }

  /** characters left: the counter in the title */
  get used(): number {
    let n = 0;
    for (const c of this.chars) n += this.measure(c);
    return n;
  }

  get left(): number {
    return this.max - this.used;
  }

  get empty(): boolean {
    return this.chars.length === 0;
  }

  /** something is drawn inverted */
  get composing(): boolean {
    return !!this.pending || !!this.word;
  }

  // ---- the case

  /** Abc applies at the start and after a sentence's end and a space; a new line is not a
   *  start (text-multitap: "Hgd!\n" then 2 types "a"; text-case: "a." stays abc, "a. " turns
   *  Abc). */
  private sentenceStart(at = this.cursor): boolean {
    if (at === 0) return true;
    return this.chars[at - 1] === ' ' && at >= 2 && SENTENCE_END.has(this.chars[at - 2]);
  }

  /** after a commit or a deletion the case follows the place, unless it is ABC (text-case: a
   *  manual abc at the start stays until something is typed, then ". " still brings Abc) */
  private recase() {
    if (this.num || this.kase === 'AB') return;
    this.kase = this.sentenceStart() ? 'Ab' : 'ab';
  }

  /** a new character waiting: it can only bring Abc (text-multitap: "G" waits under Abc, "! "
   *  shows Abc while the space still waits) */
  private upcase() {
    if (this.num || this.kase === 'AB') return;
    if (this.sentenceStart()) this.kase = 'Ab';
  }

  /** `#`: the next mode (text-modes) */
  nextMode() {
    this.commit();
    // only entering 123 restarts the cursor's blink (text-modes frames: the cursor comes on with
    // the 123 badge; the other badges change under a running blink)
    if (this.num) {
      this.num = false;
      this.kase = 'Ab';
    } else if (this.kase === 'Ab') this.kase = 'ab';
    else if (this.kase === 'ab') this.kase = 'AB';
    else this.num = true;
    this.mode = this.kase;
    this.touch(this.num);
  }

  /** an input method chosen from the writing options (text-options) */
  setMode(t9: boolean, kase: Case, num: boolean) {
    this.commit();
    this.t9 = t9;
    this.kase = this.mode = kase;
    this.num = num;
    this.touch();
  }

  /** a writing language chosen from the writing options (text-options: the T9 badge's letter
   *  turns P) */
  setLang(lang: Lang) {
    this.commit();
    this.lang = lang;
    this.touch();
  }

  /** long `#`: T9 on or off, the case kept (text-modes) */
  toggleT9() {
    this.commit();
    if (this.num) return;
    this.t9 = !this.t9;
    this.touch();
  }

  // ---- editing

  private room(ch = 'a'): boolean {
    return this.used + this.measure(ch) <= this.max;
  }

  private insert(ch: string) {
    this.chars.splice(this.cursor, 0, ch);
    this.cursor++;
  }

  /** commit what is being composed */
  commit() {
    cancel(this.timer);
    this.timer = 0;
    const was = this.composing;
    this.pending = null;
    this.word = null;
    this.spell = false;
    if (was) this.recase();
  }

  /** a key's character, from a short press released: multi-tap, T9 or 123 */
  type(key: string) {
    if (this.num) {
      this.commit();
      if (this.room(key)) this.insert(key);
      this.recase();
      return this.touch();
    }
    if (key === '0') return this.multitap(KEY0, key);
    if (this.t9 && key !== '0') return this.t9key(key);
    if (this.keyList) {
      const upper = this.pending?.key === key ? this.pending.upper : this.kase !== 'ab';
      return this.multitap(this.keyList(key, upper), key, true);
    }
    this.multitap(MULTITAP[this.lang][key], key);
  }

  /** (2D) multi-tap lists of the editor's own, in their case (EditorOptions' KeyList) */
  keyList: KeyList | null = null;

  /** a key held: its digit, at once (text-multitap: the long press's frame 963 ms after it went
   *  down) */
  digit(key: string) {
    if (this.t9 && !this.num && !this.pending && this.t9digit(key)) return;
    this.commit();
    if (this.room(key)) this.insert(key);
    this.recase();
    this.touch();
  }

  /** a character from elsewhere: a symbol from the picker leaves the case as it was
   *  (text-symbols-all: T9 Ab through all 45), a space from the picker's key 0 sets it by the
   *  place (text-symbols: T9 ab after "«® ") */
  put(ch: string, recase = true) {
    this.commit();
    if (this.room(ch)) this.insert(ch);
    if (recase) this.recase();
    this.touch();
  }

  private multitap(list: string[], key: string, exact = false) {
    const p = this.pending;
    const cased = (ch: string, upper: boolean) => (exact ? ch : this.cased(ch, upper));
    if (p && p.key === key) {
      p.i = (p.i + 1) % list.length;
      this.chars[this.cursor - 1] = cased(list[p.i], p.upper);
    } else {
      const was = this.composing;
      this.commit();
      // the field is full: the key does nothing (text-wrap: the cursor blinks on undisturbed)
      if (!this.room()) return was ? this.touch() : undefined;
      const upper = this.kase !== 'ab';
      this.pending = { key, i: 0, upper };
      this.insert(cased(list[0], upper));
      this.upcase();
      // A space that starts past TEXT.caret (its cursor goes to the next line) leaves the text
      // area unredrawn: the character before it stays inverted, or the old cursor stays
      // (text-wrap w20, text-hang): only the counter changes until the space commits.
      const L = layout(this.chars, this.box);
      const sx = width(this.box.font, this.chars.slice(L.lines[lineOf(L.lines, this.cursor - 1)].start, this.cursor - 1).join(''));
      if (list[0] === ' ' && sx > this.box.caret) {
        this.stale = true;
        this.staleSet = true;
        cancel(this.timer);
        this.timer = after(MT_TIMEOUT, () => {
          this.timer = 0;
          this.commit();
          this.touch();
        });
        this.touch();
        return;
      }
    }
    cancel(this.timer);
    this.timer = after(MT_TIMEOUT, () => {
      this.timer = 0;
      this.commit();
      this.touch();
    });
    this.touch();
  }

  private cased(ch: string, upper: boolean): string {
    return upper ? ch.toUpperCase() : ch;
  }

  // ---- T9

  /** the T9 shift for a new word: a capital at a sentence's start in Ab, caps lock in AB */
  private shiftFor(): number {
    return this.kase === 'AB' ? 2 : this.kase === 'Ab' ? 1 : 0;
  }

  private t9key(key: string) {
    if (this.pending) this.commit();
    let w = this.word;
    if (!w) {
      const core = t9Core(this.lang, this.shiftFor());
      if (!core) return;
      w = { start: this.cursor, core };
    }
    const st = w.core.key(+key - 1);
    // the key uses up Ab's capital, found or not (text-spell: T9 ab with "Honey"; the core's
    // one-shot shift)
    if (this.kase === 'Ab') this.kase = 'ab';
    if (st !== 0) {
      // no word goes on with this key: the word stays, the left soft key reads Spell
      if (st === 7 && this.word) this.spell = true;
      return this.touch();
    }
    this.spell = false;
    this.word = w;
    this.sync();
  }

  /** the core's word into the text */
  private sync() {
    const w = this.word!;
    const oldLen = this.cursor - w.start;
    let budget = this.max - this.used;
    for (let i = w.start; i < w.start + oldLen; i++) budget += this.measure(this.chars[i]);
    const fit: string[] = [];
    for (const c of w.core.text) {
      budget -= this.measure(c);
      if (budget < 0) break;
      fit.push(c);
    }
    this.chars.splice(w.start, oldLen, ...fit);
    this.cursor = w.start + fit.length;
    this.touch();
  }

  /** where the inverted part of the T9 word starts */
  get compStart(): number {
    const w = this.word;
    if (!w) return this.cursor;
    return Math.max(w.start, this.cursor - w.core.word);
  }

  /** a digit held while T9 composes: an explicit character inside the word (text-multitap:
   *  "i6"); with nothing composed it starts a word */
  private t9digit(d: string) {
    let w = this.word;
    if (!w) {
      const core = t9Core(this.lang, this.shiftFor());
      if (!core) return false;
      w = { start: this.cursor, core };
    }
    if (w.core.char(d) !== 0) return true;
    this.word = w;
    this.sync();
    return true;
  }

  /** a word spelt in the Add word popup: it takes the place of the word T9 was composing, as
   *  typed, and T9 learns it (text-spell) */
  addWord(w: string) {
    const start = this.word ? this.word.start : this.cursor;
    const len = this.word ? this.cursor - start : 0;
    cancel(this.timer);
    this.pending = null;
    this.word = null;
    this.spell = false;
    this.chars.splice(start, len, ...w);
    this.cursor = start + [...w].length;
    learn(this.lang, w);
    this.recase();
    this.touch();
  }

  /** `down` / `up` while a word is composed: the next or previous candidate */
  cycle(dir: 1 | -1) {
    if (!this.word) return false;
    // an alternative: Options again (text-spell again-next); round the list back to its first,
    // Spell, to spell a word it does not have (text-t9-en wrapped, text-t9-pl long-alt)
    const core = this.word.core;
    if (core.cycle(dir) === 0) {
      this.spell = dir === 1 && core.sel === 1;
      this.sync();
    } else this.touch();
    return true;
  }

  // ---- deleting and moving

  /** Clear: the composed word's last key, the waiting character, or the character before the
   *  cursor */
  clear(held = false) {
    // T9, Clear held: reaching a word, a repeat composes that word again, deleting nothing;
    // the next ones take its keys away (text-fields bodyclear: "Good" inverted, then "Inn",
    // "In", "I"). Pressed again instead, it deletes the letter (text-t9-en clear-letter).
    if (held && this.t9 && !this.num && !this.word && !this.pending && this.cursor > 0 && !/[ \n]/.test(this.chars[this.cursor - 1])) {
      let s = this.cursor;
      while (s > 0 && !/[ \n]/.test(this.chars[s - 1])) s--;
      const core = t9Core(this.lang, 0);
      if (core && core.reopen(this.chars.slice(s, this.cursor))) {
        this.word = { start: s, core };
        this.touch();
        return;
      }
    }
    if (this.word) {
      const core = this.word.core;
      this.spell = false;
      core.clear();
      this.sync();
      // its last key gone, the word is no longer composed (what the core settled stays)
      if (!core.word) {
        this.word = null;
        this.recase();
      }
      return;
    }
    if (this.pending) {
      cancel(this.timer);
      this.pending = null;
    }
    if (this.cursor > 0) {
      this.chars.splice(this.cursor - 1, 1);
      this.cursor--;
    }
    this.recase();
    this.touch();
  }

  /** long Clear: everything */
  clearAll() {
    cancel(this.timer);
    this.pending = null;
    this.word = null;
    this.spell = false;
    this.chars = [];
    this.cursor = 0;
    this.recase();
    this.touch();
  }

  /** left / right: the cursor one character along (what is composed is committed first) */
  move(dir: 1 | -1) {
    const was = this.composing;
    this.commit();
    const at = this.cursor;
    if (!was || dir < 0) this.cursor = Math.max(0, Math.min(this.chars.length, this.cursor + dir));
    // moving does not change the case (text-scroll: abc stays at the text's start)
    if (was || this.cursor !== at) this.touch();
  }

  /** up / down outside a word: the cursor to the nearest place on the line above or below;
   *  from the first line up goes to the start, from the last down to the end (text-wrap,
   *  text-lines, text-scroll). Nothing happens where it cannot move (no redraw: the cursor
   *  blinks on). */
  line(dir: 1 | -1, layout: Layout, ends = true): boolean {
    const { lines } = layout;
    const li = lineOf(lines, this.cursor);
    const to = li + dir;
    // a host whose fields go on above or below takes the key there (the message body's first
    // line: up goes to To; text-fields up-to)
    if (!ends && (to < 0 || to >= lines.length)) return false;
    const was = this.composing;
    this.commit();
    const x = width(this.box.font, this.chars.slice(lines[li].start, this.cursor).join(''));
    const at = this.cursor;
    if (to < 0) this.cursor = 0;
    else if (to >= lines.length) this.cursor = this.chars.length;
    else this.cursor = nearest(this.chars, lines[to], x, to === lines.length - 1, this.box.font);
    if (was || this.cursor !== at) this.touch();
    return true;
  }

  /** a change: the cursor shows at once and blinks from here (unless `reset` is false) */
  touch(reset = true) {
    if (this.staleSet) this.staleSet = false;
    else this.stale = false;
    this.blinkReset = reset;
    if (reset) this.cursorOn = true;
    this.changed();
  }
}

// ---- layout and drawing

export interface Line {
  start: number;
  end: number;
}

export interface Layout {
  lines: Line[];
}

/** The text area's geometry (text-wrap, text-lines): text in bold 16 px from x 4, lines 16 rows
 *  apart. */
export const TEXT = {
  x: 4,
  /** a character fits on a line while it ends within this many pixels (the line's advance
   *  widths: "adadadadadadada...." is 117 and fits, 17 digits are 119 and do not) */
  w: 117,
  /** the cursor after the last character shows at the start of the next line once it would be
   *  further in than this ("...a.." 111 keeps it, "...a..." 114 moves it; between them not
   *  established) */
  caret: 111,
  line: 16,
  /** the text, the inverted composition (a box, the text in it) and the cursor: Ocean's 0xDF1B,
   *  white and 0x20E4, white; by theme as a time entry's (mmi/theme.ts; refs/hle/settings-theme-
   *  text-skyline/04-typed: 0x18C3, black and 0xE73C, black) */
  get color() { return T.entryText; },
  get invBg() { return T.entryPart; },
  get invFg() { return T.entryPartText; },
  get cursor() { return T.cursor; },
};

/** Where and how a text editor draws: the font, the first line's top-left, the lines shown,
 *  the fitting width and the cursor's wrap point (see TEXT), the text's colour. */
export interface TextBox {
  font: Font;
  x: number;
  y: number;
  rows: number;
  fit: number;
  caret: number;
  color: number;
  /** where a T9 word's inverted box starts against its text: a column to the left in Memo's
   *  bold font, at it in the message body's regular one (text-t9-words "Good", text-fields
   *  body-good) */
  wordDx?: number;
  /** the cursor's top against the line's (the message body's stands a row higher) */
  cursorDy?: number;
  /** rows from a line to the next (default TEXT.line, 16; the message body's 17: refs/hle/
   *  msg-reply/05-forward "call me" at y 56 under y 39) */
  pitch?: number;
  /** a multi-tap character's inverted box against its line (the message body's a row higher:
   *  refs/hle/msg-multitap-keys/01-k1-01, rows 38-53 for a line at 39) */
  pendDy?: number;
}

/** Memo's text area (text-wrap, text-lines, text-scroll) */
export const MEMO_BOX: TextBox = { font: Font.F16B, x: TEXT.x, y: 21, rows: 5, fit: TEXT.w, caret: TEXT.caret, get color() { return TEXT.color; }, wordDx: -1 };

/** Break the text into lines: at new lines, and at spaces when the next word does not fit; a
 *  word longer than a line breaks where the line is full. Spaces never break: one that does not
 *  fit hangs at the end of its line. */
export function layout(chars: string[], box: TextBox = MEMO_BOX): Layout {
  const maxW = box.fit;
  const lines: Line[] = [];
  let start = 0;
  while (start <= chars.length) {
    let w = 0, i = start, lastSpace = -1;
    let end = chars.length, next = chars.length + 1;
    for (; i < chars.length; i++) {
      const c = chars[i];
      if (c === '\n') {
        end = i;
        next = i + 1;
        break;
      }
      const cw = width(box.font, c);
      if (c !== ' ' && w + cw > maxW) {
        if (lastSpace >= start) {
          end = lastSpace + 1;
          next = lastSpace + 1;
        } else {
          end = i;
          next = i;
        }
        break;
      }
      w += cw;
      if (c === ' ') lastSpace = i;
    }
    if (i >= chars.length) {
      end = chars.length;
      next = chars.length + 1;
    }
    lines.push({ start, end });
    if (next > chars.length) break;
    start = next;
  }
  return { lines };
}

export function lineOf(lines: Line[], at: number): number {
  for (let i = lines.length - 1; i >= 0; i--) if (at >= lines[i].start) return i;
  return 0;
}

/** Where the cursor shows: its line and x from the text's left. Past TEXT.caret it shows at the
 *  start of the next line (which may hold nothing yet). */
export function caret(L: Layout, chars: string[], at: number, box: TextBox = MEMO_BOX): { line: number; x: number } {
  const li = lineOf(L.lines, at);
  const x = width(box.font, chars.slice(L.lines[li].start, at).join(''));
  return x > box.caret ? { line: li + 1, x: 0 } : { line: li, x };
}

/** The position on line `l` nearest x. A line's own end is not a place the cursor can go to
 *  from above or below (it is the next line's start, or its new line), except at the text's end
 *  (text-lines, text-scroll: up from "t" on the last line goes before the "p" of "p\n"). */
function nearest(chars: string[], l: Line, x: number, last: boolean, font: Font): number {
  let w = 0, best = l.start, bestD = Infinity;
  const end = last ? l.end : Math.max(l.start, l.end - 1);
  for (let i = l.start; i <= end; i++) {
    const d = Math.abs(w - x);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
    if (i < end) w += width(font, chars[i]);
  }
  return best;
}

/** Draw the text (and its cursor or inverted composition) in the box from row `top`, `rows`
 *  lines high, scrolled so the cursor's line shows. */
export function drawText(g: Gfx, ed: TextEditor, scroll: { first: number }, bar = true) {
  const box = ed.box, top = box.y, rows = box.rows, F = box.font;
  const L = layout(ed.chars, box);
  const cp = caret(L, ed.chars, ed.cursor, box);
  const cl = cp.line;
  if (cl < scroll.first) scroll.first = cl;
  if (cl >= scroll.first + rows) scroll.first = cl - rows + 1;
  const comp = ed.word ? [ed.compStart, ed.cursor] : ed.pending ? [ed.cursor - 1, ed.cursor] : null;
  for (let r = 0; r < rows; r++) {
    const li = scroll.first + r;
    const l = L.lines[li];
    const y = top + r * (box.pitch ?? TEXT.line);
    // the cursor is drawn over the text (text-wrap: a whole white column through the letters)
    const cur = !comp && ed.cursorOn && li === cl;
    if (!l) {
      if (cur) g.vline(box.x + cp.x, y + (box.cursorDy ?? 0), TEXT.line, TEXT.cursor);
      break;
    }
    // the inverted part's box first, all of it, then the letters over it: a T9 word's box
    // starts a column before it, a multi-tap character's at its own left (text-t9-en "Good",
    // text-multitap "."; text-t9-pl "dzień": the box must not cover the letter before)
    let x = box.x;
    for (let i = l.start; i < l.end; i++) {
      const cw = width(F, ed.chars[i]);
      // (a space waiting on T9's 0 sits on its line: wave 3C, refs/hle/msg-long-send/03-one-sixty)
      const pd = ed.t9 && ed.chars[i] === ' ' ? 0 : box.pendDy ?? 0;
      if (comp && i >= comp[0] && i < comp[1])
        g.fill(ed.word ? x + (box.wordDx ?? -1) : x, ed.word ? y : y + pd, cw, TEXT.line, TEXT.invBg);
      x += cw;
    }
    x = box.x;
    for (let i = l.start; i < l.end; i++) {
      const c = ed.chars[i];
      const inv = comp && i >= comp[0] && i < comp[1];
      const dy = inv && !ed.word ? box.pendDy ?? 0 : 0;
      if (c !== ' ' && c !== '\n') {
        if (inv && dy) {
          // a box a row higher than its line: the letter's last row below it stays in the
          // text's colour (2D: refs/hle/msg-multitap-lower/30-k5-01, "j")
          text(g, F, c, x, y, box.color);
          const [cx0, cy0, cx1, cy1] = [g.cx0, g.cy0, g.cx1, g.cy1];
          g.clip(x, y + dy, width(F, c), TEXT.line);
          text(g, F, c, x, y, TEXT.invFg);
          g.cx0 = cx0; g.cy0 = cy0; g.cx1 = cx1; g.cy1 = cy1;
        } else text(g, F, c, x, y, inv ? TEXT.invFg : box.color);
      }
      x += width(F, c);
    }
    // inside the text the cursor stands a column to the left, in the gap after the character
    // before it; after the last character at the pen position (text-wrap left / up / down)
    if (cur) g.vline(box.x + cp.x - (ed.cursor < ed.chars.length ? 1 : 0), y + (box.cursorDy ?? 0), TEXT.line, TEXT.cursor);
  }
  const n = Math.max(L.lines.length, cl + 1);
  if (bar && n > rows) scrollBar(g, top - 3, rows, n, scroll.first);
  return L;
}

/** The text's scroll bar (text-scroll): a white column x 123-125 over the area's rows (93 from
 *  row 18), and in it a thumb at x 124-125 for the lines shown: floor(93 * shown / lines) rows at
 *  floor((93 - that) * first / (lines - shown)), less a row at each end (6 lines: 75 rows, 24
 *  lines: 17; at the top from row 19, at the bottom to row 109). */
function scrollBar(g: Gfx, y0: number, shown: number, n: number, first: number) {
  const track = 93;
  g.fill(123, y0, 3, track, 0xffff);
  const h = Math.floor((track * shown) / n);
  const y = y0 + Math.floor(((track - h) * first) / (n - shown));
  g.fill(124, y + 1, 2, h - 2, 0xc618);
}
