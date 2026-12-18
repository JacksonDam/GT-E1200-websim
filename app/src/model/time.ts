import { time } from '../system/clock';

/**
 * The firmware's own clocks, measured on e1200-hle. Its timers do not run on
 * continuous time: they fire on these grids, so the phone model schedules its events on them to
 * land on the same millisecond as the genuine phone.
 *
 * - The kernel tick, 120/13 ms (9.2308 ms): every kernel timer is a whole number of ticks (the
 *   PIN cursor blinks every 56 ticks, 516.9 ms; the charging animation steps every 110, 1015.4
 *   ms; the battery is sampled every 6502, 2168 or 543 ticks).
 * - The TDMA frame, 60/13 ms (4.615 ms), counted from the machine's power-on (e1200-hle's virtual
 *   L1 follows the firmware's own frame counter). Paging blocks come every 102 frames (BS_PA_MFRMS
 *   2: 470.769 ms), the SDCCH/4 blocks every 51 (235.385 ms).
 */
export const TICK = 120 / 13;
export const FRAME = 60 / 13;
export const PAGING = 102 * FRAME;
export const MF51 = 51 * FRAME;

export function ticks(n: number): number {
  return n * TICK;
}

/** The first time >= from that is `phase` past a multiple of `period`, counted from `origin`. */
export function nextOn(period: number, phase: number, from: number, origin = 0): number {
  const k = Math.ceil((from - origin - phase) / period - 1e-9);
  return origin + phase + k * period;
}

/** ms since power-on of the running machine (the TDMA frame counter's origin) */
export let machineOn = 0;
export function setMachineOn(t: number) {
  machineOn = t;
}
export function sinceOn(): number {
  return time() - machineOn;
}

/** The kernel's tick count at t: ticks fall at machineOn + k * TICK. Computed as t * 13 / 120 so
 *  that times on a tick (whole ms multiples such as 25680) stay exact. */
function tickIndex(t: number): number {
  return ((t - machineOn) * 13) / 120;
}

/** The first tick at or after t. */
export function tickCeil(t: number): number {
  return machineOn + (Math.ceil(tickIndex(t) - 1e-9) * 120) / 13;
}

/** When a kernel timer of n ticks started at t fires: the tick in progress counts as the first
 *  (the PIN cursor: a key at 25000 ms hides it at the 2764th tick, 25513.8 ms). */
export function tickAfter(t: number, n: number): number {
  return machineOn + ((Math.ceil(tickIndex(t) - 1e-9) + n - 1) * 120) / 13;
}
