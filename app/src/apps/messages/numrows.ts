import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, menuFrame } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup } from '../../mmi/screens/popup';
import { stores } from '../../model/stores';
import { entry } from '../entry';
import { Blink } from './common';
import { sound } from '../../sound';

const LINE = 19, Y0 = 17;

/**
 * A list of recipients' numbers, each in a "To" row with an entry box (wave 3C): the Mobile
 * tracker's Recipients (two rows: refs/hle/settings-security-tracker-recipients) and SOS's
 * Sending options' Recipients (five: msg-sos-recipients). The highlighted row white, "To" regular
 * black at (labelX, top + 1) and a black box from boxX to x 125, rows 1-16, holding the number in
 * bold 16 px 0xDF1B at boxX + 3 and the cursor; other rows "To" and the number in white. Moves
 * wrap. Digits, `*`, `#` type on the press, `0` held turns the 0 just typed into "+" (as the
 * dialler); Clear deletes; Options / Back (Clear with digits); Back on an empty row leaves without
 * keeping anything. Options: on an empty row Contacts (the tracker) or Contact list (SOS), Recent
 * recipients, Save, Exit; on a filled one Save first.
 */
export interface NumberRowsOpts {
  count: number;
  labelX: number;
  boxX: number;
  /** "Contacts" (358) or "Contact list" (660) */
  contacts: number;
  /** OK saves (the tracker) or opens the options (SOS) */
  okSaves: boolean;
  /** the right soft key on an empty row: Cancel (the tracker: -tracker-recipients/01-open) or
   *  Back (SOS: msg-sos-recipients/01-open) */
  emptyKey: string;
  /** the numbers kept (empty rows left out); the owner pops the editor */
  save: (nums: string[], ed: NumberRows) => void;
}

/** digits a number takes (NOT ESTABLISHED: 20, as the Recipient list's) */
const NUMBER_MAX = 20;

export class NumberRows extends ListScreen {
  nums: string[];
  blink = new Blink();

  constructor(numbers: string[], public o: NumberRowsOpts) {
    super(str(562), new Array(o.count).fill(''), undefined, { keys: [sstr(5), sstr(1)] });
    this.nums = new Array(o.count).fill('').map((_, i) => numbers[i] ?? '');
    this.lag = { enter: OPEN, update: DIGIT, resume: RESUME };
  }

  /** the first blink 508.6 ms after the opening frame (-tracker-recipients open 511.7, msg-sos-
   *  recipients open 505.5: the kernel tick's phase) */
  enter() {
    super.enter();
    this.blink.restart(() => this, OPEN + FIRST_BLINK - DIGIT);
  }

  resume() {
    super.resume();
    this.blink.restart(() => this, RESUME + FIRST_BLINK - DIGIT);
  }

  leave() {
    super.leave();
    this.blink.stop();
  }

  paint(g: Gfx) {
    this.keys = [sstr(5), this.nums[this.sel] ? sstr(9) : this.o.emptyKey];
    super.paint(g);
  }

  paintRows(g: Gfx) {
    const { labelX, boxX } = this.o;
    for (let i = 0; i < this.o.count; i++) {
      const y = Y0 + LINE * i, on = i === this.sel;
      if (on) g.fill(0, y, W, LINE, T.hi);
      text(g, Font.F16, str(145), labelX, y + 1, on ? T.hiText : T.text);
      if (on) {
        g.fill(boxX, y + 1, 125 - boxX + 1, 16, T.entry);
        const w = text(g, Font.F16B, this.nums[i], boxX + 3, y + 1, T.entryText);
        if (this.blink.on) g.vline(boxX + 3 + w, y + 1, 16, T.cursor);
      } else text(g, Font.F16B, this.nums[i], boxX + 3, y + 1, T.text);
    }
  }

  /** a move is drawn in two windows, the rows 11.8-12.3 ms after the key (msg-sos-recipients
   *  wrap, up: the first window at 6.2 is not drawn here), the blink 505.1-512.0 after that */
  moveTo(i: number) {
    this.lag.update = MOVE;
    super.moveTo(i);
    this.lag.update = DIGIT;
    this.blink.restart(() => this, MOVE + FIRST_BLINK - DIGIT);
  }

  /** the numbers typed, in order, empty rows left out */
  get list(): string[] {
    return this.nums.filter(Boolean);
  }

