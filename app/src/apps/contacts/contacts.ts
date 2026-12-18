import { str } from '../../gfx/res';
import { phone } from '../../mmi/phone';
import { after } from '../../system/clock';
import { ListScreen } from '../../mmi/screens/list';
import { OptionsPopup, type Option } from '../../mmi/screens/options';
import { SymbolPicker } from '../../mmi/screens/symbols';
import { writingList } from '../../mmi/screens/writing';
import { ownNumbers } from './own';
import { favourites, callNumber, messageNumber, speedDial } from './favourites';
import type { Contact, NumberType } from '../../model/stores';
import { entry } from '../entry';
import { ContactList, TYPE_ICONS } from './list';
import { ContactView, typeName } from './view';
import { numberOf, orderByType } from './book';
import { createContact, contactForm, copyToPhone, createWithNumber } from './create';
import { management, deleteAll } from './manage';
import './details';
import { ICON, Popup } from '../../mmi/screens/popup';
import { stores } from '../../model/stores';
import { sound } from '../../sound';
import type { Screen } from '../../mmi/phone';

/**
 * Contacts (main menu 2): the menu, the Contact list and what opens from
 * it. Entry points for other apps are at the end of this file.
 */
let menu: ListScreen | null = null;

/** the Contacts menu: Contact list, Create contact, Favourites, Own numbers, Management */
export function contacts(): ListScreen {
  menu ??= new ListScreen(str(358), [660, 545, 301, 720, 708].map(str), (i) => {
    if (i === 0) phone.push(contactList());
    else if (i === 1) createContact();
    else if (i === 2) phone.push(favourites());
    else if (i === 3) phone.push(ownNumbers());
    else if (i === 4) phone.push(management());
  });
  return menu;
}

/** the Contacts menu opened from a call's Options (wave 3B, refs/hle/cross-incall contacts):
 *  Create contact, Own numbers and Management greyed; End returns to the call */
export function contactsInCall(): ListScreen {
  const l = new ListScreen(str(358), [660, 545, 301, 720, 708].map((i, k) => ({ text: str(i), greyed: k === 1 || k > 2 })), (i) => {
    if (i === 0) phone.push(contactList());
    else if (i === 2) phone.push(favourites());
  });
  return l;
}
entry.contacts = (inCall) => phone.push(inCall ? contactsInCall() : contacts());

/** the Contact list with its own Options (View, Call, Send message, ...) */
export function contactList(): ContactList {
  return new ContactList({
    options: (l) => listOptions(l),
    ok: (l) => view(l),
    create: () => createContact(),
  });
}

/** the list's Options (contacts-list-opts): View, Call, Send message, Create contact, Delete,
 *  Delete all, Edit, Add symbol, Writing options, and Copy to phone on a SIM contact */
function listOptions(l: ContactList) {
  const c = l.current;
  if (!c) return;
  const rows: Array<[Option, () => void]> = [
    [{ text: str(111) }, () => view(l)],
    // Call is 377 (Polish "Połączenie": refs/hle-pl/contacts-list-opts/01-opts)
    [{ text: str(377) }, () => call(c, p.keyAt)],
    [{ text: str(586) }, () => message(c)],
    [{ text: str(545) }, () => createContact()],
    [{ text: str(99) }, () => remove(c, l, p, DELETE_LIST)],
    [{ text: str(1) }, () => phone.push(deleteAll(() => l.reload()))],
    [{ text: str(103) }, () => edit(c, l)],
    [{ text: str(576) }, () => phone.push(new SymbolPicker(l))],
    [{ text: str(317) }, () => phone.push(writingList(l))],
  ];
  if (c.storage === 'sim') rows.push([{ text: str(736) }, () => copyToPhone(c, (id) => {
    l.reload(id ?? undefined);
    l.back = [30.0, 511.1];
  })]);
  l.back = [30.0, 504.0];
  const p: OptionsPopup = new OptionsPopup(rows.map((r) => r[0]), (path) => {
    // Delete keeps the popup up: "Deleted" comes over it (contacts-delete deleted)
    if (path[0] !== 4) phone.pop(p);
    rows[path[0]][1]();
  });
  // over the list it frames 15.1 ms after the key (contacts-list-opts open)
  p.lag = { enter: 15.1, update: 7.6 };
  phone.push(p);
}

