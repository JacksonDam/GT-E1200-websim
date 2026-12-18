import { type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { Marquee } from '../../mmi/chrome';

/** a marquee's first step after the frame it starts from (mmi/chrome.ts: 1014 + 212.27) */
const MARQUEE_FIRST = 1014 + 212.27;
import { CheckList, RadioList } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { BoxField, FormScreen, type FormField } from '../../mmi/screens/form';
import { ICON, Popup, Question } from '../../mmi/screens/popup';
import { repeat } from '../../mmi/screens/editor';
import { TEXT } from '../../text/editor';
import { Blink } from '../messages/common';
import { network } from '../../model/network';
import { sound } from '../../sound';
import { entry } from '../entry';
import { shownAs } from '../caller';
import { settings, type Reject } from './store';
import { NumberCursor, cursorX, invertColumn } from '../../mmi/screens/numentry';

/**
 * Settings > Applications > Call > All calls > Auto reject (wave 3B; refs/hle/cross-reject-*):
 * the reject list and its "Create reject number" form, the call log's Add to reject list, and the
 * rule the network's calls go through (model/network.ts `rejects`).
 *
 * - The list: "Unknown" (calls without a number), then the numbers in the order they were added,
 *   each ticked when made; a saved contact's number shows its name (cross-reject-log/03-list).
 *   Options / tick / Back. Options: Save, Create; on a number also Edit, Delete, Delete multiple
 *   (cross-reject-create row-opts). Back with changed ticks asks "Save?" (2K's OptionsChecks).
 * - The form: Number (an entry box x 10-125, the digits bold 16 px 0xDF1B from x 13, a white
 *   cursor) and Match criteria (a box: Exactly the same as, Starts with, Ends with, Includes);
 *   Options on Number: Save, Search, Exit; on Match criteria: Change, Save; OK on the box opens
 *   the list (Select / Back). The title scrolls as a long list title does.
 * - A call whose number is ticked and matches is not rung: "<name or number> / Rejected" (info)
 *   over the screen where the ring screen would come, then the missed call card; logged as a
 *   missed call with its own icon (cla/25c624: cross-reject-create/24-recent).
 */

export const MATCH = [1119, 846, 844, 845];

/** whether a call from `number` is rejected (the list's ticked numbers, by their criteria) */
export function rejects(number: string): boolean {
  if (!number) return settings.calls.rejectUnknown;
  return settings.rejects.some((r) => r.on && (r.match === 0 ? number === r.number : r.match === 1 ? number.startsWith(r.number)
    : r.match === 2 ? number.endsWith(r.number) : number.includes(r.number)));
}
network.rejects = rejects;

// ---------------------------------------------------------------- the list

/** Options > Save (and Back's "Save?" Yes): All calls 322.3 ms after the key (2K's
 *  settings-calls-reject) */
const SAVE_MS = 322.3;

class RejectList extends CheckList {
  private was: boolean[];

  constructor() {
    super(str(816), rows(), ticks(), sstr(5), () => this.options(), false);
    this.keys = [sstr(5), sstr(1)];
    this.was = this.ticked.slice();
  }

  /** the rows again after a change (the ticks kept where they were not saved yet) */
  reload(sel = this.sel) {
    this.rows = rows().map((t) => ({ text: t }));
    this.ticked = ticks();
    this.was = this.ticked.slice();
    this.sel = Math.min(sel, this.rows.length - 1);
    this.topRow = Math.max(0, Math.min(this.topRow, this.rows.length - 5));
  }

  private keep() {
    settings.calls = { ...settings.calls, rejectUnknown: this.ticked[0] };
    settings.rejects = settings.rejects.map((r, i) => ({ ...r, on: this.ticked[i + 1] }));
    this.was = this.ticked.slice();
  }

  private saved(o: Screen | null) {
    this.keep();
    after(SAVE_MS - (o ? 7.6 : 0) - 10.8, () => {
      if (o) phone.pop(o);
      phone.pop(this);
    });
  }

  private options() {
    const onNumber = this.sel > 0;
    const ids = onNumber ? [62, 314, 103, 99, 75] : [62, 314];
    const o: OptionsPopup = new OptionsPopup(ids.map((i) => ({ text: str(i) })), ([n]) => {
      const i = ids[n];
      if (i === 62) return this.saved(o);
      if (i !== 99) phone.pop(o);
      if (i === 314) phone.push(rejectForm(null, this));
      else if (i === 103) phone.push(rejectForm(this.sel - 1, this));
      else if (i === 99) remove(this, [this.sel - 1], o);
    });
    // 11.5-13.7 ms after the key (cross-reject-create opts, row-opts, unknown-opts)
    o.lag = { enter: 12.4, update: 3.4 };
    phone.push(o);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'rsk' && this.ticked.some((t, i) => t !== this.was[i])) {
      phone.push(new Question([str(68)], () => this.saved(null), () => phone.pop(this)));
      return;
    }
    super.key(k, how);
  }
}

function rows(): string[] {
  return [str(94), ...settings.rejects.map((r) => shownAs(r.number))];
}

