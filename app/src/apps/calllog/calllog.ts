import { W, type Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, wall } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, menuFrame } from '../../mmi/ui';
import { ListScreen } from '../../mmi/screens/list';
import { LinesList } from '../../mmi/screens/twoline';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, Question } from '../../mmi/screens/popup';
import { sound } from '../../sound';
import { TabList, type TabBody } from '../../mmi/screens/tabs';
import { Dialler } from '../../mmi/screens/dialler';
import { Marquee, scrollThumb } from '../../mmi/chrome';
import { stores, type Call } from '../../model/stores';
import { entry } from '../entry';
import { dial } from '../calls/calls';
import { hms } from '../calls/draw';
import { callEvents, callLogView, callTimes } from '../calls/events';
import { callerOf } from '../caller';

/**
 * The Call log (main menu 1; wave 2C): Recent contacts, Missed calls, Received calls and Dialled
 * calls as one tabbed screen over the phone model's call history (model/stores.ts callLog), a
 * number's calls (View), the lists' and the view's Options, Delete, Delete all, Call, Copy to
 * dialling screen, and the Call manager with the durations. Every layout is from refs/hle/calls-log
 * (the shot is beside each number); the empty lists and Call duration's frame are wave 1's
 * (lists-tabs, lists-twoline).
 */
const TABS = [325, 324, 326, 327];
const TYPES: Array<Call['type'] | undefined> = [undefined, 'missed', 'received', 'dialled'];

/** the row icons, 15 x 15 images at (2, row + 2): missed, received, dialled; the "?" of a number
 *  not in Contacts (calls-log 02-recent) */
const TYPE_ICON: Record<Call['type'], string> = { missed: 'cla/25c03c', received: 'cla/25c1b6', dialled: 'cla/25c0f0' };
const UNKNOWN = 'cla/25c2f4';
/** a missed call the Auto reject list refused (wave 3B: refs/hle/cross-reject-create/24-recent,
 *  cross-reject-log/05-recent: a row's icon is its newest call's) */
const REJECTED = 'cla/25c624';
function typeIcon(c: Call): string {
  return c.rejected ? REJECTED : TYPE_ICON[c.type];
}
/** the view's first row: the list's row on this colour, the number in regular 16 px, the count in
 *  regular 12 px (calls-log 10-view). NOT ESTABLISHED in the other themes */
const VIEW_ROW = 0x4a73;

/** A row of a list: the calls of one number (and, in Recent contacts, one type), newest first. */
interface Group {
  number: string;
  type: Call['type'];
  calls: Call[];
}

/** the calls of a list grouped by number (Recent contacts: by number and type), in the order of
 *  each group's newest call (calls-log 02-recent: 5550003's two missed calls are one row (2)) */
function groups(tab: number): Group[] {
  const out: Group[] = [];
  for (const c of stores.callLog(TYPES[tab])) {
    const g = out.find((x) => x.number === c.number && (tab ? true : x.type === c.type));
    if (g) g.calls.push(c);
    else out.push({ number: c.number, type: c.type, calls: [c] });
  }
  return out;
}

function nameOf(number: string): string | null {
  return callerOf(number)?.name ?? null;
}

/** the "?" of a number not saved, or a saved contact's storage icon in its place (wave 3B:
 *  refs/hle/cross-log-name: the SIM's 25bdc2, a phone contact's number type) */
function partyIcon(number: string): string {
  return callerOf(number)?.icon ?? UNKNOWN;
}

const ROW_Y = 17, ROW_H = 19, SHOWN = 5;

/** A list's rows (the tabbed screen's body): the type icon (Recent contacts only), "?" or the
 *  name, the number in bold 16 px (x 38, or 19 without the type icon), the count "(n)" in bold
 *  16 px ending 2 px before the row's end (x 126); the highlight T.hi with T.hiText (calls-log 02-recent .. 08-dialled). */
class CallsBody implements TabBody {
  sel = 0;
  topRow = 0;
  marquee = new Marquee();
  marqueeOf = '';

