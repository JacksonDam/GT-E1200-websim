import { at, cancel, time, liveNow, onSettle } from '../system/clock';
import { FLOW } from '../system/qp';
import { Dsp, RATE, FRAME, FRAME_NS, type Waiting } from './dsp';
import { frames, soundIds, soundInfo, type Frame } from './streams';
import { BEEP_HZ, DTMF, FAST_LAG, KEY_FRAMES, KEY_LAG, LEVEL_AMP, TONE_GAP_FRAMES, blockAt, frameAfter, frameNs } from './tones';

/**
 * The phone's sound, as e1200-hle plays the genuine firmware's.
 *
 *   sound.play(id, { loop })   a melody or alert (ids: soundIds(); the nine melodies by file name,
 *                              msg1-msg4, alarm, connect, callend, normal); starts now
 *   sound.stop()               stops it (the firmware's three silent frames, then nothing)
 *   sound.keyTone(key, opts)   the key tone of a key the MMI took (DTMF or the 1046 Hz beep), per
 *                              the profile's Keypad tone and level; system.ts calls it for every
 *                              key an awake, unlocked phone takes
 *   sound.keySample(level)     the Volume screen's Keypad tone sample ("1"'s DTMF at that level)
 *   sound.chargerTone(on)      the charger plugged in (1396 then 1760 Hz) or out (the reverse)
 *   sound.network(tone)        the network's in-band 'ringback' or 'busy' tone, or null
 *   sound.vibrate(ms) / sound.vibrator(on)   the motor (the device shakes while it runs)
 *   sound.profile              the profile in force: keypad tone, alert types, tones, volumes
 *
 * Everything runs on the phone's clock (system/clock.ts), so flows are deterministic; the samples
 * are e1200-hle's own (app/src/sound/dsp.ts). Live, they go to Web Audio once the page has had a
 * user gesture (browsers refuse sound before one); until then sounds run silently.
 */

// ---------------------------------------------------------------- the profile

export type AlertType = 'melody' | 'increasing' | 'vibration' | 'vibration-then-melody' | 'vibration-and-melody'
  | 'vibration-and-increasing' | 'mute';
/** A profile's sound settings. null: the profile's editor has no such row (Silent has only the
 *  two alert types, Offline only Keypad tone and Volume); the firmware's behaviour there is what
 *  the flows show (Silent: no key tones, refs/hle/sound-profiles), else not established. */
export interface Profile {
  name: string;
  callAlert: AlertType | null;
  ringtone: string | null;          // a sound id
  messageAlert: AlertType | null;
  messageTone: string | null;       // msg1-msg4
  keypadTone: 'beep' | 'mute' | null;
  /** the Volume screen's four sliders, 0-7 (Keypad tone 0 is silent) */
  volume: { call: number | null; message: number | null; keypad: number | null; alert: number | null };
}

const melodyProfile = (name: string): Profile => ({
  name, callAlert: 'melody', ringtone: 'over-the-horizon', messageAlert: 'melody', messageTone: 'msg1',
  keypadTone: 'beep', volume: { call: 6, message: 6, keypad: 2, alert: 4 },
});

/** The eight profiles as a fresh phone has them, read from each one's editor and Volume screen
 *  on e1200-hle (Settings > Profiles > Options > Edit). */
export const PROFILES: Record<string, Profile> = {
  normal: melodyProfile('Normal'),
  silent: { name: 'Silent', callAlert: 'vibration', ringtone: null, messageAlert: 'vibration', messageTone: null,
    keypadTone: null, volume: { call: null, message: null, keypad: null, alert: null } },
  driving: melodyProfile('Driving'),
  meeting: { name: 'Meeting', callAlert: 'mute', ringtone: null, messageAlert: 'mute', messageTone: null,
    keypadTone: 'mute', volume: { call: 1, message: 1, keypad: 1, alert: 1 } },
  outdoor: { name: 'Outdoor', callAlert: 'vibration-and-melody', ringtone: 'over-the-horizon',
    messageAlert: 'vibration-and-melody', messageTone: 'msg1', keypadTone: 'beep',
    volume: { call: 7, message: 7, keypad: 7, alert: 7 } },
  offline: { name: 'Offline', callAlert: null, ringtone: null, messageAlert: null, messageTone: null,
    keypadTone: 'beep', volume: { call: null, message: null, keypad: 2, alert: 4 } },
  my1: melodyProfile('My profile 1'),
  my2: melodyProfile('My profile 2'),
};
export const NORMAL = PROFILES.normal;

