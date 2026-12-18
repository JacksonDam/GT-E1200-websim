import { after, at, cancel, time, wall } from '../system/clock';
import { QP } from '../system/qp';
import { Emitter } from './events';
import { sound } from '../sound';
import { sim } from './sim';
import { stores, type Call } from './stores';
import { FRAME, MF51, PAGING, machineOn, nextOn } from './time';

/**
 * The GSM test network 001 01 as e1200-hle runs it (its src/net/network.cpp: one cell, the far
 * end driven by `call`, `answer`, `hangup`, `busy`, `sms`, `signal`, `network`), seen from the
 * phone: what the firmware's RR, MM, CC and SMS layers would report to the MMI, and when. Every
 * time is measured on e1200-hle and fitted to the firmware's TDMA grids (model/time.ts).
 *
 * The far end (flows, the play window's letter keys):
 *   call(number), hangup(), answer(), setBusy(on), sms(number, text), setSignal(n), setCoverage(on)
 * The phone's side (the Calls and Messages apps):
 *   dial(number), accept(call), reject(call), release(call), hold(call), retrieve(call),
 *   sendSms(to, text, done)
 * Events: 'service' (registered or not), 'bars' (the signal icon's step), 'incoming', 'call'
 * (any change of a call's state), 'sms' (a message stored), 'smsSent'. The network's in-band
 * tones (ringback, busy) are played here (1G's sound.network); the phone's own (the ringtone, the
 * connect and end tones) are the call screens'.
 */

// ---------------------------------------------------------------- radio

/** RXLEV of e1200-hle's `signal 0`-`5` (its DESIGN 13.7) */
export const RXLEV = [6, 12, 15, 18, 21, 40];
/** The signal icon by step 0-6 (cla images): none, a sliver, then 1 to 5 bars. `signal 0`-`5`
 *  settle on steps 0, 2, 3, 4, 5, 6; step 1 (0x271896) is seen only while the level falls. */
export const SIGNAL_ICONS = ['cla/271838', 'cla/271896', 'cla/2718fc', 'cla/271968', 'cla/2719de', 'cla/271a5a', 'cla/271ae4'];
/** RXLEV at which each icon step starts (steps 2-6 bisected by e1200-hle's DESIGN: "none up to
 *  10, then one more bar per 3 steps from 11, five from 23"; step 1's 8 only fits the falls). */
const BAND_EDGES = [8, 11, 14, 17, 20, 23];
/** RR's filter of the serving cell's level, per measurement report: up at once, down by 0.44 of
 *  the difference, the icon from the value rounded half up (fitted: every decay from 0.438 to
 *  0.449 puts all 13 measured transitions, 11 `signal` changes and 2 coverage losses, on the
 *  right report). */
const DECAY = 0.44;
/** The measurement reports: one per paging block, the status bar's icon redrawn 95.2 ms past the
 *  paging grid (the frame with the new icon; refs sigsweep, every step within 0.1 ms). */
const REPORT_PHASE = 95.2;
/** Coverage lost: the downlink signalling failure counter (45.008: 90 / BS_PA_MFRMS = 45, -4 per
 *  missed paging block) runs out at the 12th block missed; the no-service icon 2.7 ms after that
 *  report's frame, the idle screen without the network's name 25.2 ms later (refs netcov). */
const DSC_BLOCKS = 12;
export const NO_SERVICE_ICON_AFTER = 2.7, NO_SERVICE_NAME_AFTER = 25.2;
/** Back in coverage (setCoverage): APPROXIMATE, the mean of the runs. */
const CAMP_PHASE = 31.6, CAMP_AFTER_LOSS = 1258, CAMP_FROM_START = 1676;
/** The location updating of a fresh start, accepted at 6.055 s (e1200-hle's net log). */
export const REGISTERED_AT = 6055;

function band(rx: number): number {
  let b = 0;
  for (const e of BAND_EDGES) if (rx >= e) b++;
  return b;
}

// ---------------------------------------------------------------- calls

/** An incoming call's ring screen appears on the first paging grid point 385.9 ms past it at
 *  least 764 ms after `call` (12 calls over the whole paging phase: within 1.4 ms; the cut-over
 *  between 760.3 and 768.0 ms). */
const RING_PHASE = 385.9, RING_MIN = 764;
/** With the panel asleep: the panel on 352.6 ms after that (spread +-10 ms over 4 calls), the ring
 *  screen's frame 97.2 ms after the panel, the light 114 ms after it. */
