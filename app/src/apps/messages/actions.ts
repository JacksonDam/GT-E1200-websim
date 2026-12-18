import { str } from '../../gfx/res';
import { after, at, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { ICON, Popup, Question, Wait, wrap } from '../../mmi/screens/popup';
import { stores, type Message } from '../../model/stores';
import { SIM_SMS } from '../../model/sim';
import { entry } from '../entry';
import { hooksLocal, isProtected, setProtected } from './store';
import type { BoxRows } from './boxes';
import type { MessageViewer } from './viewer';
import { MultipleList } from './multiple';
import { addToContacts, CutAddress } from './numbers';
import { reply, forward, sendDraft } from './compose';
import { REPORT_DELETE_EXTRA, ReportPage } from './report';

/**
 * What the boxes and the viewer do: their options popups and the actions behind them.
 *
 * The Inbox's Options (refs/hle/msg-inbox-opts/01-05): View, Reply, Forward, Delete, Delete
 * multiple (Multiple, All), Add to Contacts, Block by address, Move to phone, List by
 * (Read/Unread, Date, Sender, Type), Protection on (off when it is protected: msg-protect). The
 * viewer's (14-16): Reply, Forward, Delete, Add to Contacts, Cut address, Block by address, Move
 * to phone, Protection on.
 */

const opt = (i: number, sub?: number[]): Option => (sub ? { text: str(i), sub: sub.map((j) => ({ text: str(j) })) } : { text: str(i) });

/** the options popup over a box: 15.4 ms after Options (msg-inbox-opts frames opts) */
const BOX_OPTIONS_LAG = 15.4;
/** a box's list again after an action's popup: 10.4 ms after the popup closes (msg-delete
 *  frames delete: the list 2016.0 ms after "Deleted"'s frame, 2014.3 from the viewer) */
const LIST_AGAIN = 10.4;

const PROTECT = (m: Message) => (isProtected(m.id) ? 520 : 521);

/** the screens above a box's list close: the list shows again `lag` ms later */
function backToList(rows: BoxRows, lag = LIST_AGAIN) {
  const box = rows.owner;
  while (phone.stack.length > 1 && phone.top !== box) phone.pop();
  rows.owner.reload();
  phone.invalidate(lag);
}

type Act = [Option, () => void];

/** A box's options, by box (refs/hle/msg-inbox-opts, msg-send/07-08, msg-drafts/09-10):
 *  Inbox: View, Reply, Forward, Delete, Delete multiple >, Add to Contacts, Block by address,
 *  Move to phone, List by >, Protection on; Sentbox: View, Forward, Delete, Delete multiple >,
 *  Move to SIM, List by >, Protection on; Drafts: Edit, Send, Delete, Delete multiple >, List
 *  by >, Protection on; Outbox: NOT ESTABLISHED (drawn as the Sentbox's). Move to phone / SIM
 *  by where the message is. */
export function boxOptions(rows: BoxRows) {
  const m = rows.current;
  if (!m) return;
  let p: OptionsPopup;
  const close = (fn: () => void) => () => {
    phone.pop(p);
    fn();
  };
  const msg = () => rows.current!;
  const view: Act = [opt(111), close(() => rows.view())];
  const multiple: Act = [opt(75, [101, 0]), () => undefined];
  const listBy: Act = [opt(546, [662, 282, 626, 435]), () => undefined];
  const del: Act = [opt(99), () => deleteOne(rows, msg())];
  const move: Act = [opt(m.storage === 'sim' ? 663 : 664), () => moveToPhone(rows, msg())];
  const prot: Act = [opt(PROTECT(m)), () => protect(rows, msg())];
  const fwd: Act = [opt(661), close(() => forward(msg()))];
  let items: Act[];
  // a delivery report: View, Delete, Delete multiple > (refs/hle/msg-report/10-opts)
  if (m.report !== undefined) items = [[opt(111), () => reportOver(rows, p)], del, multiple];
  else if (rows.box === 'inbox')
    items = [view, [opt(665), close(() => reply(msg()))], fwd, del, multiple,
      [opt(1110), close(() => addToContacts(msg().number))], [opt(658), close(() => blockNumber(msg().number))],
      move, listBy, prot];
  else if (rows.box === 'drafts')
    items = [[opt(103), close(() => rows.view())], [opt(9), close(() => sendDraft(msg()))], del, multiple, listBy, prot];
  else items = [view, fwd, del, multiple, move, listBy, prot];
  p = new OptionsPopup(items.map((i) => i[0]), (path) => {
    const it = items[path[0]];
    if (it === multiple) {
      // Multiple replaces the popups (its Back is the box: p2 probe 13-multiple-back)
      if (path[1] === 0) {
        phone.pop(p);
        phone.push(new MultipleList(rows));
      } else deleteAll(rows);
    } else if (it === listBy) {
      rows.listBy(path[1]);
      phone.pop(p);
    } else it[1]();
  });
  p.lag = { enter: BOX_OPTIONS_LAG, update: p.lag.update };
  phone.push(p);
}

/** The viewer's options (msg-inbox-opts/14-16; msg-send/10-vopts): received: Reply, Forward,
 *  Delete, Add to Contacts, Cut address, Block by address, Move to phone, Protection on; sent:
 *  Forward, Delete, Move to SIM, Cut address, Protection on. */
export function viewerOptions(v: MessageViewer) {
  const m = v.msg;
  if (!m) return;
  let p: OptionsPopup;
  const close = (fn: () => void) => () => {
    phone.pop(p);
    fn();
  };
  const msg = () => v.msg!;
  const rows = v.rows;
  const fwd: Act = [opt(661), close(() => forward(msg()))];
  const del: Act = [opt(99), () => rows && deleteOne(rows, msg())];
  const cut: Act = [opt(100), close(() => phone.push(new CutAddress(msg())))];
  const move: Act = [opt(m.storage === 'sim' ? 663 : 664), () => rows && moveToPhone(rows, msg())];
  const prot: Act = [opt(PROTECT(m)), () => rows && protect(rows, msg())];
  const items: Act[] = m.box === 'inbox'
    ? [[opt(665), close(() => reply(msg()))], fwd, del, [opt(1110), close(() => addToContacts(msg().number))], cut,
      [opt(658), close(() => blockNumber(msg().number))], move, prot]
    : [fwd, del, move, cut, prot];
  p = new OptionsPopup(items.map((i) => i[0]), (path) => items[path[0]][1]());
  phone.push(p);
}

/** the Dial key in the viewer: the sender is called (refs p11 probe: "Connecting..." to the
 *  viewer's number); the call screen is the Calls app's (apps/entry.ts `call`) */
export function callBack(v: MessageViewer) {
  const m = v.msg;
  if (m) entry.call?.(m.number.split(';')[0]);
}

// ---- deleting

/** "Deleting message..." (119) or "Deleting..." (319), the hourglass turning, then "Deleted"
 *  (msg-delete frames delete: the wait popup 11.0 ms after the options' move, five turns, then
 *  "Deleted" 1083.4 ms after the wait's frame (1080.0 from the viewer: 22-23 ms after the fifth
 *  turn). `done` runs at the end of the wait. */
const WAIT_LAG = 11.0;
/** From the wait's frame to the result's frame: Delete 1081.7 ms (1083.4 and 1080.0 in
 *  msg-delete), Delete multiple with two ticked 2191.7 (msg-multiple frames deleting), All
 *  1132.9 (frames all, one message left; both with e1200-hle's flash controller fix, which
 *  lets the phone write its memory). The hourglass turns five times, then the phone is busy:
 *  Multiple gets one more turn at 2178.8, All none. APPROXIMATE: Multiple with other counts
 *  (1110 ms a message more is a guess), All with other counts (taken as constant). */
export type DeleteKind = 'one' | 'multiple' | 'all';

export function deleting(lines: string[], done: () => void, kind: DeleteKind = 'one', n = 1, waitLag = WAIT_LAG, extra = 0) {
  const w = new Wait(lines);
  w.lag = { enter: waitLag, update: 0 };
  phone.push(w);
  const shown = time() + waitLag;
  const ms = (kind === 'one' ? 1081.7 : kind === 'all' ? 1132.9 : 1081.7 + 1110.0 * (n - 1)) + extra;
  // a single delete that takes longer (a long message, a report: wave 3C) freezes the hourglass
  // too: its 5th turn 1053.1 ms after the wait's frame (msg-long-receive delete), none at 1060.1
  // (msg-report delete)
  if (kind === 'one' && extra > 0) at(shown + 1056, () => w.freeze());
  if (kind !== 'one') {
    at(shown + 1062, () => w.freeze());
    if (kind === 'multiple' && ms > 2178.8) at(shown + 2178.8, () => w.step());
  }
  at(shown + ms - POPUP_FRAME, done);
  return w;
}

/** an info popup's frame after the event that raises it (as ui's Popup) */
const POPUP_FRAME = 12.4;

/** "Deleted" with the memories' counts: the SIM's and the phone's, each after its icon (the
 *  default font's two-bit icons U+E820 and U+E821; msg-delete/02-deleted: "Deleted",
 *  "[SIM] : 2 / 30", "[phone] : 0 / 100") */
export function countsLines(): string[] {
  const s = stores.capacity('messages', 'sim'), p = stores.capacity('messages', 'phone');
  return [str(116), `\u{E820} : ${s.used} / ${s.total || SIM_SMS}`, `\u{E821} : ${p.used} / ${p.total}`];
}

function deleteOne(rows: BoxRows, m: Message) {
  if (isProtected(m.id)) {
    // "Protected message. Delete?" (682) over the options: Yes deletes, No goes back to the list
    // (msg-protect/05-06; the question 12.8 ms after the options' move)
    const q = new Question(wrap(str(682)), () => reallyDelete(rows, m), () => backToList(rows));
    q.lag = { enter: 12.8, update: 12.8 };
    phone.push(q);
    return;
  }
  reallyDelete(rows, m);
}

function reallyDelete(rows: BoxRows, m: Message) {
  // a long message's other SIM records take 40.4 ms more each (wave 3C: msg-long-receive delete,
  // "Deleted" 1122.1 ms after the wait's frame for two records; one sample)
  const extra = 40.4 * (stores.records(m.id) - 1) + (m.report !== undefined ? REPORT_DELETE_EXTRA : 0);
  deleting([str(119)], () => {
    stores.deleteMessage(m.id);
    setProtected(m.id, false);
    const w = phone.top;
    const pop = new Popup(ICON.info, countsLines(), POPUP_MS_LONG, () => backToList(rows));
    if (w instanceof Wait) phone.replace(w, pop);
    else phone.push(pop);
  }, 'one', 1, undefined, extra);
}

/** "Deleted" with the counts stays 2016 ms (msg-delete frames: the list 2016.0 ms after it,
 *  less the list's 10.4) */
const POPUP_MS_LONG = 2016.0 - LIST_AGAIN + POPUP_FRAME;

function deleteAll(rows: BoxRows) {
  // "Delete all?" (117) over the submenu; Yes: "Deleting...", "Deleted" for 706.1 ms, the
  // empty box (msg-multiple frames all)
  const q = new Question([str(117)], () => {
    const ids = rows.msgs.filter((x) => !isProtected(x.id)).map((x) => x.id);
    // the wait 3.8 ms after Yes (msg-multiple frames all)
    deleting([str(319)], () => {
      for (const id of ids) stores.deleteMessage(id);
      shortPopup(ICON.info, [str(116)], () => backToList(rows), 706.1 - LIST_AGAIN + POPUP_FRAME);
    }, 'all', ids.length, 3.8);
  }, () => backToList(rows));
  phone.push(q);
}

/** an info popup that stays only about 0.7 s ("Protection on", "Deleted" after Delete
 *  multiple: the list 719.4 ms after the popup's frame in msg-protect frames protect, 708.7 in
 *  msg-multiple frames all) */
const SHORT_MS = 719.4 - LIST_AGAIN + POPUP_FRAME;

export function shortPopup(icon: string, lines: string[], done: () => void, ms = SHORT_MS) {
  const top = phone.top;
  const p = new Popup(icon, lines, ms, done);
  if (top instanceof Wait) phone.replace(top, p);
  else phone.push(p);
}

// ---- protection, moving, blocking

/** the lock of "Protection on" / "Protection off" (a mask, as the popups' icons: 26aefa) */
const LOCK = 'cla/26aefa';

function protect(rows: BoxRows, m: Message) {
  const on = !isProtected(m.id);
  setProtected(m.id, on);
  // the popup 11.4 ms after OK, the list 730.8 ms after it (msg-protect frames protect); from
  // the viewer the list again too (10-unprotected)
  shortPopup(LOCK, [str(on ? 532 : 531)], () => backToList(rows));
  const p = phone.top as Screen;
  if (p.lag) p.lag = { enter: 11.4, update: 11.4 };
}

/** Move to phone (Move to SIM in the Sentbox): "Moved" 238.5 ms after the key, then the
 *  Messages list 2023.4 ms after that (msg-move frames move; the box closes) */
function moveToPhone(rows: BoxRows, m: Message) {
  // (chosen with its digit: the options' own 7.6 ms come first)
  after(238.5 - 7.6 - POPUP_FRAME, () => {
    const id = stores.moveMessage(m.id, m.storage === 'sim' ? 'phone' : 'sim');
    if (id && isProtected(m.id)) {
      setProtected(m.id, false);
      setProtected(id, true);
    }
    const box = rows.owner;
    phone.push(new Popup(ICON.info, [str(495)], 2023.4 - 10.4 + POPUP_FRAME, () => {
      while (phone.stack.length > 1 && phone.top !== box) phone.pop();
      phone.pop(box);
      phone.invalidate(10.4);
    }));
  });
}

/** Block by address: the Block number list (Messages > Settings > Text messages > Block
 *  number) opens (msg-block) */
function blockNumber(number: string) {
  hooksLocal.blockList?.(number);
}

/** a report's View from the options: its page over them (the Inbox's title dimmed twice:
 *  refs/hle/msg-report/11-opts-view); they go with it */
function reportOver(rows: BoxRows, p: OptionsPopup) {
  const m = rows.current;
  if (!m) return;
  const r = new ReportPage(rows, m.id);
  r.under = p;
  phone.push(r);
}