const copy = (p: Profile): Profile => ({ ...p, volume: { ...p.volume } });

// ---------------------------------------------------------------- the engine

const dsp = new Dsp();
const nowNs = () => Math.round(time() * 1e6);
dsp.schedule = (ns, fn) => {
  at(ns / 1e6, fn);
};

/** A stop: the MCU hands over the stream's next frame with every operator gain at 0 (its voices'
 *  pitches and voice gains kept, no note-ons; its own wavetable voices' last samples are not
 *  modelled: silent), then three frames with nothing in them, then nothing (refs/hle/sound-alarm,
 *  sound-calls, sound-volume: the alarm confirmed, the ringtone answered, the Volume screen's
 *  preview left). */
const STOP_FRAMES = 3;
function muted(f: Frame): Frame {
  return { notes: [], ups: f.ups.map((u) => ({ ...u, gain: [0, 0, 0, 0] })), pcm0: null, pcm1: null };
}
const SILENT: Frame = { notes: [], ups: [], pcm0: null, pcm1: null };

interface Player {
  id: string;
  frames: Frame[];
  loop: boolean;
  start: number;      // ns: the mode switch's empty frame is waiting from then
  i: number;          // next frame; -1: the empty frame
  again: number;      // ns: a looping sound's next pass waits for its mode switch until then
  stopping: number;   // silent frames left to hand over
  done: boolean;
}
let player: Player | null = null;
let next: Player | null = null;   // waits for the current one's stop frames

dsp.mcu = (atNs: number): Waiting => {
  const p = player;
  if (!p) return null;
  if (p.stopping > STOP_FRAMES) {
    p.stopping = STOP_FRAMES;
    return muted(p.frames[p.i]);
  }
  if (p.stopping > 0) {
    p.stopping--;
    if (!p.stopping) endPlayer();
    return SILENT;
  }
  if (atNs < p.start || p.done) return null;
  if (p.i < 0) {
    p.i = 0;
    return 'empty';
  }
  if (p.i < p.frames.length) {
    const f = p.frames[p.i++];
    if (p.i === p.frames.length) {
      const closed = closePath(atNs);
      // the next pass opens the path again: its mode switch on the next block end, taken at the
      // DSP's next tick (22 restarts: the alarm, the timer, the ringtones; 10 to 12 ticks after
      // the last frame)
      if (p.loop) p.again = frameNs(blockAt(closed + 1));
      else p.done = true;
    }
    return f;
  }
  if (p.loop && atNs >= p.again) {
    p.i = 0;
    return 'empty';
  }
  return null;
};

/**
 * The audio path closes after every pass of a sound, as the firmware's MEL asks once the stream
 * runs out (a looping sound's next pass opens it again): GAUDIO passes the request on at the
 * first block-end frame from 2.1 ms before the DSP took the pass's last frame, HAU takes its next
 * step on the next block end and has closed the path on the one after that (e1200-hle's
 * "sound: path closed" under E1200_TRACE_POST against E1200_DSP_DUMP's frames: 152 closes,
 * melodies, alerts, the alarm's and the timer's passes, the game's sounds). The FM voices the
 * last frame left on are not heard from then (Dsp.closePath; e1200-hle's SoundDsp::path_closed),
 * a sound started in the meantime included until its next frame updates them (the game's quick
 * sounds: refs/hle/game-sound-play move).
 */
