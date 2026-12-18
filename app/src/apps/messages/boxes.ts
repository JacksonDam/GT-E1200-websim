import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text } from '../../gfx/text';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C } from '../../mmi/ui';
import { ellipsis, icon, scrollThumb } from '../../mmi/chrome';
import { TabList, type TabBody } from '../../mmi/screens/tabs';
import { stores, type Box, type Message } from '../../model/stores';
import { BOXES, BOX_TITLE, boxMessages, party } from './common';
import { boxOptions } from './actions';
import { isProtected } from './store';
import { MessageViewer } from './viewer';
import { editDraft } from './compose';
import { ReportPage, reportIcon, reportText } from './report';

/**
 * The four boxes as one tabbed screen (refs/hle/msg-inbox: Inbox, Sentbox, Outbox, Drafts; left
 * and right go round them, an empty box shows "Empty" and Back only).
 *
 * A box's rows take two 19-px lines (msg-inbox/02-inbox): on the first the message's icon
 * (18 x 15 at (2, top + 2)) and the other party in bold 16 px at (24, top + 2); on the second the
 * text's start in bold 16 px at (3, top + 20), cut with "..." to fit before the storage icon
 * (15 x 15 at (109, top + 21)). The highlight is white over both lines, the text black on it and
 * white elsewhere. The view scrolls by single lines as little as needed (04-inbox-3: the first
 * row's second line at the top) and wraps at both ends; the scroll thumb is the lists' (x 126,
 * 125-wide rows).
 */

/** the rows' icons (tools/fw/images.py names; whereimg on refs/hle/msg-inbox) */
export const ROW_ICON = {
  /** a closed envelope: unread (02-inbox) */
  unread: 'cla/29d6b8',
  /** an open envelope: read (21-back-inbox) */
  read: 'cla/29d754',
  /** sent (a tick: msg-send/06-sentbox), unsent (the Outbox: msg-send-fail/10-outbox); a
   *  draft has the closed envelope (msg-drafts/08-drafts) */
  sent: 'cla/29dcac',
  unsent: 'cla/29dbfc',
  /** the SIM card: the message is on the SIM (02-inbox, at the second line's right) */
  sim: 'cla/25bdc2',
  /** a lock: the message is protected, left of the storage icon (msg-protect/03-protected) */
  lock: 'cla/29dfbc',
};

const LINE = 19, LINES = 5, Y0 = 17;
/** the text's room on the second line before the storage icon: "Second 5551234..." (103 px)
 *  fits, "Second 5551234 ..." (107) does not (msg-delete, msg-inbox/02-inbox); with no icon (a
 *  message in the phone) up to the row's end less 2: "Second 5551234 ca..." (120) fits beside
 *  the scroll bar, "... cal..." (123) does not (msg-move/03-inbox) */
const PREVIEW = 105;

export function iconOf(m: Message): string {
  if (m.report !== undefined) return reportIcon(m);
  return m.status === 'unread' || m.status === 'draft' ? ROW_ICON.unread
    : m.status === 'sent' ? ROW_ICON.sent : m.status === 'unsent' ? ROW_ICON.unsent : ROW_ICON.read;
}

/** the first line of the text as the rows show it (a new line ends it) */
function preview(m: Message): string {
  if (m.report !== undefined) return reportText();
  return m.text.split('\n')[0];
}

/** One box's rows: a TabBody of the tabbed screen. */
export class BoxRows implements TabBody {
  sel = 0;
  topLine = 0;
  msgs: Message[] = [];

  constructor(public box: Box, public owner: BoxesScreen) {
    this.reload(true);
  }

  /** List by: 0 Read/Unread (also the order a box opens in), 1 Date, 2 Sender, 3 Type */
  mode = 0;

  /** the messages in the list's order (msg-listby): unread first and the newest first within
   *  (the order on opening: 06-again), by date the oldest first, by sender the numbers in
   *  order; by type (all are text messages) as they were */
  private sorted(prev: Message[]): Message[] {
    const l = boxMessages(this.box);
    if (this.mode === 1) return l.sort((a, b) => a.time - b.time);
    if (this.mode === 2) return l.sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
    if (this.mode === 3) {
      const at = (m: Message) => { const i = prev.findIndex((x) => x.id === m.id); return i < 0 ? 1e9 : i; };
      return l.sort((a, b) => at(a) - at(b));
    }
    const rank = (m: Message) => (m.status === 'unread' ? 0 : 1);
    return l.sort((a, b) => rank(a) - rank(b));
  }

  /** List by: the rows in a new order, the highlight staying on its row (msg-listby/02-by-read) */
  listBy(mode: number) {
    this.mode = mode;
    this.msgs = this.sorted(this.msgs);
    this.fit();
  }

  /** the store changed: the rows keep their order (msg-listby/01-read-one: a message read in
   *  the viewer stays in its place), deleted ones go, new ones come first; `resort` reads the
   *  box afresh in its order (opening it, another tab) */
  reload(resort = false) {
    const id = this.msgs[this.sel]?.id;
    if (resort || !this.msgs.length) this.msgs = this.sorted(this.msgs);
    else {
      const now = new Map(boxMessages(this.box).map((m) => [m.id, m]));
      const kept = this.msgs.filter((m) => now.has(m.id)).map((m) => now.get(m.id)!);
      const fresh = [...now.values()].filter((m) => !this.msgs.some((x) => x.id === m.id));
      this.msgs = [...fresh, ...kept];
    }
    const i = id ? this.msgs.findIndex((m) => m.id === id) : -1;
    this.sel = Math.max(0, Math.min(i >= 0 ? i : this.sel, this.msgs.length - 1));
    this.fit();
  }

