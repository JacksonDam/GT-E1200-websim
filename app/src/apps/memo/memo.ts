import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { changed, keep } from '../../model/persist';
import { sound } from '../../sound';
import { POPUP_LAG } from '../../sound/tones';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, menuFrame } from '../../mmi/ui';
import { K, scrollThumb, tabArrows } from '../../mmi/chrome';
import { EditorScreen } from '../../mmi/screens/editor';
import { CheckList, ListScreen } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question, wrap } from '../../mmi/screens/popup';
import { PAGE, TextViewer } from '../../mmi/screens/viewer';
import { writingList } from '../../mmi/screens/writing';
import { layout, MEMO_BOX, writingLang } from '../../text/editor';
import { settings } from '../settings/store';
import { today, ymd, type Day } from '../calendar/calendar';

/**
 * Memo (main menu 6), as the firmware does it on e1200-hle (refs/hle/memo-*): up to ten memos of
 * 70 UTF-8 bytes (the editor's counter: block 1E), newest first, each with the date it was last
 * saved; kept in the phone's flash (model/persist.ts `e1200.nor`).
 *
 * - The list: "Memo"; "Empty" with Create / Back, else a row per memo (the memo icon 2b9eb0 at
 *   (2, row + 2), its text on one line, new lines left out, in bold 16 px at x 19: cut with "..."
 *   or scrolling when highlighted), Options / Back. OK views; Options: View, Create, Delete (no
 *   question: "Deleted"), Delete multiple (Multiple, All). It opens on the first memo.
 * - Create, past ten: "Memo list full. Delete some items" with Delete (the Multiple list) / Back.
 * - The view: the text wrapped at 124 px (words broken where a line is full), a blank line and
 *   "Date : 15/06/2012", bold 16 px from (3, 17), 16 px apart, scrolling a line a key; arrows in
 *   the title with more than one memo: left / right go to the previous / next (round), and the
 *   list follows. OK edits; Options: Edit, Delete.
 * - The editor (block 1E's): OK or Options > Save saves ("Saved", 0.72 s, then the list with the
 *   memo first and highlighted); nothing typed: "Unable to save. Message empty". Exit, Back on
 *   nothing and End leave at once when nothing changed (to the list for a new memo, the view for
 *   an edit; End: the idle screen); changed: "Save?": Yes saves, No leaves.
 */
export interface Memo {
  text: string;
  /** the day it was saved (calendar.ts Day: UTC midnight ms) */
  date: Day;
}

export const MEMO_MAX = 10;
export const memos: Memo[] = [];
keep('nor', 'memo', (v) => memos.splice(0, memos.length, ...(v as Memo[])), () => memos);

const ICON_MEMO = 'cla/2b9eb0';

/** the memo on one line: its new lines left out (memo-long/11-list2: "A\ne\ni" is "Aei") */
const oneLine = (m: Memo) => m.text.replace(/\n/g, '');

/** "Saved" and "Deleted" show 0.72 s, then the list (memo-edit save: the popup at +315.4 ms, the
 *  list at +1034.6; memo-delete: +201.6, +918.5): removed 710 ms after their frame, the list's
 *  own 7.8 ms after that; a key closes them on its release */
const DONE_MS = 710;
/* The popups' own times after their key are the flash being written: 190.0-201.7 ms after Yes or
 * a digit, 315.4-320.2 after OK in the editor; they move by a few ms between captures (and moved
 * with e1200-hle's flash fix), so each path uses its flow's (memo-save, memo-multi, memo-delete;
 * OK the middle of memo-list, memo-edit and memo-long). */

/** an info popup that a key closes: "Saved", "Deleted"; `lag` its frame after the key */
function done(line: string, lag: number, then: () => void): Popup {
  const p = new Popup(ICON.info, [line], DONE_MS + lag, then);
  p.anyKey = true;
  p.lag = { enter: lag, update: lag };
  sound.play('info', { lag });
  return p;
}

