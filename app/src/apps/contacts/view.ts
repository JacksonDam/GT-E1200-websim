import { W, H, type Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { Font, text, width } from '../../gfx/text';
import { phone, type Screen } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C, softKeys } from '../../mmi/ui';
import { icon, K, scrollThumb, tabArrows } from '../../mmi/chrome';
import type { Contact } from '../../model/stores';
import { IMG, numberIcon } from './list';
import { orderByType } from './book';

/** The name field's icon (a card; contacts-view/01-view, whereimg). */
export const CARD = 'cla/25b4dc';

/** A view's field: an icon and a label over the value (two 19-px lines). */
interface Field {
  icon: string;
  label: string;
  value: string;
}

const Y0 = 17, FIELD = 38;

/**
 * A contact's view (OK or View on the Contact list; contacts-view): the name as the title, with
 * the tabbed screens' arrows; the fields, each two lines (38 rows from y 17): its icon at (2,
 * top + 2), its label in regular 16 px at (20, top + 1), its value in bold 16 px at (20, top +
 * 20); the focused one white with black text. A SIM contact has Name and Number (the SIM's icon).
 * Up and down move between the fields and wrap; left and right show the previous and next
 * contact in the list's order, round the ends, with the first field focused. Options / Back.
 */
export class ContactView implements Screen {
  /** the view 130.0 ms after OK (contacts-view open); a field 7.7 ms after its key (move); the
   *  next contact 10.0 ms (next); on top again 18.7 ms after Exit closes the form (contacts-edit
   *  exit) */
  lag = { enter: 130.0, update: 7.7, resume: 18.7 };
  sel = 0;
  /** the first 19-px line shown (a view taller than the screen) */
  topLine = 0;
  /** an own number's view (the plain mobile icon for its number) */
  own = false;
  /** the list it was opened from */
  /** (not `owner`: the text editor's blink takes a screen with an owner for its host's helper) */
  from!: import('./list').ContactList;

  constructor(public list: Contact[], public index: number, public hooks: {
    options?: (v: ContactView) => void;
    /** the contact shown when it closes (the list then highlights it: contacts-view/20-back) */
    left?: (c: Contact) => void;
  } = {}) {}

  get contact(): Contact {
    return this.list[this.index];
  }

  fields(): Field[] {
    const c = this.contact;
    const out: Field[] = [{ icon: CARD, label: str(81), value: c.name }];
    // a phone contact's numbers by type, the default (the first saved) starred (wave 3B:
    // refs/hle/cross-log-create view)
    (c.storage === 'sim' ? c.numbers : orderByType(c.numbers)).forEach((n) =>
      out.push(c.storage === 'sim' ? { icon: this.own ? IMG.own : IMG.sim, label: str(86), value: n.number }
        : { icon: numberIcon(n.type, n === c.numbers[0]), label: typeName(n.type), value: n.number }));
    // a phone contact's own ringtone after its numbers (wave 3B: refs/hle/cross-ringtone view)
    if (c.ringtone) out.push({ icon: 'cla/25bca4', label: str(544), value: c.ringtone });
    return out;
  }

  leave() {
    this.hooks.left?.(this.contact);
  }

  paint(g: Gfx) {
    g.fill(0, 0, W, H, C.menuBg);
    const t = this.contact.name;
    text(g, Font.F16B, t, (W - width(Font.F16B, t)) >> 1, 0, C.text);
    // the arrows only when there is another contact to go to (contacts-create/24-view: one)
    if (this.list.length > 1) tabArrows(g);
    g.hline(0, 16, W, C.menuLine);
    // taller than the screen (three fields and more): the view scrolls a 19-px line at a time as
    // little as keeps the focused field in it, rows 125 wide beside a thumb at x 126 (wave 3B:
    // refs/hle/cross-log-create view, view-down2: 79 rows for six lines, 16 rows down at one)
    const fields = this.fields(), lines = 2 * fields.length, scroll = lines > 5, rowW = scroll ? 125 : W;
    g.clip(0, Y0, W, 5 * 19);
    fields.forEach((f, i) => {
      const top = Y0 + FIELD * i - 19 * this.topLine, on = i === this.sel, col = on ? C.hiText : C.text;
      if (on) g.fill(0, top, rowW, FIELD, C.hi);
      icon(g, f.icon, 2, top + 2);
      // a label clipped before x (row width - 5), as the forms', or (row width - 2) focused (Polish
      // "Dzwonek kontakt", "Dzwonek kontaktu" to x 122: refs/hle-pl/cross-ringtone/08-view, 09)
      g.clip(0, Y0, rowW - (on ? 2 : 5), 5 * 19);
      text(g, Font.F16, f.label, 20, top + 1, col);
      g.clip(0, Y0, W, 5 * 19);
      text(g, Font.F16B, f.value, 20, top + 20, col);
    });
    g.unclip();
    if (scroll) scrollThumb(g, this.topLine, 5, lines, Y0, 95, K.thumb, 126);
    g.hline(0, 112, W, C.menuLine);
    softKeys(g, sstr(5), sstr(1));
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how !== 'down') return;
    const n = this.fields().length, m = this.list.length;
    switch (k) {
      case 'up':
      case 'down':
        this.sel = (this.sel + (k === 'down' ? 1 : n - 1)) % n;
        if (2 * this.sel < this.topLine) this.topLine = 2 * this.sel;
        if (2 * this.sel + 2 > this.topLine + 5) this.topLine = 2 * this.sel + 2 - 5;
        phone.invalidate();
        break;
      case 'left':
      case 'right':
        this.index = (this.index + (k === 'right' ? 1 : m - 1)) % m;
        this.sel = 0;
        this.topLine = 0;
        phone.invalidate(10.0);
        break;
      case 'lsk':
        this.hooks.options?.(this);
        break;
      case 'rsk':
        phone.pop(this);
        break;
      case 'end':
        phone.home();
        break;
    }
  }
}

/** a phone number's type as a label: Mobile, Telephone, Fax, Etc. */
export function typeName(t: string): string {
  return str(t === 'mobile' ? 144 : t === 'telephone' ? 729 : t === 'fax' ? 142 : 700);
}
