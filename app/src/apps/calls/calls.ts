import { W, type Gfx } from '../../gfx/fb';
import { img, str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after, at, cancel, time } from '../../system/clock';
import { phone, STEP_DIM, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, softKeys, statusBar } from '../../mmi/ui';
import { ellipsis } from '../../mmi/chrome';
import { slotView } from '../../mmi/status';
import { callHooks, litStep, removeLock, schedule, stopLight, wakeAt } from '../../mmi/system';
import { FACCH, network, type CallInfo } from '../../model/network';
import { stores } from '../../model/stores';
import { machineOn, nextOn, TICK, tickCeil } from '../../model/time';
import { sound } from '../../sound';
import { BIG, bottom, CC, HELD_BG, hms, icon, MUTED, right, RING_STEP, ROW, top } from './draw';
import { T } from '../../mmi/theme';
import { callOptions, NumberBox, VolumeOverlay } from './overlays';
import { ICON, Popup, POPUP_KEY, wrap } from '../../mmi/screens/popup';
import { RINGTONES, useProfile } from '../settings/profiles';
import { settings } from '../settings/store';
import { sim } from '../../model/sim';
import { entry } from '../entry';
import { callEvents, countCall } from './events';
import { callerOf, type Caller } from '../caller';

/**
 * Calls (wave 2B): the ring screen, the screens of a call being made, the call in progress, held,
 * and the screens that end a call, over the phone model's network (model/network.ts owns the
 * calls' states; these are its screens). Every time below is from e1200-hle: refs/hle/calls-*
 * (tools/flows/defs/calls.py) and the scratch probes named beside it.
 */

// ---------------------------------------------------------------- the timeline (ms)

/** An incoming call on a lit panel: the model's 'incoming' event is the status bar's call icon
 *  (its frame 0.3 ms later); the ring screen's first frame on the FACCH grid (8 TDMA frames),
 *  4.68 ms past it, at least 288 ms after the event: 292.6, 301.8, 311.1 or 320.4 ms after it
 *  as the paging block's number is 1, 2, 3 or 0 modulo 4 (wave 3A, probes ringt and ringt2: 14
 *  calls over the idle screen, the menu, lists, forms, the Calendar, Memo, the Calculator and
 *  the dialler, within 0.4 ms; 2B's calls all fell on 320.4); the arc's first step 300.7 ms after
 *  that frame (300.2-301.3), then every 34 ticks. After a sleeping panel woke for it, the event
 *  is the ring screen's frame and the arc steps 334.6 ms later (probe as1). */
const RING_MIN = 288, RING_PHASE = 4.68, RING_ARC = 300.7, WOKE_ARC = 334.6, RING_DRAW = 20;
/** the ring screen's frame after T (3A's grid above): Auto reject's popup is timed from it */
function ringAfter(t: number): number {
  return nextOn(FACCH, RING_PHASE, t + RING_MIN, machineOn) - t;
}
/** The ringtone: asked for 129 ms after the network's call reaches the phone (the paging point
 *  T; the one measurement, refs/hle/sound-calls incoming, puts the request between 119.7 and
 *  138.2 ms: one L1 block apart), then KEY_LAG to its block (sound/tones.ts) */
const RINGTONE_LAG = 129;
/** Accept (left soft key or Dial): the in-call screen on the first point of an 8-TDMA-frame grid
 *  (36.923 ms, 19.7 ms past it from power-on) at least 245 ms after the kernel tick that reads
 *  the key (probe ac*: 8 of 11 accept times exactly; the other three one grid step off either
 *  way: the uplink's own FACCH timing, not modelled); the ringtone stopped 84 ms after the key
 *  (1G: 81.8-88.2) */
const ACCEPT_MIN = 245, ACCEPT_PHASE = 19.7, RINGTONE_STOP = 84;
/** Reject (right soft key or End): the status bar's icon goes 7.3 ms after the key, "Rejected"
 *  18.5 ms later; the far end gives up ringing: "Call missed" 11.5 ms after the model's end */
const REJECT_ICON = 7.3, REJECT_FRAME = 25.8;
/** the end tone's start (its first sound 6.4 ms later, a DSP tick): after Reject's key, after
 *  "Call missed"'s frame (refs/hle/calls-sound reject, missed: one call each) */
const REJECT_TONE = 162.0 - 6.4, MISSED_TONE = 165.4 - 6.4;
/** the far end stops calling at h: "Call missed" on the TCH's FACCH grid (every 8 TDMA frames),
 *  14.8 ms past it, at least 124.4 ms after h (sweeps rh, rh2: 22 hangup times, within 1.5 ms;
 *  the model's end comes 95 ms after h) */
const MISSED_PHASE = 14.8, MISSED_MIN = 124.4 - 95, MISSED_REDRAW = 24.5;
/** A redraw of the ring screen (back from the volume overlay, Rejected) starts the arc again: its
 *  first step on the kernel tick at least 35.5 ticks after the key that caused it (probes in1,
 *  out3, refs calls-reject, calls-cancel); Call missed: the 33rd after its frame's (in3,
 *  calls-missed) */
const ARC_KEY_TICKS = 35.5, MISSED_ARC_TICKS = 33;
/** A screen that ends the call (Rejected, Call missed, Call ended before a connection) lasts
 *  1008-1016 ms: the status bar's icon goes 5.4 ms into the first kernel tick at least 1002.5 ms
 *  (108.55 ticks: 108.5-108.65 fit all six) after its frame, and the idle screen's frame follows
 *  after its own drawing time (44.2 ms; after Rejected and Call missed 55 ms on e1200-hle, whose
 *  idle screen then draws the missed call card) */
const END_SHOW = 1002.0, END_SHOW_IN = 5.4;

/** A call made (the Dial key at K): "Dialling..." at K + 41.4 without the call icon, the icon at
 *  K + 43.5 (probe sw*: 41.4-41.7 and 43.5-43.8 at every phase); the arc's first step on the 37th
 *  tick after K (0.6 ms after it), every 34 ticks; the icon goes 5.4 ms into the first tick at
 *  least 1045.4 ms after K (1051.5-1057.6 ms after K: 113.2-113.3 ticks fit all nine), and comes back 28.1 ms before
 *  "Connecting...", which is drawn 66.5 ms after the network's ALERTING (or a busy DISCONNECT;
 *  model/network.ts), the arc again from its start, its first step on the 35th tick after that
 *  frame's; the in-call screen on the FACCH grid 19.7 ms past it (as an answer's) at least 30 ms
 *  after the network's CONNECT (11.1-48 fit the sweep). */
