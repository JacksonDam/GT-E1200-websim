import { BLACK, SAND, GameGfx, tables } from './lib';

/**
 * Super Jewel Quest's code, ported function by function from the firmware (E1200XPLD1, Thumb, in
 * pieces between 0x92BF4 and 0x1912C4). Names follow the firmware's
 * globals: `G` is the block at 0xA81385D8, `S` the initialised one at 0xA80156E0 (seed, sound,
 * focus, state), the 8 x 8 arrays the ones from 0xA8138654. Comments give the firmware address of
 * each function so that every rule can be checked against the code.
 *
 * Everything here runs on the game's own clock: `tick()` is one firing of its 50 ms timer
 * (app event 1: 0xDA238, then the frame), `key()` one key event (app event 2: 0xDA1FC). Drawing goes
 * to `gfx`, the game's buffer.
 */

// sprite records (tools/fw/game.py, assets/game/index.json)
export const SPR = {
  title: 0x2ad3f5,      // 128 x 128, the splash and the menus' background
  arrow: 0x2ad3e4,      // the menus' selection arrow (and mirrored)
  hand: [0x2af42c, 0x2af4d2, 0x2af578],          // the cursor, a frame each tick % 3
  hammerHand: [0x2af8e2, 0x2af91d, 0x2af954],    // the cursor in hammer mode
  hammer: 0x2af61e,     // one per hammer left, top left
  frameTop: [0x2af6f7, 0x2af803],
  frameSide: 0x2af669,
  cornerTop: 0x2af759,
  cornerBottom: 0x2af7ae,
  bannerTop: 0x2af865,
  bannerBottom: 0x2af894,
  controls: 0x2af98f,
  barGold: 0x2b0b4e,    // the time left, revealed from the left
  barRed: 0x2b0ba9,
};

// the RW data's sprite tables (flash 0x30B5CC.., copied to RAM 0xA8015708..)
const SPARKLE = [0x2b3b0c, 0x2b3b22, 0x2b3b43, 0x2b3a04, 0x2b3a1a, 0x2b3a3b, 0x2b3a5c, 0x2b3a72, 0x2b3a93,
  0x2b3b64, 0x2b3b7a, 0x2b3b9b, 0x2b3ab4, 0x2b3aca, 0x2b3aeb, 0x2b3bbc, 0x2b3bd2, 0x2b3bf3];
const CELL = [0x2b3c14, 0x2b3c56, 0x2b3c9b, 0x2b3d25, 0x2b3ce0];
const JEWEL = [0x2b3641, 0x2b36ae, 0x2b3718, 0x2b377c, 0x2b37e0, 0x2b3853];
const JEWEL_PALE = [0x2b38c6, 0x2b38fb, 0x2b3930, 0x2b3965, 0x2b3996, 0x2b39cd];

// the game's key codes (the MMI's), mapped by 0xF954C
export const K = { LEFT: 0x1a, RIGHT: 0x1b, UP: 0x1c, DOWN: 0x1d, OK: 0x1e, LSK: 0x1f, RSK: 0x20, BACK: 0x17 };

/** what the game asks of the phone: its sounds (0x15C2E8 once, 0x15C308 looping, 0x1DBDAE stop),
 *  the save (NV item 0xF7C: 0x13F924 reads, 0x184234 writes) and leaving (app event 2 -> 100) */
export interface Host {
  play(n: number, loop: boolean): void;
  stop(): void;
  readSave(): number[] | null;
  writeSave(b: number[]): void;
  exit(): void;
}

/** RAM that lives as long as the phone is on (bss and RW data): kept across the game's launches */
export class Ram {
  // S, 0xA80156E0 (initialised from flash 0x30B5A4)
  seed = tables().seed >>> 0;
  soundOn = 1;
  s8 = 1;
  state = 1;
  // the save record's RAM copy, 0xA813879C: valid, sound, level, hammers
  save = [0, 0, 0, 0];
  colTop = new Uint8Array(8);
  cellState = new Uint8Array(64);
  jewel = new Uint8Array(64);
  matched = new Uint8Array(64);
  newJ = new Uint8Array(64);
  anim = new Uint8Array(64);
  tmp6 = new Int32Array(6);
  cnt = new Int32Array(7);
}

export class Game {
  // G, 0xA81385D8 (zeroed by 0xF79D8 at every launch)
  mode = 0;
  menuSel = 0;
  appParam = 0;
  tickN = 0;        // +0x10
  tick2 = 0;        // +0x14
  noTick2 = 0;      // +0x18
  frozen = 0;       // +0x1C
  screen = 0;       // +0x20
  optSel = 0;       // +0x24
  textY = 0;        // +0x2C
  lineH = 0;        // +0x34
  savedMode = 0;    // +0x38
  level = 0;        // +0x3C
  hammers = 0;      // +0x40
  timeLeft = 0;     // +0x44
  pauseSel = 0;     // +0x48
  g4c = 0;          // +0x4C: 0xB a level's start, 0x11 a new board after no moves
  curCol = 0;       // +0x50
  curRow = 0;       // +0x54
  selCol = 0;       // +0x58
  selRow = 0;       // +0x5C
  animN = 0;        // +0x60
  swapDir = 0;      // +0x64
  g68 = 0;          // +0x68
  selected = 0;     // +0x6C
  hammerMode = 0;   // +0x70
  gfx = new GameGfx();

  constructor(public r: Ram, public host: Host) {}

  // ------------------------------------------------------------ the RNG, 0xF7A64 / 0xDEFA8

  /** 0xF7A64: lo + (seed >> 16) % (hi - lo), seed = seed * 0x41C64E6D + 0x3039 */
  rand(lo: number, hi: number): number {
    this.gfx.count('rand');
    this.r.seed = (Math.imul(this.r.seed, 0x41c64e6d) + 0x3039) >>> 0;
    return lo + ((this.r.seed >>> 16) % (hi - lo));
  }

  /** 0xDEFA8: 1-6; a 6 only 30 % of the times it comes up; no 5 before the 9th level */
  randomJewel(level: number): number {
    let j = this.rand(1, 7);
    if (j > 5 && this.rand(1, 100) > 30) j = this.rand(1, 6);
    if (level < 8 && j === 5) j = this.rand(1, 5);
    return j;
  }

  // ------------------------------------------------------------ small helpers

  private at(r: number, c: number) {
    return r * 8 + c;
  }
  cellStateAt(r: number, c: number) {
    return this.r.cellState[r * 8 + c];
  }
  /** 0xDEB90: a stone (3, 4) */
  isSpecial(r: number, c: number) {
    return r >>> 0 < 8 && c >>> 0 < 8 && this.r.cellState[r * 8 + c] > 2 ? 1 : 0;
  }
  /** 0xDEE84: a cell a jewel can be in: present and not a stone */
  playable(r: number, c: number) {
    if (r >>> 0 >= 8 || c >>> 0 >= 8) return 0;
    const s = this.r.cellState[r * 8 + c];
    return s !== 0 && s !== 3 && s !== 4 ? 1 : 0;
  }
  /** 0xDEEB0 */
  present(r: number, c: number) {
    return r >>> 0 < 8 && c >>> 0 < 8 && this.r.cellState[r * 8 + c] !== 0 ? 1 : 0;
  }
  /** 0xDEB38: the tick counter reached n (and starts again) */
  waitTicks(n: number) {
    if (n <= this.tickN) {
      this.tickN = 0;
      return true;
    }
    return false;
  }
  /** 0xDEB50, on the second counter */
  waitTicks2(n: number) {
    if (n <= this.tick2) {
      this.tick2 = 0;
      return true;
    }
    return false;
  }
  /** 0x191384 */
  setState(s: number) {
    this.r.state = s;
    if (s === 2) this.tickN = 0;
  }
  sndPlay(n: number) {
    if (this.r.soundOn === 1) this.host.play(n, false);
  }
  sndLoop(n: number) {
    if (this.r.soundOn === 1) this.host.play(n, true);
  }
  sndStop() {
    this.host.stop();
  }
  /** 0x37124: a level reached beyond the first */
  hasSave() {
    return this.r.save[2] !== 0 ? 1 : 0;
  }