/** the highlighted contact's view; the list follows the contact it was left on. The view takes
 *  130 ms to draw, and the list's cursor goes on blinking meanwhile (contacts-view open: a blink
 *  at +50, the view at +130): it is pushed when drawn. */
function view(l: ContactList) {
  if (!l.current) return;
  const v = newView(l);
  const lag = v.lag.enter;
  v.lag = { ...v.lag, enter: 0 };
  after(lag, () => {
    if (phone.top === l) phone.push(v);
  });
}

function newView(l: ContactList): ContactView {
  const v = new ContactView(l.list, l.sel, {
    options: (v) => viewOptions(v),
    left: (c) => {
      l.reload(c.id);
      l.back = [30.8, 507.8];
    },
  });
  v.from = l;
  return v;
}

/** Edit (the list's Options 7, the view's 1): the contact's form; after Save its view (over the
 *  list), after Exit or Cancel back where it was (contacts-edit) */
function edit(c: Contact, l: ContactList, v?: ContactView) {
  const f = contactForm(c.storage, '', () => {
    l.reload(c.id);
    if (v) phone.pop(v);
    const nv = newView(l);
    nv.lag = { ...nv.lag, enter: 0 };
    phone.push(nv);
  }, c);
  phone.push(f);
}

/** "Deleted" 230.2 ms after the list's Options 5 and the list 740.0 ms after it (contacts-delete
 *  delete); after the view's Delete contact 52.5 and 733.0 (delete-contact); the list's cursor
 *  blinks 505.3 ms after its frame. Measured from the key: the options call 7.6 ms after a digit. */
const DELETE_LIST = [230.2 - 7.6, 740.0], DELETE_VIEW = [52.5 - 7.6, 733.0];

/** Delete, at once, no question: the record goes, "Deleted" over the options, then the list */
function remove(c: Contact, l: ContactList, over: Screen, [wait, back]: number[]) {
  after(wait, () => {
    stores.deleteContact(c.id);
    l.back = [30.0, 505.3];
    const p = new Popup(ICON.info, [str(116)], back - 30.0, () => {
      while (phone.stack.includes(l) && phone.top !== l) phone.pop();
    });
    p.lag = { enter: 0, update: 0 };
    void over;
    phone.push(p);
    sound.play('info', { lag: 12.4 });
  });
}

/** the view's Options (contacts-view): Edit, Call, Send message, Delete contact */
function viewOptions(v: ContactView) {
  const c = v.contact;
  const rows: Array<[Option, () => void]> = [
    [{ text: str(103) }, () => edit(c, v.from, v)],
    // Call is 377 here (Polish "Połączenie"; 351 "Połącz": refs/hle-pl/contacts-view/10-opts)
    [{ text: str(377) }, () => call(c, p.keyAt)],
    [{ text: str(586) }, () => message(c)],
    [{ text: str(747) }, () => remove(c, v.from, p, DELETE_VIEW)],
  ];
  const p: OptionsPopup = new OptionsPopup(rows.map((r) => r[0]), (path) => {
    if (path[0] !== 3) phone.pop(p);
    rows[path[0]][1]();
  });
  // over the view it frames 13.3 ms after the key (contacts-view opts)
  p.lag = { enter: 13.3, update: 7.6 };
  phone.push(p);
}

// ---------------------------------------------------------------- hooks into other apps

/** Call a contact: 2B's `entry.call` (the dialling screen), else the network's dial. */
export function call(c: Contact, k?: number) {
  const n = numberOf(c);
  if (n) callNumber(n, k === undefined ? undefined : { k, from: 'contacts' });
}

/** Send message: the message editor (2D's `createMessage`, else 1E's) with the number in To. */
export function message(c: Contact) {
  messageNumber(numberOf(c));
}

// the entry points wave 2A's idle keys and dialler open (apps/entry.ts)
entry.contactList = () => phone.push(contactList());
/** the contact goes back to the screen that asked after the picker's own work: Messages' editor
 *  frames 140.2 ms after OK (refs/hle/cross-pick chosen: 125.5 + its 14.7), a call's New call box
 *  131.3 (cross-incall chosen: 120.7 + its 10.6) */
