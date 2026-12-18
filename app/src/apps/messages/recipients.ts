import { type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text } from '../../gfx/text';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { T } from '../../mmi/theme';
import { scrollThumb } from '../../mmi/chrome';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { Blink } from './common';
import type { Composer } from './compose';

const ROWS = 10, LINE = 19, Y0 = 17;

/**
 * The Recipient list (567; refs/hle/msg-recipients): ten "To" rows with the editor's numbers;
 * the highlighted row white with "To" regular black at (2, top + 1) and a black box (x 32-122,
 * rows 1-16) holding its number in bold 16 px 0xDF1B at (35, top + 1) and the cursor; other rows
 * "To" and the number in white. Five shown, scrolling a row at a time, the lists' thumb.
 * Digits type, Clear deletes; Options / Cancel (Clear with digits). Options: Add recipients >
 * (Contact list), Send (with a number), Save in Drafts (with anything), Sending options, Exit.
 * Cancel puts the numbers back in the editor's To (13-back: "5550003; 55;").
 */
export class RecipientList extends ListScreen {
  nums: string[];
  blink = new Blink();

  constructor(public editor: Composer) {
    super(str(567), new Array(ROWS).fill(''), undefined, { keys: [sstr(5), sstr(2)] });
    const n = editor.numbers;
    this.nums = new Array(ROWS).fill('').map((_, i) => n[i] ?? '');
    // 27.7 ms after the options' frame (msg-recipients frames rlist)
    this.lag = { enter: 27.7, update: this.lag.update };
  }

  /** the first blink 509.4 ms after the opening frame (msg-recipients frames rlist) */
  enter() {
    super.enter();
    this.blink.restart(() => this, this.lag.enter + 509.4 - this.lag.update);
  }

  resume() {
    super.resume();
    this.blink.restart(() => this);
  }

  leave() {
    super.leave();
    this.blink.stop();
  }

  paint(g: Gfx) {
    this.keys = [sstr(5), this.nums[this.sel] ? sstr(9) : sstr(2)];
    super.paint(g);
  }

  paintRows(g: Gfx) {
    for (let k = 0; k < 5; k++) {
      const i = this.topRow + k, y = Y0 + LINE * k, on = i === this.sel;
      if (on) g.fill(0, y, 125, LINE, T.hi);
      text(g, Font.F16, str(145), 2, y + 1, on ? T.hiText : T.text);
      if (on) {
        g.fill(32, y + 1, 91, 16, T.entry);
        const w = text(g, Font.F16B, this.nums[i], 35, y + 1, T.entryText);
        if (this.blink.on) g.vline(35 + w, y + 1, 16, T.cursor);
      } else text(g, Font.F16B, this.nums[i], 35, y + 1, T.text);
    }
    scrollThumb(g, this.topRow, 5, ROWS);
  }

  moveTo(i: number) {
    super.moveTo(i);
    this.blink.restart(() => this);
  }

  /** the numbers back into the editor */
  private writeBack() {
    const to = this.editor.to;
    to.numbers = this.nums.filter(Boolean);
    to.number = '';
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k.length === 1 ? k : '';
    if (ch) {
      if (this.nums[this.sel].length < 20) this.nums[this.sel] += ch;
      this.blink.restart(() => this);
      phone.invalidate();
      return;
    }
    if (k === 'rsk') {
      if (this.nums[this.sel]) {
        this.nums[this.sel] = this.nums[this.sel].slice(0, -1);
        this.blink.restart(() => this);
        phone.invalidate();
        return;
      }
      this.writeBack();
      phone.pop(this);
      return;
    }
    if (k === 'lsk' || k === 'ok') return this.options();
    if (k === 'end') {
      this.writeBack();
      return this.editor.key('end', 'down');
    }
    super.key(k, how);
  }

  private options() {
    const has = this.nums.some(Boolean);
    type Item = [Option, () => void];
    const items: Item[] = [[{ text: str(572), sub: [{ text: str(660) }] }, () => this.editor.pickContact()]];
    if (has) items.push([{ text: str(9) }, () => {
      this.writeBack();
      phone.pop(this);
      this.editor.send();
    }]);
    if (has || !this.editor.ed.empty) items.push([{ text: str(584) }, () => {
      this.writeBack();
      phone.pop(this);
      this.editor.saveDraft(false);
    }]);
    items.push([{ text: str(563) }, () => this.editor.openSendingOptions()], [{ text: str(283) }, () => {
      this.writeBack();
      phone.pop(this);
    }]);
    const p: OptionsPopup = new OptionsPopup(items.map((i) => i[0]), (path) => {
      if (path[0] !== 0) phone.pop(p);
      items[path[0]][1]();
    });
    phone.push(p);
  }
}
