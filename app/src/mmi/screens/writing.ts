import { W, type Gfx } from '../../gfx/fb';
import { str, sstr, type Lang } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone } from '../phone';
import { after } from '../../system/clock';
import { C, softKeys } from '../ui';
import { K } from '../chrome';
import { dimBelow, POPUP_KEY } from './popup';
import { ListScreen } from './list';
import { OptionsPopup, type Option } from './options';
import { SymbolPicker } from './symbols';
import type { EditorHost } from './editor';
import type { Case } from '../../text/editor';

/**
 * The editor's writing options (text-options): Input method and Writing language, as a list
 * titled "Writing options" (from the editor's Options) or as an options popup with that title
 * (`*` held). Choosing a method or a language returns to the editor at once.
 */

/** The writing languages' names: the firmware's language table (cla 0x26D07E "English",
 *  0x26D62E "Polski"); they are not in the text tables. */
export const LANG_NAMES: Record<Lang, string> = { en: 'English', pl: 'Polski' };
const LANGS: Lang[] = ['en', 'pl'];

/** The input methods in the list's order (text-options input-method: T9 Abc, T9 ABC, T9 abc,
 *  Abc, ABC, abc, Numeric, Symbols) */
const METHODS: Array<{ s: number; t9?: boolean; kase?: Case; num?: boolean; sym?: boolean }> = [
  { s: 414, t9: true, kase: 'Ab' },
  { s: 412, t9: true, kase: 'AB' },
  { s: 413, t9: true, kase: 'ab' },
  { s: 410, t9: false, kase: 'Ab' },
  { s: 407, t9: false, kase: 'AB' },
  { s: 408, t9: false, kase: 'ab' },
  { s: 409, num: true },
  { s: 411, sym: true },
];

function currentMethod(ed: EditorHost['ed']): number {
  if (ed.num) return 6;
  return METHODS.findIndex((m) => !m.num && !m.sym && m.t9 === ed.t9 && m.kase === ed.mode);
}

/** the list of input methods, on the one in use; choosing returns to the editor */
export function inputMethods(owner: EditorHost): ListScreen {
  // the editor comes back at once (text-options pl-abc: the cursor's blink from the key)
  const l = new ListScreen(str(579), METHODS.map((m) => str(m.s)), (i) => {
    const m = METHODS[i];
    backTo(owner);
    const ed = owner.ed;
    ed.commit();
    if (m.sym) {
      phone.push(new SymbolPicker(owner));
      return;
    }
    ed.setMode(m.t9 ?? ed.t9, m.kase ?? 'Ab', !!m.num);
  });
  l.sel = Math.max(0, currentMethod(owner.ed));
  if (l.sel >= 5) l.topRow = l.sel - 4;
  return l;
}

/** the writing languages, on the one in use */
export function languages(owner: EditorHost): ListScreen {
  // the editor comes back 158.5 ms after the key (text-options polski frames): the choice is
  // stored first
  const l = new ListScreen(str(588), LANGS.map((g) => LANG_NAMES[g]), (i) => {
    after(154, () => {
      backTo(owner);
      owner.ed.setLang(LANGS[i]);
    });
  });
  l.sel = LANGS.indexOf(owner.ed.lang);
  return l;
}

/** "Writing options" as a list (the editor's Options > Writing options) */
export function writingList(owner: EditorHost): ListScreen {
  // Back from a choice's list returns here (text-options back-writing)
  return new ListScreen(str(317), [str(579), str(588)], (i) =>
    phone.push(i === 0 ? inputMethods(owner) : languages(owner)));
}

/** a choice made: back to the editor, whatever was opened over it */
function backTo(owner: EditorHost) {
  while (phone.stack.length > 1 && phone.top !== owner) phone.pop();
}

/**
 * "Writing options" as an options popup with a title band (`*` held; text-options held-star):
 * a white row, then the band (19 rows, 0x9536) with the title in regular 16 px black, centred,
 * a row below its top; then the rows of the options popup, their text at the row's top (one
 * row higher than in the plain popup), and the soft keys.
 */
export class TitledOptions extends OptionsPopup {
  constructor(public title: string, items: Option[], select: (path: number[]) => void) {
    super(items, select);
  }

  paint(g: Gfx) {
    dimBelow(g, this);
    const shown = Math.min(5, this.rows.length);
    const top = 111 - 18 * shown;               // the first row's top - 1, as in OptionsPopup
    g.fill(0, top - 19, W, 1, C.white);
    g.fill(0, top - 18, W, 19, 0x9536);
    // centred, rounding right (an odd gap puts the extra column on the left)
    text(g, Font.F16, this.title, (W + 1 - width(Font.F16, this.title)) >> 1, top - 17, C.black);
    g.fill(0, top + 1, W, 111 - top, C.white);
    g.hline(0, 112, W, C.popupLine);
    g.fill(0, 113, W, 15, C.white);
    for (let k = 0; k < shown; k++) {
      const i = this.topRow + k, y = top + 1 + 18 * k, r = this.rows[i];
      const on = i === this.sel;
      if (on) g.fill(0, y, W, 18, K.optOn);
      const col = on ? C.white : C.black;
      // the number a row down as in the plain popup, the text at the row's top
      text(g, Font.F16, String(i + 1), 5, y + 1, col);
      text(g, Font.F16B, r.text, 18, y, col);
    }
    softKeys(g, sstr(7), sstr(1), POPUP_KEY);
  }
}

export function writingPopup(owner: EditorHost): TitledOptions {
  const p: TitledOptions = new TitledOptions(str(317), [{ text: str(579) }, { text: str(588) }], (path) => {
    phone.pop(p);
    phone.push(path[0] === 0 ? inputMethods(owner) : languages(owner));
  });
  return p;
}
