import type { Gfx } from '../../gfx/fb';
import { currentLang, str } from '../../gfx/res';
import { after, at, cancel, time } from '../../system/clock';
import { FLOW } from '../../system/qp';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { Question, wrap } from '../../mmi/screens/popup';
import { lightCfg, activity } from '../../mmi/system';
import { power } from '../../mmi/power';
import { persist } from '../../model';
import { sound } from '../../sound';
import { FRAME, TICK, machineOn } from '../../model/time';
import { Game, K, Ram, type Host } from './logic';

/**
 * Super Jewel Quest as a screen of the phone (menu 4): the firmware's game (logic.ts) run on the
 * phone's clock as the MMI runs it, its sounds, its save, and the phone's own "Exit?" for End.
 *
 * **The game's clock** (e1200-hle, `E1200_WATCH_MEM` on the game's tick counter and on the
 * timer's period, refs/hle/game-*): a one-shot kernel timer of 50 ms, started again by the app
 * framework (0xDB5D4) once the game has handled a tick and the MMI has sent its frame. It fires on
 * the first kernel tick at least 50 ms after the restart, the restart taken at the next TDMA
 * frame boundary (all 144 ticks of a probe fit: restart -> handling within 4.7-6.1 ms), and the
 * game handles it TIMER_LAG ms after that tick. The frame goes out when the drawing is done, so
 * its time and the next tick's depend on how much the tick drew: the cost model below (fitted to
 * frame records) gives that time.
 */

/** ms from the kernel tick the timer fires on to the game handling it (4.66-4.77 measured) */
const TIMER_LAG = 4.7;
/** the timer's period in ms (0xE04E8: df256(param, 50, 1)) */
const PERIOD = 50;
/** After the game writes its save (NV item 0xF7C), the flash is written behind it in five busy
 *  spells, about a kernel timer's 73 ms apart, that the game's ticks wait for: [the spell's end in
 *  ms after the save, how long it lasts at least]. Measured from the ticks they delayed (refs
 *  game-menus and game-level1: ends at +305.7 / +308.9, +372.3, +446.7 / +442.8, +518.6 / +514.6,
 *  +593.6 / +590.0, delaying ticks due from +293.2, +370.2, +435.6, +505.4, +579.2); the means are
 *  used. Not after the save that creates the item (a fresh phone's first game: no tick delayed).
 *  GUESS beyond that: a tick's drawing interrupted by a spell is not lengthened. */
const FLASH_BUSY: Array<[number, number]> = [[307.3, 15], [372.3, 3.5], [443.5, 9], [515.5, 11], [590.0, 12]];
/** On a phone in Polish no tick waits after a save (refs/hle-pl/game-menus option: the ticks after
 *  MAIN MENU 64-66 ms apart, where English's are held up to 74): the Polish start leaves the flash's
 *  journal elsewhere (mmi/power.ts), and its write behind the save comes later or not at all. */
const flashBusy = () => (currentLang() === 'pl' ? [] : FLASH_BUSY);

/** the title music's extra start time, ms (fitted to refs/hle/game-sound-title) */
const TITLE_LAG = 76;
/** losing the focus to a call: the game's sound stopped this long after (wave 3A) */
const FOCUS_STOP = 57;

/** a key's way to the game: from the press (most keys) or the release (Up, Down, OK) */
const KEY_LAG_DOWN = 0.95, KEY_LAG_UP = 0.84;
/** ms from the frame (its last pixel) to the timer's restart (E1200_PROF: 0.01-0.02) */
const RESTART_AFTER_FRAME = 0.02;
/** the init event's drawing (the title) to its frame (refs/hle/game-splash: 6.66 ms after the
 *  main menu's frame for the digit) */
const OPEN_LAG = 6.66;
/** "Exit?" closed with No: the waiting tick is handled this long after the key (the phone
 *  repaints nothing itself: the tick's own frame comes when it has drawn) */
