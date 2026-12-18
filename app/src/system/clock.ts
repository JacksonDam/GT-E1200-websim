import { QP, FLOW } from './qp';

/**
 * The phone's time. Everything that happens on the phone happens at a time in ms since power-on
 * ("emulated time" in e1200-hle), and every timer runs on it, never on the browser's clock:
 *
 * - flow mode (?flow=1): time moves only when tools/flows calls advance(ms); timers due in that
 *   span run in order, at their own times. So a flow sees the same phone every run, like the
 *   emulator's lockstep scripts.
 * - live: a loop advances time by the real time elapsed.
 *
 * The wall clock (RTC) is set at power-on from ?t= (or the Mac's clock) and runs with this time,
 * as the emulator's RTC runs with emulated time (frozen instead without &run=1 in live play, for
 * still pictures).
 */
type Timer = { at: number; seq: number; fn: () => void; id: number };

let now = 0;
let seq = 0;
let nextId = 1;
const timers: Timer[] = [];
const listeners: Array<() => void> = [];

export function time(): number {
  return now;
}

/** Run fn at time() + ms (ms >= 0). Returns an id for cancel(). */
export function after(ms: number, fn: () => void): number {
  const t: Timer = { at: now + Math.max(0, ms), seq: seq++, fn, id: nextId++ };
  // keep sorted by (at, seq)
  let i = timers.length;
  while (i > 0 && (timers[i - 1].at > t.at || (timers[i - 1].at === t.at && timers[i - 1].seq > t.seq))) i--;
  timers.splice(i, 0, t);
  return t.id;
}

export function at(t: number, fn: () => void): number {
  return after(t - now, fn);
}

export function cancel(id: number | null | undefined) {
  if (!id) return;
  const i = timers.findIndex((t) => t.id === id);
  if (i >= 0) timers.splice(i, 1);
}

/** Called after every batch of work (timers, keys): the MMI paints what changed. */
export function onSettle(fn: () => void) {
  listeners.push(fn);
}

export function settle() {
  for (const fn of listeners) fn();
}

/** Move time forward by ms, running every timer that comes due, in order. */
export function advance(ms: number) {
  const end = now + Math.max(0, ms);
  while (timers.length && timers[0].at <= end) {
    const t = timers.shift()!;
    now = t.at;
    t.fn();
    settle();
  }
  now = end;
  settle();
}

// ---- the wall clock

const REF_DAY = '2012-06-15';   // the flows' fixed day: Friday 15 June 2012

function startWall(): number {
  const t = QP.get('t');
  if (!t) return Date.now();
  const d = QP.get('d') || REF_DAY;
  const h = +(t.slice(0, -2) || '0'), m = +t.slice(-2), s = +(QP.get('s') ?? 0);
  const [Y, M, D] = d.split('-').map(Number);
  return new Date(Y, M - 1, D, h, m, s).getTime();
}

const wall0 = startWall();
const wallRuns = FLOW || !QP.has('t') || QP.get('run') === '1';

/** what Settings > Time and date has moved the clock by (ms) */
let wallSet = 0;

/** The phone's local date and time now. */
export function wall(): Date {
  return new Date(wall0 + wallSet + (wallRuns ? now : 0));
}

const wallListeners: Array<() => void> = [];

/** Set the wall clock (Settings > Time and date's Save); `onWallSet` hears of it. */
export function setWall(d: Date) {
  wallSet += d.getTime() - wall().getTime();
  for (const fn of wallListeners) fn();
}

export function onWallSet(fn: () => void) {
  wallListeners.push(fn);
}

// ---- live play: real time drives the phone's time

let live: { perf: number; phone: number } | null = null;

/** The phone's time that matches the browser's clock right now (live): time() runs in steps of
 *  the loop below and stands at each timer's own time while it runs; sound output needs where
 *  the phone really is (sound/index.ts flushLive). */
export function liveNow(): number {
  return live ? live.phone + (performance.now() - live.perf) : now;
}

export function startLive() {
  if (FLOW) return;
  let last = performance.now();
  const tick = () => {
    const t = performance.now();
    const dt = Math.min(1000, t - last);   // a backgrounded tab must not replay minutes of timers
    last = t;
    live = { perf: t, phone: now + dt };
    advance(dt);
  };
  setInterval(tick, 10);
}
