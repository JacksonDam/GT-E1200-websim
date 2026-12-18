import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, cancel, time } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, dimAll, softKeys, statusBar } from '../../mmi/ui';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { dimBelow, POPUP_KEY } from '../../mmi/screens/popup';
import { repeat } from '../../mmi/screens/editor';
import { sound } from '../../sound';
import { T } from '../../mmi/theme';
import { entry } from '../entry';
import type { CallScreen } from './calls';
import { endCall } from './calls';
import { machineOn, TICK } from '../../model/time';
import { NumberCursor, cursorX, invertColumn } from '../../mmi/screens/numentry';

/** the frame of a screen the key at t opens: the kernel tick n after the key's, d ms into it
 *  (the keypad is read on the kernel's ticks: the volume pyramid on the ring screen 13 ticks,
 *  2.4-2.7 ms in; probe in1) */
export function keyTick(t: number, n: number, d: number): number {
  return (Math.ceil(t / TICK - 1e-9) + n) * TICK + d;
}

// ---------------------------------------------------------------- volume

/**
 * The volume pyramid (up or down on the ring screen or in a call): the status bar on the navy
 * top (rows 0-14), white below with the C.popupLine line at 112 and no soft keys; seven bars of 7
 * rows, 10 apart from y 39, the top one 83 wide at x 23 and each 12 narrower (6 in from each
 * side); the level's bars from the bottom filled 0x010A, the others outlined in it (probes in1,
 * ic1). On the ring screen it opens 13 ticks after the key and up and down step it as slowly; in
 * a call 2.3-3.1 ms after the key. It closes 2030 ms after the last key (ic1); Dial closes it at
 * once on the ring screen (27.8 ms, in1).
 *
 * NOT ESTABLISHED: whether the ring's level is the profile's Call alert volume kept (it starts
 * at 6, Normal's); the in-call level's start (7 after one up, 5 after two downs: 6 assumed).
 */
let inCallLevel = 6;

export class VolumeOverlay implements Screen {
  lag = { enter: 0, update: 0 };
  level: number;
  private timer = 0;

  constructor(public kind: 'ring' | 'call', first: Key, public closed?: () => void) {
    this.level = kind === 'ring' ? (sound.profile.volume.call ?? 6) : inCallLevel;
    this.step(first);
  }

  private frameDelay(): number {
    const t = time();
    return this.kind === 'ring' ? keyTick(t, 13, 2.5) - t : 2.7;
  }

  enter() {
    this.lag = { enter: this.frameDelay(), update: 0 };
    this.restart();
  }

  leave() {
    cancel(this.timer);
  }

  /** it closes 2030 ms after the last key in a call (ic1), 2134.9 on the ring screen (refs/hle/
   *  calls-volume ring) */
  private restart() {
    cancel(this.timer);
    this.timer = after(this.kind === 'ring' ? 2134.9 : 2030, () => this.close());
  }

  private step(k: Key) {
    if (k === 'up') this.level = Math.min(7, this.level + 1);
    else if (k === 'down') this.level = Math.max(1, this.level - 1);
    if (this.kind === 'ring') sound.profile.volume.call = this.level;
    else inCallLevel = this.level;
  }

  close() {
    phone.pop(this);
    this.closed?.();
  }

  paint(g: Gfx) {
    g.fill(0, 0, W, 15, T.bg);
    statusBar(g);
    g.fill(0, 15, W, 97, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    for (let i = 0; i < 7; i++) {
      const x = 23 + 6 * i, w = 83 - 12 * i, y = 39 + 10 * i;
      if (i >= 7 - this.level) g.fill(x, y, w, 7, T.optHi);
      else g.rect(x, y, w, 7, T.optHi);
    }
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'up' || k === 'down') {
      this.step(k);
      this.restart();
      phone.invalidate(this.frameDelay());
    } else if (k === 'call' && this.kind === 'ring') {
      cancel(this.timer);
      after(27.8, () => this.close());
    } else if (k === 'end') {
      // NOT ESTABLISHED: End under the pyramid; taken as the call screen's End
      phone.pop(this);
      phone.top?.key?.('end', 'down');
    }
  }
}