  constructor(public tab: number, public screen: TabList) {}

  rows(): Group[] {
    return groups(this.tab);
  }

  paint(g: Gfx) {
    const rows = this.rows();
    if (this.sel >= rows.length) this.sel = Math.max(0, rows.length - 1);
    const scroll = rows.length > SHOWN, rowW = scroll ? 125 : W;
    for (let k = 0; k < Math.min(SHOWN, rows.length); k++) {
      const i = this.topRow + k, r = rows[i], y = ROW_Y + ROW_H * k, on = i === this.sel;
      if (on) g.fill(0, y, rowW, ROW_H, C.hi);
      const col = on ? C.hiText : C.text;
      let x = 2;
      if (this.tab === 0) {
        g.blit(img(typeIcon(r.calls[0])), 2, y + 2);
        x = 21;
      }
      const name = nameOf(r.number);
      // in the other lists a refused call's icon stands in the "?"'s place (cross-reject-create/
      // 23-view: Missed calls); NOT ESTABLISHED for a saved contact's
      g.blit(img(this.tab && r.calls[0]?.rejected ? REJECTED : partyIcon(r.number)), x, y + 2);
      const n = `(${r.calls.length})`;
      // a name too long stops before the count, the highlighted one scrolling (wave 3B: refs/hle/
      // cross-long-name log, log-3s)
      const shown = name ?? r.number, area = rowW - 2 - width(Font.F16B, n) - 4 - (x + 17);
      if (on && width(Font.F16B, shown) > area && this.marqueeOf !== shown) {
        this.marqueeOf = shown;
        this.marquee.start(width(Font.F16B, shown), area, -9.7, () => phone.top === this.screen && this.current()?.number === r.number);
      }
      const c = [g.cx0, g.cy0, g.cx1, g.cy1];
      g.clip(x + 17, y, area, ROW_H);
      text(g, Font.F16B, shown, x + 17 + (on && this.marqueeOf === shown ? this.marquee.pos : 0), y + 1, col);
      [g.cx0, g.cy0, g.cx1, g.cy1] = c;
      text(g, Font.F16B, n, rowW - 2 - width(Font.F16B, n), y + 1, col);
    }
    if (scroll) scrollThumb(g, this.topRow, SHOWN, rows.length);
  }

  moveTo(i: number) {
    this.marquee.stop();
    this.marqueeOf = '';
    this.sel = i;
    if (this.sel < this.topRow) this.topRow = this.sel;
    if (this.sel >= this.topRow + SHOWN) this.topRow = this.sel - SHOWN + 1;
    phone.invalidate();
  }

  current(): Group | undefined {
    return this.rows()[this.sel];
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.rows().length;
    if (!n) return;
    if (k === 'down' || k === 'up') this.moveTo((this.sel + (k === 'down' ? 1 : n - 1)) % n);
    else if (k === 'ok') view(this);
    else if (k === 'lsk') listOptions(this);
    else if (k === 'call') {
      const r = this.current();
      if (r) dial(r.number);
    }
  }
}

/** The tabbed lists take longer to draw with rows in them (calls-log lists, view, options:
 *  fitted on one and three rows): opening 10.8 + 8.2 ms a row, a tab switch 4.8 + 12.5, back on
 *  top 11.3 + 10.4. */
class CallLists extends TabList {
  rowsOf(i: number): number {
    return Math.min(SHOWN, groups(i).length);
  }

  enter() {
    this.lag = { enter: this.lag.enter + 8.2 * this.rowsOf(this.index), update: 4.8, resume: 0 };
    super.enter();
  }

  resume() {
    this.lag.resume = 11.3 + 10.4 * this.rowsOf(this.index);
    super.resume();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'left' || k === 'right')) {
      const n = this.tabs.length, i = (this.index + (k === 'right' ? 1 : n - 1)) % n;
      this.lag.update = 4.8 + 12.5 * this.rowsOf(i);
    } else if (how === 'down' && (k === 'up' || k === 'down')) this.lag.update = 7.6;
    super.key(k, how);
  }
}