const DIAL_FRAME = 41.4, DIAL_ICON = 43.5, DIAL_ARC_TICKS = 37, DIAL_ICON_OFF = 1045.4, DIAL_ICON_OFF_IN = 5.4;
const CONNECTING_ICON = 28.1, CONNECTING_FRAME_AFTER = 66.5, IN_CALL_MIN = 30;
/** the arc's first step after "Connecting...": the 35th tick after the frame's (32nd for a busy
 *  far end: probes out1, out2, refs calls-busy) */
const CONNECTING_ARC_TICKS = { ringing: 35, busy: 32 };
/** Cancel or End on a call not yet answered: while dialling the icon goes 4.6 ms after the key and
 *  "Call ended" is drawn 22.5 ms after it (probe out3, refs calls-cancel); while connecting, 3.9
 *  ms into the 3rd and the 5th kernel tick after the key's (probe out2, refs calls-busy: 3.2-4.6
 *  ms in). The arc again from its start: its first step on the tick at least 35.5 (dialling) or
 *  39 (connecting) ticks after the key */
const CANCEL_ICON = 4.6, CANCEL_FRAME = 22.5, CANCEL_ICON_TICKS = 3, CANCEL_FRAME_TICKS = 5, CANCEL_IN = 3.9;
const CANCEL_ARC_TICKS = { dialling: 35.5, connecting: 39 };

/** The call in progress: the timer counts every 109 ticks (1006.15 ms), its first step 982.8 ms
 *  after the in-call screen's frame (probes in2, la2, out1) */
const SECOND = 109 * TICK, FIRST_SECOND = 982.8;
/** End: the icon goes 40.9 ms after the key, the end screen (the timer still shown, OK) 44.9 ms
 *  after it; the far end hangs up: the end screen 29.2 ms after the model's end, the timer hidden.
 *  Then the timer blinks every 23 ticks and the fifth step is "Call ended"; 1012.2 ms later the
 *  icon goes, the idle screen after its drawing time (probes in2, in4, out1). */
const END_ICON = 40.9, END_FRAME = 44.9, BLINK = 23 * TICK, BLINKS = 5, ENDED_SHOW = 1012.2;
/** the far end hangs up at h: the end screen at h + 140-158 (sweep re: 12 hangup times; it moves
 *  with the TDMA phase in a pattern not resolved: 150 used); the model sees the hangup 94.0 (MT)
 *  or 141.6 ms (MO) after h */
const REMOTE_END = 150, HANGUP_SEEN = { mt: 94.0, mo: 141.6 };
/** Hold and Retrieve: their popups (each for 2018 ms, the popup's own time) come with the
 *  network's acknowledgements, on the TCH's FACCH grid: "Held" 9.6 ms past it at least 60 ms
 *  after the key (45.0-74.2 fit the sweep ho, probe in2 and refs calls-hold) */
const HELD_PHASE = 9.6, HELD_MIN = 60;
/** ... the retrieved popup on the FACCH grid 10.8 ms past it, at least 137.5 ms after the key
 *  (sweep ho, refs calls-hold, probe in2: 135.3-140 fit all) */
const RETRIEVED_PHASE = 10.8, RETRIEVED_MIN = 137.5;
/** The options popup is drawn 6.35 ms into the second kernel tick after its key's (probes in2,
 *  ic1, refs calls-hold: 5.9-7.4); the call screen frames 18.7 ms after the key that uncovers it (in2: Back) */
const OPTIONS_IN = 6.7, RESUME = 18.7, OK_SPEAKER = 150.8;

// ---------------------------------------------------------------- the light

/** While a call is being made the light dims 3060 ms after the Dial key (probes l2, out1); when
 *  it connects it dims as the in-call screen is drawn (2-5 ms after its frame) and the panel
 *  sleeps 5015 ms later (5022 when it was dim already); a key during the call lights it until the
 *  panel sleeps 10170 ms after it, without dimming first (probe la). An end screen lights it again
 *  (a far end's: 0-5 ms after the frame) and the ordinary timers run from its frame (probes lc,
 *  ld, le, lf, lg: dim 10011-10017 ms later). */
const DIAL_DIM = 3060, CONNECT_DIM = 3, CONNECT_SLEEP = 5015, KEY_SLEEP = 10170, REMOTE_END_LIGHT = 4;
const DIM_AFTER = 10011, OFF_AFTER_DIM = 5013;
/** A key while the panel sleeps in a call: the panel's frame 136.9 ms after it (135.4, 138.5);
 *  End and the digits are taken (End ends the call 160 ms later than on a lit panel), the other
 *  keys only wake it (probes la2, as1) */
const CALL_WAKE_FRAME = 136.9, CALL_WAKE_LCD = 112, CALL_WAKE_LIGHT = 150, ASLEEP_END = 160, ASLEEP_DIGIT = 172.2 - 6;

let lightTimer = 0;

function setLit() {
  if (phone.light !== litStep()) phone.setLight(litStep());
}

/** the panel sleeps at t (the light off) */
function sleepAt(t: number) {
  cancel(lightTimer);
  stopLight();
  lightTimer = at(t, () => phone.setLight(null, 'asleep'));
}

function dimAt(t: number, sleepAfter: number | null) {
  cancel(lightTimer);
  stopLight();
  lightTimer = at(t, () => {
    if (phone.lcd === 'on' && phone.light !== STEP_DIM) phone.setLight(STEP_DIM);
    if (sleepAfter !== null) lightTimer = after(sleepAfter, () => phone.setLight(null, 'asleep'));
  });
}

/** the call's light rules on (system.ts asks these hooks) */
function hookLight(current: () => CallScreen | null) {
  callHooks.activity = (t) => {
    const s = current();
    setLit();
    if (s && (s.phase === 'dialling' || s.phase === 'connecting')) dimAt(t + DIAL_DIM, null);
    else if (s && s.connected()) sleepAt(t + KEY_SLEEP);
    else {
      cancel(lightTimer);
      schedule(t + DIM_AFTER, t + DIM_AFTER + OFF_AFTER_DIM);
    }
  };
  // the panel sleeps on the call's screen: no keypad lock
  callHooks.sleep = () => undefined;
  // an alert over the call (an alarm: wave 3A) holds the light: the call's own timer stops
  callHooks.hold = () => cancel(lightTimer);
  callHooks.wake = (k) => {
    const s = current();
    const t = time();
    wakeAt(t + CALL_WAKE_LCD, CALL_WAKE_LIGHT - CALL_WAKE_LCD, Infinity, Infinity);
    at(t + CALL_WAKE_FRAME, () => phone.invalidate(0));
    if (s && s.connected()) sleepAt(t + KEY_SLEEP);
    if (s && k === 'end') after(ASLEEP_END, () => s.key('end', 'down'));
    else if (s && s.connected() && (k.length === 1 || k === 'star' || k === 'hash')) after(ASLEEP_DIGIT, () => phone.top?.key?.(k, 'down'));
    return true;
  };
}

