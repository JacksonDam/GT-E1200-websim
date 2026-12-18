import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../phone';
import type { Key } from '../keys';
import { C, menuFrame } from '../ui';
import { longTitle, Marquee, scrollThumb, TITLE_FIT } from '../chrome';

const LINE = 19, LINES = 5, Y0 = 17;

/** An item of a list whose rows take several lines: its lines, top to bottom. */
export type Item = string[];

/**
 * A list of items of several 19-px lines each (refs/hle/lists-twoline: Call duration, a label
 * over its value). The highlight (white, 125 wide when the lines scroll) covers the item's
 * lines; the view scrolls by single lines, as little as needed to show the whole item
 * (03-received: the second line at the top), and wraps at both ends. Default drawing: the first
 * line in bold 16 px at x 3, the others in regular 16 px at x 2, one row below the line's top;
 * `paintItem` replaces it (message and call log rows have icons). The scroll thumb is the
 * lists' (95-row track, floor(95 * 5 / lines) long, by the first line shown).
 */
export class LinesList implements Screen {
  /** a move 8.4 ms (lists-twoline move); opening as the numbered list */
  lag = { enter: 10.8, update: 8.4 } as { enter: number; update: number; resume?: number };
  sel = 0;
  topLine = 0;

  constructor(public title: string, public items: Item[], public keys: [string, string] = [sstr(5), sstr(1)],
              public select?: (i: number) => void,
              public paintItem?: (g: Gfx, i: number, y: number, on: boolean, rowW: number) => void) {}

  /** a title wider than 124 px scrolls from x 2 (Polish "Czas trwania połączeń"): its first step
   *  1213.8 ms after the list's frame, moves not restarting it (refs/hle-pl/lists-twoline move) */
  readonly titleMarquee = new Marquee();

  private startTitle(drawn: number) {
    this.titleMarquee.start(width(Font.F16B, this.title), TITLE_FIT, drawn - 12.5, () => phone.top === this);
  }

  enter() {
    this.startTitle(this.lag.enter);
  }

  resume() {
    this.startTitle(this.lag.resume ?? this.lag.enter);
  }

  leave() {
    this.titleMarquee.stop();
  }

  private first(i: number): number {
    let n = 0;
    for (let k = 0; k < i; k++) n += this.items[k].length;
    return n;
  }

  get lines(): number {
    return this.first(this.items.length);
  }

  paint(g: Gfx) {
    const long = width(Font.F16B, this.title) > TITLE_FIT;
    menuFrame(g, long ? '' : this.title, this.keys[0], this.keys[1], true);
    if (long) longTitle(g, this.title, this.titleMarquee);
    const total = this.lines, scroll = total > LINES, rowW = scroll ? 125 : W;
    g.clip(0, Y0, W, LINE * LINES);
    let line = 0;
    this.items.forEach((item, i) => {
      const y = Y0 + LINE * (line - this.topLine), on = i === this.sel;
      line += item.length;
      if (y + LINE * item.length <= Y0 || y >= Y0 + LINE * LINES) return;
      if (on) g.fill(0, y, rowW, LINE * item.length, C.hi);
      if (this.paintItem) return this.paintItem(g, i, y, on, rowW);
      const col = on ? C.hiText : C.text;
      // clipped before x (row width - 2) (Polish "Wszystkie połączenia", 124 px, drawn to x 122:
      // refs/hle-pl/lists-twoline/04-all)
      g.clip(0, Y0, rowW - 2, LINE * LINES);
      item.forEach((s, k) => text(g, k ? Font.F16 : Font.F16B, s, k ? 2 : 3, y + LINE * k + 1, col));
      g.clip(0, Y0, W, LINE * LINES);
    });
    g.unclip();
    if (scroll) scrollThumb(g, this.topLine, LINES, total);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.items.length;
    if (k === 'down' || k === 'up') {
      this.sel = (this.sel + (k === 'down' ? 1 : n - 1)) % n;
      const a = this.first(this.sel), b = a + this.items[this.sel].length;
      if (a < this.topLine) this.topLine = a;
      if (b > this.topLine + LINES) this.topLine = b - LINES;
      phone.invalidate();
    } else if (k === 'lsk' || k === 'ok') this.select?.(this.sel);
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}