entry.pickContact = (done) => phone.push(picker((c) => after(125.5, () => done(numberOf(c), c.name))));
entry.searchContact = (done) => phone.push(new ContactList({ ok: (_l, c) => after(120.7, () => done(numberOf(c), c.name)) }));

/**
 * The Contact list as a picker (wave 3B; Messages' Add recipients > Contact list: refs/hle/
 * cross-pick): one line a contact (four shown), OK or Options > Add hands the contact back (its
 * first number: NOT ESTABLISHED for a phone contact with several); Options: Add, Add multiple,
 * Add symbol, Writing options, Exit. NOT BUILT: Add multiple (a ticked list, not captured).
 */
export function picker(chosen: (c: Contact) => void): ContactList {
  const l: ContactList = new ContactList({
    ok: (_l, c) => chosen(c),
    options: () => {
      const o: OptionsPopup = new OptionsPopup([98, 741, 576, 317, 283].map((i) => ({ text: str(i) })), ([i]) => {
        if (i === 1) return;
        phone.pop(o);
        if (i === 0 && l.current) chosen(l.current);
        else if (i === 2) phone.push(new SymbolPicker(l));
        else if (i === 3) phone.push(writingList(l));
        else if (i === 4) phone.pop(l);
      });
      o.lag = { enter: 15.1, update: 7.6 };
      phone.push(o);
    },
  });
  l.plain = true;
  return l;
}
entry.speedDial = (digit) => speedDial(digit);
entry.createContact = (number) => createWithNumber(number);
entry.updateContact = (number) => updateWith(number);

/** Update existing (the dialler's, the call log's, a call's): with no contacts in the phone's
 *  memory "Entry is empty" over the options as 2A draws it with none at all (a probe: seven SIM
 *  contacts and none in the phone gave it); else the phone's contacts to pick from (52.3 ms after
 *  the key), "Select type" (133.1 ms after OK: the contact's default number "Telephone
 *  (5550099)" first, then Mobile, Telephone, Fax, Etc.), then the contact's form titled Edit with
 *  the number under the type chosen, focused (14.7 ms after OK); Save there returns to the screen
 *  the options were on (wave 3B: refs/hle/cross-log-create update*). NOT ESTABLISHED: what the
 *  first row (the default number) does (taken as putting the number in its place). */
function updateWith(number: string) {
  if (!stores.contacts('phone').length) {
    const o = phone.top;
    const p = new Popup(ICON.alert, [str(764)], 2018 + 10, () => {
      if (o && phone.top === o) phone.pop(o);
    });
    p.lag = { enter: 24.4, update: 24.4 };
    phone.push(p);
    sound.play('error', { lag: 24.4 });
    return;
  }
  const l: ContactList = new ContactList({
    ok: (_l, c) => after(133.1 - 10.0, () => phone.push(selectType(c, number, l))),
  }, 'phone');
  const lag = l.lag;
  Object.defineProperty(l, 'lag', { get: () => ({ ...lag, enter: 52.3 }) });
  phone.push(l);
}

function selectType(c: Contact, number: string, picker: ContactList): ListScreen {
  const types: NumberType[] = ['mobile', 'telephone', 'fax', 'etc'];
  const d = c.numbers[0];
  const rows = [{ text: `${typeName(d.type)} (${d.number})`, icon: TYPE_ICONS[d.type] }, ...types.map((t) => ({ text: typeName(t), icon: TYPE_ICONS[t] }))];
  const s: ListScreen = new ListScreen(str(738), rows, (i) => {
    const numbers = i === 0 ? [{ type: d.type, number }, ...c.numbers.slice(1)] : [...c.numbers, { type: types[i - 1], number }];
    const f = contactForm('phone', '', () => {
      while (phone.stack.includes(picker) && phone.top !== picker) phone.pop();
      phone.pop(picker);
    }, { ...c, numbers });
    f.lag = { ...f.lag, enter: 14.7 };
    f.focusOn(1 + orderByType(numbers).findIndex((n) => n.number === number));
    phone.push(f);
  }, { mark: 'none', lag: { enter: 10.0, update: 7.6 } });
  return s;
}