function unhookLight() {
  callHooks.activity = callHooks.sleep = callHooks.wake = callHooks.hold = undefined;
  cancel(lightTimer);
}

// ---------------------------------------------------------------- the screen

/** the numbers the phone calls as emergency calls (GSM 02.30's two with a SIM; the SIM's own
 *  list is not read) */
const EMERGENCY = ['112', '911'];

export type Phase = 'ring' | 'rejected' | 'missed' | 'dialling' | 'connecting' | 'cancelled' | 'active' | 'held'
  | 'ending' | 'ended' | 'userbusy' | 'redialwait';

/**
 * One call's screen, through all its states (the firmware redraws parts of one screen: the arc,
 * the state's line, the timer). Overlays (options, the volume pyramid, number entry, popups) go
 * on top of it.
 */
export class CallScreen implements Screen {
  lag = { enter: 0, update: 0, resume: RESUME };
  interrupts = true;
  phase: Phase;
  /** the arc's quarter, or null (no arc) */
  ring: number | null = 0;
  seconds = 0;
  /** the timer's text shows (it blinks at the end) */
  timerShown = true;
  speaker = false;
  muted = false;
  keyMuted = false;
  arcTimer = 0;
  secTimer = 0;
  blinkTimer = 0;
  endTimer = 0;

  /** a call Auto redial made again (wave 3B), and how many times so far */
  redial = false;
  redials = 0;

  constructor(public call: CallInfo, phase: Phase) {
    this.phase = phase;
  }

  connected(): boolean {
    return this.phase === 'active' || this.phase === 'held';
  }

  /** going home (End in an app opened from the call's options) stops here while connected */
  keepHome(): boolean {
    return this.connected();
  }

  /** the number, or "Emergency call" (977) for the emergency numbers (refs/hle/calls-refused
   *  sim112: 112 with a SIM is a call like any other, so named, an EMERGENCY SETUP on the network) */
  get number(): string {
    if (EMERGENCY.includes(this.call.number)) return str(977);
    return this.caller?.name ?? this.call.number;
  }

  /** the saved contact calling or called (wave 3B, refs/hle/cross-contacts-call, -ring-name): its
   *  name instead of the number, after its storage icon at (2, 78) on the screens before a
   *  connection; read again at each picture (a contact saved during the call shows at once:
   *  NOT ESTABLISHED) */
  get caller(): Caller | null {
    return callerOf(this.call.number);
  }

  /** the number line before a connection: the number at x 7, or a contact's icon at (2, 78) and
   *  its name at x 22 (cross-contacts-call dialling, cross-ring-name ring) */
  private paintParty(g: Gfx, color: number) {
    const c = EMERGENCY.includes(this.call.number) ? null : this.caller;
    if (c) {
      g.blit(img(c.icon), 2, 78);
      text(g, Font.F16B, c.name, 22, 78, color);
    } else text(g, Font.F16B, this.number, 7, 78, color);
  }

  // ---- the arc
  /** the arc from its first quarter, its first step at `first` */
  arcFrom(first: number) {
    cancel(this.arcTimer);
    this.ring = 0;
    const step = (t: number) => {
      this.arcTimer = at(t, () => {
        this.ring = ((this.ring ?? 0) + 1) & 3;
        if (phone.top === this) phone.invalidate(0);
        step(t + RING_STEP);
      });
    };
    step(first);
  }

  stopArc() {
    cancel(this.arcTimer);
    this.ring = null;
  }

  // ---- the timer
  startTimer(frame: number) {
    cancel(this.secTimer);
    this.seconds = 0;
    minuteMinder(this, frame);
    const step = (t: number) => {
      this.secTimer = at(t, () => {
        this.seconds++;
        if (phone.top === this && phone.lcd === 'on') phone.invalidate(0);
        step(t + SECOND);
      });
    };
    step(frame + FIRST_SECOND);
  }

  stopTimers() {
    cancel(this.arcTimer);
    cancel(this.secTimer);
    cancel(this.blinkTimer);
    cancel(this.endTimer);
  }

  leave() {
    this.stopTimers();
  }

  // ---- drawing
  paint(g: Gfx) {
    const p = this.phase;
    const cc = CC();
    if (p === 'ring' || p === 'rejected' || p === 'missed') {
      top(g, BIG.in, this.ring);
      if (p === 'ring') bottom(g, cc.low, sstr(17), sstr(20), this.speaker);
      else bottom(g, cc.low, sstr(4), '', null);
      this.paintParty(g, cc.lowText);
      if (p !== 'ring') right(g, str(p === 'rejected' ? 260 : 204), 95, cc.lowText);
      return;
    }
    if (p === 'redialwait') {
      // between Auto redial's attempts: the redial icon, "Redialling" bold white centred at y 78 on
      // the background down to the line, no soft keys (wave 3B: refs/hle/cross-redial redial)
      top(g, REDIAL_ICON, this.ring);
      g.fill(0, 77, 128, 35, T.bg);
      const r = str(1168);
      text(g, Font.F16B, r, (129 - width(Font.F16B, r)) >> 1, 78, C.white);
      g.hline(0, 112, 128, C.popupLine);
      g.fill(0, 113, 128, 15, C.white);
      return;
    }
    if (p === 'dialling' || p === 'connecting' || p === 'cancelled' || p === 'userbusy') {
      // connecting shows the connected call's icon, but an emergency call keeps the outgoing one
      // (refs/hle/calls-emergency 02-connecting); a redial shows its own while it dials
      top(g, p === 'connecting' && !EMERGENCY.includes(this.call.number) ? BIG.active
        : p === 'dialling' && this.redial ? REDIAL_ICON : BIG.out, this.ring);
      if (p === 'dialling') bottom(g, cc.low, '', sstr(2), null);
      else if (p === 'connecting') bottom(g, cc.low, '', sstr(2), this.speaker);
      else bottom(g, cc.low, '', '', null);
      this.paintParty(g, cc.lowText);
      right(g, str(p === 'dialling' ? (this.redial ? 258 : 218) : p === 'connecting' ? 146 : p === 'userbusy' ? 279 : 196), 95, cc.lowText,
        p === 'cancelled' ? 2 : 4);
      return;
    }
    // connected: active, held, ending, ended
    const held = p === 'held';
    top(g, BIG.active, null);
    if (p === 'active') bottom(g, cc.row, sstr(5), sstr(18), this.speaker);
    else if (held) bottom(g, HELD_BG, sstr(5), sstr(21), this.speaker);
    else bottom(g, cc.row, sstr(4), '', null);
    icon(g, held ? ROW.held : ROW.active, 2, 78);
    // a name too long is cut with "..." before the muted icon's place (wave 3B: refs/hle/
    // cross-long-name incall, "Bartholomew ...")
    // the room is 93 to 99 px ("Bartholomew ..." 92 and not "Bartholomew X..." 100; Polish
    // "Połączenie ala..." 93: refs/hle-pl/calls-emergency/03-active): 96 used
    text(g, Font.F16B, ellipsis(Font.F16B, this.number, 96), 20, 78, C.black);
    if (this.muted && p !== 'ending' && p !== 'ended') icon(g, MUTED, 111, 78);
    g.fill(2, 95, 124, 16, T.optHi);
    const tcol = held ? cc.heldText : C.white;
    if (held) text(g, Font.F16B, str(160), 5, 95, tcol);
    if (p === 'ended') right(g, str(196), 95, C.white, 4);
    else if (this.timerShown) {
      const s = hms(this.seconds);
      text(g, Font.F16B, s, 123 - widthB(s), 95, tcol);
    }
  }