/** the frame the path closes on, after a pass whose last frame the DSP took at lastNs */
function closePath(lastNs: number): number {
  const b0 = blockAt(frameAfter(lastNs - 2_100_000));
  const closed = blockAt(blockAt(b0 + 1) + 1);
  closing = { from: frameNs(b0), closed };
  at((closed * 120) / 26 + 0.09, () => {
    dsp.closePath();
    if (closing?.closed === closed) closing = null;
  });
  return closed;
}
/** the path being closed: from the block end GAUDIO passed the request on at, to its frame */
let closing: { from: number; closed: number } | null = null;
/** A sound asked to start while the path closes waits for it and opens it again: its mode switch
 *  on the next block end, as a looping sound's next pass (refs/hle/game-sound-play move: a gem's
 *  sound 36 ms later than its key would have it). */
function afterClose(startNs: number): number {
  if (!closing || startNs < closing.from || startNs >= frameNs(closing.closed)) return startNs;
  return frameNs(blockAt(closing.closed + 1));
}

/** the mute frame first if the stream has a next frame, then the empty ones */
function startStop(p: Player) {
  p.stopping = p.i >= 0 && p.i < p.frames.length ? STOP_FRAMES + 1 : STOP_FRAMES;
}

function endPlayer() {
  player = next;
  next = null;
  if (player) {
    player.start = Math.max(player.start, (dsp.next ?? nowNs()));
    dsp.kick(player.start);
  }
}

// ---------------------------------------------------------------- the tone generator

let lastToneOff = -1e9;     // frame number of the last tone's end (key tones and the charger's)
let tones: Array<[number, number]> = [];
/** a key's tone waits until the key has been handled: a popup that sounds takes its place
 *  (refs: the no-SIM popup's sound and no key tone; Saved's and no tone for its Save) */
let pendingKey: { t: number; pairs: Array<[number, number]> } | null = null;
onSettle(() => {
  if (!pendingKey) return;
  const k = pendingKey;
  pendingKey = null;
  keyRequest(k.t, k.pairs);
});

/** the start of whatever the MMI asks of the audio path at `ms` (+ `lag`): the L1's first block
 *  end at least KEY_LAG (or FAST_LAG) later (key tones, popups' sounds, previews) */
function audioStart(ms: number, lag = 0, fast = false): number {
  return frameNs(blockAt(frameAfter(Math.round((ms + (fast ? FAST_LAG : KEY_LAG) + lag) * 1e6))));
}

/** run fn at ms (now if that has passed) */
function when(ms: number | undefined, fn: () => void) {
  if (ms === undefined || ms <= time()) fn();
  else at(ms, fn);
}

function writeTones(pairs: Array<[number, number]>) {
  tones = pairs;
  dsp.setTones(nowNs(), pairs);
}

/**
 * Key tones as MEL (task 6, the firmware's sound requests) takes them, traced on e1200-hle
 * (E1200_TRACE_POST: MEL's 0x0608 requests and 0x0633 timers, HAU's 0x352B steps; refs/hle/
 * sound-keys-fast, sound-keys-slot, sound-keys-sweep). Everything runs on TDMA frames:
 *
 * - Idle, a request opens the audio path: HAU's first step comes on the first block-end frame
 *   that starts at least KEY_D ms after the request, MEL's start timer 26 frames after that, and
 *   the L1 writes the tone on the next block end. The MMI asks KEY_REQ ms after the key, plus
 *   the screen's own work first (Screen.toneLag: 3 more for a dial key on the idle screen, 1
 *   less in the dialler, 8 more in a list, 15 more in the main menu). The tone stops on the first block end 34 frames on (tones.ts);
 *   MEL's own stop comes on the block end before that, its hold ends 13 frames later and the path
 *   is closed 13 frames after that.
 * - A beep (the 1046 Hz key tone) asked for while MEL is busy, from a request until the path is
 *   closed, is dropped: the MMI does not send it (fast moves in a list sound the first and the
 *   last only).
 * - A DTMF request while it is busy waits in MEL's one slot, and a later one overwrites it (eight
 *   digits 100 ms apart sound four). At the hold's end MEL takes it: its start timer 13 frames
 *   later, its tone 26 frames after the last one stopped.
 * - In the 13 frames before a start timer (HAU's second step, or MEL taking the slot) the MMI
 *   sends no request at all: a DTMF key then gets no tone.
 * - A DTMF request while the path closes waits for it, then opens it again as a request at the
 *   moment it closed would.
 */
