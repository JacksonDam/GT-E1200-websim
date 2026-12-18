import type { Gfx } from '../../gfx/fb';
import { str, sstr } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { after, time } from '../../system/clock';
import type { Key } from '../../mmi/keys';
import { ListScreen, type Row } from '../../mmi/screens/list';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { ICON, Popup } from '../../mmi/screens/popup';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { writingList } from '../../mmi/screens/writing';
import { sound } from '../../sound';
import { stores } from '../../model/stores';
import { book, numberOf, saved } from './book';
import { ContactList } from './list';

/**
 * Favourites (Contacts 3; contacts-fav): 1 Voice server (greyed), 2-9 the speed-dial slots,
 * "Empty" or "Name / number". It opens on 2. Soft keys: Add / Back on an empty slot (OK too),
 * Options / Back on a filled one, Back alone on Voice server. Add and Change pick from the Contact
 * list (its Options: Select, Add symbol, Writing options, Exit).
 */
class FavouritesList extends ListScreen {
  paint(g: Gfx) {
    const i = this.sel;
    this.keys = [i === 0 ? '' : book.favourites[i - 1] ? sstr(5) : sstr(22), sstr(1)];
    super.paint(g);
  }

  key(k: Key, how: 'down' | 'up' | 'long') {
    // OK on a slot is as its left soft key (contacts-fav ok-empty: the picker); on a filled one,
    // the Options (a GUESS: not captured)
    if (how === 'down' && k === 'ok') return this.choose(this.sel);
    super.key(k, how);
  }
}

let list: FavouritesList | null = null;

function rows(): Row[] {
  return [{ text: str(739), greyed: true }, ...book.favourites.map((f) => ({ text: f ? label(f) : str(5) }))];
}

function label(f: { id: string; number: string }): string {
  const c = stores.contacts().find((x) => x.id === f.id);
  return `${c ? c.name : ''} / ${f.number}`;
}

export function favourites(): ListScreen {
  list ??= new FavouritesList(str(301), rows(), (i) => {
    const slot = i - 1;
    if (book.favourites[slot]) slotOptions(slot);
    else pick(slot, false);
  });
  list.rows = rows();
  list.sel = 1;
  list.topRow = 0;
  return list;
}

/** pick a contact for a slot: "Added" 290.0 ms after OK, over the picker, then Favourites 721.4
 *  ms after it (contacts-fav added); Change: no popup, Favourites 465.8 ms after OK (changed) */
function pick(slot: number, change: boolean) {
  const p: ContactList = new ContactList({
    options: () => pickerOptions(p, slot, change),
    ok: (_l, c) => chosen(p, slot, c, change),
  });
  phone.push(p);
}

function chosen(p: ContactList, slot: number, c: { id: string; numbers: Array<{ number: string }> }, change: boolean) {
  const fav = list!;
  after(change ? 465.8 - 10.8 : 290.0, () => {
    book.favourites[slot] = { id: c.id, number: numberOf(c as never) };
    saved();
    fav.rows = rows();
    if (change) return phone.pop(p);
    const a = new Popup(ICON.info, [str(363)], 721.4 - 10.8, () => phone.pop(p));
    a.lag = { enter: 0, update: 0 };
    phone.push(a);
    sound.play('info', { lag: 12.4 });
  });
}

/** the picker's Options: Select, Add symbol, Writing options, Exit */
function pickerOptions(p: ContactList, slot: number, change: boolean) {
  const o: OptionsPopup = new OptionsPopup([{ text: str(294) }, { text: str(576) }, { text: str(317) }, { text: str(283) }], (path) => {
    phone.pop(o);
    const i = path[0];
    if (i === 0 && p.current) chosen(p, slot, p.current, change);
    else if (i === 1) phone.push(new SymbolPicker(p));
    else if (i === 2) phone.push(writingList(p));
    else phone.pop(p);
  });
  o.lag = { enter: 15.1, update: 7.6 };
  phone.push(o);
}

/** a filled slot's Options (13.8 ms after the key): Call, Send message, Change, Remove ("Removed"
 *  483.6 ms after the 4, over the popup, Favourites 719.5 ms after it: contacts-fav remove) */
function slotOptions(slot: number) {
  const f = book.favourites[slot]!;
  // Call is 377 (Polish "Połączenie": refs/hle-pl/contacts-fav/07-opts)
  const items: Option[] = [{ text: str(377) }, { text: str(586) }, { text: str(61) }, { text: str(108) }];
  const o: OptionsPopup = new OptionsPopup(items, (path) => {
    const i = path[0];
    if (i === 3) {
      after(483.6 - 7.6, () => {
        book.favourites[slot] = null;
        saved();
        list!.rows = rows();
        const r = new Popup(ICON.info, [str(132)], 719.5 - 10.8, () => phone.pop(o));
        r.lag = { enter: 0, update: 0 };
        phone.push(r);
        sound.play('info', { lag: 12.4 });
      });
      return;
    }
    phone.pop(o);
    if (i === 0) callNumber(f.number, { k: o.keyAt, from: 'favourites' });
    else if (i === 1) messageNumber(f.number);
    else pick(slot, true);
  });
  o.lag = { enter: 13.8, update: 7.6 };
  phone.push(o);
}

import { entry } from '../entry';
import { network } from '../../model/network';
import { MessageEditor } from '../../mmi/screens/fields';

/** `how`: the key that chose Call, and from where (apps/calls DIAL_FROM times the screens) */
export function callNumber(n: string, how?: Parameters<NonNullable<typeof entry.call>>[1]) {
  if (entry.call) entry.call(n, how);
  else network.dial(n);
}

export function messageNumber(n: string) {
  if (entry.createMessage) return entry.createMessage(n);
  const m = new MessageEditor();
  m.to.numbers.push(n);
  phone.push(m);
}

/** 2-9 held on the idle screen: the slot's number is called; false when the slot is empty (the
 *  idle screen then says "Entry is empty": wave 2A) */
export function speedDial(digit: number): boolean {
  const f = book.favourites[digit - 2];
  if (!f) return false;
  callNumber(f.number, { k: time(), from: 'speedDial' });
  return true;
}