const RING_ASLEEP_LCD = 352.6, ASLEEP_FRAME = 97.2, ASLEEP_LIGHT = 114;
/** An outgoing call, from the Dial key's press (2B's dial sweep, 8 press times over 560 ms, and
 *  1G's refs/hle/sound-calls, from e1200-hle's network log): the phone's SETUP reaches the network
 *  on the first SDCCH/4 block (the 51-multiframe grid, 170.9 ms past it) at least SETUP_MIN after
 *  the key (607.9-612.5 ms fit all twelve), and the network's ALERTING (the ringback starts) or a busy
 *  far end's DISCONNECT #17 (the busy tone) on the TCH's first FACCH point (every 8 TDMA frames,
 *  from power-on) at least ALERT_MIN after the SETUP (494-508 fit). e1200-hle answers `answerMs`
 *  (3000) after ALERTING. The screens' own times are apps/calls'. The network clears a busy call
 *  30 s later. (Phase A's fixed 1145.4 / 1177.0 ms after the key are this model at 1G's press
 *  times.) */
const SETUP_MIN = 610, SETUP_PHASE = 170.9, ALERT_MIN = 500, BUSY_RELEASE = 30000;
export const FACCH = 8 * FRAME;
/** The far end hangs up: the phone sees it (its first frame) after these (refs netcall, netout;
 *  one sample each). Ringing: 2B's sweep (rh, rh2: 22 hangup times) puts "Call missed" on the TCH's
 *  FACCH grid 122.4-126.4 ms at the earliest after the hangup, the ring screen redrawn 24 ms before
 *  it: the model's end comes before both (apps/calls draws them on the grid). */
const HANGUP_RINGING = 95, HANGUP_MT_ACTIVE = 94.0, HANGUP_MO_ACTIVE = 141.6;

export type CallState = 'incoming' | 'dialling' | 'alerting' | 'busy' | 'active' | 'held' | 'ended';
export type CallEnd = 'missed' | 'rejected' | 'local' | 'remote' | 'busy';

export interface CallInfo {
  id: number;
  dir: 'mt' | 'mo';
  number: string;
  state: CallState;
  /** phone local time when it began (rang or was dialled), ms since 1970 */
  began: number;
  /** phone time (ms since power-on) when it was connected, else null */
  connectedAt: number | null;
  /** why it ended */
  end?: CallEnd;
  /** its call log entry */
  log?: Call;
  /** an incoming call that woke the sleeping panel: its 'incoming' event is the ring screen's
   *  first frame (with the panel lit, the event is the status bar's call icon, and the ring
   *  screen follows: apps/calls) */
  woke?: boolean;
  /** (wave 3B) Show my number in a call made: 'hide' sends CLIR invocation (the SETUP's last octet
   *  0xA2: E1200_TRACE_NET in cross-shownumber), 'send' CLIR suppression (0xA1, a GUESS), none By
   *  network; nothing on the screens shows it */
  clir?: 'hide' | 'send';
  /** (wave 3B) an incoming call the phone rejects by its Auto reject list: no ring, no ringtone;
   *  logged as a missed call with the rejected icon (apps/settings/reject.ts) */
  autoRejected?: boolean;
}

// ---------------------------------------------------------------- SMS

/** An SMS to the phone: on top of the paging (as for a call), one more paging period, then the
 *  SDCCH exchange: 32.0 ms + 0.5 ms per message already on the SIM, plus one 51-multiframe
 *  (235.385 ms) for each 20-byte LAPDm I frame past two (the CP-DATA is 26 + digits/2 + the text's
 *  bytes). That is when the "N New message" card appears; when no unread message was there
 *  before, the status bar's envelope comes first, 39.7 ms later than a card would, and the card
 *  45.5 ms after it (refs smssweep, smsphase, smslen: every arrival within 1 ms). */
const SMS_CARD = 32.0, SMS_PER_STORED = 0.5, SMS_ENVELOPE_EXTRA = 39.7, SMS_SAPI3 = 20.1, SMS_DOWN = 891;
export const SMS_CARD_AFTER_ENVELOPE = 45.5;
/** a message held during a call (Network.finish) */
const CALL_HANGUP = 37, CALL_PAGING = 1259;
const SMS_OPEN_SOONER = 104.5, SMS_REPORT_LATER = 58.5;
/** the SDCCH comes on the first slot at least this long after the RACH: 18 ms was enough (wave
 *  3C: refs/hle/msg-long-send's second part, the immediate assignment at 72.056 s, the channel
 *  up at 72.074; msg-report 28; 2D's five sends gave "at least 40"), so 10, between 0 and 18 (a
 *  GUESS within that range) */