  // ---- keys
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const p = this.phase;
    // no key tone for the call screens' own keys (refs/hle/sound-calls: Accept and End sound
    // nothing; the others are taken to be the same). NOT MODELLED: a digit's in-call tone
    // (amplitude 0x0980, 30-31 frames): the ordinary key tone plays
    if (!(k.length === 1 || k === 'star' || k === 'hash')) sound.cancelKeyTone();
    // Settings > Applications > Call > All calls > Answering mode > Anykey answer: a digit, * or #
    // answers too (wave 2K, refs/hle/settings-calls-intone anykey: 5 answered; other keys keep
    // their work; the digit's own tone not recorded: none, as Accept)
    const anykey = settings.calls.anykey && (k.length === 1 || k === 'star' || k === 'hash');
    if (p === 'ring' && anykey) sound.cancelKeyTone();
    if (p === 'ring') {
      if (k === 'lsk' || k === 'call' || anykey) accept(this);
      else if (k === 'rsk' || k === 'end') reject(this);
      else if (k === 'up' || k === 'down') phone.push(new VolumeOverlay('ring', k, () => this.redrawRing()));
      else if (k === 'ok') this.toggleSpeaker();
      // a digit: the "Enter number" box over the ring screen (wave 3B: refs/hle/cross-ring-digits)
      else if (k.length === 1 || k === 'star' || k === 'hash') phone.push(new NumberBox('ring', this, k));
    } else if (p === 'dialling' || p === 'connecting') {
      if (k === 'rsk' || k === 'end') cancelCall(this);
      else if (k === 'up' || k === 'down') phone.push(new VolumeOverlay('call', k));
      else if (k === 'ok' && p === 'connecting') this.toggleSpeaker();
    } else if (p === 'active' || p === 'held') {
      if (k === 'end') endCall(this);
      else if (k === 'lsk') phone.push(callOptions(this, tickCeil(time()) + TICK + OPTIONS_IN - time()));
      else if (k === 'rsk') (p === 'active' ? hold : retrieve)(this);
      // OK switches the loudspeaker: drawn 150.8 ms after the key (probe ic1: the audio path's
      // switch first)
      else if (k === 'ok') after(OK_SPEAKER, () => this.toggleSpeaker());
      else if (k === 'up' || k === 'down') phone.push(new VolumeOverlay('call', k));
      else if (k.length === 1 || k === 'star' || k === 'hash') phone.push(new NumberBox('enter', this, k));
    } else if (p === 'ending' || p === 'ended' || p === 'rejected' || p === 'missed') {
      if (k === 'lsk' || k === 'end') closeEnd(this);
    } else if (p === 'userbusy' || p === 'redialwait') {
      // NOT ESTABLISHED: keys on these screens (End taken to give up)
      if (k === 'end') giveUp(this);
    }
  }

  toggleSpeaker() {
    this.speaker = !this.speaker;
    phone.invalidate();
  }

  /** the ring screen drawn again from its start (back from the volume overlay): the arc from its
   *  first quarter */
  redrawRing() {
    if (this.phase !== 'ring') return;
    this.arcFrom(tickAfterKey(time(), ARC_KEY_TICKS));
  }
}

function widthB(s: string): number {
  return width(Font.F16B, s);
}

/** the first step of a timer of n ticks armed by an event at t: on the tick n after the one in
 *  progress, 0.6 ms into it (the arc's partial frame) */
function tickAfterKey(t: number, n: number): number {
  return Math.ceil((t - machineOn) / TICK + n - 1e-9) * TICK + machineOn + 0.6;
}

// ---------------------------------------------------------------- the calls

let current: CallScreen | null = null;

function begin(s: CallScreen) {
  current = s;
  hookLight(() => current);
}


/** The call is over and its end screen closed: a call made ends on the idle screen (probe cl1:
 *  made from the call log), an incoming one on the screen it rang over (kl: the dialler). */
function finish(s: CallScreen) {
  s.stopTimers();
  countCall(s.call.dir, s.phase === 'ended' || s.phase === 'ending' ? s.seconds : 0);
  slotView.call = false;
  phone.invalidate(0);
  after(0, () => {
    if (current === s) current = null;
    slotView.call = null;
    unhookLight();
    if (s.phase === 'missed' || s.phase === 'rejected') callEvents.emit('missed', s.call);
    if (s.call.dir === 'mo' || !phone.stack.includes(s)) return phone.home();
    while (phone.stack.length > 1 && phone.top !== s) phone.pop();
    // the screen it rang over frames its own time after the call's last frame (`backLag`)
    phone.pop(s, phone.below(s)?.backLag);
  });
}

// ---- incoming
/** the network's call reached the phone at this time (model 'ring'): the ringtone is asked for
 *  RINGTONE_LAG later, whether or not the panel must wake first (NOT ESTABLISHED for a sleeping
 *  panel: no recording) */
network.on('ring', (t, number) => {
  // a saved contact's own ringtone (Caller ringtone) in place of the profile's: asked for later,
  // the contact read first (wave 3B: refs/hle/cross-ringtone ring, its sound from T + 291.6, one
  // call; NOT ESTABLISHED: how the profile's alert type and volume apply to it)
  const own = callerOf(number)?.contact?.ringtone;
  const id = own ? RINGTONES.find(([, f]) => f === own)?.[0] : undefined;
  const tone = id ?? sound.profile.ringtone;
  // the profile's melody; none for vibration or mute (their cadence is not established)
  if (!tone || sound.profile.callAlert === 'vibration' || sound.profile.callAlert === 'mute') return;
  // over the game's own sound (its title music), the ringtone waits until the game has lost the
  // focus and stopped it: `show` asks for it (wave 3A, refs/hle/int-call-game ring)
  if (sound.playing()?.startsWith('game')) ringtoneAfterCover = tone;
  else sound.play(tone, { loop: true, at: t, lag: id ? OWN_RINGTONE_LAG : RINGTONE_LAG });
});
const OWN_RINGTONE_LAG = 131;
/** the ringtone that waits for the game's sound to stop (above) */
let ringtoneAfterCover: string | null = null;
/** ... its start after the ring screen's frame: the game's music ends 48.5 ms after the frame and
 *  the ringtone's first sound comes 137.9 ms after it (refs/hle/int-call-game ring, one call) */