/** an alert popup that a key closes: "Unable to save. Message empty", "Nothing selected" */
function alert(lines: string[], lag: number, ms: number): Popup {
  const p = new Popup(ICON.alert, lines, ms);
  p.anyKey = true;
  p.lag = { enter: lag, update: lag };
  sound.play('error', { lag });
  return p;
}

function save(i: number | null, text: string) {
  const m = { text, date: today() };
  if (i !== null) memos.splice(i, 1);
  memos.unshift(m);
  changed();
}

function remove(which: number[]) {
  for (const i of [...which].sort((a, b) => b - a)) memos.splice(i, 1);
  changed();
}

// ---- the list

export class MemoList extends ListScreen {
  /** opening 10.8 ms after the menu's digit frame; a move 6.2 (memo-list move); back from the
   *  view 7.8 (memo-list back) */
  constructor() {
    super(str(303), [], undefined, { mark: 'none', keys: [sstr(5), sstr(1)], lag: { enter: 10.8, update: 6.2, resume: 7.8 } });
    this.refresh();
  }

  /** the rows again from the memos, the highlight kept in the list */
  refresh() {
    this.rows = memos.map((m) => ({ text: oneLine(m), icon: ICON_MEMO }));
    this.sel = Math.max(0, Math.min(this.sel, this.rows.length - 1));
    this.topRow = Math.max(0, Math.min(this.topRow, this.sel, this.rows.length - 5));
    if (this.sel >= this.topRow + 5) this.topRow = this.sel - 4;
  }

  /** the first memo highlighted (after a save) */
  first() {
    this.sel = this.topRow = 0;
  }

  resume() {
    this.refresh();
    super.resume();
  }

  /** as last refreshed: a list under a popup is not drawn again until it is on top (memo-multi/
   *  18-all-deleted: "Deleted" over the rows just deleted) */
  paint(g: Gfx) {
    if (this.rows.length) return super.paint(g);
    // the empty list: "Empty" in regular 16 px, centred at y 56 (text-memo)
    menuFrame(g, str(303), sstr(29), sstr(1), true);
    const e = str(5);
    text(g, Font.F16, e, (W - width(Font.F16, e)) >> 1, 56, C.text);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (!this.rows.length) {
      if (k === 'lsk' || k === 'ok') phone.push(memoEditor(this));
      else if (k === 'rsk') phone.pop(this);
      else if (k === 'end') phone.home();
      return;
    }
    if (k === 'ok') phone.push(new MemoView(this, this.sel));
    else if (k === 'lsk') listOptions(this);
    else if (k.length !== 1) super.key(k, how);   // digits do nothing here
  }
}

/** Options: View, Create, Delete, Delete multiple (Multiple, All) (memo-options) */
function listOptions(list: MemoList) {
  const o: OptionsPopup = new OptionsPopup([{ text: str(111) }, { text: sstr(29) }, { text: str(99) },
    { text: str(75), sub: [{ text: str(101) }, { text: str(0) }] }], (path) => {
    switch (path[0]) {
      case 0:
        phone.pop(o);
        phone.push(new MemoView(list, list.sel));
        return;
      case 1:
        if (memos.length >= MEMO_MAX) return full(o);
        phone.pop(o);
        phone.push(memoEditor(list));
        return;
      case 2:
        // no question: "Deleted" over the options at +201.6 ms (+4.9 the options' digit frame)
        remove([list.sel]);
        phone.push(done(str(116), 201.6 - 3.4, () => phone.pop(o)));
        return;
      case 3:
        if (path[1] === 0) {
          phone.pop(o);
          multiple();
        } else {
          // All: "Delete all?" over the options; No back to the list (memo-multi all-no)
          phone.push(new Question([str(117)], () => {
            remove(memos.map((_, i) => i));
            phone.push(done(str(116), 191.4, () => phone.pop(o)));
          }, () => phone.pop(o)));
        }
    }
  });
  phone.push(o);
}

/** "Memo list full. Delete some items" (memo-full): Delete opens Multiple, Back returns to the
 *  list; it does not time out */
