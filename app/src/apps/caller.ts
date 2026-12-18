import { stores, type Contact } from '../model/stores';

/**
 * Who a number belongs to, as every screen that shows a call's or a message's other party draws
 * it (wave 3B; refs/hle/cross-*): a saved contact's name instead of the number, after a 15 x 15
 * icon saying where it is kept: the SIM's (cla/25bdc2) for a SIM contact, or for a phone contact
 * the type of the number that matched (Mobile 25b564, Telephone 25b5ea, Fax 25b734, Etc.
 * 25b7da; a phone contact called on its Telephone number shows the house: cross-ringtone).
 * The ring and dialling screens put it at (2, 78) with the name at x 22 (the number alone at
 * x 7); the call log's rows put it where "?" stands for a number not saved.
 */
export const CALLER_ICON = {
  sim: 'cla/25bdc2',
  mobile: 'cla/25b564',
  telephone: 'cla/25b5ea',
  fax: 'cla/25b734',
  etc: 'cla/25b7da',
};

export interface Caller {
  /** the saved contact (none for the voice server) */
  contact?: Contact;
  name: string;
  icon: string;
}

/** other names a number has: the voice server's (apps/messages/voiceserver.ts registers it) */
export const otherCallers: Array<(number: string) => Caller | null> = [];

/** the saved contact with this number, its name and its icon; null when no contact has it. The
 *  voice server's number shows its name with the voicemail icon cla/25bf9a (wave 3B: refs/hle/
 *  cross-voicemail; asked first: NOT ESTABLISHED when a contact has the same number) */
export function callerOf(number: string): Caller | null {
  if (!number) return null;
  for (const f of otherCallers) {
    const c = f(number);
    if (c) return c;
  }
  const c = stores.lookup(number);
  if (!c) return null;
  const n = c.numbers.find((x) => x.number === number);
  const icon = c.storage === 'sim' ? CALLER_ICON.sim : CALLER_ICON[n?.type ?? 'mobile'] ?? CALLER_ICON.mobile;
  return { contact: c, name: c.name, icon };
}

/** the name a number is shown by: the contact's, else the number itself */
export function shownAs(number: string): string {
  return callerOf(number)?.name ?? number;
}
