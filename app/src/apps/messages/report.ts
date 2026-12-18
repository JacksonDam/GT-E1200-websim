import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { blitMask, C, softKeys } from '../../mmi/ui';
import { T } from '../../mmi/theme';
import { dimBelow, ICON, Popup, POPUP_KEY, Wait } from '../../mmi/screens/popup';
import { stores, type Message } from '../../model/stores';
import { dateText, party, timeText } from './common';
import { countsLines, deleting } from './actions';
import type { BoxRows } from './boxes';

/**
 * A delivery report (wave 3C; refs/hle/msg-report, -row, -failed; e1200-hle's network sends
 * an SMS-STATUS-REPORT for a message sent with Delivery report on). It is kept in the Inbox as a
 * message: its row has the report's envelope (unread cla/29da62, read cla/29db24) and the text
 * "Delivery report" (618); the card announces it as any message.
 *
 * Its page is a popup over the screen below (dimmed from row 11): a white row 11, the band
 * (T.band) rows 12-30 with "Delivery report" bold black centred, white from row 31 with the info
 * icon (mask) at (54, 36), then four lines bold 16 px black at (127 - w) >> 1 from y 59, 16 apart,
 * three shown (rows 59-106): the recipient, "Delivered" (617) or "Failed" (121: TP-ST 0x41,
 * msg-report-failed), the date and time the network sent the report; the scroll bar x 120-122
 * (0x002E) with its thumb 0xAD99 at x 121-122, floor(48 * 3 / lines) rows; Delete / Back in
 * POPUP_KEY. Up / down scroll a line. (msg-report/03-report .. 06-up.)
 */

/** the scroll bar's colours (msg-report/03-report: x 120 0x002E beside the thumb) */
const TRACK = 0x002e, THUMB = 0xad99;
const Y0 = 59, SHOWN = 3;

export class ReportPage implements Screen {
  overlay = true;
  /** from the card's View 35.5 ms after the key (msg-report view), from the Inbox's OK 23.4
   *  (msg-report-row open) */
  lag = { enter: 23.4, update: 12.0 } as { enter: number; update: number; resume?: number };
  first = 0;
  private last: Message | undefined;

  /** the options it was opened from, left under it and closed with it */
  under: Screen | null = null;

  constructor(public rows: BoxRows | null, public id: string) {}

  region(): [number, number] {
    return [11, 128];
  }

  get msg(): Message | undefined {
    const m = stores.messages().find((x) => x.id === this.id);
    if (m) this.last = m;
    return m ?? this.last;
  }

  /** read once it is left: the screen below stays as drawn while the page is up (msg-report/
   *  03-report: the status bar's envelope still under it; 07-back: gone) */
  leave() {
    const m = this.msg;
    if (m && m.status === 'unread') stores.updateMessage(m.id, { status: 'read' });
    this.rows?.reload();
  }

  lines(): string[] {
    const m = this.msg;
    if (!m) return [];
    // TP-ST 0x00-0x1F: the message was delivered (23.040 9.2.3.15); others "Failed" (0x41 seen;
    // the temporary errors 0x20-0x3F are NOT ESTABLISHED)
    return [party(m), str((m.report ?? 0) < 0x20 ? 617 : 121), dateText(m.time), timeText(m.time)];
  }

  paint(g: Gfx) {
    dimBelow(g, this);
    g.fill(0, 11, W, 1, C.white);
    g.fill(0, 12, W, 19, T.band);
    const t = str(618);
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 13, C.black);
    g.fill(0, 31, W, 112 - 31, C.white);
    blitMask(g, ICON.info, 54, 36, C.popupIcon);
    const ls = this.lines();
    g.clip(0, Y0, W, 16 * SHOWN);
    ls.forEach((s, i) => {
      const y = Y0 + 16 * (i - this.first);
      text(g, Font.F16B, s, (127 - width(Font.F16B, s)) >> 1, y, C.black);
    });
    g.unclip();
    if (ls.length > SHOWN) {
      g.fill(120, Y0, 3, 16 * SHOWN, TRACK);
      const h = Math.floor((16 * SHOWN * SHOWN) / ls.length);
      g.fill(121, Y0 + Math.floor(((16 * SHOWN - h) * this.first) / (ls.length - SHOWN)), 2, h, THUMB);
    }
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    softKeys(g, sstr(10), sstr(1), POPUP_KEY);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.lines().length;
    if (k === 'down' || k === 'up') {
      const f = Math.max(0, Math.min(n - SHOWN, this.first + (k === 'down' ? 1 : -1)));
      if (f !== this.first) {
        this.first = f;
        phone.invalidate();
      }
    } else if (k === 'lsk') this.remove();
    else if (k === 'rsk') {
      // the screen below 18.7 ms after Back (msg-report-row back)
      phone.pop(this);
      if (this.under) phone.pop(this.under);
      phone.invalidate(18.7);
    }
    else if (k === 'end') phone.home();
  }

  /** Delete: "Deleting message..." 6.9 ms after the key (no question), "Deleted" with the counts
   *  1371.1 ms after the wait's frame, the screen below 2007.9 ms after that (msg-report delete;
   *  a report takes 289.4 ms longer than a message: why NOT ESTABLISHED) */
  private remove() {
    const id = this.id;
    deleting([str(119)], () => {
      stores.deleteMessage(id);
      const w = phone.top;
      const pop = new Popup(ICON.info, countsLines(), 2007.9 + 12.4 - 18.7, () => {
        while (phone.stack.length > 1 && phone.top !== this) phone.pop();
        phone.pop(this);
        if (this.under) phone.pop(this.under);
        this.rows?.owner.reload();
        phone.invalidate(18.7);
      });
      if (w instanceof Wait) phone.replace(w, pop);
      else phone.push(pop);
    }, 'one', 1, 6.9, REPORT_DELETE_EXTRA);
  }
}

/** deleting a report takes longer than a message: "Deleted" 1365.0 (from the Inbox's options:
 *  msg-report-row delete) and 1371.1 (from its page) after the wait's frame, against 1081.7 */
export const REPORT_DELETE_EXTRA = 1368.0 - 1081.7;

/** a report's row icon and text */
export function reportIcon(m: Message): string {
  return m.status === 'unread' ? 'cla/29da62' : 'cla/29db24';
}
export function reportText(): string {
  return str(618);
}