const RINGTONE_AFTER_COVER = 137.9 - 12.8;


/** A call the Auto reject list refuses (wave 3B, refs/hle/cross-reject-create, -log; probe sw1):
 *  the screen below is drawn again as the call arrives (as for a ring), then "<name or number> /
 *  Rejected" (info) 9.2 ms before the ring screen would come (ringAfter: five calls of sw1 and
 *  cross-reject-create fit within 0.8 ms; cross-reject-log's, from a saved contact, came 11.6 ms
 *  sooner still: not modelled), then the missed call card 2070.4 ms after the popup's frame
 *  (2063.5-2071.2). No ringtone, no call icon. */
const AUTO_REJECTED = 9.2, AUTO_REJECTED_CARD = 2070.4;
function autoRejected(c: CallInfo) {
  phone.invalidate(0.3);
  const p = new Popup(ICON.info, [callerOf(c.number)?.name ?? c.number, str(260)], 0);
  p.lag = { enter: 0, update: 0 };
  const lag = ringAfter(time()) - AUTO_REJECTED;
  after(lag, () => phone.push(p));
  // the card replaces it: the idle screen with the card is drawn its own drawing time after the
  // missed event (apps/idle/cards.ts)
  after(lag + AUTO_REJECTED_CARD - CARD_DRAW, () => {
    phone.pop(p);
    callEvents.emit('missed', c);
  });
}
/** the idle screen's drawing time back from a popup (2A: 44.2) */
const CARD_DRAW = 44.2;

network.on('incoming', (c) => {
  if (c.autoRejected) return autoRejected(c);
  const t = time();
  const s = new CallScreen(c, 'ring');
  begin(s);
  // the idle screen is drawn again unchanged; the call icon comes with the ring screen
  slotView.call = false;
  stopLight();
  if (!c.woke) setLit();
  const show = () => {
    slotView.call = true;
    // the ring screen goes over whatever is on the screen (a call missed returns to it: the
    // dialler in probe kl); a keypad locked by the sleeping panel is unlocked, and the lock clock
    // gives way to the idle screen (kl: the idle screen after the call)
    if (phone.locked) removeLock();
    // the screen is made RING_DRAW before its frame: what it covers stops then (the game's
    // tick due 16.1 ms before the ring's frame is not handled: refs/hle/int-call-game, its menu's
    // arrows under the question and after Yes)
    const draw = c.woke ? 0 : RING_DRAW;
    s.lag.enter = draw;
    phone.push(s);
    s.lag.enter = 0;
    if (ringtoneAfterCover) {
      sound.play(ringtoneAfterCover, { loop: true, start: time() + draw + RINGTONE_AFTER_COVER });
      ringtoneAfterCover = null;
    }
    s.arcFrom(time() + draw + (c.woke ? WOKE_ARC : RING_ARC));
  };
  if (c.woke) show();
  else at(nextOn(FACCH, RING_PHASE, t + RING_MIN, machineOn) - RING_DRAW, show);
});

function accept(s: CallScreen) {
  const t = time();
  network.accept(s.call);
  sound.stop({ start: t + RINGTONE_STOP });
  at(nextOn(FACCH, ACCEPT_PHASE, tickCeil(t) + ACCEPT_MIN, machineOn), () => {
    s.stopArc();
    s.phase = 'active';
    s.timerShown = true;
    phone.invalidate(0);
    s.startTimer(time());
    dimAt(time() + CONNECT_DIM, CONNECT_SLEEP);
  });
}

function reject(s: CallScreen) {
  const t = time();
  if ((phone.below(s) as { rejectPopup?: boolean } | undefined)?.rejectPopup) return rejectPopup(s, t);
  network.reject(s.call);
  sound.stop({ start: t + RINGTONE_STOP });
  // the call end tone after Rejected (refs/hle/calls-sound reject: its first sound 162.0 ms after
  // the key, the stop's three silent frames before it)
  sound.play('callend', { start: t + REJECT_TONE });
  at(t + REJECT_ICON, () => {
    slotView.call = false;
    phone.invalidate(0);
  });
  at(t + REJECT_FRAME, () => {
    slotView.call = true;
    s.phase = 'rejected';
    showEnd(s, tickAfterKey(t, ARC_KEY_TICKS));
  });
}

/**
 * Reject over Create message (wave 3A, refs/hle/int-call-compose; one run): not the end screen but
 * an info popup "Rejected" (260) with the number over the ring screen, dimmed, 20.0 ms after the
 * key (the call icon off at +7.3 as usual); at +297 the status bar is drawn again, undimmed, without
 * the call icon; the editor is back 2064.0 ms after the key; the end tone's first sound at +177.6.
 * NOT ESTABLISHED: why this editor (Memo's editor and the other screens tried show the end screen).
 */
class RejectedPopup extends Popup {
  statusUp = false;
  paint(g: Gfx) {
    super.paint(g);
    if (!this.statusUp) return;
    g.fill(0, 0, W, 13, T.bg);
    statusBar(g);
  }
}
const REJECT_POPUP = { frame: 20.0, status: 297.0, back: 2064.0, tone: 177.6 - 6.4 };

function rejectPopup(s: CallScreen, t: number) {
  network.reject(s.call);
  sound.stop({ start: t + RINGTONE_STOP });
  sound.play('callend', { start: t + REJECT_POPUP.tone });
  at(t + REJECT_ICON, () => {
    slotView.call = false;
    phone.invalidate(0);
  });
  const p = new RejectedPopup(ICON.info, [str(260), s.number], 0);
  at(t + REJECT_POPUP.frame, () => {
    cancel(s.arcTimer);   // its last quarter stays under the popup
    s.phase = 'rejected';
    p.lag = { enter: 0, update: 0 };
    phone.push(p);
  });
  at(t + REJECT_POPUP.status, () => {
    p.statusUp = true;
    phone.invalidate(0);
  });
  const back = phone.below(s)?.backLag ?? 0;
  at(t + REJECT_POPUP.back - back, () => {
    phone.pop(p);
    finish(s);
  });
}

/** the call's screen on top: what is over it (options, the volume pyramid, a number) closes */
function toTop(s: CallScreen) {
  if (!phone.stack.includes(s)) return phone.push(s);
  while (phone.top !== s) phone.pop();
}

/** an end screen with the ring still turning (Rejected, Call missed, Call ended before a
 *  connection): drawn now, the arc again from its start (its first step at `arc`), closed
 *  END_SHOW ms later */