callLogView.missedOpen = () => phone.stack.some((x) => x instanceof CallLists && x.index === 1);

/** the four lists as one tabbed screen, on tab `tab`; `left` runs as it closes */
function lists(tab: number, left?: (i: number) => void): TabList {
  callEvents.emit('seen');
  const t: TabList = new CallLists(TABS.map((title, i) => {
    let body: CallsBody | null = null;
    return {
      title: str(title),
      body: () => {
        body ??= new CallsBody(i, t);
        return body.rows().length ? body : null;
      },
    };
  }), tab, left);
  return t;
}

let log: ListScreen | null = null, manager: ListScreen | null = null;

export function callLog(): ListScreen {
  log ??= new ListScreen(str(328), [325, 324, 326, 327, 329].map(str), (i) => {
    if (i < 4) phone.push(lists(i, (k) => log!.moveTo(k)));
    else phone.push(callManager());
  });
  return log;
}

/** One of the four lists opened on its own (wave 2A's entry.recentCalls: the idle screen's Call
 *  key opens Recent contacts, 6.1 ms after the key, refs/hle/idle-keys; the missed call card's
 *  View opens Missed calls; Back returns there). */
export function callList(tab: number): TabList {
  const t = lists(tab);
  t.lag = { ...t.lag, enter: 6.1 };
  return t;
}
entry.recentCalls = (tab) => phone.push(callList(tab));

// ---------------------------------------------------------------- options

type Act = 'call' | 'message' | 'create' | 'update' | 'copy' | 'reject' | 'details';
const ACT_DELAY: Partial<Record<Act, number>> = { message: 24.5, create: 26.7, copy: 18.4 };

/** a call's options act on the number: the other apps' entries, the dialler, a call; Add to
 *  reject list and View contact details are wave 3B's (apps/crossapp) */
function act(number: string, what: Act, o?: OptionsPopup, delayed = false) {
  // from the options the other apps' screens come later than from elsewhere (wave 3B, refs/hle/
  // cross-log-number: the editor 70.0 ms after Send message's digit, the Type list 40.1 after
  // Create contact's, the dialler 27.7 after Copy's: the call log's own work first, one each)
  const d = o && !delayed ? ACT_DELAY[what] ?? 0 : 0;
  if (d && what !== 'call') return after(d, () => act(number, what, o, true));
  if (what === 'call') dial(number, o ? { k: o.keyAt, from: 'calllog' } : undefined);
  else if (what === 'message') entry.createMessage?.(number);
  else if (what === 'create' || what === 'update') {
    // the options close: Save in what opens returns to the list (cross-log-create save,
    // update-save); with no phone contact Update existing answers over them (2E)
    if (o && (what === 'create' || stores.contacts('phone').length)) phone.pop(o);
    (what === 'create' ? entry.createContact : entry.updateContact)?.(number);
  }
  else if (what === 'reject') entry.addToRejectList?.(number, o);
  else if (what === 'details') {
    // the options go first: Back from the view returns to the list (cross-log-contact details-back)
    if (o) phone.pop(o);
    entry.contactDetails?.(number);
  }
  else phone.home(new Dialler(number));
}

/** Delete: "Deleted" over the options (10.4 ms after the row's frame), the list again 747.8 ms
 *  after the popup's frame (calls-log options 17, 18). Its sound: an info popup's (1G's rule;
 *  NOT RECORDED). */
function deleted(o: OptionsPopup, del: () => void) {
  del();
  const p = new Popup(ICON.info, [str(116)], 0);
  p.lag = { enter: 10.4, update: 10.4 };
  phone.push(p);
  sound.play('info', { lag: 10.4 });
  // the list's own drawing time comes off the wait, so that its frame lands as measured
  const lists = phone.below(o);
  const draw = lists instanceof CallLists ? 11.3 + 10.4 * lists.rowsOf(lists.index) : 0;
  after(10.4 + 747.8 - draw, () => {
    phone.pop(p);
    phone.pop(o);
  });
}

