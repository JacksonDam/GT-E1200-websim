import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, menuFrame } from '../../mmi/ui';
import { centreKey, ellipsis, icon, MASK, scrollThumb } from '../../mmi/chrome';
import { ICON, Popup } from '../../mmi/screens/popup';
import { stores } from '../../model/stores';
import { party } from './common';
import { ROW_ICON, iconOf, type BoxRows } from './boxes';
import { deleting, shortPopup } from './actions';
import { isProtected } from './store';

const LINE = 19, LINES = 5, Y0 = 17;
/** the text's room: "Second 5551..." (82 px, regular) fits, "Second 55512..." (89) does not
 *  (msg-multiple/01-multiple) */
const PREVIEW = 86;

/**
 * Delete multiple > Multiple (refs/hle/msg-multiple): a checkbox list titled "Multiple" (101)
 * whose items take two lines: first "Delete all" (bold 16 px at (19, top + 11)), then the box's
 * messages: the icon at (18, top + 2), the other party in bold 16 px at (38, top + 1), the text
 * in regular 16 px at (19, top + 20) cut to fit before the storage icon (108, top + 21). Each
 * item's checkbox (the lists' masks) at (4, top + 13), tinted with the text's colour. The view
 * scrolls by lines as the boxes do. OK ticks; ticking Delete all ticks every message, and it is
 * ticked when they all are (04-tick-all, 07-tick1). Soft keys Delete / tick / Back.
 *
 * Delete with nothing ticked: "Nothing selected" (6) for 2 s; else "Deleting..." (319), the
 * hourglass, "Deleted" (116) for about 0.7 s and the box again (13-15).
 */
export class MultipleList implements Screen {
  /** 15.5 ms after the submenu's key (msg-multiple frames multiple: its highlighted row's
   *  digit acts at once); a move as the boxes' */
  lag = { enter: 15.5, update: 8.4, resume: 17.5 } as { enter: number; update: number; resume?: number };
  sel = 0;
  topLine = 0;
  ticked: boolean[];

  constructor(public rows: BoxRows) {
    this.ticked = new Array(rows.msgs.length + 1).fill(false);
  }

  get n(): number {
    return this.rows.msgs.length + 1;
  }

  paint(g: Gfx) {
    menuFrame(g, str(101), sstr(10), sstr(1), true);
    centreKey(g);
    const total = 2 * this.n, scroll = total > LINES, rowW = scroll ? 125 : W;
    g.clip(0, Y0, W, LINE * LINES);
    for (let i = 0; i < this.n; i++) {
      const y = Y0 + LINE * (2 * i - this.topLine), on = i === this.sel;
      if (y + 2 * LINE <= Y0 || y >= Y0 + LINE * LINES) continue;
      if (on) g.fill(0, y, rowW, 2 * LINE, C.hi);
      const col = on ? C.hiText : C.text;
      blitMask(g, this.ticked[i] ? MASK.checkOn : MASK.checkOff, 4, y + 13, col);
      if (i === 0) {
        text(g, Font.F16B, str(1), 19, y + 11, col);
        continue;
      }
      const m = this.rows.msgs[i - 1];
      icon(g, iconOf(m), 18, y + 2);
      text(g, Font.F16B, party(m), 38, y + 1, col);
      text(g, Font.F16, ellipsis(Font.F16, m.text.split('\n')[0], PREVIEW), 19, y + LINE + 1, col);
      if (m.storage === 'sim') icon(g, ROW_ICON.sim, 108, y + LINE + 2);
    }
    g.unclip();
    if (scroll) scrollThumb(g, this.topLine, LINES, total);
  }

  private fit() {
    const a = 2 * this.sel, b = a + 2;
    if (a < this.topLine) this.topLine = a;
    if (b > this.topLine + LINES) this.topLine = b - LINES;
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.n;
    if (k === 'down' || k === 'up') {
      this.sel = (this.sel + (k === 'down' ? 1 : n - 1)) % n;
      this.fit();
      phone.invalidate();
    } else if (k === 'ok') {
      const on = !this.ticked[this.sel];
      if (this.sel === 0) this.ticked.fill(on);
      else {
        this.ticked[this.sel] = on;
        this.ticked[0] = this.ticked.slice(1).every(Boolean);
      }
      phone.invalidate();
    } else if (k === 'lsk') this.remove();
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }

  private remove() {
    const ids = this.rows.msgs.filter((_, i) => this.ticked[i + 1]).map((m) => m.id);
    if (!ids.length) {
      phone.push(new Popup(ICON.alert, [str(6)]));
      return;
    }
    const rows = this.rows;
    // the wait 10.3 ms after Delete, "Deleted" for 713.4 ms (msg-multiple frames deleting)
    deleting([str(319)], () => {
      for (const id of ids) if (!isProtected(id)) stores.deleteMessage(id);
      shortPopup(ICON.info, [str(116)], () => {
        while (phone.stack.length > 1 && phone.top !== rows.owner) phone.pop();
        rows.owner.reload();
        phone.invalidate(10.4);
      }, 713.4 - 10.4 + 12.4);
    }, 'multiple', ids.length, 10.3);
  }
}
