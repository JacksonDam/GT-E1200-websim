import { W, type Gfx } from '../../gfx/fb';
import { sstr } from '../../gfx/res';
import { Font, text, width as widthOf } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, menuFrame } from '../../mmi/ui';
import { K, scrollThumb } from '../../mmi/chrome';
import { stores, type Message } from '../../model/stores';
import { dateText, party, timeText } from './common';
import { viewerOptions, callBack } from './actions';
import type { BoxRows } from './boxes';

/**
 * The message viewer (refs/hle/msg-receive/03-viewer, msg-inbox/12-20): the menu frame titled
 * with the other party; a white page from row 17 to 111 with the text in regular 16 px black
 * at x 2, lines 16 px apart from y 17, wrapped at spaces; after the text a line's room with a
 * dashed rule (4 px dashes, 1 px gaps, x 3-116, 13 rows down), then the date and the time at
 * x 6. Five lines are drawn (no part of a sixth: 12-view-long); down and up scroll a line, stopping at the ends (15-view-end: the time's
 * line last). When it scrolls the page is 125 wide with the lists' thumb at x 126.
 *
 * In a box of more than one message the title has `*` and `#` marks (masks 265341 at (2, 3) and
 * 2653a7 at (115, 3), tinted as the tabs' arrows): `#` shows the next message of the box (the
 * list's order, wrapping), `*` the one before (17-view-hash .. 20-view-star). Back returns to the
 * box with that message highlighted (21-back-inbox). Viewing marks a message read.
 */

const LINE = 16, Y0 = 17, SHOWN = 5;
/** the wrap: "The quick brown fox" (119 px) fits, "with five dozen liquor" (127) does not */
const WRAP = 121;
const STAR = 'cla/265341', HASH = 'cla/2653a7';

type Line = { s: string; x: number } | 'rule';

/** the text as the viewer's lines: paragraphs (new lines) wrapped at spaces; a word too long
 *  for a line is broken where it reaches the edge (NOT ESTABLISHED: not seen) */
export function wrapText(s: string, max = WRAP, font = Font.F16): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (line && widthOf(font, t) > max) {
        out.push(line);
        line = word;
      } else line = t;
      while (widthOf(font, line) > max) {
        const chars = [...line];
        let k = chars.length;
        while (k > 1 && widthOf(font, chars.slice(0, k).join('')) > max) k--;
        out.push(chars.slice(0, k).join(''));
        line = chars.slice(k).join('');
      }
    }
    out.push(line);
  }
  return out;
}


export class MessageViewer implements Screen {
  /** on top again after a call: its frame this long after the call's last (wave 3A, refs/hle/int-call-messages viewer) */
  backLag = 13.1;
  /** opening: 34.8 ms after OK in a box (msg-inbox frames view), 42.8 from the new message
   *  card's View (msg-receive frames view) */
  lag = { enter: 34.8, update: 12.0 } as { enter: number; update: number; resume?: number };
  top = 0;
  id: string;

  constructor(public rows: BoxRows | null, id: string, public onBack?: () => void) {
    this.id = id;
  }

  /** the message as last seen: a deleted one is still drawn under the popups that follow
   *  (msg-delete/07-vdeleted: the title still there) */
  private last: Message | undefined;

  get msg(): Message | undefined {
    const m = stores.messages().find((x) => x.id === this.id);
    if (m) this.last = m;
    return m;
  }

  get shown(): Message | undefined {
    return this.msg ?? this.last;
  }

  enter() {
    this.markRead();
  }

  private markRead() {
    const m = this.msg;
    if (m && m.status === 'unread') stores.updateMessage(m.id, { status: 'read' });
    this.rows?.reload();
  }

  lines(): Line[] {
    const m = this.shown;
    if (!m) return [];
    const out: Line[] = wrapText(m.text).map((s) => ({ s, x: 2 }));
    out.push('rule', { s: dateText(m.time), x: 6 }, { s: timeText(m.time), x: 6 });
    return out;
  }

  /** more than one message in the box: * and # go round them */
  get siblings(): Message[] {
    return this.rows ? this.rows.msgs : [];
  }

  paint(g: Gfx) {
    const m = this.shown;
    menuFrame(g, m ? party(m) : '', sstr(5), sstr(1), true);
    if (this.siblings.length > 1) {
      blitMask(g, STAR, 2, 3, K.arrow);
      blitMask(g, HASH, 115, 3, K.arrow);
    }
    const lines = this.lines(), scroll = lines.length > SHOWN, pageW = scroll ? 125 : W;
    g.fill(0, Y0, pageW, 95, C.white);
    g.clip(0, Y0, pageW, 95);
    for (let k = 0; this.top + k < lines.length && k < SHOWN; k++) {
      const l = lines[this.top + k], y = Y0 + LINE * k;
      if (l === 'rule') {
        for (let x = 3; x + 4 <= 117; x += 5) g.fill(x, y + 13, 4, 1, C.black);
      } else text(g, Font.F16, l.s, l.x, y, C.black);
    }
    g.unclip();
    if (scroll) scrollThumb(g, this.top, SHOWN, lines.length);
  }

  /** show another message of the box (* and #) */
  private go(d: number) {
    const sib = this.siblings;
    if (sib.length < 2) return;
    const i = sib.findIndex((x) => x.id === this.id);
    const next = sib[(i + d + sib.length) % sib.length];
    this.id = next.id;
    this.top = 0;
    this.rows?.select(next.id);
    this.markRead();
    this.rows?.select(next.id);
    phone.invalidate();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'down' || k === 'up') {
      const max = Math.max(0, this.lines().length - SHOWN);
      const t = Math.max(0, Math.min(max, this.top + (k === 'down' ? 1 : -1)));
      if (t !== this.top) {
        this.top = t;
        phone.invalidate();
      }
    } else if (k === 'hash') this.go(1);
    else if (k === 'star') this.go(-1);
    else if (k === 'lsk') viewerOptions(this);
    else if (k === 'rsk') {
      phone.pop(this);
      this.onBack?.();
    } else if (k === 'call') callBack(this);
    else if (k === 'end') phone.home();
  }
}