function ticks(): boolean[] {
  return [settings.calls.rejectUnknown, ...settings.rejects.map((r) => r.on)];
}

/** Delete: no question, "Deleted" over the options 13.3 ms after the key, the list (without the
 *  row) 720.0 ms after that (cross-reject-rules delete). NOT ESTABLISHED: Delete multiple (a
 *  ticked list). */
function remove(l: RejectList, which: number[], o: Screen) {
  after(13.3 - 12.4, () => {
    settings.rejects = settings.rejects.filter((_, i) => !which.includes(i));
    const p = new Popup(ICON.info, [str(116)], 720.0 - 10.8, () => {
      phone.pop(o);
      l.reload();
    });
    phone.push(p);
    sound.play('info', { lag: 12.4 });
  });
}

export function autoReject() {
  phone.push(new RejectList());
}

// ---------------------------------------------------------------- the form

/** The number: label regular at (5, top + 1); focused, a black box x 10-125 over the value line
 *  with the digits in bold 16 px TEXT.color from x 13 and a white cursor after them; unfocused,
 *  the digits bold at x 13 (cross-reject-create/05-typed, 07-match). Up to 20 digits (NOT
 *  ESTABLISHED). */
class NumberEntry implements FormField {
  lines = 2;
  rsk?: string;
  constructor(public form: RejectForm, public number: string) {}

  paint(g: Gfx, top: number, on: boolean, rowW: number) {
    text(g, Font.F16, str(86), 5, top + 1, on ? C.hiText : C.text);
    const y = top + 20;
    if (!on) {
      text(g, Font.F16B, this.number, 13, y, C.text);
      return;
    }
    g.fill(10, y, rowW - 2 - 10, 16, T.entry);
    text(g, Font.F16B, this.number, 13, y, TEXT.color);
    if (this.form.blink.on) invertColumn(g, cursorX(Font.F16B, this.number, this.cur.at(this.number), 13), y, 16, T.entry, TEXT.cursor);
  }

  /** the cursor (mmi/screens/numentry.ts: refs/hle/cross-reject-cursor) */
  cur = new NumberCursor();

  blur() {
    this.cur.reset();
  }

  key(k: Key, how: 'down' | 'up' | 'long'): boolean {
    if (how !== 'down') return k.length === 1 || k === 'star' || k === 'hash' || k === 'left' || k === 'right';
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      this.number = this.cur.insert(this.number, ch, 20);
      this.form.changed();
      return true;
    }
    if (this.cur.move(this.number, k)) {
      this.form.changed();
      return true;
    }
    if (k === 'rsk' && this.number) {
      const del = () => {
        this.number = this.cur.del(this.number);
        this.form.changed();
      };
      del();
      repeat(k, del);
      return true;
    }
    return false;
  }
}

class RejectForm extends FormScreen {
  blink = new Blink();
  readonly titleMarquee = new Marquee();
  num: NumberEntry;
  match: BoxField;
  criteria: number;

  constructor(public index: number | null, public list: RejectList) {
    const r = index === null ? null : settings.rejects[index];
    super(str(r ? 935 : 933), []);
    this.criteria = r?.match ?? 0;
    this.num = new NumberEntry(this, r?.number ?? '');
    this.match = new BoxField(str(941), () => str(MATCH[this.criteria]), () => this.chooseMatch());
    this.match.lsk = sstr(5);
    this.match.rsk = sstr(1);
    this.fields = [this.num, this.match];
    this.keys = [sstr(5), sstr(2)];
    // the form 14.3 ms after the options' move frame (cross-reject-create create); moves 10.0-
    // 16.5, a digit 7.7, Clear 7.6 (type, clear, match, number)
    this.lag = { enter: 14.3, update: 7.7, resume: 23.5 };
  }

  paint(g: Gfx) {
    this.keys = [sstr(5), this.num.number ? sstr(9) : sstr(2)];
    if (this.field === this.match) this.keys = [sstr(5), sstr(1)];
    const t = this.title;
    this.title = '';
    super.paint(g);
    this.title = t;
    // the title scrolls in x 2-125 (lists' long titles: mmi/screens/list.ts)
    if (width(Font.F16B, t) > 124) {
      g.clip(2, 0, 124, 16);
      text(g, Font.F16B, t, 2 + this.titleMarquee.pos, 0, C.text);
      g.unclip();
    } else text(g, Font.F16B, t, (128 - width(Font.F16B, t)) >> 1, 0, C.text);
  }

  enter() {
    super.enter();
    this.startTitle(this.lag.enter);
    this.blink.restart(() => this, this.lag.enter + 500.6);
  }

  resume() {
    super.resume();
    if (this.field === this.num) {
      this.startTitle(this.lag.resume ?? this.lag.enter);
      this.blink.restart(() => this);
    }
  }

  leave() {
    super.leave();
    this.titleMarquee.stop();
    this.blink.stop();
  }

  /** the title's first step 1209.9 ms after the form's frame (cross-reject-create marquee) */
  private startTitle(drawn: number, first = 1209.9) {
    const w = width(Font.F16B, this.title);
    if (w > 124) this.titleMarquee.start(w, 124, drawn + first - MARQUEE_FIRST, () => phone.top === this);
  }