  // ------------------------------------------------------------ the save, 0x13F924 / 0x184234

  loadSave() {
    this.gfx.count('load');
    const b = this.host.readSave();
    if (b) for (let i = 0; i < 4; i++) this.r.save[i] = b[i] & 0xff;
    if (this.r.save[0] === 1) {
      this.r.soundOn = this.r.save[1];
      this.level = this.r.save[2];
      this.hammers = this.r.save[3];
      return;
    }
    this.r.save[0] = 1;
    this.r.soundOn = 1;
    this.level = 0;
    this.hammers = 5;
    this.writeSave();
  }

  writeSave() {
    this.gfx.count('save');
    const s = this.r.save;
    s[0] = 1;
    s[1] = this.r.soundOn & 0xff;
    s[2] = this.level & 0xff;
    s[3] = this.hammers & 0xff;
    this.host.writeSave(s.slice());
  }

  // ------------------------------------------------------------ app events, 0xE04AC

  /** event 0: the game opens */
  open(param = 0) {
    this.appParam = param;
    this.gfx.spr(SPR.title, 0, 0);
    this.reset();
  }

  /** 0xF79D8 */
  reset() {
    this.r.soundOn = 1;
    this.r.s8 = 1;
    this.r.state = 1;
    this.mode = this.menuSel = this.tickN = this.tick2 = this.noTick2 = this.frozen = 0;
    this.screen = this.optSel = this.textY = this.lineH = this.savedMode = 0;
    this.level = this.hammers = this.timeLeft = this.pauseSel = this.g4c = 0;
    this.curCol = this.curRow = this.selCol = this.selRow = this.animN = this.swapDir = 0;
    this.g68 = this.selected = this.hammerMode = 0;
    this.r.tmp6.fill(0);
    this.r.cnt.fill(0, 0, 5);
  }

  /** event 1: the 50 ms timer (0xDA238); the MMI sends the buffer afterwards */
  tick() {
    if (this.frozen === 0) {
      this.tickN = this.tickN < 0xfffffff ? this.tickN + 1 : 0;
      if (this.noTick2 === 0) this.tick2 = this.tick2 < 0xfffffff ? this.tick2 + 1 : 0;
    }
    switch (this.mode) {
      case 0:
        this.mode0();
        break;
      case 1:
        this.mode1Draw();
        break;
      case 5:
        this.playUpdate();
        this.playDraw();
        break;
      case 6:
        this.drawExitConfirm();
        break;
      case 7:
        this.drawBatteryLow();
        break;
    }
  }

  /** event 2: a key (0xDA1FC); in mode 6, 0xE04AC itself: OK / left soft key leave the game */
  key(code: number) {
    if (this.mode === 6) {
      if (code === K.OK || code === K.LSK) {
        this.host.exit();
        return;
      }
      if (code === K.RSK) {
        // back to the menu, and then the key goes on as Back: the title screen (0xE0504)
        this.mode = this.savedMode;
        if (this.screen === 9) this.setScreen(4);
      }
    }
    if (this.mode === 1) this.mode1Key(code);
    else if (this.mode === 5) this.playKey(code);
  }

  /** event 6: the game loses (0) or regains (1) the phone's focus (0xDA21C) */
  focus(on: number) {
    this.r.s8 = on;
    if (on === 1) {
      if (this.mode !== 5) this.sndLoop(4);
    } else this.sndStop();
  }

  // ------------------------------------------------------------ the menus (mode 1)

  /** 0x39634 */
  mode0() {
    this.loadSave();
    if (this.r.save[0] === 1 && this.hasSave()) this.menuSet(1);
    this.mode = 1;
    this.setScreen(3);
    this.tickN = 0;
  }

  /** 0x190D68: screen 3 the splash (and the title music), 4 the menu, 7 OPTION, 8 CONTROLS,
   *  9 EXIT GAME, 10 OVERWRITE OLD SAVE? */
  setScreen(n: number) {
    this.screen = n;
    if (n === 3) {
      this.sndStop();
      this.sndLoop(4);
    }
  }

  /** 0x4A7D0, 0x4A7F4, 0x4A814, 0x4A840: the menu's rows, CONTINUE only with a save */
  menuUp() {
    this.menuSel--;
    if (this.menuSel < 0) this.menuSel = this.hasSave() ? 4 : 3;
  }
  menuDown() {
    this.menuSel++;
    if (this.menuSel > 4 - (this.hasSave() ? 0 : 1)) this.menuSel = 0;
  }
  menuGet() {
    return !this.hasSave() && this.menuSel > 0 ? this.menuSel + 1 : this.menuSel;
  }
  menuSet(i: number) {
    this.menuSel = i;
    if (!this.hasSave() && i > 0) this.menuSel--;
  }

  /** 0xF954C */
  static mapKey(code: number): number {
    switch (code) {
      case 4:
      case K.LEFT:
        return K.LEFT;
      case 6:
      case K.RIGHT:
        return K.RIGHT;
      case 2:
      case K.UP:
        return K.UP;
      case 8:
      case K.DOWN:
        return K.DOWN;
      case 5:
      case K.OK:
      case K.LSK:
        return K.OK;
      case K.RSK:
      case K.BACK:
        return K.BACK;
    }
    return code;
  }

  /** 0x3966C */
  mode1Key(raw: number) {
    const k = Game.mapKey(raw);
    switch (this.screen) {
      case 3:   // 0xF96D8: any key, the menu
        this.setScreen(4);
        this.menuSet(this.hasSave());
        this.tickN = 0;
        return;
      case 4:   // 0xF94C4
        if (k === K.BACK) {
          this.setScreen(3);
          this.tickN = 0;
        } else if (k === K.UP) this.menuUp();
        else if (k === K.DOWN) this.menuDown();
        else if (k === K.OK) this.menuSelect(this.menuGet());
        return;
      case 5:   // 0xF959C (no screen leads here)
        if (k === K.OK) {
          this.level = 0;
          this.hammers = 5;
          this.startPlay();
        } else if (k === K.BACK) this.setScreen(4);
        return;
      case 7:   // 0xF95C4
        this.optionKey(k);
        return;
      case 10:
        if (k === K.LSK || k === K.OK) {
          this.hammers = 5;
          this.level = 0;
          this.writeSave();
          this.startPlay();
        }
        // then on as screen 8 does, as the firmware's switch falls through
        if (k === K.BACK) {
          this.setScreen(4);
          this.optSel = 0;
        }
        return;
      case 8:
        if (k === K.BACK) {
          this.setScreen(4);
          this.optSel = 0;
        }
    }
  }

  /** 0xF9500 */
  menuSelect(i: number) {
    this.optSel = 0;
    if (i === 0) {
      this.loadSave();
      if (this.hasSave()) this.setScreen(10);
      else this.startPlay();
    } else if (i === 1) {
      this.loadSave();
      this.startPlay();
    } else this.setScreen(this.menuGet() + 5);
    if (this.menuGet() === 4) {
      this.savedMode = this.mode;
      this.mode = 6;
    }
  }

  /** 0xF95C4 */
  optionKey(k: number) {
    if (k === K.UP) {
      this.optSel = this.optSel < 1 ? 1 : this.optSel - 1;
      return;
    }
    if (k === K.DOWN) {
      this.optSel = this.optSel > 0 ? 0 : this.optSel + 1;
      return;
    }
    if (k === K.OK) {
      if (this.optSel === 0) {
        if (this.r.soundOn === 0) {
          this.r.soundOn = 1;
          if (this.mode !== 5) this.sndLoop(4);
        } else {
          this.r.soundOn = 0;
          this.sndStop();
        }
        return;
      }
      if (this.optSel !== 1) return;
    } else if (k !== K.BACK) return;
    this.writeSave();
    this.setScreen(4);
    this.optSel = 0;
  }

  /** 0x1467FC */
  startPlay() {
    this.mode = 5;
    this.sndStop();
    this.setState(1);
  }