  /** scroll as little as needed to show the highlighted row's two lines */
  fit() {
    const total = 2 * this.msgs.length;
    const a = 2 * this.sel, b = a + 2;
    if (a < this.topLine) this.topLine = a;
    if (b > this.topLine + LINES) this.topLine = b - LINES;
    this.topLine = Math.max(0, Math.min(this.topLine, Math.max(0, total - LINES)));
  }

  get current(): Message | undefined {
    return this.msgs[this.sel];
  }

  select(id: string) {
    const i = this.msgs.findIndex((m) => m.id === id);
    if (i >= 0) {
      this.sel = i;
      this.fit();
    }
  }

  paint(g: Gfx) {
    const total = 2 * this.msgs.length, scroll = total > LINES, rowW = scroll ? 125 : W;
    g.clip(0, Y0, W, LINE * LINES);
    this.msgs.forEach((m, i) => {
      const y = Y0 + LINE * (2 * i - this.topLine), on = i === this.sel;
      if (y + 2 * LINE <= Y0 || y >= Y0 + LINE * LINES) return;
      if (on) g.fill(0, y, rowW, 2 * LINE, C.hi);
      const col = on ? C.hiText : C.text;
      icon(g, iconOf(m), 2, y + 2);
      text(g, Font.F16B, party(m), 24, y + 2, col);
      const lock = isProtected(m.id);
      // NOT ESTABLISHED: the text's room beside the lock (no long text was protected)
      const room = (m.storage === 'sim' ? PREVIEW : rowW - 2 - 3) - (lock ? 15 : 0);
      text(g, Font.F16B, ellipsis(Font.F16B, preview(m), room), 3, y + LINE + 1, col);
      if (m.storage === 'sim') icon(g, ROW_ICON.sim, 109, y + LINE + 2);
      if (lock) icon(g, ROW_ICON.lock, m.storage === 'sim' ? 94 : 109, y + LINE + 2);
    });
    g.unclip();
    if (scroll) scrollThumb(g, this.topLine, LINES, total);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.msgs.length;
    if (k === 'down' || k === 'up') {
      this.sel = (this.sel + (k === 'down' ? 1 : n - 1)) % n;
      this.fit();
      phone.invalidate();
    } else if (k === 'lsk') boxOptions(this);
    else if (k === 'ok') this.view();
  }

  /** View: the viewer on the highlighted message */
  view() {
    const m = this.current;
    if (!m) return;
    if (m.box === 'drafts') editDraft(m);
    else if (m.report !== undefined) phone.push(new ReportPage(this, m.id));
    else phone.push(new MessageViewer(this, m.id));
  }
}

/**
 * The tabbed screen of the four boxes. Its rows are read again whenever it is drawn after the
 * store changed (a message arrived, was deleted or read).
 */
export class BoxesScreen extends TabList {
  rows: Record<Box, BoxRows>;

  constructor(box: Box, left?: (index: number) => void) {
    super([], BOXES.indexOf(box), left);
    this.rows = {} as Record<Box, BoxRows>;
    for (const b of BOXES) this.rows[b] = new BoxRows(b, this);
    this.tabs = BOXES.map((b) => ({
      title: str(BOX_TITLE[b]),
      body: () => (this.rows[b].msgs.length ? this.rows[b] : null),
    }));
    // opening: the box 44.6 ms after the digit's frame (refs/hle/msg-inbox frames inbox: the
    // Messages list's move at +7.7 ms, the Inbox at +52.3); a tab 4.8 ms after its key
    // on top again after its Options: 30.0 ms after Back (probe tabres: the Polish title's first
    // step 1215.6 ms after that frame; after List by 22.9 fits, probe listby)
    this.lag = { enter: 44.6, update: 4.8, resume: 30.0 };
  }

  get box(): Box {
    return BOXES[this.index];
  }

  get current(): BoxRows {
    return this.rows[this.box];
  }

  /** the store changed: every box reads its messages again */
  reload() {
    for (const b of BOXES) this.rows[b].reload();
  }

  private off: (() => void) | null = null;
  /** a message arriving while it shows: it reads its rows again first, so the message tone is
   *  asked for 7.3 ms later (wave 3A, apps/idle/cards.ts: refs/hle/msg-sound arrive) */
  smsToneLag = 7.3;

  enter() {
    super.enter();
    // a message arriving or changing while a box is open: the rows read again
    // (only while it is on top: under a popup the firmware keeps the list as it was drawn,
    // msg-delete/02-deleted: three rows' scroll bar behind "Deleted"; backToList reads it)
    this.off = stores.on('messages', () => {
      if (phone.top !== this) return;
      this.reload();
      phone.invalidate();
    });
  }

  leave() {
    this.off?.();
    this.off = null;
    super.leave();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'left' || k === 'right')) {
      super.key(k, how);
      // another box opens on its first row (msg-inbox/10-inbox-again: the Inbox again on its
      // first row after going round the tabs from its third)
      const r = this.current;
      r.mode = 0;
      r.reload(true);
      r.sel = r.topLine = 0;
      return;
    }
    super.key(k, how);
  }
}

/** a box's tab body keys while it holds messages: Options / Back */
export const BOX_KEYS = (): [string, string] => [sstr(5), sstr(1)];