const SMS_MO_GAP = 10;
/** a message the phone sends: SAPI 3 830 ms after the channel, the next part's RACH 2212 ms
 *  after a part's RP-ACK, the MMI's answer 587.2 ms after the last part's, a part's progress
 *  435 ms after its own (sendSms) */
const SMS_MO_SAPI3 = 830, SMS_MO_NEXT = 2212, SMS_MO_RESULT = 587.2, SMS_MO_PART = 435;
/** A message the phone sends: sendSms (above) */
const SMS_MO_RACH = 154.5, SMS_MO_SLOT = 46.7, SMS_MO_FAIL = 153.5;
/** With the panel asleep: the panel on 96.6 ms after the card's lit time, the card's frame 96.6
 *  ms after the panel, the light 113 ms after it (4 messages, within 1 ms). */
const SMS_ASLEEP_LCD = 96.6, SMS_ASLEEP_FRAME = 96.6, SMS_ASLEEP_LIGHT = 113;

const GSM7 = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM7_EXT = '\f^{}\\[~]|€';

/** The user data's bytes as the network encodes the text: GSM 7-bit (extension characters take
 *  two septets, at most 160) or, if any character has no GSM code, UCS2 (at most 140 bytes). */
export function smsUserData(text: string): { gsm7: boolean; bytes: number } {
  let septets = 0;
  for (const ch of text) {
    if (GSM7.includes(ch) && ch !== '\u001b') septets++;
    else if (GSM7_EXT.includes(ch)) septets += 2;
    else return { gsm7: false, bytes: Math.min(140, 2 * [...text].length) };
  }
  septets = Math.min(160, septets);
  return { gsm7: true, bytes: Math.ceil((septets * 7) / 8) };
}

function iframes(number: string, text: string, bytes = smsUserData(text).bytes, udh = ''): number {
  const digits = number.replace(/^\+/, '').length;
  // a user data header adds its length octet and its elements (3C's `smsudh`; NOT ESTABLISHED:
  // the septet padding after it, at most one octet)
  const header = udh ? 1 + udh.length / 2 : 0;
  return Math.ceil((26 + Math.ceil(digits / 2) + bytes + header) / 20);
}

/** A text longer than one message, as e1200-hle's network sends it (3GPP TS
 *  23.040 9.2.3.24.1): parts of 153 septets (an escape and its character never split) or 67 UCS2
 *  units, each with a 6-byte concatenation header (in GSM 7-bit 7 septets, so a full part is
 *  160 septets, 140 bytes). Returns each part's user data bytes; one entry for a text that fits
 *  one message. */
export function smsParts(text: string): number[] {
  const one = smsUserData(text);
  const chars = [...text];
  if (one.gsm7) {
    const sep = chars.map((ch) => (GSM7_EXT.includes(ch) ? 2 : 1));
    const total = sep.reduce((a, b) => a + b, 0);
    if (total <= 160) return [one.bytes];
    const out: number[] = [];
    let n = 0;
    for (const s of sep) {
      if (n + s > 153) {
        out.push(Math.ceil(((7 + n) * 7) / 8));
        n = 0;
      }
      n += s;
    }
    out.push(Math.ceil(((7 + n) * 7) / 8));
    return out;
  }
  const units = chars.map((ch) => (ch.codePointAt(0)! > 0xffff ? 2 : 1));
  const total = units.reduce((a, b) => a + b, 0);
  if (total <= 70) return [one.bytes];
  const out: number[] = [];
  let n = 0;
  for (const u of units) {
    if (n + u > 67) {
      out.push(6 + 2 * n);
      n = 0;
    }
    n += u;
  }
  out.push(6 + 2 * n);
  return out;
}

// ---------------------------------------------------------------- the network

/** What the network needs from the MMI: whether the panel sleeps, and to wake it for an event. */
export interface PanelHooks {
  asleep(): boolean;
  /** turn the panel on at `lcdAt`, the light `light` ms later; `ringing`: it stays lit (a call's
   *  screen takes over the light), else it dims and sleeps as after a key (refs netsms: dimmed
   *  3130 ms after the panel came on) */
  wake(lcdAt: number, light: number, ringing: boolean): void;
}