function full(o: OptionsPopup) {
  const p = new Popup(ICON.alert, wrap(str(538)), 0);
  p.keys = [sstr(10), sstr(1)];
  p.lag = { enter: 12.4, update: 12.4 };
  sound.play('error', { lag: POPUP_LAG });
  p.key = (k, how) => {
    if (how !== 'down') return;
    if (k === 'lsk') {
      phone.pop(p);
      phone.pop(o);
      multiple();
    } else if (k === 'rsk') {
      phone.pop(p);
      phone.pop(o);
    } else if (k === 'end') phone.home();
  };
  phone.push(p);
}

/** Multiple: All and the memos, ticked with OK; Delete: nothing ticked "Nothing selected", all
 *  of them "Delete all?", else "Delete?" (memo-multi) */
function multiple() {
  const c: CheckList = new CheckList(str(101), [str(0), ...memos.map(oneLine)], [], sstr(10), (ticked) => {
    const which = ticked.slice(1).flatMap((t, i) => (t ? [i] : []));
    if (!which.length) return phone.push(alert([str(6)], 10.8, 2023));
    phone.push(new Question([str(which.length === memos.length ? 117 : 4)], () => {
      remove(which);   // the highlight kept where it can be (memo-full/09-nine)
      phone.push(done(str(116), 192.9, () => phone.pop(c)));
    }));
  }, true);
  c.lag = { enter: 11.1, update: 7.3, resume: 10.0 };
  phone.push(c);
}

// ---- the view

/** "Date : 15/06/2012" (the Date format setting decides the order: YYYY/MM/DD a guess) */
function dateLine(d: Day): string {
  const [y, m, dd] = ymd(d), p = (n: number) => String(n).padStart(2, '0');
  return `${str(282)} : ${settings.dateYMD ? `${y}/${p(m)}/${p(dd)}` : `${p(dd)}/${p(m)}/${y}`}`;
}

export class MemoView extends TextViewer {
  index = 0;

  /** opening 18.5 ms after OK (memo-long view: 14.6 in memo-list), a scroll 11.4 ms after the
   *  key's press (memo-long scroll), another memo 13.7 (memo-list next) */
  constructor(public list: MemoList, i: number) {
    super(str(303), [], PAGE.help);
    this.lag = { enter: 14.6, update: 13.7, resume: 13.8 };
    this.show(i);
  }

  /** more than one memo (the title's arrows), as when it was drawn (memo-delete/04-view-deleted) */
  many = false;

  show(i: number) {
    this.index = i;
    this.many = memos.length > 1;
    this.list.sel = i;
    this.top = 0;
    const m = memos[i], chars = [...m.text];
    // a character fits while it ends within 122-126 px (memo-long/04-view: "gjgj...gj" 122 fits,
    // "Adadadadadadadada" + "d", 127, does not): 124 used
    const L = layout(chars, { ...MEMO_BOX, fit: 124 });
    this.lines = [...L.lines.map((l) => chars.slice(l.start, l.end).join('').replace(/ +$/, '')), '', dateLine(m.date)];
  }

  paint(g: Gfx) {
    menuFrame(g, this.title, sstr(5), sstr(1), true);
    if (this.many) tabArrows(g);
    for (let k = 0; k < 5 && this.top + k < this.lines.length; k++)
      text(g, Font.F16B, this.lines[this.top + k], 3, 17 + 16 * k, C.text);
    if (this.lines.length > 5) scrollThumb(g, this.top, 5, this.lines.length, 17, 95, K.thumb, 126);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = memos.length;
    switch (k) {
      case 'up':
      case 'down': {
        const t = Math.max(0, Math.min(this.lines.length - 5, this.top + (k === 'down' ? 1 : -1)));
        if (t !== this.top) {
          this.top = t;
          phone.invalidate(11.4);
        }
        return;
      }
      case 'left':
      case 'right':
        if (n > 1) {
          this.show((this.index + (k === 'right' ? 1 : n - 1)) % n);
          phone.invalidate();
        }
        return;
      case 'ok':
        return phone.push(memoEditor(this.list, this));
      case 'lsk': {
        const o: OptionsPopup = new OptionsPopup([{ text: str(103) }, { text: str(99) }], ([i]) => {
          if (i === 0) {
            phone.pop(o);
            phone.push(memoEditor(this.list, this));
          } else {
            remove([this.index]);
            phone.push(done(str(116), 201.7 - 3.4, () => {
              phone.pop(o);
              phone.pop(this);
            }));
          }
        });
        return phone.push(o);
      }
      case 'rsk':
        return phone.pop(this);
      case 'end':
        return phone.home();
    }
  }
}

