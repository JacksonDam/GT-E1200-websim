import { W, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { after } from '../../system/clock';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, softKeys } from '../../mmi/ui';
import { Marquee } from '../../mmi/chrome';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup, dimBelow } from '../../mmi/screens/popup';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { writingList } from '../../mmi/screens/writing';
import { TextInput, drawBadge, badgeOf, type EditorHost } from '../../mmi/screens/editor';
import { drawText, TEXT, type TextBox, type TextEditor, writingLang } from '../../text/editor';
import { sound } from '../../sound';
import { book, saved } from './book';
import { EmptyList } from './empty';

/**
 * Management > Multi-phonebook > Phonebook list (wave 3B; refs/hle/cross-phonebook): "No
 * phonebook" with Create, else the phonebooks' names (one row each, Options / Back; Options:
 * Create phonebook, Delete phonebook, Rename; OK as Create, the probe mp). A phonebook is named in
 * a popup laid out as Add word's: "Phonebook name" scrolling on the band between the characters
 * left (50) and the badge (Abc), Options / Cancel (Clear once typed); its Options: Save, Add
 * symbol, Writing options, Exit.
 *
 * Times (ms after the key): the popup 30.8 from the list's Create, 31.7 after Rename's move frame;
 * Save: "Saved" over the options 385.1, the list 710.9 after it; Rename's Save no popup, the list
 * 337.2; Delete phonebook (no question): "Deleted" over the options 380.6 after its move frame,
 * the list 708.6 after it.
 *
 * NOT BUILT: Manage contacts (it answers "Entry is empty" with no phone contact, the only case
 * captured), the groups' members and Set phonebook style's effect on the Contact list (the list
 * looked the same in the probe mp with SIM contacts only).
 */
export function phonebookList(): Screen {
  return book.phonebooks.length ? new Phonebooks() : emptyList();
}

function emptyList(): Screen {
  const e: EmptyList = new EmptyList(str(721), str(752), sstr(29), () => phone.push(new NamePopup(null, e)));
  return e;
}

class Phonebooks extends ListScreen {
  constructor() {
    super(str(721), book.phonebooks.slice(), undefined, { keys: [sstr(5), sstr(1)], mark: 'none' });
  }

  /** the names at x 2 (cross-phonebook/06-saved) */
  textBox(i: number): [number, number] {
    const [, area] = super.textBox(i);
    return [2, area + 17];
  }

  reload() {
    this.rows = book.phonebooks.map((t) => ({ text: t }));
    this.sel = Math.min(this.sel, Math.max(0, this.rows.length - 1));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && k === 'lsk') return this.options();
    if (how === 'down' && k === 'ok') return phone.push(new NamePopup(null, this));
    super.key(k, how);
  }

  private options() {
    const o: OptionsPopup = new OptionsPopup([746, 749, 97].map((i) => ({ text: str(i) })), ([i]) => {
      if (i === 0) {
        phone.pop(o);
        phone.push(new NamePopup(null, this));
      } else if (i === 2) {
        // over the options, which stay (cross-phonebook/08-rename: the list dimmed twice)
        const p = new NamePopup(this.sel, this, o);
        p.lag = { ...p.lag, enter: 31.7 };
        phone.push(p);
      } else {
        const at = this.sel;
        after(380.6 - 3.4, () => {
          book.phonebooks = book.phonebooks.filter((_, k) => k !== at);
          saved();
          const d = new Popup(ICON.info, [str(116)], 708.6 - 10.8, () => {
            phone.pop(o);
            if (book.phonebooks.length) {
              this.reload();
              phone.invalidate();
            } else phone.replace(this, emptyList());
          });
          d.lag = { enter: 0, update: 0 };
          phone.push(d);
          sound.play('info', { lag: 12.4 });
        });
      }
    });
    o.lag = { enter: 12.4, update: 3.4 };
    phone.push(o);
  }

}

/** the name's line in the popup (as Add word's: bold 16 px from (6, 92)) */
const NAME_BOX: TextBox = { font: Font.F16B, x: 6, y: 92, rows: 1, fit: 116, caret: 112, color: TEXT.color };
/** the title's room on the band, between the count and the badge */
const TITLE_X = 33, TITLE_W = 63;