type NetEvents = {
  /** registered on 001 01 (true) or no service (false) */
  service: [boolean];
  /** the signal icon's step changed (0-6, SIGNAL_ICONS) */
  bars: [number];
  /** an incoming call rings: at the moment its screen's first frame is due */
  incoming: [CallInfo];
  /** the network's call reaches the phone (the paging grid point; 'incoming' follows, later when
   *  the panel must wake first): the ringtone is timed from it (apps/calls) */
  ring: [number, string];
  /** a call changed state */
  call: [CallInfo];
  /** a message was stored (its store id); `envelope`: the status bar's envelope appears now and
   *  the card SMS_CARD_AFTER_ENVELOPE ms later, else the card is due now */
  sms: [string, boolean];
  /** a message the phone sent was acknowledged (true) or failed */
  smsSent: [boolean];
  /** (wave 3B) a blocked sender's message was dropped: the screen is drawn again */
  dropped: [string];
  /** a part of a long message taken, before its last: the screen is sent again unchanged */
  smsPart: [];
};

class Network extends Emitter<NetEvents> {
  /** the far end's view: the cell is there, and its level (e1200-hle `network`, `signal`) */
  coverage = QP.get('net') !== '0';
  signal = 5;
  /** e1200-hle `busy on|off` and `--answer-ms` */
  busy = false;
  answerMs = 3000;

  /** the phone's view: registered on 001 01, and the signal icon's step */
  registered = false;
  bars = 6;
  /** the phone is switched on (its radio runs) */
  powered = false;
  /** the Offline profile (wave 2J): the radio is off, nothing is registered or received; and
   *  after it, until the phone registers again (no signal icon meanwhile: settings-profiles-
   *  offline back) */
  offline = false;
  leavingOffline = false;
  /** what the phone sent (as e1200-hle's `sent`, for tests) */
  sent: Array<{ to: string; text: string }> = [];

  calls: CallInfo[] = [];
  hooks: PanelHooks = { asleep: () => false, wake: () => undefined };
  /** (wave 3B) whether the phone rejects a call from this number (Settings > Auto reject:
   *  apps/settings/reject.ts) */
  rejects: (number: string) => boolean = () => false;
  /** (wave 3B) whether the phone drops a message from this number (Messages > Settings > Block
   *  number: apps/messages) */
  blocks: (number: string) => boolean = () => false;

  private f = RXLEV[5];
  private missed = 0;
  private lost = false;
  private skipUntil = 0;
  private campTimer = 0;
  private reportTimer = 0;
  private nextCallId = 1;
  private pendingSms: Array<{ number: string; text: string; udh?: string }> = [];

  // ---------------------------------------------------------------- power

  /** The phone switches on: the radio starts. The registration itself is the MMI's business
   *  (after the PIN), through register(). */
  powerOn() {
    this.powered = true;
    this.registered = false;
    this.f = this.coverage ? RXLEV[this.signal] : 0;
    this.bars = this.coverage ? band(Math.round(this.f)) : 0;
    this.missed = 0;
    this.scheduleReport();
  }

  powerOff() {
    this.powered = false;
    this.registered = false;
    cancel(this.reportTimer);
    for (const c of this.calls) this.setState(c, 'ended', 'local');
    this.calls = [];
  }

  /** The location updating is accepted (needs the SIM and the cell). After a loss of coverage
   *  the icon shows the level at once, and the stepping goes on from where it had fallen at the
   *  next report but one (refs covlit: 5 bars at the camping, then the sliver and up a step a
   *  report). */
  register() {
    if (!this.powered || !sim.present || !this.coverage || this.registered || this.offline) return;
    this.registered = true;
    this.leavingOffline = false;
    this.lost = false;
    this.skipUntil = time() + 100;
    this.emit('service', true);
    this.emit('bars', band(Math.round(this.f)));
    const q = this.pendingSms.splice(0);
    for (const m of q) this.sms(m.number, m.text, m.udh);
  }

  private scheduleReport() {
    cancel(this.reportTimer);
    const t = nextOn(PAGING, REPORT_PHASE, time() + 1e-6, machineOn);
    this.reportTimer = at(t, () => this.report());
  }

  /** a measurement report: RR's filtered level, the icon one step towards it, the signalling
   *  failure counter */
  private report() {
    this.reportTimer = after(PAGING, () => this.report());
    const x = this.coverage ? RXLEV[this.signal] : 0;
    this.f = x >= this.f ? x : this.f + (x - this.f) * DECAY;
    if (this.coverage) this.missed = 0;
    else if (this.registered && ++this.missed >= DSC_BLOCKS) {
      this.registered = false;
      this.lost = true;
      this.emit('service', false);
      return;
    }
    if (!this.registered && (this.lost || !this.coverage || this.offline)) return;
    if (time() < this.skipUntil) return;
    const t = band(Math.round(this.f));
    if (t !== this.bars) {
      this.bars += t > this.bars ? 1 : -1;
      this.emit('bars', this.bars);
    }
  }

