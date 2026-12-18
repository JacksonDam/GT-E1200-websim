/**
 * Entry points one app opens in another: the idle screen's keys, the dialler's options and the
 * notification cards (wave 2A) open other apps' first screens through these, so no app imports
 * another's screens. Each app assigns its own entries from its module when it lands
 * (`entry.contactList = () => ...`); an entry left undefined does nothing (the key is taken, the
 * screen stays).
 *
 * Who fills what:
 *
 * | Entry | Opened by | Owner |
 * |---|---|---|
 * | `call(number)` | the dialler's Dial key, OK, Options > Call | 2B calls (the outgoing call screen) |
 * | `recentCalls(tab)` | idle Call (tab 0, Recent contacts); the missed call card's View (tab 1) | 2C call log |
 * | `contactList()` | idle right soft key | 2E contacts |
 * | `createContact(number)` | dialler Options > Create contact | 2E (the "Type" list) |
 * | `updateContact(number)` | dialler Options > Update existing, with contacts | 2E |
 * | `speedDial(digit)` | 2-9 held on the idle screen, with the slot filled (else "Entry is empty") | 2E favourites / 2B |
 * | `voiceServer()` | 1 held, after "Voice server not entered" | 2D (Messages > Settings > Voice mail) |
 * | `voiceCall()` (true if it called) | 1 held, with a voice server set: it is called at once | 3C (messages/voiceserver.ts) |
 * | `messages()`, `createMessage(to?)` | idle right, idle left; dialler Options > Send message | 2D (defaults: 1E's screens) |
 * | `readMessage(id?)` | the new message card's View | 2D |
 * | `pickContact(done)` | Messages: Add recipients > Contact list (with contacts) | 2E |
 * | `calendar()` | idle down | 2F |
 * | `profiles()` | idle up | 2J (default: Settings > Profiles) |
 * | `torch()` | up held on the idle screen | 2H (Applications > Torch light) |
 * | `fakeCall()` | down held, when Fake call's hot key is on | 2B |
 * | `messageSettings()` | Settings > Applications > Messages (the same list as Messages > Settings) | 2D |
 * | `contactSettings()` | Settings > Applications > Contacts ("Contacts settings", Contacts > Management) | 2E |
 * | `contactDetails(number)` | the call log's View contact details (a saved number) | 3B (apps/crossapp) |
 * | `addToRejectList(number, over?)` | the call log's Add to reject list | 3B (apps/crossapp/reject.ts) |
 */
export interface Entries {
  /** `how`: a call made from another app's options (apps/calls DIAL_FROM: when its screens come) */
  call?: (number: string, how?: { k: number; from: 'contacts' | 'favourites' | 'calllog' | 'speedDial' }) => void;
  recentCalls?: (tab: number) => void;
  contactList?: () => void;
  createContact?: (number: string) => void;
  updateContact?: (number: string) => void;
  speedDial?: (digit: number) => boolean;
  voiceServer?: () => void;
  voiceCall?: () => boolean;
  messages?: () => void;
  createMessage?: (to?: string) => void;
  readMessage?: (id?: string) => void;
  /** (2D) the contact list as a picker: `done` gets the chosen number (Messages' Add
   *  recipients > Contact list); for 2E to fill */
  pickContact?: (done: (number: string, name?: string) => void) => void;
  /** (3B) the Contact list in its usual form, OK handing a contact's number back (a number box's
   *  Search: a call's New call and Send DTMF) */
  searchContact?: (done: (number: string, name?: string) => void) => void;
  calendar?: () => void;
  profiles?: (fromIdle: boolean) => void;
  torch?: () => void;
  fakeCall?: () => boolean;
  messageSettings?: () => void;
  contactSettings?: () => void;
  /** (3B) the Contacts menu; in a call its rows that change the phonebook are greyed */
  contacts?: (inCall: boolean) => void;
  /** (3B) Messages' Create message (-1) or a box (0 Inbox, 1 Sentbox, 2 Outbox, 3 Drafts): the
   *  in-call Options > Message submenu */
  messageBox?: (box: number) => void;
  /** (3B) a saved number's contact view (the call log's View contact details) */
  contactDetails?: (number: string) => void;
  /** (3B) Add to reject list: "Save?" over `over` (the options popup), then the Auto reject list
   *  holds the number */
  addToRejectList?: (number: string, over?: Screen) => void;
}

/**
 * The privacy lock (wave 2K, Settings > Security > Privacy lock): with an app protected, its
 * entries ask for the phone password first (refs/hle/settings-security-privacy, -privacy-all: the
 * idle screen's Call, left, right and right soft key, the message card's View). `guard.check` is
 * set by apps/settings/security.ts; the entries below are wrapped here, so the apps assign theirs
 * as before.
 */
import type { Screen } from '../mmi/phone';

export const guard = { check: (_app: string, open: () => void) => open() };
const GUARDED: Partial<Record<keyof Entries, string>> = {
  recentCalls: 'calllog', contactList: 'contacts', createContact: 'contacts', updateContact: 'contacts',
  contacts: 'contacts', messageBox: 'messages',
  messages: 'messages', createMessage: 'messages', readMessage: 'messages',
};

/** the entries without the privacy lock's question (for a caller that asks it itself) */
export const raw: Entries = {};
export const entry: Entries = new Proxy(raw, {
  get(o, k) {
    const f = o[k as keyof Entries] as ((...a: unknown[]) => void) | undefined;
    const app = GUARDED[k as keyof Entries];
    if (!f || !app) return f;
    return (...a: unknown[]) => guard.check(app, () => f(...a));
  },
});