// ---------------------------------------------------------------- number entry

/**
 * A number typed in a call (probe ic1): the call screen dimmed above row 76; a band 0x010A over
 * rows 78-92 (row 76 0x39E7, row 77 0x0064, as a shadow) with the title in bold 16 px white
 * centred at y 77; the C.popupLine line at row 93; a black field over x 2-125, rows 94-109, with
 * the digits in regular 16 px 0xDF1B at (5, 94) and a 1-px white cursor after them, blinking
 * every 56 ticks; rows 110-111 0x010A; the line at 112 and soft keys on white: Options / Clear,
 * Exit when empty. A digit draws 2.1-2.4 ms after its key.
 *
 * Kinds: a digit in a call ("Enter number"), Options > New call ("New call"), Options > Send DTMF
 * ("Send DTMF"; Search / Exit while empty).
 */
export class NumberBox implements Screen {
  lag = { enter: 10.6, update: 2.3 };
  overlay = true;
  digits = '';
  cursor = true;
  private blink = 0;

  constructor(public kind: 'enter' | 'newcall' | 'dtmf' | 'ring', public call: CallScreen, first?: Key) {
    if (first) this.add(first);
    // over the ring screen (wave 3B: refs/hle/cross-ring-digits digit: 11.4 ms after the digit, a
    // digit or Clear 2.0)
    if (kind === 'ring') this.lag = { enter: 11.4, update: 2.0 };
  }

  /** the ring's arc stands still under the box (cross-ring-digits: the same quarter throughout) */
  private frozen = false;

  get title(): string {
    // Send DTMF's is 181 (Polish "Wyśl.DTMF"; 163 "Wyślij tony DTMF": refs/hle-pl/calls-number/13-dtmf)
    return str(this.kind === 'enter' || this.kind === 'ring' ? 157 : this.kind === 'newcall' ? 178 : 181);
  }

  region(): [number, number] {
    return [76, 128];
  }

  private add(k: Key) {
    const ch = k === 'star' ? '*' : k === 'hash' ? '#' : k;
    this.digits = this.cur.insert(this.digits, ch, 40);
  }

  /** the cursor (mmi/screens/numentry.ts: refs/hle/calls-number-cursor) */
  cur = new NumberCursor();

  enter() {
    this.restart(this.lag.enter);
    if (this.kind === 'ring' && !this.frozen) {
      this.frozen = true;
      cancel(this.call.arcTimer);
    }
  }

  resume() {
    // its timer starts as it is drawn again (refs/hle/cross-incall chosen: back from the Contact
    // list, the first blink 515.0 ms after the frame, on the frame's own tick)
    this.restart(this.lag.enter, true);
  }

  leave() {
    cancel(this.blink);
  }

  /** the cursor shows; it blinks on a kernel timer of 56 ticks started by the change, each change
   *  drawn 4.75 ms into its tick (as the dialler's, wave 2A) */
  private restart(drawn: number, atFrame = false) {
    cancel(this.blink);
    this.cursor = true;
    const from = time() + (atFrame ? drawn : 0);
    const t0 = machineOn + Math.floor((from - machineOn) / TICK + 1e-9) * TICK + 4.75;
    const tick = (k: number) => {
      this.blink = after(t0 + k * 56 * TICK - time(), () => {
        if (phone.top === this) {
          this.cursor = !this.cursor;
          phone.invalidate(0);
        }
        tick(k + 1);
      });
    };
    tick(1);
  }

