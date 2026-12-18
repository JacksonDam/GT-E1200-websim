import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone } from '../phone';
import type { Key } from '../keys';
import { C, softKeys } from '../ui';
import { dimBelow } from './popup';
import { TextInput, drawBadge, badgeOf, type EditorHost } from './editor';
import { drawText, TEXT, type TextBox, type TextEditor } from '../../text/editor';

/** the word's line in the popup: bold 16 px 0xDF1B from (6, 92) (text-spell typed) */
const WORD_BOX: TextBox = { font: Font.F16B, x: 6, y: 92, rows: 1, fit: 116, caret: 112, color: TEXT.color };

/**
 * "Add word" (Spell, when T9 finds no word; text-spell), laid out as the password popup
 * (password.ts): the editor dimmed below; a white row 66; the 0x9536 band (rows 67-85) with the
 * characters left (bold 16 px white, centred on x 14), "Add word" (bold 16 px black, centred) and
 * the input badge (abc: multi-tap, T9 off); the black field x 3-124, rows 91-108, the word typed
 * in it as in an editor; soft keys Add / Back (Clear once typed).
 *
 * Add puts the word in the text in place of the word T9 was composing, as typed (lower case even
 * at a sentence's start), and gives it to T9, which puts it first for its keys from then on.
 */
export class AddWordPopup implements EditorHost {
  overlay = true;
  input: TextInput;
  scroll = { first: 0 };
  title = str(416);

  constructor(public owner: EditorHost, public add: (word: string) => void) {
    this.input = new TextInput({ lang: owner.ed.lang, max: 50, box: WORD_BOX, t9: false, kase: 'ab' }, this);
  }

  /** opening and typing: as the password popup's (not measured apart) */
  get lag() {
    return { enter: 21.7, update: 6.4 };
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  region(): [number, number] {
    return [66, 128];
  }

  enter() {
    this.input.startBlink();
  }

  resume() {
    this.input.restartBlink();
  }

  leave() {
    this.input.stopBlink();
  }

  restartBlink() {
    this.input.restartBlink();
  }

  paint(g: Gfx) {
    const ed = this.ed;
    dimBelow(g, this);
    g.fill(0, 66, W, 1, C.white);
    g.fill(0, 67, W, 19, 0x9536);
    const n = String(ed.left);
    text(g, Font.F16B, n, 14 - (width(Font.F16B, n) >> 1), 68, C.white);
    // a title too wide for x 33-95 starts at x 33, clipped before x 96 (Polish "Dodaj wyraz", 74:
    // refs/hle-pl/text-spell/02-add-word; whether it scrolls is NOT ESTABLISHED)
    const tw = width(Font.F16B, this.title);
    if (tw <= 63) text(g, Font.F16B, this.title, (W - tw) >> 1, 68, C.black);
    else {
      g.clip(33, 67, 63, 19);
      text(g, Font.F16B, this.title, 33, 68, C.black);
      g.unclip();
    }
    // the badge on the band (its box rows 70-80)
    drawBadge(g, badgeOf(ed), 67);
    g.fill(0, 86, W, 26, C.white);
    g.fill(3, 91, 122, 18, C.black);
    drawText(g, ed, this.scroll, false);
    // the soft keys as the editor's, on the background under a C.menuLine line (text-spell)
    g.hline(0, 112, W, C.menuLine);
    g.fill(0, 113, W, 15, C.menuBg);
    softKeys(g, sstr(22), sstr(ed.empty ? 1 : 9));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (this.input.key(k, how) || how !== 'down') return;
    if (k === 'lsk' || k === 'ok') {
      this.ed.commit();
      if (this.ed.empty) return;
      phone.pop(this);
      this.add(this.ed.text);
    } else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }
}
