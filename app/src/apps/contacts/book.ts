import { keep, changed } from '../../model/persist';
import { stores, type Contact, type Storage } from '../../model/stores';
import { sim } from '../../model/sim';

/**
 * The Contacts app's own settings and its view of the stores (model/stores.ts holds the
 * contacts themselves, on the SIM and in the phone):
 *
 * - Management > View contacts on: Phone and SIM (the default), Phone, SIM.
 * - Management > Save new contacts to: Always ask, Phone (the default), SIM (contacts-mgmt).
 * - Management > Multi-phonebook > Set phonebook style: Normal phonebook (the default).
 * - Favourites 2-9: the contact each slot calls (speed dial), by its id.
 *
 * They are kept in the phone's memory (`e1200.nor`), as the firmware keeps them in its flash.
 */
export type ViewOn = 'both' | 'phone' | 'sim';
export type SaveTo = 'ask' | 'phone' | 'sim';

interface Book {
  viewOn: ViewOn;
  saveTo: SaveTo;
  multi: boolean;
  /** slots 2-9 (index 0 = slot 2): a contact's id and the number chosen, or null */
  favourites: Array<{ id: string; number: string } | null>;
  /** Multi-phonebook's phonebooks, by name (wave 3B: apps/contacts/phonebooks.ts) */
  phonebooks: string[];
}

export const book: Book = { viewOn: 'both', saveTo: 'phone', multi: false, favourites: new Array(8).fill(null), phonebooks: [] };

keep('nor', 'contactsapp', (v) => Object.assign(book, v as object), () => book);

export function saved() {
  changed();
}

/** case-folded for sorting and searching */
const fold = (s: string) => s.toLowerCase();

/** compare two names as the list orders them: by their characters, case ignored (contacts-list:
 *  Adam, Bob, Carol, ...); NOT ESTABLISHED for letters outside ASCII and for equal names (the
 *  SIM's record order is kept) */
export function byName(a: Contact, b: Contact): number {
  const x = fold(a.name), y = fold(b.name);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** the contacts the list shows (View contacts on), in its order */
export function entries(): Contact[] {
  const where: Storage | 'both' = book.viewOn === 'both' ? 'both' : book.viewOn;
  return stores.contacts(where).sort(byName);
}

/** the list's search: the first contact whose name is not before the text in the list's order;
 *  none (the text is after every name) gives the first (contacts-search: "Daw" -> Eve, "H" ->
 *  Adam with Grace last; "Y" from Carol -> Adam) */
export function search(list: Contact[], s: string): number {
  if (!s) return -1;
  const q = fold(s);
  const i = list.findIndex((c) => fold(c.name) >= q);
  return i < 0 ? 0 : i;
}

/** the number a contact is shown and called with: its first */
export function numberOf(c: Contact): string {
  return c.numbers[0]?.number ?? '';
}

export function simReady(): boolean {
  return sim.present;
}

/** a phone contact's numbers as its form and its view list them: by type, Mobile, Telephone, Fax,
 *  Etc. (wave 3B, refs/hle/cross-log-create update-form, view: a Mobile added after the Telephone
 *  shows first; the default, the first saved, keeps its star) */
export function orderByType<T extends { type: string }>(numbers: T[]): T[] {
  const rank = (t: string) => ['mobile', 'telephone', 'fax', 'etc'].indexOf(t);
  return numbers.map((n, i) => [n, i] as const).sort((a, b) => rank(a[0].type) - rank(b[0].type) || a[1] - b[1]).map((x) => x[0]);
}