  /** The Offline profile in force (true) or left. Off: the registration ends at once (its
   *  'service' event; the idle screen shows "Offline mode" and no signal icon). Back: registered
   *  `campAfter` ms later (the caller's measurement; default as after a start without coverage). */
  setOffline(on: boolean, campAfter = CAMP_FROM_START) {
    if (this.offline === on) return;
    this.offline = on;
    cancel(this.campTimer);
    if (on) {
      if (this.registered) {
        this.registered = false;
        this.emit('service', false);
      }
      return;
    }
    if (!this.powered || !sim.present || !this.coverage) return;
    this.leavingOffline = true;
    this.campTimer = after(campAfter, () => this.register());
  }

  // ---------------------------------------------------------------- the far end

  setSignal(n: number) {
    this.signal = Math.max(0, Math.min(5, n));
  }

  /** `network on|off`. Back on, the phone finds the cell at its next search: APPROXIMATE (RR's
   *  search schedule is not established). After a loss it camps on the 51-multiframe grid (31.6
   *  ms past it, every one of 7 runs) about 1.26 s after `network on` on average (0.76 to 1.81 s
   *  over 7 runs: refs cl*); from a start without coverage about 1.68 s after it (1.34 to 2.27 s
   *  over 6 runs: cb*). */
  setCoverage(on: boolean) {
    this.coverage = on;
    cancel(this.campTimer);
    if (!on || !this.powered || this.registered || !sim.present) return;
    const t = time();
    const camp = this.lost ? nextOn(MF51, CAMP_PHASE, t + CAMP_AFTER_LOSS - MF51 / 2, machineOn) : t + CAMP_FROM_START;
    this.campTimer = at(camp, () => this.register());
  }

  /** The first frame of a call's ring screen, for a `call` at `t` (lit panel). */
  ringTime(t: number): number {
    return nextOn(PAGING, RING_PHASE, t + RING_MIN, machineOn);
  }

  /** `call NUMBER`: an incoming call. */
  call(number: string) {
    if (!this.registered || this.calls.some((c) => c.state !== 'ended')) return;
    const t = this.ringTime(time());
    const ring = (woke = false) => {
      const c: CallInfo = { id: this.nextCallId++, dir: 'mt', number, state: 'incoming', began: wall().getTime(), connectedAt: null, woke };
      this.calls.push(c);
      this.emit('incoming', c);
      this.emit('call', c);
    };
    at(t, () => {
      // a number on the Auto reject list: the phone refuses the call as it arrives, the ring
      // screen's place taken by "Rejected" (apps/calls; refs/hle/cross-reject-create). NOT
      // ESTABLISHED with a sleeping panel (taken as lit)
      if (this.rejects(number)) {
        const c: CallInfo = { id: this.nextCallId++, dir: 'mt', number, state: 'incoming', began: wall().getTime(), connectedAt: null, autoRejected: true };
        this.calls.push(c);
        this.emit('incoming', c);
        this.finish(c, 'rejected');
        return;
      }
      this.emit('ring', t, number);
      if (!this.hooks.asleep()) return ring();
      const lcd = t + RING_ASLEEP_LCD;
      this.hooks.wake(lcd, ASLEEP_LIGHT, true);
      at(lcd + ASLEEP_FRAME, () => ring(true));
    });
  }

  /** `hangup`: the far end hangs up, or stops calling. */
  hangup() {
    const c = this.calls.find((x) => x.state !== 'ended');
    if (!c) return;
    const d = c.state === 'incoming' ? HANGUP_RINGING : c.dir === 'mt' ? HANGUP_MT_ACTIVE : HANGUP_MO_ACTIVE;
    after(d, () => this.finish(c, c.state === 'incoming' ? 'missed' : 'remote'));
  }

  /** `answer`: the far end answers the phone's call (when it does not by itself). */
  answer() {
    const c = this.calls.find((x) => x.dir === 'mo' && x.state === 'alerting');
    if (c) this.connect(c);
  }

  setBusy(on: boolean) {
    this.busy = on;
  }