class NamePopup implements EditorHost {
  overlay = true;
  input: TextInput;
  scroll = { first: 0 };
  title = str(776);
  lag = { enter: 30.8, update: 6.4 } as { enter: number; update: number; resume?: number };
  marquee = new Marquee();

  constructor(public index: number | null, public list: Screen, public over?: OptionsPopup) {
    // a name to rename goes on in lower case (cross-phonebook/08-rename: abc)
    this.input = new TextInput({ lang: writingLang(), max: 50, box: NAME_BOX, t9: false, kase: index === null ? 'Ab' : 'ab' }, this);
    if (index !== null) {
      const ed = this.input.ed;
      ed.chars = [...book.phonebooks[index]];
      ed.cursor = ed.chars.length;
    }
  }

  get ed(): TextEditor {
    return this.input.ed;
  }

  /** the whole panel: an options popup over it dims all of it again (cross-phonebook/05-opts) */
  region(): [number, number] {
    return [0, 128];
  }

  enter() {
    // the digit that chose Rename is not typed when it is let go here
    phone.swallowHeld();
    // the first blink 507.8 ms after the popup's frame (cross-phonebook create)
    this.input.startBlink(507.8 + this.lag.enter - this.lag.update);
    this.marquee.start(width(Font.F16B, this.title), TITLE_W, this.lag.enter - 6.3, () => phone.top === this);
  }

  resume() {
    this.input.restartBlink();
  }

  leave() {
    this.input.stopBlink();
    this.marquee.stop();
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
    g.clip(TITLE_X, 67, TITLE_W, 19);
    text(g, Font.F16B, this.title, TITLE_X + this.marquee.pos, 68, C.black);
    g.unclip();
    drawBadge(g, badgeOf(ed), 67);
    g.fill(0, 86, W, 26, C.white);
    g.fill(3, 91, 122, 18, C.black);
    drawText(g, ed, this.scroll, false);
    g.hline(0, 112, W, C.menuLine);
    g.fill(0, 113, W, 15, C.menuBg);
    softKeys(g, sstr(5), sstr(ed.empty ? 2 : 9));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (this.input.key(k, how) || how !== 'down') return;
    if (k === 'lsk') this.options();
    else if (k === 'rsk') phone.pop(this);
    else if (k === 'end') phone.home();
  }

  private options() {
    const o: OptionsPopup = new OptionsPopup([62, 576, 317, 283].map((i) => ({ text: str(i) })), ([i]) => {
      if (i === 0) return this.save(o);
      phone.pop(o);
      if (i === 1) phone.push(new SymbolPicker(this));
      else if (i === 2) phone.push(writingList(this));
      else phone.pop(this);
    });
    o.lag = { enter: 12.4, update: 3.4 };
    phone.push(o);
  }

  /** Save: a new phonebook "Saved" then the list; a renamed one straight back to the list. NOT
   *  ESTABLISHED: an empty name (nothing done) */
  private save(o: OptionsPopup) {
    this.ed.commit();
    const name = this.ed.text;
    if (!name) return;
    const back = () => {
      if (this.index === null) book.phonebooks = [...book.phonebooks, name];
      else book.phonebooks = book.phonebooks.map((b, k) => (k === this.index ? name : b));
      saved();
      const l = this.list instanceof Phonebooks ? this.list : new Phonebooks();
      l.reload();
      if (this.list !== l) {
        phone.pop(o);
        phone.pop(this);
        phone.replace(this.list, l);
      } else {
        phone.pop(o);
        phone.pop(this);
      }
      if (this.over) phone.pop(this.over);
    };
    if (this.index !== null) return after(337.2 - 3.4 - 11.3, back);
    after(385.1 - 3.4 - 12.4, () => {
      const p = new Popup(ICON.info, [str(69)], 710.9 + 4.6, back);
      phone.push(p);
      sound.play('info', { lag: 12.4 });
    });
  }
}