function showEnd(s: CallScreen, arc: number) {
  toTop(s);
  phone.invalidate(0);
  s.arcFrom(arc);
  setLit();
  cancel(lightTimer);
  const t = time();
  schedule(t + DIM_AFTER, t + DIM_AFTER + OFF_AFTER_DIM);
  cancel(s.endTimer);
  s.endTimer = at(tickCeil(time() + END_SHOW) + END_SHOW_IN, () => finish(s));
}

function closeEnd(s: CallScreen) {
  finish(s);
}

// ---- outgoing

/**
 * Make a call (the Dial key in the dialler, Call in the call log): the call screen replaces
 * every screen but the idle screen (a call from the call log ends on the idle screen). Returns
 * false when the network cannot take it (no SIM, no service: the caller shows why).
 */
export function dial(number: string, how?: DialFrom): CallInfo | 'no-sim' | 'no-network' {
  // the screens' times: from the Dial key (K), or from the key that chose Call elsewhere (`how`);
  // the network and the light count from K, the "Dialling..." frame DIAL_FRAME after it
  const from = how ? DIAL_FROM[how.from] : null;
  const frame = how && from ? how.k + from.frame : time() + DIAL_FRAME;
  const t = frame - DIAL_FRAME;
  // the Dial key sounds no tone (refs/hle/calls-sound outgoing, busy)
  sound.cancelKeyTone();
  const c = network.dial(number, t);
  if (typeof c === 'string') return c;
  const show = settings.calls.showNumber;
  if (show) c.clir = show === 2 ? 'hide' : 'send';
  const s = new CallScreen(c, 'dialling');
  begin(s);
  slotView.call = false;
  setLit();
  dimAt(t + DIAL_DIM, null);
  at(frame, () => {
    phone.home(s);
    phone.invalidate(0);
  });
  at(frame + DIAL_ICON - DIAL_FRAME, () => {
    slotView.call = true;
    phone.invalidate(0);
  });
  s.arcFrom(how && from ? tickAfterKey(how.k, from.arc) : tickAfterKey(t, DIAL_ARC_TICKS));
  at(tickCeil(t + DIAL_ICON_OFF) + DIAL_ICON_OFF_IN, () => {
    if (s.phase !== 'dialling') return;
    slotView.call = false;
    phone.invalidate(0);
  });
  return c;
}

/**
 * A call made from another screen than the dialler (wave 3B): `k` the key that chose Call (or the
 * long press), "Dialling..." `frame` ms after it and the arc's first step on the `arc`th kernel
 * tick after it. One call measured for each (refs/hle/cross-*):
 */
export interface DialFrom { k: number; from: keyof typeof DIAL_FROM }
const DIAL_FROM = {
  /** the Contact list's and a contact's Options > Call (cross-contacts-call call, view-call) */
  contacts: { frame: 38.5, arc: 37 },
  /** Favourites' Options > Call (cross-fav call) */
  favourites: { frame: 30.8, arc: 36 },
  /** the call log's Options > Call (cross-log-number call) */
  calllog: { frame: 58.5, arc: 39 },
  /** 2-9 held on the idle screen: the long press is taken 950.2 ms after the press, the dialler's
   *  Dial then, the arc a tick sooner (cross-fav speed; 1 held for the voice server the same:
   *  cross-voicemail again) */
  speedDial: { frame: DIAL_FRAME - 3.8, arc: DIAL_ARC_TICKS - 1 },
};

network.on('call', (c) => {
  const s = current;
  if (!s || s.call !== c) return;
  const t = time();
  if (c.dir === 'mo' && (c.state === 'alerting' || c.state === 'busy') && s.phase === 'dialling') {
    // the connect tone (1G: 64 ms after ALERTING, 60 after a busy DISCONNECT), unless Call status
    // tones' Call connect tone is off (wave 2K, refs/hle/settings-calls-intone outgoing)
    if (settings.calls.connectTone) sound.play('connect', { start: t + (c.state === 'busy' ? 60 : 64) });
    at(t + CONNECTING_FRAME_AFTER - CONNECTING_ICON, () => {
      slotView.call = true;
      phone.invalidate(0);
    });
    at(t + CONNECTING_FRAME_AFTER, () => {
      if (s.phase !== 'dialling') return;
      s.phase = 'connecting';
      phone.invalidate(0);
      s.arcFrom(tickAfterKey(time(), c.state === 'busy' ? CONNECTING_ARC_TICKS.busy : CONNECTING_ARC_TICKS.ringing));
    });
  } else if (c.dir === 'mo' && c.state === 'active' && (s.phase === 'dialling' || s.phase === 'connecting')) {
    // (only the connection: a held call made by the phone is retrieved into 'active' too, and
    // that keeps the light as a key does: wave 3B, refs/hle/cross-contacts-call/06-retrieved)
    at(nextOn(FACCH, ACCEPT_PHASE, t + IN_CALL_MIN, machineOn), () => {
      s.stopArc();
      s.phase = 'active';
      phone.invalidate(0);
      s.startTimer(time());
      const dim = phone.light === STEP_DIM;
      dimAt(time() + CONNECT_DIM, dim ? CONNECT_SLEEP + 7 : CONNECT_SLEEP);
    });
  } else if (c.state === 'ended' && c.end === 'missed' && s.phase === 'ring') {
    sound.stop();
    const f = nextOn(FACCH, MISSED_PHASE, t + MISSED_MIN, machineOn);
    // the ring screen drawn again first, its arc back at the first quarter (refs/hle/
    // idle-card-missed: 23.8 ms before "Call missed"; sweep rh 25.3)
    at(f - MISSED_REDRAW, () => {
      s.stopArc();
      s.ring = 0;
      phone.invalidate(0);
    });
    // and the call end tone (calls-sound missed: 165.4 ms after "Call missed")
    sound.play('callend', { start: f + MISSED_TONE });
    at(f, () => {
      s.phase = 'missed';
      showEnd(s, tickAfterKey(time(), MISSED_ARC_TICKS));
    });
  } else if (c.state === 'ended' && c.end === 'remote' && s.connected()) {
    const h = t - HANGUP_SEEN[c.dir];
    // the end tone unless Call status tones' Call end tone is off (wave 2K, settings-calls-intone)
    if (settings.calls.endTone) sound.play('callend', { start: h + 145.43 });
    at(h + REMOTE_END, () => endScreen(s, true));
  } else if (c.state === 'ended' && c.end === 'busy' && s.phase === 'connecting') {
    at(t + USER_BUSY, () => userBusy(s));
  } else if (c.state === 'ended' && c.end === 'remote' && (s.phase === 'dialling' || s.phase === 'connecting')) {
    at(tickCeil(t) + CANCEL_FRAME_TICKS * TICK + CANCEL_IN, () => {
      s.phase = 'cancelled';
      showEnd(s, tickAfterKey(t, CANCEL_ARC_TICKS.connecting));
    });
  }
});