  paint(g: Gfx) {
    // the call screen dimmed above the box, and the box's own top two rows with it (its line and
    // the band's first row: 0x39E7 and the band dimmed, in every theme)
    dimBelow(g, this);
    g.fill(0, 0, W, 13, T.bg);   // the status bar stays bright (refs/hle/calls-number)
    statusBar(g);
    g.hline(0, 76, W, C.popupLine);
    g.fill(0, 77, W, 16, T.optHi);
    dimAll(g, 76, 78);
    const t = this.title;
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 77, C.white);
    g.hline(0, 93, W, C.popupLine);
    g.fill(0, 94, W, 18, T.optHi);
    g.fill(2, 94, 124, 16, T.field);
    text(g, Font.F16, this.digits, 5, 94, T.stars);
    if (this.cursor) invertColumn(g, cursorX(Font.F16, this.digits, this.cur.at(this.digits), 5), 94, 16, T.field, T.cursor);
    const empty = !this.digits;
    if (this.kind === 'dtmf') {
      // Send DTMF's soft keys are the menus' (refs/hle/calls-number 13-dtmf): Search / Exit,
      // OK / Clear
      g.hline(0, 112, W, C.menuLine);
      g.fill(0, 113, W, 15, T.bg);
      softKeys(g, empty ? sstr(13) : sstr(4), empty ? sstr(11) : sstr(9));
      return;
    }
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    // Enter number: Options / Clear (Exit); over the ring screen Back / Clear (Reject: cross-ring-
    // digits); New call: Search / Exit, Call / Clear
    if (this.kind === 'ring') softKeys(g, sstr(1), empty ? sstr(20) : sstr(9), POPUP_KEY);
    else if (this.kind === 'enter') softKeys(g, sstr(5), empty ? sstr(11) : sstr(9), POPUP_KEY);
    else softKeys(g, empty ? sstr(13) : sstr(25), empty ? sstr(11) : sstr(9), POPUP_KEY);
  }

  /** one character off the end (Clear's press and its repeats while held: the text editor's
   *  `repeat`, as the dialler's) */
  private remove() {
    if (!this.digits) return;
    this.digits = this.cur.del(this.digits);
    this.restart(this.lag.update);
    phone.invalidate();
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k.length === 1 || k === 'star' || k === 'hash') {
      this.add(k);
    } else if (this.digits && this.cur.move(this.digits, k)) {
      // left and right move the cursor (calls-number-cursor)
    } else if (this.kind === 'ring' && (k === 'lsk' || (k === 'rsk' && !this.digits))) {
      // Back: the ring screen again, its arc from the start (cross-ring-digits opts: 28.4 ms);
      // Reject with nothing typed: NOT ESTABLISHED (taken as the ring screen's Reject)
      phone.pop(this);
      if (k === 'lsk') {
        this.call.lag.resume = 28.4;
        this.call.redrawRing();
      } else this.call.key('rsk', 'down');
      return;
    } else if (this.kind === 'ring' && (k === 'call' || k === 'end')) {
      // NOT ESTABLISHED: Dial and End in the box, taken as the ring screen's
      phone.pop(this);
      this.call.key(k, 'down');
      return;
    } else if (k === 'lsk' && this.kind === 'enter') {
      phone.push(boxOptions(this));
      return;
    } else if (k === 'lsk' && !this.digits) {
      // Search (New call, Send DTMF): the Contact list; OK puts the contact's number in the box
      // (wave 3B, refs/hle/cross-incall search, chosen)
      entry.searchContact?.((n) => {
        this.digits = n.slice(0, 40);
        this.cur.reset();
        while (phone.top !== this && phone.stack.includes(this)) phone.pop();
      });
      return;
    } else if (k === 'rsk') {
      if (!this.digits) {
        phone.pop(this);
        return;
      }
      this.remove();
      repeat(k, () => this.remove());
      return;
    } else if (k === 'end') {
      // End closes the box; the call goes on (refs/hle/calls-theme-skyline: an emptied box).
      // NOT ESTABLISHED with digits in it
      phone.pop(this);
      return;
    } else return;
    this.restart(this.lag.update);
    phone.invalidate();
  }
}

/** Enter number's Options (refs/hle/calls-number 07): New call, Send message, Create contact,
 *  Update existing, Contacts, Exit, over the dimmed screen (the status bar dimmed too). The other
 *  apps' rows open their entry points; New call would hold this call and dial (two calls: the
 *  test network has one call at a time, NOT ESTABLISHED: opens nothing). */
/** an options popup over the number box dims the whole picture again, the box's dimmed top
 *  included (refs/hle/calls-number 07: rows 13-20 dimmed twice, the status bar once) */