  /** 0xDB434: back to the menu from play */
  backToMenu() {
    this.sndStop();
    this.sndLoop(4);
    this.mode = 1;
    this.setScreen(4);
    this.menuSet(0);
    this.tickN = 0;
    this.tick2 = 0;
    if (this.r.save[0] === 1 && this.hasSave()) this.menuSet(1);
  }

  // ------------------------------------------------------------ menu drawing (0x395EC)

  mode1Draw() {
    const g = this.gfx;
    g.clear();
    switch (this.screen) {
      case 3:   // 0xC94A0
        g.spr(SPR.title, 0, 0);
        if (this.waitTicks(0x32)) {
          this.setScreen(4);
          this.tickN = 0;
        }
        break;
      case 4:
        this.drawMenu();
        break;
      case 5:   // 0xC9390
        this.textY = this.banner(0x72) + 4;
        break;
      case 7:
        this.drawOptions();
        break;
      case 8:
        this.drawControls();
        break;
      case 9:
        this.drawExitConfirm();
        break;
      case 10:  // 0xC933C
        g.spr(SPR.title, 0, 0);
        this.textY = this.banner(0xe) + 4;
        this.lineH = 0xd;
        g.text('OVERWRITE OLD SAVE?', 0x40, this.textY, BLACK, 1);
        this.yesNoKeys();
        break;
    }
  }

  /** 0xC967C: the sand banner n rows high (n + 1 filled), centred on row 64, its edges above and
   *  below; returns its top */
  banner(n: number): number {
    const g = this.gfx;
    const top = 0x40 - Math.trunc(n / 2);
    g.setColour(SAND);
    g.fillRect(0, top, 0x80, n);
    for (let x = 0; x < 0x80; x += 0x10) {
      g.spr(SPR.bannerTop, x, 0x39 - Math.trunc(n / 2));
      g.spr(SPR.bannerBottom, x, top + n);
    }
    return top;
  }

  /** the arrows either side of a row, one pixel in and out with the tick */
  private arrows(left: number, right: number, y: number) {
    this.gfx.spr(SPR.arrow, left - (this.tickN % 2), y);
    this.gfx.spr(SPR.arrow, (this.tickN % 2) + right, y, true);
  }

  /** 0xC91D4 */
  drawMenu() {
    const g = this.gfx;
    const save = this.hasSave();
    g.spr(SPR.title, 0, 0);
    this.textY = this.banner((save ? 0xb : 0) + 0x38) + 4;
    this.lineH = 0xd;
    g.text('NEW GAME', 0x40, this.textY, BLACK, 1);
    if (save) g.text('CONTINUE', 0x40, this.textY + this.lineH, BLACK, 1);
    g.text('OPTION', 0x40, this.lineH * (save + 1) + this.textY, BLACK, 1);
    g.text('HELP', 0x40, this.lineH * (save + 2) + this.textY, BLACK, 1);
    g.text('EXIT GAME', 0x40, this.lineH * (save + 3) + this.textY, BLACK, 1);
    this.arrows(0x11, 0x6f, this.lineH * this.menuSel + this.textY + 1);
  }

  /** 0xC93A4 */
  drawOptions() {
    const g = this.gfx;
    g.spr(SPR.title, 0, 0);
    this.textY = this.banner(0x1c) + 4;
    this.lineH = 0xd;
    g.text(this.r.soundOn === 0 ? 'SOUND OFF' : 'SOUND ON', 0x40, this.textY, BLACK, 1);
    g.text('MAIN MENU', 0x40, this.textY + this.lineH, BLACK, 1);
    this.arrows(0xd, 0x73, this.optSel * this.lineH + this.textY + 1);
  }

  /** 0xC90B0: HELP, a picture of the keys, and BACK on the right soft key */
  drawControls() {
    const g = this.gfx;
    g.spr(SPR.title, 0, 0);
    this.textY = this.banner(0x72) + 4;
    this.lineH = 10;
    g.text('CONTROLS', 0x40, this.textY, BLACK, 1);
    this.arrows(0x18, 0x68, this.textY + 1);
    this.textY += 8;
    g.spr(SPR.controls, 0x40, this.textY + this.lineH);
    const [w0, h0] = g.measure('BACK');
    const w = w0 + 3, h = h0 + 3;
    g.setColour(BLACK);
    g.fillRect(0x80 - w, 0x7f - h, w, h);
    g.setColour(SAND);
    g.fillRect(0x81 - w, 0x80 - h, w - 1, h - 2);
    g.text('BACK', 0x7f, 0x81 - h, BLACK, 2);
  }

  /** 0xC9034 */
  drawExitConfirm() {
    const g = this.gfx;
    g.spr(SPR.title, 0, 0);
    this.textY = this.banner(0x1c) + 4;
    this.lineH = 0xd;
    g.text('ARE YOU SURE', 0x40, this.textY, BLACK, 1);
    g.text('YOU WANT TO EXIT?', 0x40, this.textY + this.lineH, BLACK, 1);
    this.yesNoKeys();
  }

  /** 0xDA294: mode 7 (a low battery; the web never enters it) */
  drawBatteryLow() {
    this.gfx.clear();
    this.textY = this.banner(0x1c) + 4;
    this.lineH = 0xd;
    this.gfx.text('BATTERY IS LOW', 0x40, this.textY, BLACK, 1);
    this.gfx.text('WILL EXIT GAME', 0x40, this.textY + this.lineH, BLACK, 1);
    this.waitTicks(0x28);
  }

  /** 0xC94CC: YES and NO in black-edged sand boxes in the bottom corners */
  yesNoKeys() {
    const g = this.gfx;
    let [yw, yh] = g.measure('YES');
    let [nw, nh] = g.measure('NO');
    yw += 3;
    yh += 3;
    nw += 5;
    nh += 3;
    g.setColour(BLACK);
    g.fillRect(0, 0x80 - yh - 1, yw, yh);
    g.fillRect(0x80 - nw, 0x80 - nh - 1, nw, nh);
    g.setColour(SAND);
    g.fillRect(0, 0x80 - yh, yw - 1, yh - 2);
    g.fillRect(0x80 - nw + 1, 0x80 - nh, nw - 1, nh - 2);
    g.text('YES', 2, 0x80 - yh + 1, BLACK, 0);
    g.text('NO', 0x7e, 0x80 - nh + 1, BLACK, 2);
  }

  // ------------------------------------------------------------ the board