  /** `sms NUMBER TEXT`: a message to the phone. Waits for the registration if there is none. */
  sms(number: string, text: string, udh?: string) {
    if (!this.registered) {
      this.pendingSms.push({ number, text, udh });
      return;
    }
    // during a call the test network pages nobody: the message waits for the call's channel to
    // go down (e1200-hle network.cpp: `sms` pages only without a connection; wave 3A)
    if (this.calls.length) {
      this.heldSms.push({ number, text, udh });
      return;
    }
    // One message at a time (e1200-hle's network.cpp; E1200_TRACE_NET): the
    // network sends a message (its CP-DATA, as SAPI 3 comes up) 20.1 ms past the paging point;
    // the phone's RP-ACK comes one 51-multiframe per I frame and one more later (706 / 942 ms
    // for two / three frames), the channel goes down 891 ms after that. A message queued
    // before the RP-ACK goes on the same channel 300 ms after it; one queued while the channel
    // is still up waits for it to go down, then the paging starts 1000 ms later (refs/hle/
    // msg-receive: the third message delivered at 31.2 s, not 29.8).
    // A long text goes as parts, each a message on the same channel (wave 3C, as e1200-hle's
    // network sends them; refs/hle/msg-long-receive): the phone shows the message when the last part is in.
    const t = time();
    const parts = smsParts(text);
    parts.forEach((bytes, i) => {
      const nf = iframes(number, text, bytes, udh);
      const open = t < this.smsAck;
      const sapi3 = open ? this.smsAck + 300
        : t < this.smsDown ? this.ringTime(this.smsDown + 1000) + SMS_SAPI3
        : this.ringTime(t) + SMS_SAPI3;
      this.smsAck = sapi3 + MF51 * (nf + 1);
      this.smsDown = this.smsAck + SMS_DOWN;
      at(sapi3, () => this.deliver(number, text, sapi3, nf, i, parts.length, open, undefined, udh));
    });
  }

  /** the parts of a long message taken so far, before its last (they are on the SIM already: the
   *  next part's exchange counts them) */
  private partsIn = 0;
  /** the first part's time stamp: the message's (msg-long-receive/12-d10: 10:08:21, part 1's
   *  second; the last part's was 10:08:23) */
  private firstScts = 0;

  /** when the phone acknowledges the message being delivered, and when its channel goes down */
  private smsAck = -Infinity;
  private smsDown = -Infinity;
  /** messages that came during a call */
  private heldSms: Array<{ number: string; text: string; udh?: string }> = [];

  private deliver(number: string, text: string, sapi3: number, nf: number, part = 0, of = 1, open = false, report?: number, udh?: string) {
    const k = (sim.present ? sim.usedSms() : 0) + this.partsIn;
    const envelope = stores.unread() === 0;
    const ring = sapi3 - SMS_SAPI3;
    // a message sent on the channel still open for the last one is shown 104.5 ms sooner than
    // the formula has it (wave 3C: the second parts of refs/hle/msg-long-receive and -pl, GSM
    // and UCS2, both 104.5; a fit to those two, the formula's other terms kept)
    const base = ring + PAGING + SMS_PER_STORED * k + (nf - 2) * MF51 - (open ? SMS_OPEN_SOONER : 0)
      + (report !== undefined ? SMS_REPORT_LATER : 0);
    const due = base + SMS_CARD + (envelope ? SMS_ENVELOPE_EXTRA : 0);
    // the time stamp (TP-SCTS) is the network's clock, in whole seconds, when it sends the
    // message: as SAPI 3 comes up (four messages 20.0-20.3 ms past the paging point;
    // refs/hle/msg-inbox: 10:08:21, :24, :28)
    const sent = wall().getTime() + (sapi3 - time());
    let scts = sent - (((sent % 1000) + 1000) % 1000);
    if (part === 0) this.firstScts = scts;
    else scts = this.firstScts;
    if (part < of - 1) {
      // a part before the last: kept, nothing shown but the screen sent again unchanged
      // (the frame 14.5 ms after the time the envelope would have had: msg-long-receive and -pl
      // arrive, 23304.6; one size of part seen)
      at(base + SMS_CARD + SMS_ENVELOPE_EXTRA + 14.5, () => {
        this.partsIn++;
        this.emit('smsPart');
      });
      return;
    }
    const store = () => {
      this.partsIn = 0;
      const id = report !== undefined ? stores.receiveReport(number, report, scts) : stores.receive(number, text, scts, of, udh);
      if (id) this.emit('sms', id, envelope);
    };
    // a blocked sender's message (Messages > Settings > Block number) is dropped: the screen is
    // drawn again, unchanged, 1.8 ms after the channel goes down (wave 3B: refs/hle/cross-block
    // blocked, 36135.5 for an SMS at 33080); nothing kept, no tone. NOT ESTABLISHED: with a
    // sleeping panel (taken as nothing at all)
    if (this.blocks(number)) {
      at(sapi3 + MF51 * (nf + 1) + SMS_DOWN + 1.8, () => {
        if (!this.hooks.asleep()) this.emit('dropped', number);
      });
      return;
    }
    at(due, () => {
      if (!this.hooks.asleep()) return store();
      // the first unread message's envelope comes first, here too: the panel 39.7 ms later
      // (refs/hle/idle-card-locked: the panel on 35 ms after the model's time without it)
      const lcd = base + SMS_CARD + (envelope ? SMS_ENVELOPE_EXTRA : 0) + SMS_ASLEEP_LCD;
      this.hooks.wake(lcd, SMS_ASLEEP_LIGHT, false);
      at(lcd + SMS_ASLEEP_FRAME, store);
    });
  }