const KEY_D = 0.6;
/** ms from a key to the MMI's request for its tone (End; the screens add their own work) */
export const KEY_REQ = 1;
interface KeyTone { on: number; off: number; timers: number[] }
let mel: KeyTone | null = null;                 // the last key tone MEL started
let slot: Array<[number, number]> | null = null;   // a DTMF request waiting for the hold's end
let slotTimer = 0;
/** the last request's undo (dropKeyTone), while its tone has not begun */
let lastReq: { on: number; undo: () => void } | null = null;

const msOf = (frame: number) => frameNs(frame) / 1e6;
/** a frame's start, ms: when the kernel's timers due on it fire */
const frameMs = (frame: number) => (frame * 120) / 26;
/** the last block-end frame before n */
function blockBefore(n: number): number {
  let m = n - 1;
  while (blockAt(m) !== m) m--;
  return m;
}
/** a fresh request's tone frame: HAU's first step, MEL's start timer, the next block end */
function freshOn(t: number): number {
  return blockAt(blockAt(frameAfter(Math.round(t * 1e6))) + 27);
}
const melStart = (k: KeyTone) => blockBefore(k.on);
const melStop = (k: KeyTone) => blockBefore(k.off);

/** the tone on frame `on`, held KEY_FRAMES frames and then to the next block end */
function startTone(on: number, pairs: Array<[number, number]>): KeyTone {
  const off = blockAt(on + KEY_FRAMES);
  lastToneOff = off;
  const k: KeyTone = { on, off, timers: [at(msOf(on), () => writeTones(pairs)), at(msOf(off), () => writeTones([]))] };
  mel = k;
  return k;
}

function keyRequest(t: number, pairs: Array<[number, number]>) {
  const before = { mel, slot, lastToneOff };
  const c = mel;
  const dtmf = pairs.length > 1;
  if (c && t < frameMs(melStop(c) + 26)) {
    if (!dtmf) return;
    const s = melStart(c);
    if (t >= frameMs(s - 13) && t < frameMs(s)) return;
    const closing = t >= frameMs(melStop(c) + 13);
    const hadSlot = slot !== null;
    slot = pairs;
    if (!hadSlot) {
      const take = closing ? melStop(c) + 26 : melStop(c) + 13;
      slotTimer = at(frameMs(take), () => {
        const p = slot!;
        slot = null;
        slotTimer = 0;
        startTone(closing ? freshOn(frameMs(take) + KEY_D) : blockAt(c.off + TONE_GAP_FRAMES), p);
      });
    }
    const timer = slotTimer;
    lastReq = {
      on: closing ? Infinity : msOf(blockAt(c.off + TONE_GAP_FRAMES)),
      undo: () => {
        slot = before.slot;
        if (!hadSlot) {
          cancel(timer);
          slotTimer = 0;
        }
      },
    };
    return;
  }
  const k = startTone(Math.max(freshOn(t + KEY_D), blockAt(lastToneOff + TONE_GAP_FRAMES)), pairs);
  lastReq = {
    on: msOf(k.on),
    undo: () => {
      for (const id of k.timers) cancel(id);
      mel = before.mel;
      lastToneOff = before.lastToneOff;
    },
  };
}

// ---------------------------------------------------------------- the network's tone

/** The test network's in-band tones (e1200-hle src/net/network.cpp): 425 Hz at 0.22 of full
 *  scale, ringback 1 s on / 4 s off, busy 0.5 s on / 0.5 s off, timed from when it starts. */