  /** 0xF7300: a level's board */
  levelInit(level: number) {
    this.gfx.count('init');
    const r = this.r;
    r.cellState.fill(0);
    r.matched.fill(0);
    r.newJ.fill(0);
    r.jewel.fill(0);
    r.anim.fill(0);
    const shape = tables().shapes[level] ?? [0, 0, 0, 0, 0, 0, 0, 0];
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) r.cellState[row * 8 + c] = (shape[row] >> (7 - c)) & 1;
    for (let c = 0; c < 8; c++) {
      r.colTop[c] = 0xff;
      for (let row = 0; row < 8; row++)
        if (r.cellState[row * 8 + c]) {
          r.colTop[c] = row;
          break;
        }
    }
    this.findFirstCell();
    this.selCol = this.selRow = 0;
    this.g4c = 0;
    this.timeLeft = 0x168;
    this.noTick2 = 1;
    for (const sp of this.specials(level, 0x23e)) r.cellState[sp.row * 8 + sp.col] = sp.kind === 1 ? 3 : 4;
    this.fillBoard(level);
    for (const sp of this.specials(level, 0x23e)) r.newJ[sp.row * 8 + sp.col] = r.jewel[sp.row * 8 + sp.col];
    this.hammerMode = 0;
    this.selected = 0;
    this.setState(0xb);
    this.animN = 8;
    this.g4c = 0xb;
    this.tickN = 0;
  }

  /** the special cells of a level from the table at 0x2ACFFC (records of 14 bytes scanned while
   *  the offset is below `limit`: 0x23E in 0xF7300, only 0x29 in 0xF74B0) */
  private specials(level: number, limit: number) {
    const out: Array<{ kind: number; col: number; row: number }> = [];
    const recs = tables().specials;
    for (let k = 0; k * 14 < limit && k < recs.length; k++) {
      const rec = recs[k];
      if (rec[0] !== level + 1) continue;
      for (let i = 0; i < rec[1]; i++) out.push({ kind: rec[2 + 3 * i], col: rec[3 + 3 * i], row: rec[4 + 3 * i] });
    }
    return out;
  }

  /** 0xF74B0: a new board on the same cells (no move was left) */
  levelRestart() {
    const r = this.r;
    r.matched.fill(0);
    r.newJ.fill(0);
    r.jewel.fill(0);
    r.anim.fill(0);
    this.selCol = this.selRow = 0;
    this.g4c = 0;
    this.fillBoard(this.level);
    for (const sp of this.specials(this.level, 0x29)) r.newJ[sp.row * 8 + sp.col] = r.jewel[sp.row * 8 + sp.col];
    this.hammerMode = 0;
    this.selected = 0;
    this.setState(0xb);
    this.animN = 8;
    this.g4c = 0x11;
    this.tickN = 0;
  }

  /** 0x19133C: the cursor on the first normal cell */
  findFirstCell() {
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++)
        if (this.r.cellState[row * 8 + c] === 1) {
          this.curCol = c;
          this.curRow = row;
          return;
        }
  }

  /** 0x1912C4: random jewels with no three in a row, no 6 on the bottom row or on a stone */
  fillBoard(level: number) {
    const r = this.r;
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        if (!this.present(row, c)) continue;
        const j = this.randomJewel(level);
        r.jewel[row * 8 + c] = j;
        if ((row >= 7 && j === 6) || (r.cellState[row * 8 + c] >= 3 && j === 6) ||
            this.triple(r.jewel, row, c, 0) || this.triple(r.jewel, row, c, 1)) c--;
      }
  }

  /** 0x92D08 / 0x92E04 (jewel), 0x92D4C / 0x92E4C (newJ): the cell and the two before it, along
   *  the row (dir 0) or the column (1), are one kind */
  private triple(a: Uint8Array, row: number, c: number, dir: number): number {
    if (dir === 0) {
      if (c < 2) return 0;
      const j = a[row * 8 + c];
      return j && j === a[row * 8 + c - 1] && j === a[row * 8 + c - 2] ? j : 0;
    }
    if (row < 2) return 0;
    const j = a[row * 8 + c];
    return j && j === a[(row - 1) * 8 + c] && j === a[(row - 2) * 8 + c] ? j : 0;
  }

  /** 0x14067C: newJ = jewel, with the cursor's and the selection's jewels exchanged */
  swapToNew(swap: number) {
    const r = this.r;
    r.newJ.set(r.jewel);
    if (swap) {
      r.newJ[this.at(this.curRow, this.curCol)] = r.jewel[this.at(this.selRow, this.selCol)];
      r.newJ[this.at(this.selRow, this.selCol)] = r.jewel[this.at(this.curRow, this.curCol)];
    }
  }

  /** 0x92C28: every three in a row on newJ marked (matched, the sparkle in anim); a run of 6s
   *  gives a hammer per three; then the runs of four and five (0x937F4) and the cells (0x92D90) */
  findMatches(swap: number): number {
    this.gfx.count('matches');
    const r = this.r;
    let found = 0;
    this.swapToNew(swap);
    r.anim.fill(0);
    r.matched.fill(0);
    for (let row = 0; row < 8; row++)
      for (let c = 2; c < 8; c++) {
        const j = this.triple(r.newJ, row, c, 0);
        if (!j) continue;
        if (j === 6) this.addHammer();
        const i = row * 8 + c;
        r.matched[i] = r.matched[i - 1] = r.matched[i - 2] = 1;
        r.anim[i] = r.anim[i - 1] = r.anim[i - 2] = (j * 10 + 1) & 0xff;
        found = 1;
      }
    for (let c = 0; c < 8; c++)
      for (let row = 2; row < 8; row++) {
        const j = this.triple(r.newJ, row, c, 1);
        if (!j) continue;
        if (j === 6) this.addHammer();
        const i = row * 8 + c;
        r.matched[i] = r.matched[i - 8] = r.matched[i - 16] = 1;
        r.anim[i] = r.anim[i - 8] = r.anim[i - 16] = (j * 10 + 1) & 0xff;
        found = 1;
      }
    this.specialMatches();
    this.applyMatchedCells();
    return found;
  }

  /** 0x62A34 */
  addHammer() {
    this.hammers = Math.min(10, this.hammers + 1);
  }

  /** 0x1DD14C */
  useHammer() {
    this.hammers = this.hammers > 0 ? this.hammers - 1 : 0;
  }

  private mark(i: number) {
    this.r.matched[i] = 1;
    this.r.anim[i] = (this.r.newJ[i] * 10 + 1) & 0xff;
  }

  /** 0x937F4: a run of four takes two more of that kind with it, a run of five three (chosen at
   *  random among the lowest ten not already matched, searching from the bottom row up) */
  specialMatches() {
    const r = this.r;
    const cnt = r.cnt;
    cnt.fill(0);
    let found = false;
    const nj = (row: number, c: number) => r.newJ[row * 8 + c];
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 5; c++) {
        const j = nj(row, c);
        if (j >= 7) {
          this.mode = 3;
          break;
        }
        if (cnt[j] === 2) break;
        if (j && nj(row, c + 1) === j && nj(row, c + 2) === j && nj(row, c + 3) === j) {
          cnt[j] = c !== 4 && nj(row, c + 4) === j ? 2 : 1;
          found = true;
        }
      }
    for (let c = 0; c < 8; c++)
      for (let row = 0; row < 5; row++) {
        const j = nj(row, c);
        if (j >= 7) {
          this.mode = 3;
          break;
        }
        if (cnt[j] === 2) break;
        if (j && nj(row + 1, c) === j && nj(row + 2, c) === j && nj(row + 3, c) === j) {
          cnt[j] = row !== 4 && nj(row + 4, c) === j ? 2 : 1;
          found = true;
        }
      }
    if (found) {
      for (let j = 0; j < 7; j++) {
        if (!cnt[j]) continue;
        const list: number[] = [];
        scan: for (let row = 7; row >= 0; row--) {
          for (let c = 0; c < 8; c++) {
            if (nj(row, c) === j && r.matched[row * 8 + c] === 0) {
              list.push(row * 8 + c);
              if (list.length >= 10) break scan;
            }
          }
        }
        const n = list.length;
        if (n <= 0) continue;
        const want = cnt[j] === 2 ? 3 : 2;
        if (n <= want) {
          for (let k = 0; k < n; k++) this.mark(list[k]);
        } else {
          for (let k = 0; k < want; k++) {
            const i = list[this.rand(0, n)];
            if (r.matched[i] === 1) k--;
            else this.mark(i);
          }
        }
      }
    }
    cnt.fill(0);
  }

  /** 0x92D90: a matched normal cell turns gold (2); a matched stone loses a layer (4 -> 3 -> 1)
   *  and keeps its jewel */
  applyMatchedCells() {
    const r = this.r;
    for (let i = 0; i < 64; i++) {
      const s = r.cellState[i];
      if (r.matched[i] !== 1) continue;
      if (s === 1) r.cellState[i] = 2;
      else if (s === 3) {
        r.matched[i] = 0;
        r.cellState[i] = 1;
      } else if (s === 4) {
        r.matched[i] = 0;
        r.cellState[i] = 3;
      }
    }
  }

  /** 0x9F6DC: matched jewels go (stones lose a layer instead); a 6 on the bottom row goes */
  clearMatched() {
    const r = this.r;
    for (let i = 0; i < 64; i++) {
      if (r.matched[i] !== 1) continue;
      if (r.cellState[i] === 4) r.cellState[i] = 3;
      else if (r.cellState[i] === 3) r.cellState[i] = 1;
      else r.jewel[i] = 0;
    }
    for (let c = 0; c < 8; c++) if (r.newJ[56 + c] === 6) r.jewel[56 + c] = 0;
  }

  /** 0xDA894: every jewel with a gap under it falls one row; a column's top cell gets a new one */
  fallStep(): number {
    this.gfx.count('fall');
    const r = this.r;
    let moved = 0;
    for (let c = 0; c < 8; c++) {
      for (let row = 7; r.colTop[c] <= row; row--) {
        if (!this.playable(row, c)) continue;
        const i = row * 8 + c;
        if (r.colTop[c] === row && r.newJ[i] === 0) {
          r.newJ[i] = this.randomJewel(this.level);
          r.matched[i] = 1;
          moved = 1;
        } else if (r.colTop[c] < row && r.newJ[i] === 0 && this.playable(row - 1, c) && r.newJ[i - 8] !== 0) {
          r.newJ[i] = r.newJ[i - 8];
          r.matched[i] = 1;
          r.newJ[i - 8] = 0;
          moved = 1;
        }
      }
    }
    return moved;
  }

  /** 0x92BF4: no normal cell left (every present cell gold) */
  levelCleared(): number {
    this.gfx.count('cleared');
    for (let i = 0; i < 64; i++) {
      const s = this.r.cellState[i];
      if (s !== 0 && s !== 2) return 0;
    }
    return 1;
  }

  /** 0xDEBE4: a cell of a possible move (the hint), or -1 when there is none */
  findHint(): number {
    this.gfx.count('hint');
    const J = this.r.jewel;
    const t = this.r.tmp6;
    const j = (row: number, c: number) => J[row * 8 + c];
    const clear = () => {
      t.fill(0);
      this.gfx.count('hintIt');
    };
    // pairs along a row with a gap: X X _ X and X _ X X
    for (let row = 7; row >= 0; row--)
      for (let c = 0; c < 5; c++) {
        const a0 = (t[0] = j(row, c)), a1 = (t[1] = j(row, c + 1)), a2 = (t[2] = j(row, c + 2)), a3 = (t[3] = j(row, c + 3));
        if (a0 === a1 && a0 === a3) {
          if (a3 !== 0) return row * 8 + c + 3;
        } else if (a0 === a2 && a0 === a3 && a0 !== 0) return row * 8 + c;
        clear();
      }
    // the same down a column
    for (let c = 0; c < 8; c++)
      for (let row = 7; row >= 3; row--) {
        const a0 = (t[0] = j(row, c)), a1 = (t[1] = j(row - 1, c)), a2 = (t[2] = j(row - 2, c)), a3 = (t[3] = j(row - 3, c));
        if (a0 === a1 && a0 === a3) {
          if (a3 !== 0) return (row - 3) * 8 + c;
        } else if (a0 === a2 && a0 === a3 && a0 !== 0) return row * 8 + c;
        clear();
      }
    // two rows, three columns
    for (let row = 7; row >= 1; row--)
      for (let c = 0; c < 5; c++) {
        const a0 = (t[0] = j(row, c)), a1 = (t[1] = j(row, c + 1)), a2 = (t[2] = j(row, c + 2));
        const a3 = (t[3] = j(row - 1, c)), a4 = (t[4] = j(row - 1, c + 1)), a5 = (t[5] = j(row - 1, c + 2));
        if (a0 === a1 && a0 === a5) {
          if (a5 !== 0) return (row - 1) * 8 + c + 2;
        } else if (a0 === a4 && a0 === a5) {
          if (a0 !== 0) return row * 8 + c;
        } else if (a0 === a4 && a0 === a2) {
          if (a4 !== 0) return (row - 1) * 8 + c + 1;
        } else if (a3 === a4 && a3 === a2) {
          if (a2 !== 0) return row * 8 + c + 1;
        } else if (a3 === a1 && a3 === a2) {
          if (a3 !== 0) return (row - 1) * 8 + c;
        } else if (a3 === a1 && a3 === a5) {
          if (a1 !== 0) return row * 8 + c + 1;
        }
        clear();
      }
    // three rows, two columns (the firmware reuses the code above, return cells included)
    for (let c = 0; c < 7; c++)
      for (let row = 7; row >= 2; row--) {
        const a0 = (t[0] = j(row, c)), a1 = (t[1] = j(row - 1, c)), a2 = (t[2] = j(row - 2, c));
        const a3 = (t[3] = j(row, c + 1)), a4 = (t[4] = j(row - 1, c + 1)), a5 = (t[5] = j(row - 2, c + 1));
        if (a0 === a1 && a0 === a5) {
          if (a5 !== 0) return (row - 1) * 8 + c + 2;
        } else if (a0 === a4 && a0 === a5) {
          if (a0 !== 0) return row * 8 + c;
        } else if (a0 === a4 && a0 === a2) {
          if (a4 !== 0) return (row - 1) * 8 + c + 1;
        } else if (a3 === a4 && a3 === a2) {
          if (a2 !== 0) return row * 8 + c + 1;
        } else if (a3 === a1 && a3 === a2) {
          if (a3 !== 0) return (row - 1) * 8 + c;
        } else if (a3 === a1 && a3 === a5) {
          if (a1 !== 0) return row * 8 + c + 1;
        }
        clear();
      }
    return -1;
  }

  /** 0xDEA78: the cursor moves to the next present cell that way, wrapping */
  moveCursor(k: number) {
    if (k === K.LEFT || k === K.RIGHT) {
      const stop = this.curCol % 8;
      const step = k === K.LEFT ? -1 : 1;
      for (;;) {
        this.curCol += step;
        if (this.curCol === stop) return;
        if (this.curCol < 0) this.curCol = 7;
        if (this.curCol > 7) this.curCol = 0;
        if (this.present(this.curRow, this.curCol)) return;
      }
    }
    if (k === K.UP || k === K.DOWN) {
      const stop = this.curRow % 8;
      const step = k === K.UP ? -1 : 1;
      for (;;) {
        this.curRow += step;
        if (this.curRow === stop) return;
        if (this.curRow < 0) this.curRow = 7;
        if (this.curRow > 7) this.curRow = 0;
        if (this.present(this.curRow, this.curCol)) return;
      }
    }
  }

  // ------------------------------------------------------------ play (mode 5)

  /** 0xF7284 */
  playKey(raw: number) {
    const k = Game.mapKey(raw);
    const st = this.r.state;
    if (st === 0xf) {
      if (k === K.OK) this.g68++;
    } else if (st === 2) {
      this.selRow = this.selCol = 0;
      this.boardKey(k);
    } else if (st === 3) this.selectedKey(k);
    else if (st === 0xd) {
      if (this.g68 === 1 && k === K.OK) this.g68 = 2;
    } else if (st === 0x12) {
      if (k === K.BACK) this.g68 += 2;
      else if (k === K.OK) this.g68++;
    } else if (st === 0x13) {
      if (this.g68 >= 1 && this.g68 !== 2) this.pauseKey(k);
    }
  }

  /** 0xF9700: state 2, the cursor on the board */
  boardKey(k: number) {
    if (k === K.UP || k === K.DOWN || k === K.LEFT || k === K.RIGHT) {
      this.tickN = 0;
      this.moveCursor(k);
      return;
    }
    if (k === 7) {
      this.hammerMode = this.hammers > 0 && this.hammerMode !== 1 ? 1 : 0;
      return;
    }
    if (k === K.BACK) {
      if (this.selected !== 0 || this.hammerMode !== 0) {
        this.selected = 0;
        this.hammerMode = 0;
        return;
      }
      this.pause();
      return;
    }
    if (k === K.LSK) {
      this.pause();
      return;
    }
    if (k !== K.OK) return;
    const r = this.r;
    const i = this.at(this.curRow, this.curCol);
    if (!this.isSpecial(this.curRow, this.curCol)) {
      if (r.jewel[i] === 0) return;
      if (this.hammerMode === 0) {
        this.sndPlay(2);
        r.state = 3;
        this.selected = 1;
        return;
      }
      r.matched.fill(0);
      r.matched[i] = 1;
      r.anim[i] = (r.jewel[i] * 10 + 1) & 0xff;
      r.cellState[i] = 2;
      this.clearMatched();
      this.tickN = 0;
      this.useHammer();
    } else {
      if (r.jewel[i] === 0 || this.hammerMode === 0) return;
      r.matched.fill(0);
      r.matched[i] = 1;
      r.anim[i] = (r.jewel[i] * 10 + 1) & 0xff;
      this.clearMatched();
      this.tickN = 0;
      this.useHammer();
    }
    this.hammerMode = 0;
    this.sndPlay(5);
    this.setState(7);
  }

  private pause() {
    this.g68 = 0;
    this.animN = 0;
    this.pauseSel = 0;
    this.frozen = 1;
    this.setState(0x13);
  }

  /** 0xF9630: state 3, a jewel picked: a direction swaps it with a playable neighbour */
  selectedKey(k: number) {
    let dr = 0, dc = 0;
    if (k === K.BACK || k === K.OK) {
      this.selected = 0;
      this.swapDir = 0;
      this.animN = 0;
      this.r.state = 2;
      return;
    }
    if (k === K.LEFT) dc = -1;
    else if (k === K.RIGHT) dc = 1;
    else if (k === K.UP) dr = -1;
    else if (k === K.DOWN) dr = 1;
    else return;
    if (!this.playable(this.curRow + dr, this.curCol + dc)) return;
    this.selCol = this.curCol + dc;
    this.selRow = this.curRow + dr;
    this.r.state = 4;
    this.swapDir = k;
  }

  /** 0xF9424: the pause panel's keys (g68 1 its menu, 3 restart?, 4 quit?) */
  pauseKey(k: number) {
    switch (k) {
      case K.BACK:
      case K.RSK:
        if (this.g68 !== 1) {
          if (this.g68 === 3 || this.g68 === 4) this.g68 = 1;
          return;
        }
        this.g68 = 2;
        return;
      case K.UP:
        if (this.g68 === 1) this.pauseSel = this.pauseSel > 0 ? this.pauseSel - 1 : 3;
        return;
      case K.DOWN:
        if (this.g68 === 1) this.pauseSel = this.pauseSel < 3 ? this.pauseSel + 1 : 0;
        return;
      case K.OK:
      case K.LSK:
        if (k === K.OK && this.g68 === 1) {
          if (this.pauseSel === 0) this.g68 = 2;
          else if (this.pauseSel === 1) this.r.soundOn = this.r.soundOn !== 1 ? 1 : 0;
          else if (this.pauseSel === 2) this.g68 = 3;
          else if (this.pauseSel === 3) this.g68 = 4;
          return;
        }
        if (this.g68 === 3) this.g68 = 5;
        else if (this.g68 === 4) this.g68 = 6;
    }
  }

  /** 0xF7558: one tick of play, by state */
  playUpdate() {
    const r = this.r;
    const up6 = this.animN + 6, down6 = this.animN - 6;
    switch (r.state) {
      case 1:   // 0xF726C: the level starts
        this.noTick2 = 1;
        this.frozen = 0;
        this.levelInit(this.level);
        return;
      case 2: { // waiting for the player: the time runs out by 10 every 140 ticks; a hint after 80
        if (this.waitTicks2(0x8c)) {
          this.timeLeft -= 10;
          if (this.timeLeft < 1) {
            this.tickN = 0;
            this.animN = 0;
            this.g68 = 0;
            this.sndPlay(3);
            this.setState(0x12);
            return;
          }
          this.tick2 = 0;
        }
        this.noTick2 = 0;
        if (!this.waitTicks(0x50)) return;
        r.tmp6.fill(0);
        this.animN = this.findHint();
        if (this.animN === -1) {
          this.tickN = 0;
          return;
        }
        this.sndPlay(2);
        this.setState(0x10);
        return;
      }
      case 4:   // the swap slides 3 px a tick
        this.noTick2 = 0;
        if (this.animN + 3 < 0xe) {
          this.animN += 3;
          return;
        }
        this.animN = 0xe;
        this.setState(6);
        return;
      case 5:   // and back
        this.noTick2 = 0;
        if (this.animN - 3 > 0) {
          this.animN -= 3;
          return;
        }
        this.animN = 0;
        this.setState(2);
        return;
      case 6:
        this.noTick2 = 0;
        if (this.findMatches(1)) {
          this.timeLeft = Math.min(0x168, this.timeLeft + 4);
          this.setState(7);
          r.jewel.set(r.newJ);
          this.clearMatched();
          this.sndPlay(1);
          this.tickN = 0;
          return;
        }
        if (r.jewel[this.at(this.selRow, this.selCol)] === 0) {
          r.jewel.set(r.newJ);
          r.matched.fill(0);
          r.matched[this.at(this.curRow, this.curCol)] = 1;
          this.clearMatched();
          this.tickN = 0;
          this.setState(7);
        } else this.setState(5);
        return;
      case 7:   // the matched jewels flash for 5 ticks
        this.noTick2 = 0;
        if (!this.waitTicks(5)) return;
        r.matched.fill(0);
        r.newJ.set(r.jewel);
        this.animN = 0;
        this.swapDir = 0;
        this.setState(8);
        return;
      case 8:
        this.noTick2 = 0;
        if (!this.fallStep()) {
          this.animN = 0;
          this.setState(10);
          r.matched.fill(0);
          return;
        }
        this.animN = 9;
        this.setState(9);
        return;
      case 9:   // a row's fall drawn 9 and 4 px above its end
        this.noTick2 = 0;
        if (this.animN - 5 > 0) {
          this.animN -= 5;
          return;
        }
        this.animN = 0;
        r.jewel.set(r.newJ);
        r.matched.fill(0);
        this.setState(8);
        return;
      case 10:
        this.noTick2 = 0;
        if (!this.findMatches(0)) {
          this.selected = 0;
          this.setState(0xc);
          return;
        }
        this.setState(7);
        this.clearMatched();
        this.sndPlay(1);
        this.tickN = 0;
        return;
      case 0xb: // the board comes in from the bottom, a row every 2 ticks
        this.noTick2 = 1;
        if (!this.waitTicks(2)) return;
        this.animN--;
        if (this.animN >= 0) r.newJ.set(r.jewel.subarray(this.animN * 8, 64), this.animN * 8);
        else {
          // a level begun again from the pause panel comes here with animN 0 (0xF78D6 clears it
          // after 0xF7300): the firmware's memmove(newJ - 8, jewel - 8, 72) reaches the arrays
          // in front of both, cellState's last row onto matched's, and the whole board shows at once
          const n = -this.animN * 8;
          r.matched.set(r.cellState.subarray(64 - n), 64 - n);
          r.newJ.set(r.jewel);
        }
        this.tickN = 0;
        this.sndPlay(2);
        if (this.animN < 1) {
          this.animN = 0;
          this.g68 = this.g4c === 0x11 ? 1 : 0;
          this.setState(0xe);
          this.tickN = 0;
        }
        return;
      case 0xc:
        this.noTick2 = 0;
        if (this.levelCleared()) {
          this.animN = 0;
          this.g68 = 0;
          // 0x190E20, 0x190E50: every playable cell sparkles
          for (let i = 0; i < 64; i++) if (this.playable(i >> 3, i & 7)) r.matched[i] = 1;
          for (let i = 0; i < 64; i++) if (r.matched[i]) r.anim[i] = (r.jewel[i] * 10 + 1) & 0xff;
          r.jewel.set(r.newJ);
          this.clearMatched();
          this.setState(0xd);
          this.tickN = 0;
          return;
        }
        r.tmp6.fill(0);
        if (this.findHint() === -1) {
          this.setState(0x11);
          this.sndPlay(5);
          this.tickN = 0;
          this.animN = 0;
          this.g68 = 0;
          return;
        }
        this.setState(2);
        this.sndPlay(2);
        this.tickN = 0;
        return;
      case 0xd: // LEVEL n CLEAR! / PRESS [OK] KEY
        this.noTick2 = 1;
        if (this.g68 === 0) {
          if (!this.waitTicks(5)) return;
          this.animN = 0;
          this.g68 = 1;
          this.sndPlay(0);
          return;
        }
        if (this.g68 === 1) {
          this.animN = this.animN < 0x12 ? up6 : 0x12;
          return;
        }
        if (this.animN > 0) {
          this.animN = down6;
          return;
        }
        this.g68 = 0;
        this.animN = 0;
        this.tickN = 0;
        // 0xE057C
        this.level++;
        if (this.level > 0x31) {
          this.sndLoop(4);
          this.setState(0xf);
          return;
        }
        this.writeSave();
        this.levelInit(this.level);
        this.setState(0xb);
        return;
      case 0xe: // LEVEL n START!
        this.noTick2 = 1;
        if (this.g68 === 0) {
          if (this.animN < 0x12) {
            this.animN = up6;
            return;
          }
          this.animN = 0x12;
          if (this.waitTicks(0xf)) this.g68 = 1;
          return;
        }
        if (this.animN > 0) {
          this.animN = down6;
          return;
        }
        this.g68 = 0;
        this.animN = 0;
        this.tickN = 0;
        if (this.findHint() === -1) {
          this.setState(0x11);
          this.sndPlay(5);
          return;
        }
        this.tick2 = 0;
        this.animN = 0;
        this.setState(2);
        return;
      case 0xf: // the end of the fiftieth level
        this.noTick2 = 1;
        if (this.g68 === 0) {
          this.animN = this.animN > 0x59 ? 0x5a : this.animN + 0x1e;
          return;
        }
        if (this.animN > 0) {
          this.animN -= 0x1e;
          return;
        }
        this.g68 = 0;
        this.animN = 0;
        this.backToMenu();
        return;
      case 0x10: // the hint flashes for 5 ticks
        this.noTick2 = 0;
        if (!this.waitTicks(5)) return;
        this.tickN = 0;
        this.animN = 0;
        this.setState(2);
        return;
      case 0x11: // no move left: a new board after 5 ticks
        this.noTick2 = 0;
        if (this.g68 === 0) {
          if (this.waitTicks(5)) {
            this.g68 = 1;
            this.animN = 0;
          }
          return;
        }
        this.animN = 0;
        this.g68 = 0;
        this.levelRestart();
        this.tickN = 0;
        this.setState(0xb);
        return;
      case 0x12: // -= GAME OVER =- / RETRY?
        this.noTick2 = 0;
        if (this.g68 === 0) {
          this.animN = this.animN < 0x12 ? up6 : 0x12;
          return;
        }
        if (this.g68 === 1) {
          if (this.animN < 1) {
            this.g68 = 0;
            this.animN = 0;
            this.tickN = 0;
            this.tick2 = 0;
            this.noTick2 = 1;
            this.levelInit(this.level);
            return;
          }
          this.noTick2 = 0;
          this.animN = down6;
          return;
        }
        if (this.animN > 0) {
          this.animN = down6;
          return;
        }
        this.g68 = 0;
        this.animN = 0;
        this.backToMenu();
        return;
      case 0x13: { // paused
        if (this.g68 === 0) {
          if (this.animN > 0x3b) {
            this.animN = 0x3c;
            this.g68 = 1;
            return;
          }
          this.animN += 0x14;
          return;
        }
        if (this.g68 !== 2 && this.g68 !== 5 && this.g68 !== 6) return;
        if (this.animN > 0) {
          this.animN -= 0x14;
          return;
        }
        this.frozen = 0;
        const level = this.level;
        if (this.g68 === 2) this.setState(2);
        else if (this.g68 === 5) {
          this.g68 = 0;
          this.animN = 0;
          this.tickN = 0;
          this.tick2 = 0;
          this.noTick2 = 1;
          this.levelInit(level);
        } else if (this.g68 === 6) {
          this.g68 = 0;
          this.animN = 0;
          this.backToMenu();
        }
        this.g68 = 0;
        this.animN = 0;
        return;
      }
    }
  }

  // ------------------------------------------------------------ play drawing, 0xF78E8

  playDraw() {
    const st = this.r.state;
    switch (st) {
      case 2:
      case 3:
        this.drawBorder();
        this.drawBoard();
        this.drawJewels();
        this.drawStones();
        this.drawCursor();
        break;
      case 4:
      case 5:
        this.drawBorder();
        this.drawBoard();
        this.drawSwap();
        this.drawStones();
        this.drawCursor();
        break;
      case 7:
      case 8:
      case 9:
      case 0x10:
        this.drawBorder();
        this.drawBoard();
        this.drawFlash();
        this.drawStones();
        this.drawCursor();
        break;
      case 0xb:
        this.drawBorder();
        this.drawBoard();
        this.drawNew();
        this.drawStones();
        break;
      case 0xd:
        this.drawBorder();
        this.drawBoard();
        if (this.g68 !== 0) this.drawLevelClear();
        else {
          this.drawFlash();
          this.drawStones();
        }
        break;
      case 0xe:
        this.drawBorder();
        this.drawBoard();
        this.drawJewels();
        this.drawStones();
        if (this.g4c !== 0x11) this.drawLevelStart();
        break;
      case 0xf:
        this.gfx.clear();
        this.drawCongratulation();
        break;
      case 0x11:
        this.drawBorder();
        this.drawBoard();
        if (this.g68 === 0) {
          this.drawFlash();
          this.drawStones();
        }
        this.drawCursor();
        break;
      case 0x12:
        this.drawBorder();
        this.drawBoard();
        this.drawGameOver();
        break;
      case 0x13:
        this.drawBorder();
        this.drawBoard();
        this.drawJewels();
        this.drawStones();
        this.drawPause();
        break;
    }
    if (st !== 0x13) this.drawSparkles();
  }

  /** 0xC9664: a cell's tile (0 green: no cell, 1 brown, 2 gold, 3 and 4 the stones) */
  private tile(n: number, x: number, y: number) {
    if (n >>> 0 < 5) this.gfx.spr(CELL[n], x, y);
  }

  /** 0xC95A0: green tiles round the edge */
  drawBorder() {
    for (let y = 0; y < 0x73; y += 0xe) {
      this.tile(0, 0, y);
      this.tile(0, 0x72, y);
    }
    for (let x = 0; x < 0x80; x += 0xe) {
      this.tile(0, x, 0);
      this.tile(0, x, 0x72);
    }
  }

  /** 0xC95DC: the cells (stones drawn as normal cells here), then the frame (0xC9B1C) */
  drawBoard() {
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        const s = this.cellStateAt(row, c);
        this.tile(s < 3 ? s : 1, c * 0xe + 8, row * 0xe + 8);
      }
    const g = this.gfx;
    for (let x = 9; x < 0x77; x += 0x14) {
      g.spr(SPR.frameTop[0], x, 0);
      g.spr(SPR.frameTop[1], x + 10, 0);
      g.spr(SPR.frameTop[0], x, 0x77);
      g.spr(SPR.frameTop[1], x + 10, 0x77);
    }
    for (let y = 9; y < 0x78; y += 0x14) {
      g.spr(SPR.frameSide, 0, y);
      g.spr(SPR.frameSide, 0x80, y, true);
    }
    g.spr(SPR.cornerTop, 0, 0);
    g.spr(SPR.cornerTop, 0x80, 0, true);
    g.spr(SPR.cornerBottom, 0, 0x77);
    g.spr(SPR.cornerBottom, 0x80, 0x77, true);
    this.drawTimeBar();
  }

  /** 0xC9F1C: the hammers, then the red arrow with the gold one over it up to timeLeft / 10 */
  drawTimeBar() {
    const g = this.gfx;
    for (let i = 0; i < this.hammers; i++) g.spr(SPR.hammer, i * 3 + 1, 0);
    g.spr(SPR.barRed, 0x5a, 0);
    if (this.timeLeft > 0) {
      g.clip(0x5a, 0, 0x5a + Math.trunc(this.timeLeft / 10), 8);
      g.spr(SPR.barGold, 0x5a, 0);
      g.unclip();
    }
  }

  /** 0xC9C28: the stones over everything on their cells */
  drawStones() {
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        const s = this.cellStateAt(row, c);
        if (s > 2) this.tile(s, c * 0xe + 8, row * 0xe + 8);
      }
  }

  /** 0xC9CA4: a jewel (pale: the picked or flashing one) */
  private jewelSpr(j: number, x: number, y: number, pale: number) {
    if (j - 1 >>> 0 > 5) return;
    this.gfx.spr((pale ? JEWEL_PALE : JEWEL)[j - 1], x + 1, y);
  }

  /** 0xC9CD4 */
  drawJewels() {
    const J = this.r.jewel;
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        const j = J[row * 8 + c];
        if (j) this.jewelSpr(j, c * 0xe + 9, row * 0xe + 8, 0);
      }
    if (this.selected !== 0)
      this.jewelSpr(J[this.curRow * 8 + this.curCol], this.curCol * 0xe + 9, this.curRow * 0xe + 8, 1);
  }

  /** 0xC9E30: newJ (the rows come in) */
  drawNew() {
    const N = this.r.newJ;
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) if (N[row * 8 + c]) this.jewelSpr(N[row * 8 + c], c * 0xe + 9, row * 0xe + 8, 0);
  }

  /** 0xC9E68: the two swapping jewels offset by animN */
  drawSwap() {
    const J = this.r.jewel;
    const d = this.swapDir, n = this.animN;
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        const j = J[row * 8 + c];
        if (!j) continue;
        let x = c * 0xe, y = row * 0xe + 8;
        if (row === this.curRow && c === this.curCol) {
          if (d === K.LEFT) x -= n;
          else if (d === K.RIGHT) x += n;
          else if (d === K.UP) y = row * 0xe - n + 8;
          else if (d === K.DOWN) y = row * 0xe + n + 8;
          else continue;
        } else if (row === this.selRow && c === this.selCol) {
          if (d === K.LEFT) x += n;
          else if (d === K.RIGHT) x -= n;
          else if (d === K.UP) y = row * 0xe + n + 8;
          else if (d === K.DOWN) y = row * 0xe - n + 8;
          else continue;
        }
        this.jewelSpr(j, x + 9, y, 0);
      }
  }

  /** 0xC9D34: flashing (states 7, 8, 0x10, 0x11, 0xD) and falling (9) */
  drawFlash() {
    const r = this.r;
    const st = r.state, odd = (this.tickN & 0x80000001) === 1;
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        const i = row * 8 + c;
        const x = c * 0xe + 9;
        if (st === 0x10) {
          const j = r.jewel[i];
          this.jewelSpr(j, x, row * 0xe + 8, odd && i === this.animN ? 1 : 0);
        } else if (st === 9) {
          const j = r.newJ[i];
          if (j) this.jewelSpr(j, x, (r.matched[i] ? row * 0xe - this.animN : row * 0xe) + 8, 0);
        } else if (st === 0x11) {
          const j = r.jewel[i];
          if (j) this.jewelSpr(j, x, row * 0xe + 8, odd ? 1 : 0);
        } else if (odd) {
          const j = r.jewel[i];
          if (j) this.jewelSpr(j, x, row * 0xe + 8, 0);
        } else {
          const j = r.newJ[i];
          if (j) this.jewelSpr(j, x, row * 0xe + 8, r.matched[i] === 1 ? 1 : 0);
        }
      }
  }

  /** 0xC96C4: the hand (or the hammer), a frame each tick % 3 */
  drawCursor() {
    const f = this.tickN % 3;
    if (this.hammerMode === 0) this.gfx.spr(SPR.hand[f], this.curCol * 0xe + 0xf, this.curRow * 0xe + 0xf);
    else this.gfx.spr(SPR.hammerHand[f], this.curCol * 0xe + 0x16, this.curRow * 0xe + 0xb);
  }

  /** 0xC9C20 / 0xC9BB8 / 0xC9C64: the sparkles of matched cells, eight round each, three sizes in
   *  turn, one a tick */
  drawSparkles() {
    const A = this.r.anim;
    for (let row = 0; row < 8; row++)
      for (let c = 0; c < 8; c++) {
        let v = A[row * 8 + c];
        if (!v) continue;
        const kind = Math.trunc(v / 10), size = v % 10;
        if (kind - 1 >>> 0 < 6 && size > 0 && size < 4) {
          const spr = SPARKLE[(kind - 1) * 3 + size - 1];
          const d = size * 3 + 2, x = c * 0xe + 0xf, y = row * 0xe + 0xf;
          for (let a = 0; a < 3; a++)
            for (let b = 0; b < 3; b++) if (a !== 1 || b !== 1) this.gfx.spr(spr, d * (a - 1) + x, d * (b - 1) + y);
        }
        v++;
        if (v % 10 > 3) v = 0;
        A[row * 8 + c] = v & 0xff;
      }
  }

  /** 0xC9AD0 */
  drawLevelStart() {
    const y = this.banner(this.animN);
    if (this.animN > 0x11) this.gfx.text(`LEVEL ${this.level + 1} START!`, 0x40, y + 5, BLACK, 1);
  }

  /** 0xC9740 */
  drawLevelClear() {
    const g = this.gfx;
    const y = this.banner(this.animN);
    if (this.animN <= 0x11) return;
    if (this.level < 0x31) {
      g.text('PRESS [OK] KEY', 0x40, y + 10, BLACK, 1);
      g.text(`LEVEL ${this.level + 1} CLEAR!`, 0x40, y, BLACK, 1);
    } else {
      g.text('CONGRATULATION!', 0x40, y, BLACK, 1);
      g.text('PRESS [OK] KEY', 0x40, y + 10, BLACK, 1);
    }
  }

  /** 0xC97EC */
  drawCongratulation() {
    const g = this.gfx;
    const y = this.banner(this.animN);
    if (this.animN <= 0x59) return;
    g.text('CONGRATULATION!', 0x40, y + 0x14, BLACK, 1);
    g.text('YOU ARE LORD OF', 0x40, y + 0x28, BLACK, 1);
    g.text('SUPER JEWEL QUEST!', 0x40, y + 0x32, BLACK, 1);
  }

  /** 0xC9A70 */
  drawGameOver() {
    const g = this.gfx;
    const y = this.banner(this.animN);
    if (this.animN <= 0x11) return;
    g.text('-= GAME OVER =-', 0x40, y, BLACK, 1);
    g.text('RETRY?', 0x40, y + 10, BLACK, 1);
    this.yesNoKeys();
  }

  /** 0xC987C */
  drawPause() {
    const g = this.gfx;
    const y = this.banner(this.animN);
    if (this.animN <= 0x3b) return;
    if (this.g68 === 1) {
      g.text('-=PAUSED=-', 0x40, y, BLACK, 1);
      g.text(`Level ${this.level + 1}`, 0x40, y + 10, BLACK, 1);
      g.text('RESUME GAME', 0x40, y + 0x16, BLACK, 1);
      g.text(this.r.soundOn === 0 ? 'SOUND OFF' : 'SOUND ON', 0x40, y + 0x20, BLACK, 1);
      g.text('RESTART GAME', 0x40, y + 0x2a, BLACK, 1);
      g.text('MAIN MENU', 0x40, y + 0x34, BLACK, 1);
      g.spr(SPR.arrow, 8, this.pauseSel * 10 + y + 0x17);
      g.spr(SPR.arrow, 0x78, this.pauseSel * 10 + y + 0x17, true);
    } else if (this.g68 === 3) {
      g.text('WOULD YOU LIKE', 0x40, y + 0x16, BLACK, 1);
      g.text('RESTART THE LEVEL?', 0x40, y + 0x20, BLACK, 1);
      this.yesNoKeys();
    } else if (this.g68 === 4) {
      g.text('ARE YOU SURE', 0x40, y + 0x16, BLACK, 1);
      g.text('YOU WANT TO QUIT?', 0x40, y + 0x20, BLACK, 1);
      this.yesNoKeys();
    }
  }
}