const RESUME_TICK = 1.13;

/** the game's raw key codes (0xF954C maps them; the arrows, OK and the soft keys are the MMI's
 *  0x1A-0x20, digits their value; star, hash and Dial reach nothing the game answers) */
const CODES: Partial<Record<Key, number>> = {
  left: K.LEFT, right: K.RIGHT, up: K.UP, down: K.DOWN, ok: K.OK, lsk: K.LSK, rsk: K.RSK,
  '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
};

/** The phone's RAM while it is on: the seed and the boards outlive the game's screen (a new
 *  power-on starts from the firmware's initial seed again). */
let ram = new Ram();
power.on('state', (s) => {
  if (s === 'booting') ram = new Ram();
});

/** the game's NV record (item 0xF7C): valid, sound, level, hammers; kept in e1200.nor */
let saved: number[] | null = null;
persist.keep('nor', 'game', (v) => {
  if (Array.isArray(v) && v.length === 4) saved = v.map((x) => x | 0);
}, () => saved);

/**
 * The time a tick takes, from the game starting to handle it to the timer's restart, in ms: a
 * linear model of what the tick did (lib.ts and logic.ts count it), fitted by least squares to
 * 13874 ticks of e1200-hle (tools/flows/game_timing.py fit game-train-quiet game-level1 game-pause
 * game-hint-hammer game-over: e1200-hle with E1200_PROF's short slices and times to 100 ns;
 * residual rms 0.029 ms, at most 0.20 but for three ticks of 1.02; no tick within 0.25 ms of the
 * period's thresholds, 9.145 and 18.38 ms, on the wrong side). Per
 * blitter (1, 2, 4 bpp): a sprite, a palette colour, a pixel (clipped area), a pixel written, a
 * row; fills per pixel; glyphs; the logic's costly parts.
 */
export const COST: Record<string, number> = {
  base: 1.3394, n1: 0.000006, n2: 0.002204, n4: 0.002426, c: 0.000298, p1: 0.000191, p2: 0.000198,
  p4: 0.000198, o: 0.000024, r: 0.000182, fill: 0.000194, fillN: 0.004499, glyphs: 0.003256,
  glyphPx: 0.000201, glyphOn: 0.000060, clear: 0.068165, rand: 0.001963, hint: 0.009988,
  hintIt: 0.000770, matches: 0.146875, fall: 0.055717, init: -0.008289, save: 0.409016
};
const GROUPS: Record<string, string[]> = {
  n1: ['s1n', 's1fn'], n2: ['s2n', 's2fn'], n4: ['s4n', 's4fn'],
  c: ['s1c', 's1fc', 's2c', 's2fc', 's4c', 's4fc'],
  p1: ['s1p', 's1fp'], p2: ['s2p', 's2fp'], p4: ['s4p', 's4fp'],
  o: ['s1o', 's1fo', 's2o', 's2fo', 's4o', 's4fo'],
  r: ['s1r', 's1fr', 's2r', 's2fr', 's4r', 's4fr'],
};

export class GameScreen implements Screen {
  /** the game (apps/alarms: a Polish ring's time over it) */
  readonly isGame = true;
  lag = { enter: OPEN_LAG, update: 0, resume: 1e9 };
  game: Game;
  private next = 0;
  /** when the timer fires next (the tick is handled TIMER_LAG later) */
  private fire = Infinity;
  private running = false;
  private exitQ: Question | null = null;
  private inTick = false;
  /** a tick fired while the game had no focus */
  private held = false;
  /** when the game last wrote its save (the flash's write-behind then holds the game up) */
  private saveAt = -Infinity;
  /** the title music loops (the synthesiser's work then slows the game's ticks) */
  music = false;
  private requested = 0;
  /** flow mode: every tick's handling time, what it drew and the modelled cost (the timing fit) */
  log: Array<Record<string, number>> = [];