const NET_HZ = 425, NET_LEVEL = Math.fround(0.22);
let net: { tone: 'ringback' | 'busy'; t0: number; phase: number } | null = null;
dsp.downlink = (atNs, mix) => {
  if (!net) return false;
  const on = net.tone === 'ringback' ? 1000 : 500, period = net.tone === 'ringback' ? 5000 : 1000;
  const inc = Math.trunc((NET_HZ / RATE) * 4294967296) >>> 0;
  for (let i = 0; i < FRAME; i++) {
    const t = atNs + Math.trunc((i * 1e9) / RATE);
    const ms = t >= net.t0 ? Math.floor((t - net.t0) / 1e6) : 0;
    // `mix += float(sin(...)) * TONE_LEVEL`, fused
    if (ms % period < on) mix[i] = Math.fround(Math.fround(Math.sin((net.phase / 4294967296) * 2 * Math.PI)) * NET_LEVEL + mix[i]);
    net.phase = (net.phase + inc) >>> 0;
  }
  return true;
};

// ---------------------------------------------------------------- the vibrator

let vib = false;
const vibListeners: Array<(on: boolean) => void> = [];
function setVib(on: boolean) {
  if (vib === on) return;
  vib = on;
  for (const fn of vibListeners) fn(on);
}

// ---------------------------------------------------------------- output

/** a flow's recording: blocks since audioStart(), as e1200-hle's `record start` */
let rec: { t0: number; blocks: Array<[number, Int16Array]> } | null = null;
let ctx: AudioContext | null = null;
let anchor: number | null = null;   // AudioContext seconds at phone time 0
let pending: Array<[number, Int16Array]> = [];
let scheduled = 0;                  // blocks handed to Web Audio (diagnostics)
let lastNs = -1;                    // the last block handed over (phone ns)
let lastEnd = 0;                    // ... and when it ends (AudioContext s)
/** s of sound queued ahead of the phone's time (live): the loop's 10 ms steps and the page's own
 *  work; one more step's worth each time a block in the middle of a sound comes too late */
let lead = 0.03;
const LEAD_MAX = 0.12;
/** a sound after silence keeps the mapping unless it has drifted this far from where the phone
 *  is now (a suspended context, a clock running at another rate, a stalled page) */
const DRIFT = 0.015;

dsp.sink = (atNs, out) => {
  if (rec) rec.blocks.push([atNs, out]);
  if (ctx) pending.push([atNs, out]);
};