  changed() {
    this.blink.restart(() => this);
    phone.invalidate();
  }

  /** the title scrolls only while Number is focused: Match criteria's box has the marquee, the
   *  title stands at its start (cross-reject-create match); back on Number it scrolls again, its
   *  first step 240.5 ms after the frame (number: one observation) */
  focusOn(i: number) {
    super.focusOn(i);
    this.titleMarquee.stop();
    if (this.field === this.num) {
      this.startTitle(this.lag.update, 240.5);
      this.blink.restart(() => this);
    } else this.blink.stop();
  }

  /** Match criteria's list: a radio list opening on the one chosen; Select marks it (+7.0) and
   *  the form comes back 23.5 ms after the key (cross-reject-create match-chosen) */
  private chooseMatch() {
    const r: RadioList = new RadioList(str(941), MATCH.map(str), this.criteria, (i) => {
      this.criteria = i;
      r.chosen = i;
      phone.invalidate(7.0);
      after(7.0, () => {
        phone.flush();
        phone.pop(r);
      });
    }, { keys: [sstr(7), sstr(1)], start: this.criteria, lag: { enter: 12.0, update: 6.5 } });
    phone.push(r);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'lsk') return this.options();
    if (how === 'down' && k === 'ok' && this.field === this.num) return this.save(null);
    if (how === 'down' && k === 'rsk' && this.field === this.match) return phone.pop(this);
    if (how === 'down' && k === 'rsk' && this.field === this.num && !this.num.number) return phone.pop(this);
    super.key(k, how);
  }

  private options() {
    const onNum = this.field === this.num;
    const ids = onNum ? [62, 89, 283] : [61, 62];
    const o: OptionsPopup = new OptionsPopup(ids.map((i) => ({ text: str(i) })), ([n]) => {
      const i = ids[n];
      if (i === 62) return this.save(o);
      phone.pop(o);
      if (i === 61) this.chooseMatch();
      else if (i === 283) phone.pop(this);
      else if (i === 89) entry.pickContact?.((number) => {
        this.num.number = number.slice(0, 20);
        while (phone.top !== this && phone.stack.includes(this)) phone.pop();
        this.changed();
      });
    });
    o.lag = { enter: 12.4, update: 3.4 };
    phone.push(o);
  }

  /** Save: "Saved" over the form 22.0 ms after the key, the list 726.2 ms after the popup's
   *  frame, its highlight on Unknown (cross-reject-create save). An empty number: NOT
   *  ESTABLISHED (nothing done). */
  private save(o: Screen | null) {
    if (!this.num.number) return;
    if (this.index !== null) {
      // an edited entry: no popup, the list 333.8 ms after the key (cross-reject-rules edit-save)
      return after(333.8 - 10.8, () => {
        const list = settings.rejects.slice();
        list[this.index!] = { number: this.num.number, match: this.criteria, on: list[this.index!].on };
        settings.rejects = list;
        while (phone.top !== this.list && phone.stack.includes(this.list)) phone.pop();
        // the highlight on Unknown, as after a new entry (cross-reject-rules/07-edit-save)
        this.list.reload(0);
        this.list.topRow = 0;
        phone.invalidate();
      });
    }
    after(22.0 - 12.4, () => {
      const list = settings.rejects.slice();
      const r: Reject = { number: this.num.number, match: this.criteria, on: this.index === null ? true : list[this.index].on };
      if (this.index === null) list.push(r);
      else list[this.index] = r;
      settings.rejects = list;
      const p = new Popup(ICON.info, [str(69)], 726.2 - 10.8, () => {
        while (phone.top !== this.list && phone.stack.includes(this.list)) phone.pop();
        this.list.reload(0);
        this.list.topRow = 0;
      });
      if (o) phone.pop(o);
      phone.push(p);
      sound.play('info', { lag: 12.4 });
    });
  }
}

function rejectForm(index: number | null, list: RejectList): Screen {
  return new RejectForm(index, list);
}

// ---------------------------------------------------------------- Add to reject list

/**
 * The call log's Add to reject list (cross-reject-log): "Save?" over the options; Yes: "Saved"
 * (info) over what the question leaves, then the list 716.1 ms after it (cross-reject-log
 * reject-yes: the popup 10.6 ms after Yes, the list at +726.7); a number already in the list:
 * "Already exists" (alert) instead (again-q). The number is added ticked, Exactly the same as.
 */
entry.addToRejectList = (number: string, over?: Screen) => {
  phone.push(new Question([str(68)], () => {
    const exists = settings.rejects.some((r) => r.number === number);
    if (!exists) settings.rejects = [...settings.rejects, { number, match: 0, on: true }];
    const p = new Popup(exists ? ICON.alert : ICON.info, [str(exists ? 3 : 69)], (exists ? 2018 : 726.7) - 10.6, () => {
      if (over) phone.pop(over);
    });
    p.lag = { enter: 10.6, update: 10.6 };
    phone.push(p);
    sound.play(exists ? 'error' : 'info', { lag: 10.6 });
  }, () => {
    if (over) phone.pop(over);
  }));
};