  constructor() {
    const host: Host = {
      play: (n, loop) => {
        this.music = loop;
        this.requested = n + 1;
        // the short path (tools/flows/game_timing.py: mode switches 5-29 ms after the tick that
        // asked, past the next L1 block end, as FAST_LAG gives)
        // the title music (7 KB, the others under 1.4 KB) starts later: EAS reads the whole file
        // first (refs/hle/game-sound-title: the mode switch 87.6 ms after the tick)
        // taking the focus back after an interruption it starts at once (int-call-game ring:
        // 25.4 ms after Yes): EAS has the file already
        const lag = n === 4 && !this.refocus ? TITLE_LAG : 0;
        this.refocus = false;
        sound.play('game' + n, { loop, at: time(), fast: true, lag });
      },
      stop: () => {
        this.music = false;
        // the game's own sound only: losing the focus to a call must not stop the ringtone
        // (wave 3A, refs/hle/int-call-game ring)
        const p = sound.playing();
        // losing the focus to a call: the music ends 68.5 ms later (int-call-game ring)
        if (!p || p.startsWith('game')) sound.stop(this.interrupted ? { start: time() + this.focusStop } : {});
      },
      readSave: () => (saved ? saved.slice() : null),
      writeSave: (b) => {
        // the spells follow a save made by a key (MAIN MENU, OVERWRITE's YES), not one made in a
        // tick (a level's end: refs/hle/game-level1, no tick delayed) nor the item's creation
        if (saved && !this.inTick) this.saveAt = time();
        saved = b.slice();
        persist.changed();
      },
      exit: () => this.exit(),
    };
    this.game = new Game(ram, host);
    // flows (tools/flows/game_plan.py) read the game's state to plan a level's moves
    if (FLOW) (window as unknown as { __game: GameScreen }).__game = this;
  }

  enter() {
    // the key that opened the game (OK, the left soft key) does not reach it when let go
    phone.swallowHeld();
    // the panel stays on while the game runs (it dims after 10 s and does not sleep: e1200-hle)
    lightCfg.sleeps = false;
    activity();
    this.game.gfx.resetCost();
    this.game.open(0);
    this.running = true;
    this.restart(time() + OPEN_LAG + RESTART_AFTER_FRAME);
  }

  leave() {
    this.stopTicks();
    lightCfg.sleeps = true;
    activity();
  }

  private stopTicks() {
    this.running = false;
    cancel(this.next);
    this.next = 0;
  }

  /** the timer started at `r`: the next tick's handling time */
  private restart(r: number) {
    cancel(this.next);
    // flow mode: tools/flows/game_timing.py replays e1200-hle's own tick times (the fit's data)
    const forced = FLOW ? (window as unknown as { __gameStarts?: number[] }).__gameStarts : undefined;
    if (forced) {
      const t = forced.find((x) => x > time());
      this.fire = t === undefined ? Infinity : t - TIMER_LAG;
      if (t !== undefined) this.next = at(t, () => this.tick());
      return;
    }
    const rf = Math.ceil((r - machineOn) / FRAME - 1e-9) * FRAME;
    this.fire = machineOn + Math.ceil((rf + PERIOD) / TICK - 1e-9) * TICK;
    let start = this.fire + TIMER_LAG;
    for (const [end, len] of flashBusy()) {
      const b = this.saveAt + end;
      if (start > b - len && start < b) start = b;
    }
    this.next = at(start, () => this.tick());
  }

  private cost(): number {
    const c = this.game.gfx.counts;
    let ms = COST.base;
    for (const [k, w] of Object.entries(COST)) {
      if (k === 'base') continue;
      const n = GROUPS[k] ? GROUPS[k].reduce((a, x) => a + (c[x] ?? 0), 0) : c[k] ?? 0;
      ms += w * n;
    }
    return ms;
  }