function flushLive() {
  if (!ctx || !pending.length) return;
  const blocks = pending;
  pending = [];
  // contiguous runs of blocks with sound in them, one buffer each
  if (ctx.state !== 'running') return;   // suspended or interrupted: no sound, nothing queued late
  let run: Array<[number, Int16Array]> = [];
  const play = () => {
    if (!run.length || !ctx) return;
    const t0 = run[0][0] / 1e9;
    const target = ctx.currentTime + lead - liveNow() / 1000;
    const goesOn = run[0][0] === lastNs + FRAME_NS && anchor !== null;
    if (anchor === null) anchor = target;
    else if (anchor + t0 < ctx.currentTime + 0.005) {
      // too late: a block in the middle of a sound means the lead is too short
      if (goesOn) lead = Math.min(LEAD_MAX, lead + 0.01);
      anchor = ctx.currentTime + lead - liveNow() / 1000;
    } else if (!goesOn && Math.abs(anchor - target) > DRIFT) {
      // a sound after silence: where the phone is now, not where an old mapping put it (never
      // over the end of what is queued already)
      anchor = Math.max(target, lastEnd - t0);
    }
    const n = run.length * FRAME;
    let buf: AudioBuffer;
    try {
      buf = ctx.createBuffer(1, n, RATE);
      const d = buf.getChannelData(0);
      run.forEach(([, s], j) => {
        for (let i = 0; i < FRAME; i++) d[j * FRAME + i] = s[i] / 32768;
      });
    } catch {
      // a browser that will not make 20 kHz buffers: three samples per sample at 60 kHz
      buf = ctx.createBuffer(1, n * 3, RATE * 3);
      const d = buf.getChannelData(0);
      run.forEach(([, s], j) => {
        for (let i = 0; i < FRAME * 3; i++) d[j * FRAME * 3 + i] = s[(i / 3) | 0] / 32768;
      });
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(anchor + t0);
    scheduled += run.length;
    lastNs = run[run.length - 1][0];
    lastEnd = anchor + lastNs / 1e9 + FRAME / RATE;
    run = [];
  };
  for (const b of blocks) {
    const silent = !b[1].some((v) => v !== 0);
    const contiguous = run.length && b[0] === run[run.length - 1][0] + FRAME_NS;
    if (silent || !contiguous) play();
    if (!silent) run.push(b);
  }
  play();
}

/** Start Web Audio after a user gesture (pointer or key); harmless to call again. */
function unlock() {
  if (FLOW) return;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
    } catch {
      return;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

if (!FLOW) {
  for (const ev of ['pointerdown', 'keydown', 'touchend'])
    addEventListener(ev, unlock, { capture: true, passive: true });
  onSettle(flushLive);
}

// ---------------------------------------------------------------- the API

export interface PlayOptions {
  /** play it again and again (a ringing call, an alarm) until stop() */
  loop?: boolean;
  /** the MMI's request time in ms (default now): the sound starts as a key tone would, on the
   *  L1's first block end at least KEY_LAG (+ lag) later; a key tone asked for at the same moment
   *  (the key that raised this popup) does not sound */
  at?: number;
  lag?: number;
  /** the shorter path (FAST_LAG in place of KEY_LAG; tones.ts lists where it was seen) */
  fast?: boolean;
  /** the mode switch at exactly this time in ms (taken at the DSP's first tick from then): for a
   *  start measured on e1200-hle that no model gives yet (calls, the alarm) */
  start?: number;
  /** the profile's volume level for it, 1-7. Kept, not applied: e1200-hle's recordings of the
   *  melodies are the same at every level (the firmware's level never reaches anything e1200-hle
   *  models) */
  level?: number;
}

export const sound = {
  /** the profile in force (a copy: the Profiles screens edit it); useProfile() switches */
  profile: copy(NORMAL),
  useProfile(id: keyof typeof PROFILES | string) {
    const p = PROFILES[id];
    if (!p) throw new Error(`sound: no profile ${id}`);
    sound.profile = copy(p);
  },

  ids: soundIds,
  info: soundInfo,

  /** Play a melody or alert. Its mode switch's empty frame is waiting from its start (see
   *  PlayOptions) and taken at the DSP's next tick (at once if the DSP's clock is idle), the first
   *  frame one tick later. A sound already playing is stopped first (three silent frames). */
  play(id: string, opts: PlayOptions = {}) {
    const fr = frames(id);
    if (!fr) {
      console.warn(`sound: no sound ${id} (assets/sounds/sounds.js)`);
      return;
    }
    const t = opts.at ?? time();
    if (pendingKey && opts.at === undefined && opts.start === undefined) pendingKey = null;
    const start = afterClose(opts.start !== undefined ? Math.max(nowNs(), Math.round(opts.start * 1e6))
      : Math.max(nowNs(), audioStart(t, opts.lag, opts.fast)));
    const p: Player = { id, frames: fr, loop: !!opts.loop, start, i: -1, again: 0, stopping: 0, done: false };
    const mine = epoch;
    const begin = () => {
      if (mine !== epoch) return;   // cancelPending() since it was asked for
      if (player && !player.done && player.i >= 0) {
        if (!player.stopping) startStop(player);
        next = p;
        return;
      }
      player = p;
      dsp.kick(p.start);
    };
    if (start <= nowNs()) begin();
    else at(start / 1e6, begin);
  },

  /** Stop what plays (at `start` ms, default now): the DSP's next tick takes the mute frame, then
   *  three silent ones. Measured (the request between the DSP's two ticks around the mute frame):
   *  the ringtone 81.8-88.2 ms after Accept, the alarm 213.8-220.2 ms after Confirm, the Volume
   *  screen's preview 74.6-81.0 ms after the key that leaves the slider. */
  stop(opts: { start?: number } = {}) {
    when(opts.start, () => {
      next = null;
      if (!player) return;
      if (player.i < 0 || player.done) {
        if (!player.stopping) player = null;
        return;
      }
      if (!player.stopping) startStop(player);
    });
  },

  /** Drop the sounds asked for that have not started yet (a list's preview whose cursor moved on
   *  before it began: refs/hle/settings-profiles-tones ringtone, two ups 480 ms apart sound only
   *  the second's). What plays already is stop()'s. */
  cancelPending() {
    epoch++;
  },

  /** the sound playing (or stopping), if any */
  playing(): string | null {
    return player && !player.done ? player.id : null;
  },

  /** A beep the L1 plays on its own (the alarm's alert in a call: wave 3A, refs/hle/
   *  int-alarm-call): `hz` at `amp`, from the first block end at or after `ms`, held `frames`
   *  frames and then to the next block end; no gap rule, no key tone replaced. */
  beep(ms: number, hz: number, amp: number, frames: number) {
    const on = blockAt(frameAfter(Math.round(ms * 1e6)));
    const off = blockAt(on + frames);
    at(frameNs(on) / 1e6, () => writeTones([[hz, amp]]));
    at(frameNs(off) / 1e6, () => writeTones([]));
  },

  /** The key tone for a key the MMI took at `atMs` (default now): DTMF for digits where they are
   *  dialled (`dtmf`), else the 1046 Hz beep; `lag` adds a screen's own key work to KEY_REQ
   *  (keyRequest above). */
  keyTone(key: string, opts: { dtmf?: boolean; lag?: number; at?: number } = {}) {
    const pr = sound.profile;
    if (pr.keypadTone !== 'beep' || !pr.volume.keypad) return;   // Silent (null): none, as seen
    sound.tone(key, pr.volume.keypad, opts);
  },

  /** A key's tone at a level 1-7, whatever the profile says (the Volume screen's sample). */
  tone(key: string, level: number, opts: { dtmf?: boolean; lag?: number; at?: number } = {}) {
    const amp = LEVEL_AMP[Math.max(0, Math.min(7, level))];
    if (!amp) {
      pendingKey = null;   // a silent level replaces the key's tone with nothing
      return;
    }
    const pair = opts.dtmf ? DTMF[key] : undefined;
    const pairs: Array<[number, number]> = pair ? [[pair[0], amp], [pair[1], amp]] : [[BEEP_HZ, amp]];
    const t = opts.at ?? time();
    pendingKey = { t: t + KEY_REQ + (opts.lag ?? 0), pairs };
  },

  /** no tone for the key being handled (a screen that answers it with a sound of its own) */
  cancelKeyTone() {
    pendingKey = null;
  },

  /** no tone for the last key if it has not begun: a popup an options row raises a few ms after
   *  its digit (the digit's own batch has scheduled the tone already) sounds in its place
   *  (refs/hle/msg-voiceserver-ask delete: "Deleted" and no key tone) */
  dropKeyTone() {
    pendingKey = null;
    if (!lastReq || lastReq.on <= time()) return;
    lastReq.undo();
    lastReq = null;
  },

  /** the Volume screen's Keypad tone sample at a level: "1"'s DTMF pair */
  keySample(level: number, opts: { lag?: number; at?: number } = {}) {
    sound.tone('1', level, { ...opts, dtmf: true });
  },

  /** The charger plugged in (true: 1396 Hz then 1760 Hz) or out (the reverse) at `at` ms
   *  (default now), at the Alert tone level (refs/hle/sound-profiles: 0x2900, level 4). The first
   *  tone holds 47 frames, the second follows it for 34 (each to its block end); the request
   *  comes 203 ms (plugged in) or 44 ms (out) after the charger's event, then KEY_LAG. Between
   *  e1200-hle runs that differ in how densely they poll it, the start moves by one block
   *  (191.7-214.8 and 214.8-233.2 ms; 34.8-53.2 and 53.2-71.7 ms): the phone samples its
   *  charger input on its own period, not modelled. */
  chargerTone(on: boolean, opts: { at?: number } = {}) {
    // 0x2900 whatever the profile's Alert tone level (refs/hle/settings-sound-profiles outdoor-
    // charger: Outdoor's level 7 sounds it at 0x2900 too); Silent (no level): not established,
    // silent here
    const amp = sound.profile.volume.alert === null ? 0 : CHARGER_AMP;
    if (!amp) return;
    const [a, b] = on ? [1396, 1760] : [1760, 1396];
    const t = opts.at ?? time();
    const first = blockAt(Math.max(frameAfter(Math.round((t + (on ? 203 : 44) + KEY_LAG) * 1e6)),
      lastToneOff + TONE_GAP_FRAMES));
    const second = blockAt(first + 47), end = blockAt(second + 34);
    lastToneOff = end;
    at(frameNs(first) / 1e6, () => writeTones([[a, amp]]));
    at(frameNs(second) / 1e6, () => writeTones([[b, amp]]));
    at(frameNs(end) / 1e6, () => writeTones([]));
  },

  /** (wave 3B) tones the L1 switches at given times: `steps` of [ms, Hz or 0 (off)] at `amp`
   *  (Q15), each written exactly then (Call status tones' minute minder: apps/calls) */
  toneSteps(steps: Array<[number, number]>, amp: number) {
    for (const [ms, hz] of steps) when(ms, () => writeTones(hz ? [[hz, amp]] : []));
  },

  /** The network's in-band tone from `start` ms (default now): e1200-hle starts it when its test
   *  network sends ALERTING (ringback) or a DISCONNECT for a busy far end (busy), and ends it when
   *  the call is answered or released. */
  network(tone: 'ringback' | 'busy' | null, opts: { start?: number } = {}) {
    when(opts.start, () => {
      if ((net?.tone ?? null) === tone) return;
      net = tone ? { tone, t0: nowNs(), phase: 0 } : null;
      if (net) dsp.kick(nowNs());
    });
  },

  /** the vibrator on for ms, from `start` (default now). Measured: 1015 ms with the logo at
   *  power-on, 517 ms when `#` held switches to Silent (174 ms after the long press). */
  vibrate(ms: number, opts: { start?: number } = {}) {
    when(opts.start, () => {
      setVib(true);
      const id = ++vibSeq;
      at(time() + ms, () => {
        if (id === vibSeq) setVib(false);
      });
    });
  },
  vibrator(on: boolean) {
    ++vibSeq;
    setVib(on);
  },
  vibrating: () => vib,
  onVibrate(fn: (on: boolean) => void) {
    vibListeners.push(fn);
  },

  /** the tone generator's pairs now (tests) */
  tones: () => tones,

  /** live output: Web Audio's state ('locked' until a user gesture) and the blocks handed to it */
  output: () => ({ state: ctx ? ctx.state : 'locked', blocks: scheduled }),

  // ---- flows (system/flow.ts): e1200-hle's `record start` / `record stop`
  recordStart() {
    rec = { t0: nowNs(), blocks: [] };
  },
  /** the samples since recordStart() as e1200-hle's recorder writes them: 20 kHz mono s16, each
   *  block at its time, silence between */
  recordStop(): Int16Array {
    const r = rec;
    rec = null;
    if (!r) return new Int16Array(0);
    // to the stop, or to the end of a block that began before it (e1200-hle writes whole blocks)
    let end = Math.floor(((nowNs() - r.t0) * RATE) / 1e9);
    for (const [atNs] of r.blocks) end = Math.max(end, Math.floor(((atNs - r.t0) * RATE) / 1e9) + FRAME);
    const out = new Int16Array(Math.max(0, end));
    for (const [atNs, s] of r.blocks) {
      const pos = atNs - r.t0;
      const first = pos >= 0 ? Math.floor((pos * RATE) / 1e9) : -Math.floor((-pos * RATE) / 1e9);
      for (let i = 0; i < FRAME; i++) if (first + i >= 0 && first + i < out.length) out[first + i] = s[i];
    }
    return out;
  },
};
let vibSeq = 0;
/** play()'s requests not begun yet belong to an epoch; cancelPending() starts a new one */
let epoch = 0;
/** the charger's tones' amplitude (level 4's) */
const CHARGER_AMP = LEVEL_AMP[4];

