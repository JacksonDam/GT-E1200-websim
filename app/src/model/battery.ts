import { after, cancel } from '../system/clock';
import { Emitter } from './events';
import { ticks } from './time';

/**
 * The battery and the charger, as the firmware's HBAT process measures them (e1200-hle `battery
 * MV`, `charger on|off`).
 *
 * The level (0-5 bars) comes from the mean of the last 16 voltage samples, against these
 * thresholds (bisected to the millivolt on e1200-hle's start-up level, where every sample is the
 * same): 1 bar from 3478 mV, 2 from 3594, 3 from 3697, 4 from 3742, 5 from 3846.
 *
 * Sampling (fitted exactly to four runs that drop the voltage at 20 s from 3900 to 3800, 3500,
 * 3450 and 3300 mV, every level change within 0.3 ms): the start-up fills the 16 samples with the
 * voltage; then a timer samples it every 6502 ticks (60.0185 s) while the level is 5, every 2168
 * ticks (20.0123 s) at levels 2-4 and every 543 ticks (5.0123 s) at 0-1, restarting with the new
 * period when the level moves into another band. At each sample the level is computed from the
 * mean BEFORE the new sample joins it (one sample late), and it never rises without the charger
 * (a run from 3500 to 3900 mV stays at 1 bar for 10 minutes). The first regular sample is when
 * HBAT's start-up fill ends: 16 samples every 4 ticks from 3.401 s, each waiting while the start's
 * flash writes hold the processor, then its 6501-tick timer (e1200-hle E1200_TRACE_POST, timer
 * 0x00292916). A fresh start (creating the phonebook file: model/flash.ts) ends it at 4529.1 ms
 * (refs model-batt-drop and -off, every level change; it was 4362.8 before e1200-hle's flash
 * controller fix); other starts pass their own (mmi/power.ts `hbat`).
 *
 * Level 0 is the low battery (the "Low battery" popup and a blinking empty icon: mmi/power.ts).
 * Below about 3300 mV (the mean of 16 samples reaching 3300 starts the power-off; 3337.5 did not)
 * the firmware switches the phone off. A start below 3450 mV (3400 measured) never reaches the
 * splash.
 */
export const LEVEL_MV = [3478, 3594, 3697, 3742, 3846];
export const SHUTDOWN_MV = 3300;       // the mean at which the firmware powers off (not bisected)
export const NO_BOOT_MV = 3450;        // below this a start never reaches the splash (3400 does not, 3450 does)
export const DEFAULT_MV = 3900;        // e1200-hle's default `--battery`
const N = 16;
const PERIOD = { full: ticks(6502), mid: ticks(2168), low: ticks(543) };
export const FIRST_SAMPLE = 4529.1;
/** The charging animation's step, 110 ticks (refs: the status bar's icon while charging). */
export const ANIM_STEP = ticks(110);

/** A start on the charger reads the same voltage lower: 3900 mV shows 4 bars on the charging
 *  screen (and the 3-4-5 animation after a start from it), while 4200 mV plugged in during use
 *  keeps the 4-5 animation for 4 minutes. So the charging thresholds lie 55 to 354 mV above the
 *  others: 100 is a GUESS. */
export const CHARGING_OFFSET = 100;

export function levelOf(mv: number, charging = false): number {
  let l = 0;
  for (const t of LEVEL_MV) if (mv - (charging ? CHARGING_OFFSET : 0) >= t) l++;
  return l;
}

type BatteryEvents = {
  /** the displayed level changed (0-5) */
  level: [number];
  /** the charger was plugged in or out (true = in), at the moment the plug moves */
  charger: [boolean];
  /** the mean fell to the shutdown voltage: the firmware switches the phone off */
  shutdown: [];
};

class Battery extends Emitter<BatteryEvents> {
  /** the voltage the battery has now (e1200-hle `battery MV`) */
  mv = DEFAULT_MV;
  /** the charger is plugged in */
  charger = false;
  /** the level the phone shows, 0-5 */
  level = 5;
  private samples: number[] = [];
  /** the phone started with the charger plugged in (the charging screen) */
  private startedOnCharger = false;
  private timer = 0;
  private period = PERIOD.full;

  /** The phone starts (a power-on): about 20 samples at start-up fill the mean. */
  start(at = FIRST_SAMPLE) {
    this.samples = new Array(N).fill(this.mv);
    this.startedOnCharger = this.charger;
    this.level = levelOf(this.mv, this.charger);
    this.period = this.periodFor(this.level);
    cancel(this.timer);
    this.timer = after(at, () => this.sample());
  }

  /** The phone is off: nothing is sampled. */
  stop() {
    cancel(this.timer);
    this.timer = 0;
  }

  mean(): number {
    return this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
  }

  private periodFor(level: number) {
    return level >= 5 ? PERIOD.full : level >= 2 ? PERIOD.mid : PERIOD.low;
  }

  private sample() {
    const mean = this.mean();
    let l = levelOf(mean, this.charger);
    // without the charger the level only falls; plugged in during use it is held (3700 mV kept 3
    // bars over a 20-s sample while charging: refs model-charger; whether it can rise is NOT
    // ESTABLISHED); after a start on the charger it follows the charging table
    if (!this.charger) l = Math.min(l, this.level);
    else if (!this.startedOnCharger) l = this.level;
    this.samples.push(this.mv);
    this.samples.shift();
    const p = this.periodFor(l);
    if (p !== this.period) this.period = p;
    this.timer = after(this.period, () => this.sample());
    if (l !== this.level) {
      this.level = l;
      this.emit('level', l);
    }
    if (!this.charger && mean <= SHUTDOWN_MV) this.emit('shutdown');
  }

  /** e1200-hle `battery MV` */
  setVoltage(mv: number) {
    this.mv = mv;
  }

  /** e1200-hle `charger on|off` */
  setCharger(on: boolean) {
    if (on === this.charger) return;
    this.charger = on;
    this.emit('charger', on);
  }

  /** The charging animation's picture `i` steps after it starts: the bars shown, from one below
   *  the level up to five and round again, the first step showing five (3600 mV, level 2:
   *  5 1 2 3 4 5 1 2; 3700 mV, level 3: 5 2 3 4 5 2 3 4). */
  animBars(i: number, level = this.level): number {
    const lo = Math.max(0, level - 1), n = 6 - lo;
    return lo + ((((i - 1) % n) + n) % n);
  }
}

export const battery = new Battery();