class BoxOptions extends OptionsPopup {
  paint(g: Gfx) {
    dimAll(g, 0, 76);
    super.paint(g);
  }
}

function boxOptions(b: NumberBox): OptionsPopup {
  const o: OptionsPopup = new BoxOptions([178, 586, 545, 185, 358, 283].map((i) => ({ text: str(i) })), ([i]) => {
    const n = b.digits;
    if (i === 1) entry.createMessage?.(n);
    else if (i === 2) entry.createContact?.(n);
    else if (i === 3) entry.updateContact?.(n);
    else if (i === 4) entry.contactList?.();
    else if (i === 5) {
      phone.pop(o);
      phone.pop(b);
    }
  });
  return o;
}

// ---------------------------------------------------------------- options

/** The options popup over a call keeps the status bar undimmed (probe ic1: rows 0-12 bright, the
 *  call screen below dimmed from row 13). */
class CallOptions extends OptionsPopup {
  paint(g: Gfx) {
    super.paint(g);
    g.fill(0, 0, W, 13, T.bg);
    statusBar(g);
  }
}

/**
 * The in-call Options (probe ic1): Speaker on / Normal, Mute / Unmute, Mute keytone / Unmute
 * keytone, Release time limit (greyed: no call time limit is set), New call, Contacts, Create
 * contact, Update existing, Send DTMF, Message (Create message, Inbox, Sentbox, Outbox, Drafts),
 * End call. The rows of other apps (Contacts, Create contact, Update existing, the messages)
 * are their entry points: they open nothing here yet.
 */
export function callOptions(s: CallScreen, lag = 16.7): OptionsPopup {
  // a saved contact's call has View contact details in place of Create contact and Update
  // existing (wave 3B: refs/hle/cross-incall opts-10, ten rows)
  const saved = !!s.caller?.contact;
  const ids = [s.speaker ? 179 : 182, s.muted ? 184 : 177, s.keyMuted ? 1114 : 1115, 510, 178, 358,
    ...(saved ? [362] : [545, 185]), 181, 176, 173];
  const items: Option[] = ids.map((i) => i === 510 ? { text: str(i), greyed: true }
    : i === 176 ? { text: str(176), sub: MESSAGE_SUB.map((j) => ({ text: str(j) })) } : { text: str(i) });
  const o = new CallOptions(items, ([n, sub]) => {
    const i = ids[n];
    // the option's own work, then the call screen (probe ic1: Speaker on 34.0 ms after the
    // key, Mute 112.4, Mute keytone 26.5)
    const close = (ms: number, fn: () => void) => after(ms - o.lag.update, () => {
      fn();
      phone.pop(o);
    });
    if (n === 0) close(34.0, () => (s.speaker = !s.speaker));
    else if (n === 1) close(112.4, () => (s.muted = !s.muted));
    else if (n === 2) close(26.5, () => (s.keyMuted = !s.keyMuted));
    else if (i === 178) phone.replace(o, new NumberBox('newcall', s));
    else if (i === 181) phone.replace(o, new NumberBox('dtmf', s));
    else if (i === 173) {
      phone.pop(o);
      endCall(s);
    } else if (i === 176 && sub !== undefined) inCallApp(o, () => entry.messageBox?.(sub - 1));
    // the other apps' screens over the call (wave 3B): the options go first, End in them returns
    // to the call (phone.home stops at a connected call)
    else if (i === 358) inCallApp(o, () => entry.contacts?.(true));
    else if (i === 545) inCallApp(o, () => entry.createContact?.(s.call.number));
    else if (i === 185) inCallApp(o, () => entry.updateContact?.(s.call.number));
    else if (i === 362) inCallApp(o, () => entry.contactDetails?.(s.call.number));
  });
  o.lag = { enter: lag, update: 7.2 };
  return o;
}

/** the in-call Message submenu: Create message, Inbox, Sentbox, Outbox, Drafts (Create message is
 *  box -1 for entry.messageBox) */
const MESSAGE_SUB = [170, 79, 616, 615, 564];

/** an app's screen opened from the call's options, in place of them */
function inCallApp(o: OptionsPopup, open: () => void) {
  phone.pop(o);
  open();
}