  private tick() {
    if (!this.running) return;
    if (this.exitQ || this.interrupted) {
      this.held = true;   // the game has lost the focus: the message waits
      return;
    }
    const g = this.game.gfx;
    g.resetCost();
    this.requested = 0;
    this.inTick = true;
    this.game.tick();
    this.inTick = false;
    const p = this.cost();
    if (FLOW) this.log.push({ t: time(), mode: this.game.mode, state: this.game.r.state, p, music: +this.music, snd: this.requested, ...g.counts });
    if (phone.top === this) phone.invalidate(p - RESTART_AFTER_FRAME);
    this.restart(time() + p);
  }

  paint(g: Gfx) {
    g.px.set(this.game.gfx.px);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    // no key tones in the game (refs/hle/game-sound-play: none of its keys sounds)
    if (how === 'down') sound.cancelKeyTone();
    if (k === 'end') {
      if (how === 'down') this.askExit();
      return;
    }
    const code = CODES[k];
    // Up, Down and OK reach the game when they are let go, the other keys when pressed (the MMI
    // waits to tell a long press of these from a short one), KEY_LAG later (E1200_WATCH_MEM on
    // the cursor and the selection: +0.95 ms from the press, +0.84 from the release)
    const late = k === 'up' || k === 'down' || k === 'ok';
    if (code === undefined || how !== (late ? 'up' : 'down')) return;
    // (a key that comes while a tick is being handled waits for it; the web handles the tick at
    // once, so taking the key now is the same)
    after(late ? KEY_LAG_UP : KEY_LAG_DOWN, () => {
      if (!this.running) return;
      this.game.key(code);
      this.game.gfx.resetCost();   // the key's own work is not the next tick's
    });
  }

  /**
   * An interruption (wave 3A: a call, refs/hle/int-call-game, -game-board): a screen the game did
   * not open comes over it and the game loses the focus (its music stops, its timer message
   * waits); when it is on top again the phone asks "Application paused. Continue?" (1106, the
   * question popup over the game's last picture, 11.2 ms after the call's last frame). Yes: the
   * game takes the focus back (its title music again at once, the waiting tick handled: its frame
   * 7.4 ms after the key); No: the game ends, the main menu 15.3 ms after the key. NOT
   * ESTABLISHED: End on the question (home, as every question's).
   */
  private interrupted = false;
  private pausedQ: Question | null = null;
  private refocus = false;

  coveredBy(by: Screen) {
    if (!this.running || this.interrupted || by === this.exitQ || by === this.pausedQ) return;
    this.interrupted = true;
    this.focusStop = (by as { focusStop?: number }).focusStop ?? FOCUS_STOP;
    this.game.focus(0);
  }
  private focusStop = FOCUS_STOP;

  resume() {
    if (!this.interrupted || this.pausedQ || !this.running) return;
    const q: Question = new Question(wrap(str(1106)), () => {
      this.pausedQ = null;
      this.interrupted = false;
      this.refocus = true;
      this.resumeGame();
    }, () => {
      this.pausedQ = null;
      this.exit();
    });
    this.pausedQ = q;
    phone.push(q);
  }

  /** End: the phone's own question (525 "Exit?"); the game loses the focus while it is up */
  private askExit() {
    this.game.focus(0);
    this.exitQ = new Question(wrap(str(525)), () => this.exit(), () => this.resumeGame());
    phone.push(this.exitQ);
  }

  private resumeGame() {
    this.exitQ = null;
    this.game.focus(1);
    // a timer message that came while "Exit?" was up waited for the focus: the tick is handled
    // now (E1200_WATCH_MEM: 1.13 ms after No) and its frame is the game's picture again
    if (this.held) {
      this.held = false;
      cancel(this.next);
      this.next = after(RESUME_TICK, () => this.tick());
    }
  }

  private exit() {
    this.stopTicks();
    sound.stop();
    if (this.exitQ) phone.pop(this.exitQ);
    this.exitQ = null;
    after(0, () => phone.pop(this));
  }
}

export function gameScreen(): Screen {
  return new GameScreen();
}