  // ---------------------------------------------------------------- the phone's side

  /** Dial a number (at the Dial key's press). Returns the call, or why it cannot be made. */
  dial(number: string, k = time()): CallInfo | 'no-sim' | 'no-network' {
    if (!sim.present) return 'no-sim';
    if (!this.registered) return 'no-network';
    const c: CallInfo = { id: this.nextCallId++, dir: 'mo', number, state: 'dialling', began: wall().getTime(), connectedAt: null };
    c.log = stores.logCall('dialled', number, c.began);
    sim.dialled(number);
    this.calls.push(c);
    this.emit('call', c);
    const busy = this.busy;
    const setup = nextOn(MF51, SETUP_PHASE, k + SETUP_MIN, machineOn);
    at(nextOn(FACCH, 0, setup + ALERT_MIN, machineOn), () => {
      if (c.state !== 'dialling') return;
      if (busy) {
        sound.network('busy');
        this.setState(c, 'busy');
        after(BUSY_RELEASE, () => this.finish(c, 'busy'));
        return;
      }
      sound.network('ringback');
      this.setState(c, 'alerting');
      if (this.answerMs > 0) after(this.answerMs, () => c.state === 'alerting' && this.connect(c));
    });
    return c;
  }

  /** Answer an incoming call (the Dial key or Accept). */
  accept(c: CallInfo) {
    if (c.state === 'incoming') this.connect(c);
  }

  /** Reject an incoming call (Reject). NOT ESTABLISHED: which call log list a rejected call goes
   *  to; it is logged as missed. */
  reject(c: CallInfo) {
    if (c.state === 'incoming') this.finish(c, 'rejected');
  }

  /** End a call from the phone (End, Cancel, End call). */
  release(c: CallInfo) {
    if (c.state !== 'ended') this.finish(c, 'local');
  }

  hold(c: CallInfo) {
    if (c.state === 'active') this.setState(c, 'held');
  }

  retrieve(c: CallInfo) {
    if (c.state === 'held') this.setState(c, 'active');
  }

  /** Send a message (at the key that sends it). e1200-hle acknowledges every message: the
   *  phone's RACH 154.5 ms after the key, its SDCCH up on the first 51-multiframe slot (46.7 ms
   *  past the grid) at least 40 ms after that, the RP-ACK's result reaching the MMI 1888.2 ms
   *  after the channel ("Message sent" drawn 12.4 ms later: 1900.6, five sends 1897.4-1903.0;
   *  E1200_TRACE_NET probes). With no service the MMI fails it at once
   *  (164.7 ms after the key "Error" is drawn: 153.4 for the sending screen, then its popup).
   *  Returns the ms until the answer. */
  sendSms(to: string, text: string, done?: (ok: boolean) => void, report = false, part?: (k: number) => void,
          t = time()): number {
    const ok = this.registered;
    if (ok) this.sent.push({ to, text });
    // Each part on a channel of its own (wave 3C, E1200_TRACE_NET on refs/hle/msg-send, -report,
    // -long-send): the channel on the first SDCCH slot after the RACH, SAPI 0 124 ms and SAPI 3
    // 830 ms after it, the CP-DATA in one 51-multiframe per 20-byte I frame (the CP-DATA is 21 +
    // the number's digits / 2 + the user data's bytes), the RP-ACK with it; the next part's
    // channel 2212 ms after that (the phone's CP-ACK, the network's release 200 ms later, the
    // channel down, the next RACH 850 ms after); the MMI's answer 587.2 ms after the last part's
    // RP-ACK ("Message sent" drawn 12.4 later: 599.6, msg-send; for "Hi" this is 2D's 1888.2 ms
    // after the channel). A part's progress (the sending screen's bar) 435 ms after its RP-ACK.
    const digits = Math.ceil(to.split(';')[0].replace(/^\+/, '').length / 2);
    const parts = smsParts(text);
    let slot = nextOn(MF51, SMS_MO_SLOT, t + SMS_MO_RACH + SMS_MO_GAP, machineOn);
    let ack = 0;
    parts.forEach((bytes, i) => {
      ack = slot + SMS_MO_SAPI3 + Math.ceil((21 + digits + bytes) / 20) * MF51;
      if (i < parts.length - 1) {
        if (ok) at(ack + SMS_MO_PART, () => part?.(i + 1));
        slot = nextOn(MF51, SMS_MO_SLOT, ack + SMS_MO_NEXT + SMS_MO_GAP, machineOn);
      }
    });
    // with Delivery report asked for, "Message sent" came 132.6 ms sooner after the RP-ACK (467.0
    // against 599.6 in msg-send; one send each, the cause NOT ESTABLISHED)
    const wait = ok ? ack + SMS_MO_RESULT - (report ? 132.6 : 0) - t : SMS_MO_FAIL;
    at(t + wait, () => {
      done?.(ok);
      this.emit('smsSent', ok);
    });
    // Delivery report (wave 3C, as e1200-hle's network sends it): the far end's status report is
    // queued 5000 ms after the network's RP-ACK, then delivered as a message to the phone; one
    // report per recipient
    if (ok && report) for (const n of to.split(';').filter(Boolean)) at(ack + this.reportMs, () => this.statusReport(n));
    return wait;
  }