// ---- the minute minder (wave 3B: refs/hle/cross-minder)

/** Call status tones > Minute minder: two beeps of 439 Hz at 0x0980 (the in-call key tones'
 *  amplitude) as each minute of the call comes round: on the first 26-multiframe (120 ms) start at
 *  least 45.7 ms after the timer shows the minute (the 60th, 120th, ... second: 982.8 + (60n - 1)
 *  x 1006.15 ms after the in-call screen), 134.1 ms on, 198.5 off, 147.1 on (two minutes recorded,
 *  sample for sample; the 45.7 is the middle of the 41.2-50.2 both fit). The first is written a DSP
 *  tick early: the web's DSP clock starts with it, the phone's was running. */
const MINDER_HZ = 439, MINDER_AMP = 0x0980, MINDER_AFTER = 45.7, MINDER_STEPS = [0.2 - 6.3, 134.3, 332.8, 479.9];
function minuteMinder(s: CallScreen, frame: number) {
  if (!settings.calls.minuteMinder) return;
  const beep = (n: number) => {
    const shown = frame + FIRST_SECOND + (60 * n - 1) * SECOND;
    at(shown, () => {
      if (current !== s || !s.connected()) return;
      const m = nextOn(120, 0, shown + MINDER_AFTER, machineOn);
      sound.toneSteps(MINDER_STEPS.map((d, i) => [m + d, i % 2 ? 0 : MINDER_HZ] as [number, number]), MINDER_AMP);
      beep(n + 1);
    });
  };
  beep(1);
}

// ---- a busy far end (wave 3B: refs/hle/cross-redial, cross-redial-off)

/** The busy far end's call ends 30 s after its DISCONNECT (the network's release: model/network.ts
 *  BUSY_RELEASE): "User busy" with the outgoing icon, no soft keys, the arc going on, 196.9 ms
 *  after it (31373.0 and 31374.7 ms after the Dial key in two calls: 30382 after the busy DISCONNECT); the light lit, its usual
 *  timers from the frame. Without Auto redial the idle screen 5103.3 ms later (the call icon off
 *  92.4 ms before it); with it, after 5080.8 ms "Redialling" (the light dims with it), and 5031.7 ms
 *  later the call is made again: "<number> / Redialling..." with the redial icon and Cancel, the
 *  Dial key's timeline counted from 68.9 ms before that frame (the light lit 44.5 ms before it, between 42 and 47 in both), then
 *  as any call: busy again, or through. NOT ESTABLISHED: how many times it tries (three seen). */
const USER_BUSY = 76.9, BUSY_SHOWN = 5103.3, BUSY_ICON_OFF = 92.4, REDIAL_WAIT = 5080.8,
  REDIAL_K = 68.9, REDIAL_LIT = 44.5;
/** the waits on "Redialling" before each attempt: 5031.7 ms, then 60038.4 (cross-redial: the
 *  first two); the rest GSM 02.07 Annex A's minimum durations (1 min for the 2nd to 4th repeat, 3
 *  min for the 5th to 10th, ten at most) with the same 38.4 ms, a GUESS. After the last, the idle
 *  screen (NOT ESTABLISHED). */
const REDIAL_AFTER = [5031.7, 60038.4, 60038.4, 60038.4, ...new Array(6).fill(180038.4)];
/** each screen's arc from its start: the first step 307.6 ms after User busy, 312.8 after
 *  Redialling, 302.9 after the redial call's (cross-redial, -off) */
const REDIAL_ICON = 'cla/2411ac', USER_BUSY_ARC = 307.6, REDIAL_WAIT_ARC = 312.8, REDIAL_ARC = 302.9;

function userBusy(s: CallScreen) {
  if (current !== s || s.phase !== 'connecting') return;
  s.phase = 'userbusy';
  phone.invalidate(0);
  // the arc from its start, its first step 307.6 ms after the frame (cross-redial-off more)
  s.arcFrom(time() + USER_BUSY_ARC);
  setLit();
  cancel(lightTimer);
  const t = time();
  schedule(t + DIM_AFTER, t + DIM_AFTER + OFF_AFTER_DIM);
  cancel(s.endTimer);
  if (!settings.calls.autoRedial) {
    at(t + BUSY_SHOWN - BUSY_ICON_OFF, () => {
      slotView.call = false;
      phone.invalidate(0);
    });
    s.endTimer = at(t + BUSY_SHOWN, () => finish(s));
    return;
  }
  s.endTimer = at(t + REDIAL_WAIT, () => {
    s.phase = 'redialwait';
    slotView.call = false;
    phone.invalidate(0);
    s.arcFrom(time() + REDIAL_WAIT_ARC);
    stopLight();
    if (phone.lcd === 'on') phone.setLight(STEP_DIM);
    const n = s.redials;
    if (n >= REDIAL_AFTER.length) return (s.endTimer = after(BUSY_SHOWN, () => finish(s)));
    // the light comes on 44.5 ms before the redial's frame and dims 3060 ms after that, as from a
    // Dial key (cross-redial lights: 71910 / 74970, 168330 / 171400)
    s.endTimer = after(REDIAL_AFTER[n] - REDIAL_LIT, () => {
      setLit();
      dimAt(time() + DIAL_DIM, null);
      s.endTimer = after(REDIAL_LIT, () => redialCall(s));
    });
  });
}

/** the call made again: a new call screen in the old one's place (the call log gets another
 *  dialled call: NOT ESTABLISHED) */
function redialCall(old: CallScreen) {
  if (current !== old) return;
  const frame = time(), k = frame - REDIAL_K;
  const c = network.dial(old.call.number, k);
  if (typeof c === 'string') return finish(old);
  old.stopTimers();
  const s = new CallScreen(c, 'dialling');
  s.redial = true;
  s.redials = old.redials + 1;
  begin(s);
  phone.replace(old, s);
  s.lag.enter = 0;
  phone.invalidate(0);
  at(frame + DIAL_ICON - DIAL_FRAME, () => {
    slotView.call = true;
    phone.invalidate(0);
  });
  s.arcFrom(frame + REDIAL_ARC);
}

/** End on User busy or Redialling (NOT ESTABLISHED): the idle screen */
function giveUp(s: CallScreen) {
  cancel(s.endTimer);
  finish(s);
}