// ---- the editor

/**
 * The memo editor (block 1E's EditorScreen): "70 Memo", 70 bytes, T9 on in the writing language;
 * for an edit (from `view`) the memo's text with the cursor at its end. Options: Save, Writing
 * options, Exit (text-options, memo-save).
 */
export function memoEditor(list: MemoList, view?: MemoView): EditorScreen {
  const editing = view ? view.index : null;
  const was = view ? memos[view.index].text : '';
  const dirty = (s: EditorScreen) => !s.ed.empty && s.ed.text !== was;
  /** leave without saving: to the view of an edited memo, else the list */
  const leave = (s: EditorScreen) => phone.pop(s);
  /** save, "Saved", then the list with the memo first; `lag` the popup's frame after the key;
   *  nothing typed: "Unable to save. Message empty" (`empty`: its frame after the key; it lasts
   *  2031 ms from its frame: memo-save empty) */
  const keep = (s: EditorScreen, lag: number, empty: number, under: Screen[] = [], end = false) => {
    if (s.ed.empty) {
      // over the options too, which close with it (memo-save/05-empty-save: dimmed twice)
      const a = alert(wrap(str(537)), empty, empty + 2031);
      a.done = () => under.forEach((u) => phone.pop(u));
      return phone.push(a);
    }
    // the word being typed is saved as it shows, still inverted under "Saved" (memo-list/01-saved)
    save(editing, s.ed.text);
    list.first();
    phone.push(done(str(69), lag, () => {
      for (const u of under) phone.pop(u);
      if (view) phone.pop(view);
      phone.pop(s);
      if (end) phone.home();
    }));
  };
  const s = new EditorScreen(str(303), { lang: writingLang(), max: 70, t9: lastT9 }, {
    ok: (e) => keep(e, 318.5, 132.4),
    options: (e) => {
      const o: OptionsPopup = new OptionsPopup([{ text: str(62) }, { text: str(317) }, { text: str(283) }], ([i]) => {
        if (i === 0) {
          keep(e, 197.7, 12.4, [o]);
        } else if (i === 1) {
          phone.pop(o);
          phone.push(writingList(e));
        } else if (dirty(e)) {
          // "Save?" over the options (text-options exit: everything dimmed twice)
          phone.push(new Question([str(68)], () => keep(e, 190.0, 0, [o]), () => {
            phone.pop(o);
            leave(e);
          }));
        } else {
          phone.pop(o);
          leave(e);
        }
      });
      phone.push(o);
    },
    back: (e) => leave(e),
    end: (e) => {
      if (!dirty(e)) return phone.home();
      // "Save?" over the editor; either answer ends on the idle screen (memo-save end-yes, end-no)
      phone.push(new Question([str(68)], () => keep(e, 194.4, 0, [], true), () => phone.home()));
    },
  });
  if (view) for (const ch of was) s.ed.put(ch);
  // opened by a digit's press in an options popup: the editor must not type its release
  // (memo-list: "Act" after Options > 2, not "Accu")
  phone.swallowHeld();
  const left = s.leave.bind(s);
  s.leave = () => {
    lastT9 = s.ed.t9;
    left();
  };
  return s;
}

/** T9 on or off as the last editor left it: the next one opens so (memo-long: the second memo,
 *  typed after a long # in the first, starts with T9 off). Whether other editors share it, and
 *  whether it outlives a power cycle, is not established. */
let lastT9 = true;

/** the list, for the main menu (it opens on the first memo: memo-list reopen) */
export function memoList(): MemoList {
  return new MemoList();
}