  /** the status reports' delay and TP-ST (e1200-hle's `report MS`, `report status N`) */
  reportMs = 5000;
  reportStatus = 0;
  reportsOn = true;

  /** `report on|off|MS|status N` (e1200-hle's network) */
  reportCmd(args: string[]) {
    if (args[0] === 'on' || args[0] === 'off') this.reportsOn = args[0] === 'on';
    else if (args[0] === 'status') this.reportStatus = +args[1];
    else if (args[0]) this.reportMs = +args[0];
  }

  /** a status report for a message the phone sent to `number`: delivered as a message (its
   *  CP-DATA 36 bytes: two I frames), shown 58.5 ms later than a message of that size (one
   *  report, refs/hle/msg-report arrive: the envelope at 44768.9; a fit) */
  private statusReport(number: string) {
    if (!this.reportsOn) return;
    const st = this.reportStatus;
    const t = time();
    const nf = 2;
    const open = t < this.smsAck;
    const sapi3 = open ? this.smsAck + 300
      : t < this.smsDown ? this.ringTime(this.smsDown + 1000) + SMS_SAPI3
      : this.ringTime(t) + SMS_SAPI3;
    this.smsAck = sapi3 + MF51 * (nf + 1);
    this.smsDown = this.smsAck + SMS_DOWN;
    at(sapi3, () => this.deliver(number, '', sapi3, nf, 0, 1, open, st));
  }

  // ----------------------------------------------------------------

  active(): CallInfo | undefined {
    return this.calls.find((c) => c.state !== 'ended');
  }

  private connect(c: CallInfo) {
    if (c.dir === 'mo') sound.network(null);
    c.connectedAt = time();
    if (c.dir === 'mt') c.log = stores.logCall('received', c.number, c.began);
    this.setState(c, 'active');
  }

  private finish(c: CallInfo, why: CallEnd) {
    if (c.state === 'ended') return;
    if (c.state === 'alerting' || c.state === 'busy') sound.network(null);
    if (c.dir === 'mt' && !c.log) c.log = stores.logCall('missed', c.number, c.began, 0, c.autoRejected);
    if (c.log && c.connectedAt !== null) stores.endCall(c.log.id, Math.floor((time() - c.connectedAt) / 1000));
    this.setState(c, 'ended', why);
    this.calls = this.calls.filter((x) => x !== c);
    if (!this.calls.length && this.heldSms.length) {
      // the messages held during the call: the paging starts 1259 ms after the network's
      // hangup, which comes on the FACCH grid at least 37 ms after End (wave 3A, probes smscall0-2:
      // End at 27280, 27440, 27600, the hangup at 27.323, 27.508, 27.657 s, the paging 1259 ms
      // later; the card on the model's own times then, as int-sms-call shows). NOT ESTABLISHED:
      // a far end's hangup or a rejected call (the hangup taken as now)
      const hang = why === 'local' ? nextOn(FACCH, 0, time() + CALL_HANGUP, machineOn) : time();
      this.smsAck = -Infinity;
      this.smsDown = hang + CALL_PAGING - 1000;
      for (const m of this.heldSms.splice(0)) this.sms(m.number, m.text, m.udh);
    }
  }

  private setState(c: CallInfo, s: CallState, why?: CallEnd) {
    c.state = s;
    if (why) c.end = why;
    this.emit('call', c);
  }
}

export const network = new Network();