/** "Delete all?" (calls-log 19-delete-all): Yes empties the list ("Deleted", as Delete), No closes
 *  the options too */
function deleteAll(b: CallsBody, o: OptionsPopup) {
  phone.push(new Question([str(117)], () => deleted(o, () => stores.deleteCalls(stores.callLog(TYPES[b.tab]).map((c) => c.id))),
    () => phone.pop(o)));
}

/**
 * The list's Options (calls-log 17-options, 18-options-10): View, Call, Send message, Delete,
 * Delete all, Create contact, Update existing, Copy to dialling screen, Add to reject list, Call
 * manager. Delete takes the row's calls at once (21-delete: no question). NOT DONE: Add to reject
 * list (Settings > Applications > Call > Auto reject's list, wave 2K).
 */
function listOptions(b: CallsBody) {
  const r = b.current();
  if (!r) return;
  const rows = [111, 351, 586, 99, 1, ...numberRows(r.number), 329];
  const o: OptionsPopup = new OptionsPopup(rows.map((i) => ({ text: str(i) })), ([n]) => {
    const i = rows[n];
    if (i === 111) {
      phone.pop(o);
      view(b);
    } else if (i === 99) deleted(o, () => stores.deleteCalls(r.calls.map((c) => c.id)));
    else if (i === 1) deleteAll(b, o);
    else if (i === 329) {
      phone.pop(o);
      phone.push(callManager());
    } else act(r.number, ACTS[i], o);
  });
  phone.push(o);
}

/** the options' rows on a number: a saved contact's has View contact details in place of Create
 *  contact and Update existing (wave 3B, refs/hle/cross-log-contact: View, Call, Send message,
 *  Delete, Delete all, View contact details, Copy to dialling screen, Add to reject list, Call
 *  manager; calls-log 18-options-10 for a number not saved) */
function numberRows(number: string): number[] {
  // View contact details is 667 here ("View contact detail", cut the same in English; Polish
  // "Wyświetl szczegóły kontaktu", 362's is "Szczegóły kontaktu": refs/hle-pl/cross-log-contact/03-opts6)
  return stores.lookup(number) ? [667, 353, 350] : [545, 185, 353, 350];
}
const ACTS: Record<number, Act> = { 351: 'call', 586: 'message', 545: 'create', 185: 'update', 353: 'copy', 350: 'reject', 667: 'details' };

// ---------------------------------------------------------------- a number's calls