  private typed() {
    this.blink.restart(() => this);
    phone.invalidate();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'long' && k === '0') {
      // the 0 just typed becomes "+" (settings-security-tracker-recipients/07-plus)
      const n = this.nums[this.sel];
      if (n.endsWith('0')) {
        this.nums[this.sel] = n.slice(0, -1) + '+';
        this.typed();
      }
      return;
    }
    if (how !== 'down') return;
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      if (this.nums[this.sel].length < NUMBER_MAX) this.nums[this.sel] += ch;
      this.typed();
      return;
    }
    if (k === 'rsk') {
      if (this.nums[this.sel]) {
        this.nums[this.sel] = this.nums[this.sel].slice(0, -1);
        this.typed();
        return;
      }
      phone.pop(this);
      return;
    }
    // the options 14.2 ms after Options (-tracker-recipients opts-empty 14.7, msg-sos-recipients
    // 13.6), 20.2 after OK (msg-sos-recipients ok)
    if (k === 'lsk' || (k === 'ok' && !this.o.okSaves)) return this.options(k === 'ok' ? 20.2 : 14.2);
    if (k === 'ok') return this.o.save(this.list, this);
    if (k === 'end') return phone.home();
    if (k === 'up' || k === 'down') super.key(k, how);
  }

  private options(lag: number) {
    const filled = !!this.nums[this.sel];
    const save = (p: Screen) => {
      phone.pop(p);
      this.o.save(this.list, this);
    };
    const contacts = (p: OptionsPopup) => this.contacts(p);
    const recent = (p: OptionsPopup) => {
      phone.pop(p);
      // 4.1-4.6 ms after the options' move (-tracker-recipients recent, msg-sos-recipients recent)
      const l = new EmptyList(str(574));
      l.lag = { enter: 6.6, update: 7.6 };
      phone.push(l);
    };
    const exit = (p: OptionsPopup) => {
      phone.pop(p);
      phone.pop(this);
    };
    const rows: Array<[number, (p: OptionsPopup) => void]> = filled
      ? [[62, save], [this.o.contacts, contacts], [574, recent], [283, exit]]
      : [[this.o.contacts, contacts], [574, recent], [62, save], [283, exit]];
    const p: OptionsPopup = new OptionsPopup(rows.map((r) => ({ text: str(r[0]) })), (path) => rows[path[0]][1](p));
    p.lag = { ...p.lag, enter: lag };
    phone.push(p);
  }

  /** Contacts: the Contacts app's picker; with no contacts "Entry is empty" over the options,
   *  which go with it (settings-security-tracker-recipients/03-contacts, msg-sos-recipients) */
  private contacts(p: OptionsPopup) {
    if (!stores.contacts().length || !entry.pickContact) {
      // the editor again 2026.2 / 2032.4 ms after the key (msg-sos-recipients and
      // -tracker-recipients contacts), drawn in RESUME of them
      const e = new Popup(ICON.alert, [str(764)], 2029.3 - RESUME, () => phone.pop(p));
      e.lag = { enter: EMPTY, update: EMPTY };
      phone.push(e);
      // the error sound in place of the digit's tone (-tracker-recipients empty: 165.1 ms on)
      sound.dropKeyTone();
      sound.play('error');
      return;
    }
    phone.pop(p);
    entry.pickContact((n) => {
      while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      this.nums[this.sel] = n.slice(0, NUMBER_MAX);
      phone.invalidate();
    });
  }
}

/** ms after the key: opening (-tracker-recipients and msg-sos-recipients open: 10.0), a move's
 *  rows (wrap, up: 11.8-12.3), a digit or Clear (-tracker-recipients clear: 5.4), back on top
 *  (recent-back, yes: 10.0), the first blink after a frame, "Entry is empty" (11.8 / 12.0) */
const OPEN = 10.0, MOVE = 12.0, DIGIT = 5.4, RESUME = 10.0, FIRST_BLINK = 508.6, EMPTY = 11.9;

/** A list with nothing in it: the title, "Empty" (5) regular 16 px centred at y 56, Back only
 *  (Recent recipients with nothing sent: settings-security-tracker-recipients/05-recent; NOT
 *  BUILT: the list with numbers in it) */
export class EmptyList implements Screen {
  lag = { enter: 10.8, update: 7.6 };
  constructor(public title: string) {}

  paint(g: Gfx) {
    menuFrame(g, this.title, '', sstr(1), true);
    const s = str(5);
    text(g, Font.F16, s, (W - width(Font.F16, s)) >> 1, 56, C.text);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}