function cancelCall(s: CallScreen) {
  const t = time();
  const was = s.phase === 'dialling' ? 'dialling' : 'connecting';
  network.release(s.call);
  sound.play('callend', { start: t + 54.63 });
  const dialling = was === 'dialling';
  at(dialling ? t + CANCEL_ICON : tickCeil(t) + CANCEL_ICON_TICKS * TICK + CANCEL_IN, () => {
    slotView.call = false;
    phone.invalidate(0);
  });
  at(dialling ? t + CANCEL_FRAME : tickCeil(t) + CANCEL_FRAME_TICKS * TICK + CANCEL_IN, () => {
    slotView.call = true;
    s.phase = 'cancelled';
    showEnd(s, tickAfterKey(t, CANCEL_ARC_TICKS[was]));
  });
}

// ---- in a call

function endCall(s: CallScreen) {
  const t = time();
  network.release(s.call);
  if (settings.calls.endTone) sound.play('callend', { start: t + 55.388555 });   // wave 2K: as the far end's
  at(t + END_ICON, () => {
    slotView.call = false;
    phone.invalidate(0);
  });
  at(t + END_FRAME, () => {
    slotView.call = true;
    endScreen(s);
  });
}

/** the end of a connected call: the timer hidden, then blinking, then "Call ended" (End and the
 *  far end alike; a far end's lights the panel 0-5 ms after the frame, refs calls-answer) */
function endScreen(s: CallScreen, remote = false) {
  cancel(s.secTimer);
  // the call log keeps the duration the timer counted (refs/hle/calls-log 26-duration: a call of
  // 3.18 s logged as 00:00:02, the timer's last value)
  if (s.call.log) stores.endCall(s.call.log.id, s.seconds);
  s.phase = 'ending';
  s.timerShown = false;
  toTop(s);
  phone.invalidate(0);
  const t0 = time();
  cancel(lightTimer);
  stopLight();
  const lit = () => {
    setLit();
    schedule(time() + DIM_AFTER, time() + DIM_AFTER + OFF_AFTER_DIM);
  };
  if (remote) lightTimer = after(REMOTE_END_LIGHT, lit);
  else lit();
  const step = (k: number) => {
    s.blinkTimer = at(t0 + k * BLINK, () => {
      if (k < BLINKS) {
        s.timerShown = !s.timerShown;
        phone.invalidate(0);
        step(k + 1);
      } else {
        s.phase = 'ended';
        phone.invalidate(0);
        s.endTimer = after(ENDED_SHOW, () => finish(s));
      }
    });
  };
  step(1);
}

function hold(s: CallScreen) {
  const t = time();
  network.hold(s.call);
  at(nextOn(FACCH, HELD_PHASE, t + HELD_MIN, machineOn) - 12.4, () => {
    s.phase = 'held';
    phone.push(new Popup(ICON.info, [str(224), s.number], 2018 + RESUME_FIX));
  });
}

function retrieve(s: CallScreen) {
  const t = time();
  network.retrieve(s.call);
  at(nextOn(FACCH, RETRIEVED_PHASE, t + RETRIEVED_MIN, machineOn) - 12.4, () => {
    s.phase = 'active';
    phone.push(new Popup(ICON.info, [str(261), s.number], 2018 + RESUME_FIX));
  });
}
/** the call screen comes back 20.2 ms after a popup's end (probe in2), against RESUME after a
 *  key */
const RESUME_FIX = 20.2 - RESUME;

/** the call in progress, if any (the options and overlays act on it) */
export function activeCall(): CallScreen | null {
  return current;
}

export { endCall };

/** A popup with soft keys and no timeout (the call's refusals below) */
class Refusal extends Popup {
  constructor(icon: string | null, lines: string[], keys: [string, string], public act: (k: 'lsk' | 'rsk') => void) {
    super(icon ?? ICON.info, lines, 0);
    this.keys = keys;
    this.noIcon = icon === null;
  }

  noIcon = false;

  /** no icon: the box 16 rows a line plus 16, the text 8 rows in (refs/hle/calls-refused nosim) */
  top(): number {
    return this.noIcon ? 112 - (16 + 16 * this.lines.length) : super.top();
  }

  paint(g: Gfx) {
    if (!this.noIcon) return super.paint(g);
    // over the idle screen as it is, not dimmed (refs/hle/calls-refused-nosim)
    const t = this.top();
    g.fill(0, t, 128, 112 - t, C.white);
    g.hline(0, 112, 128, C.popupLine);
    g.fill(0, 113, 128, 15, C.white);
    this.lines.forEach((l, i) => text(g, Font.F16B, l, (128 - width(Font.F16B, l)) >> 1, t + 8 + 16 * i, C.black));
    softKeys(g, this.keys[0], this.keys[1], POPUP_KEY);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    if (k === 'lsk' || k === 'rsk') this.act(k);
    else if (k === 'end') phone.home();
  }
}

/** the firmware's lines for these popups break before 119 px ("profile to make calls" and
 *  "Emergency call only." are 119 and wrap: refs/hle/calls-refused) */
const REFUSAL_WRAP = 118;

/**
 * The dialler's Dial key, its Options > Call, Call on a missed call card (wave 2A's entry points):
 * the call, or why not (refs/hle/calls-refused):
 * - the Offline profile: "Deactivate Offline profile to make calls" (1151, the done icon) over the
 *   dialler 13.9 ms after the key, Deactivate / Cancel, no timeout; Deactivate leaves Offline
 *   (for Normal: NOT ESTABLISHED which profile) and the dialler is back 217.6 ms after the key;
 * - no SIM: "Emergency call only. Insert SIM card to access network service" (1122, no icon) over
 *   the idle screen 50.0 ms after the key, Emergency / Back; Back closes it (30.0 ms). NOT DONE:
 *   Emergency's "Emergency call?" and the emergency call without a SIM;
 * - no service: "No network" (1099, alert) 123.5 ms after the key, then the idle screen 2018 ms
 *   after it opened (its sound: an alert popup's, 1G's rule, NOT RECORDED).
 */
entry.call = (number, how) => {
  if (network.offline) {
    const p: Refusal = new Refusal(ICON.done, wrap(str(1151), REFUSAL_WRAP), [sstr(57), sstr(2)], (k) => {
      if (k === 'lsk') {
        useProfile(0);
        after(217.6 - 6.2, () => phone.pop(p));
      } else phone.pop(p);
    });
    p.lag = { enter: 13.9, update: 13.9 };
    phone.push(p);
    return;
  }
  if (!sim.present) {
    const p: Refusal = new Refusal(null, wrap(str(1122), REFUSAL_WRAP), [sstr(52), sstr(1)], (k) => {
      if (k === 'rsk') phone.pop(p);
    });
    p.lag = { enter: 50.0, update: 30.0 };
    phone.home(p);
    return;
  }
  const r = dial(number, how);
  if (r === 'no-network') {
    after(123.5 - 12.4, () => {
      phone.push(new Popup(ICON.alert, [str(1099)], 2018, () => phone.home()));
      sound.play('error', { lag: 12.4 });
    });
  }
};