const pad = (n: number) => String(n).padStart(2, '0');
function stamp(ms: number): string {
  const d = new Date(ms);
  void wall;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A number's calls (View or OK on a row; calls-log 10-view .. 15-view-back): titled with the
 * contact's name or "Not saved"; the list's row on VIEW_ROW (the type icon at (4, 19), "?" at
 * (19, 19), the number in regular 16 px white at (36, 18), the count in regular 12 px); then the
 * calls, newest first: "n" in regular 16 px at x 5 and the date and time in bold 16 px at x 19;
 * the highlighted one white over two lines, the second "Duration HH:MM:SS" in regular 16 px.
 */
class CallView implements Screen {
  lag = { enter: 10.8, update: 7.6 } as { enter: number; update: number; resume?: number };
  sel = 0;

  constructor(public body: CallsBody, public group: Group) {}

  get calls(): Call[] {
    const ids = new Set(this.group.calls.map((c) => c.id));
    return stores.callLog().filter((c) => ids.has(c.id));
  }

  paint(g: Gfx) {
    const calls = this.calls;
    const name = nameOf(this.group.number);
    menuFrame(g, name ?? str(348), sstr(5), sstr(1), true);
    g.fill(0, 17, W, 19, VIEW_ROW);
    g.blit(img(this.group.calls[0] ? typeIcon(this.group.calls[0]) : TYPE_ICON[this.group.type]), 4, 19);
    // the row shows the number, a saved contact's icon in place of "?" (its name is the title:
    // cross-log-name view)
    g.blit(img(partyIcon(this.group.number)), 19, 19);
    text(g, Font.F16, this.group.number, 36, 18, C.white);
    const n = `(${calls.length})`;
    text(g, Font.F12, n, 120 - width(Font.F12, n), 21, C.white);
    // a call is one 19-px line, the highlighted one two (38 rows); the number one row higher than
    // the date when not highlighted (10-view, 11-view-2)
    let y = 36;
    g.clip(0, 36, W, 76);
    calls.forEach((c, i) => {
      if (y >= 112) return;
      const on = i === this.sel, col = on ? C.hiText : C.text;
      if (on) g.fill(0, y, W, 38, C.hi);
      text(g, Font.F16, String(i + 1), 5, on ? y + 1 : y, col);
      text(g, Font.F16B, stamp(c.time), 19, y + 1, col);
      if (on) {
        // from x 22 (Polish "Czas 00:00:00" at 22 too; English "Duration 00:00:00" happens to end at
        // 123: refs/hle-pl/calls-log/10-view)
        const d = `${str(1133)} ${hms(c.duration)}`;
        text(g, Font.F16, d, 22, y + 20, col);
        y += 19;
      }
      y += 19;
    });
    g.unclip();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.calls.length;
    if (k === 'down' || k === 'up') {
      if (n) this.sel = (this.sel + (k === 'down' ? 1 : n - 1)) % n;
      phone.invalidate();
    } else if (k === 'lsk') this.options();
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
    else if (k === 'call') dial(this.group.number);
  }

  /** Options (calls-log 13-view-options, 14-view-options-9): Call, Send message, Delete (this
   *  call, at once), Delete all, Create contact, Update existing, Copy to dialling screen, Add to
   *  reject list, Call manager */
  options() {
    const number = this.group.number;
    const rows = [351, 586, 99, 1, ...numberRows(number), 329];
    const o: OptionsPopup = new OptionsPopup(rows.map((i) => ({ text: str(i) })), ([n]) => {
      const i = rows[n];
      if (i === 99) {
        const c = this.calls[this.sel];
        if (c) stores.deleteCalls([c.id]);
        this.group.calls = this.group.calls.filter((x) => x !== c);
        this.sel = 0;
        phone.pop(o);
        if (!this.calls.length) phone.pop(this);
      } else if (i === 1) deleteAll(this.body, o);
      else if (i === 329) {
        phone.pop(o);
        phone.push(callManager());
      } else act(number, ACTS[i], o);
    });
    phone.push(o);
  }
}

function view(b: CallsBody) {
  const r = b.current();
  if (r) after(0, () => phone.push(new CallView(b, r)));
}

// ---------------------------------------------------------------- Call manager

function callManager(): ListScreen {
  manager ??= new ListScreen(str(329), [str(352), { text: str(333), greyed: true }], (i) => {
    if (i === 0) phone.push(callDuration());
  });
  return manager;
}

/**
 * Call duration (calls-log 26-duration, 27-duration-3): Last call, Dialled calls, Received calls,
 * All calls: the call screens' counters (calls/events.ts callTimes), not the log's. Its Options (Reset, Reset all) ask "Are you
 * sure?" (wave 1's chrome-question); the password and the reset are NOT DONE.
 */
function callDuration(): LinesList {
  const t = callTimes;
  const d: LinesList = new LinesList(str(352), [[str(337), hms(t.last)], [str(327), hms(t.dialled)],
    [str(326), hms(t.received)], [str(166), hms(t.dialled + t.received)]], [sstr(5), sstr(1)], () => {
    // Options: Reset, Reset all; either asks "Are you sure?" over the popup (which stays under it:
    // the list is dimmed twice, chrome-question/03-question); No closes both
    // Reset is 361 here (Polish "Wyzeruj"; 684 "Ust.fabryczne": refs/hle-pl/chrome-question/02-options)
    const o = new OptionsPopup([{ text: str(361) }, { text: str(359) }], () => {
      phone.push(new Question([str(364)], () => phone.pop(o), () => phone.pop(o)));
    });
    phone.push(o);
  });
  return d;
}
