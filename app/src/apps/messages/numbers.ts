import { W, type Gfx } from '../../gfx/fb';
import { sstr, str } from '../../gfx/res';
import { Font } from '../../gfx/text';
import { phone } from '../../mmi/phone';
import type { Key } from '../../mmi/keys';
import { C } from '../../mmi/ui';
import { fitText, icon, scrollThumb } from '../../mmi/chrome';
import { ListScreen, ROWS, ROW_H, ROW_Y } from '../../mmi/screens/list';
import { OptionsPopup } from '../../mmi/screens/options';
import { ICON, Popup } from '../../mmi/screens/popup';
import { stores, type Message, type NumberType } from '../../model/stores';
import { entry } from '../entry';
import { createMessage } from './compose';

/**
 * The numbers of a message: Add to Contacts and Cut address (refs/hle/msg-addcontact, msg-cut).
 */

/**
 * A list without numbers (msg-cut/01-cut, msg-addcontact/04-numtype): the text in bold 16 px at
 * x 2, or after a 15 x 15 icon at (2, row + 2) at x 19, a row below the row's top; otherwise as
 * the numbered list (the highlight, scrolling, wrap).
 */
export class PlainList extends ListScreen {
  constructor(title: string, items: string[], public icons: string[] = [], select?: (i: number) => void,
              keys: [string, string] = [sstr(7), sstr(1)]) {
    super(title, items, select, { keys });
  }

  paintRows(g: Gfx) {
    const n = this.rows.length, scroll = this.scrolls, rowW = scroll ? 125 : W;
    for (let k = 0; k < Math.min(ROWS, n); k++) {
      const i = this.topRow + k, y = ROW_Y + ROW_H * k, on = i === this.sel;
      if (on) g.fill(0, y, rowW, ROW_H, C.hi);
      const x = this.icons[i] ? 19 : 2;
      if (this.icons[i]) icon(g, this.icons[i], 2, y + 2);
      fitText(g, Font.F16B, this.rows[i].text, x, y + 1, rowW - 2 - x, on ? C.hiText : C.text, on ? this.marquee : undefined);
    }
    if (scroll) scrollThumb(g, this.topRow, ROWS, n);
  }

  /** digits do not choose rows here */
  key(k: Key, how: 'down' | 'up' | 'long') {
    if (k.length === 1 && k >= '0' && k <= '9') return;
    super.key(k, how);
  }
}

/** the number types with their icons (the Contacts app's: Mobile 144, Telephone 729, Fax 142,
 *  Etc. 700; msg-addcontact/04-numtype) */
const TYPES: Array<{ s: number; icon: string; type: NumberType }> = [
  { s: 144, icon: 'cla/25b564', type: 'mobile' },
  { s: 729, icon: 'cla/25b5ea', type: 'telephone' },
  { s: 142, icon: 'cla/25b734', type: 'fax' },
  { s: 700, icon: 'cla/25b7da', type: 'etc' },
];

/** Add to Contacts: "Type" (435) New / Update; New asks the number's type ("Type" again), then
 *  the Contacts app's editor takes over (apps/entry.ts createContact / updateContact); Update
 *  with no contacts:
 *  "Entry is empty" (764; msg-addcontact/02-update) */
export function addToContacts(number: string) {
  const l: ListScreen = new ListScreen(str(435), [str(631), str(110)], (i) => {
    if (i === 1) {
      if (!stores.contacts().length) phone.push(new Popup(ICON.alert, [str(764)]));
      else entry.updateContact?.(number);
      return;
    }
    // the number's "Type" list is the Contacts app's (entry.createContact, as the dialler's
    // Create contact opens it); until it is there, drawn here as captured
    if (entry.createContact) return entry.createContact(number);
    phone.push(new PlainList(str(435), TYPES.map((t) => str(t.s)), TYPES.map((t) => t.icon), () => undefined));
  });
  phone.push(l);
}

/** Cut address (100): the sender and every number in the text, one a row (bold at x 2);
 *  Options: Send message, Add to Contacts, Call, Paste (578) (msg-cut) */
export class CutAddress extends PlainList {
  constructor(public msg: Message) {
    super(str(100), cutNumbers(msg), [], undefined, [sstr(5), sstr(1)]);
    // 7.2 ms after the options' move (msg-cut frames cut)
    this.lag = { enter: 7.2, update: this.lag.update };
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    if (how === 'down' && (k === 'lsk' || k === 'ok')) {
      const n = this.items[this.sel];
      const p: OptionsPopup = new OptionsPopup([{ text: str(586) }, { text: str(1110) }, { text: str(377) }, { text: str(578) }], (path) => {
        phone.pop(p);
        if (path[0] === 0) createMessage([n]);
        else if (path[0] === 1) addToContacts(n);
        else if (path[0] === 2) entry.call?.(n);
      });
      phone.push(p);
      return;
    }
    super.key(k, how);
  }
}

/** the sender, then the runs of three or more digits in the text (NOT ESTABLISHED: the
 *  firmware's own rule; msg-cut shows "5551234" from "Second 5551234 call me") */
export function cutNumbers(m: Message): string[] {
  const out = [m.number.split(';')[0]];
  for (const x of m.text.match(/\+?\d{3,}/g) ?? []) if (!out.includes(x)) out.push(x);
  return out;
}
