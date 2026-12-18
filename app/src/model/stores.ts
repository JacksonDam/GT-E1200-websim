import { wall } from '../system/clock';
import { Emitter } from './events';
import { changed, keep } from './persist';
import { sim, SIM_ADN, SIM_NAME_MAX, SIM_NUMBER_MAX, SIM_SMS } from './sim';

/**
 * The stores every app reads and writes: contacts, messages and the call log. One API over both
 * memories, the SIM (model/sim.ts: its records ARE the SIM's) and the phone (the flash, kept in
 * `e1200.nor`). Formats and capacities are the firmware's, from its own screens:
 *
 * - Memory status (Settings > Memory): phone Contacts 0/200, Messages 1/100; SIM Contacts 1/250,
 *   FDN 0/0 (the test card's FDN is PIN2-only), Messages 1/30.
 * - A SIM contact is a name (14 characters: the "14" counter of its editor) and one number. A
 *   phone contact has a name (20 characters: "20 Create contact"), numbers typed Mobile,
 *   Telephone, Fax or Etc., and a caller ringtone (Add details). e1200-hle cannot save phone
 *   contacts ("Service is not available"), so the phone format is the editor's
 *   fields, not a saved record seen on the genuine phone.
 * - Received messages go to the SIM (Inbox, SIM icon); a sent message's copy ("Keep a copy") and
 *   drafts go to the phone (Memory status: phone Messages 1/100 after one send). A message holds
 *   up to 6 pages: 918 GSM 7-bit characters (6 x 153, the editor's counter), 402 in UCS2.
 * - The call log keeps every call with its type, number, time and duration; the lists group them
 *   by number ("5550003 (2)") and the detail lists the occurrences. Its capacity is not
 *   established (CALLLOG_MAX is a guess, marked so).
 *
 * Every change emits an event ('contacts', 'messages', 'calllog') and is saved.
 */
export const PHONE_CONTACTS = 200, PHONE_MESSAGES = 100;
export const PHONE_NAME_MAX = 20;
export const MESSAGE_PAGES = 6, MESSAGE_MAX_GSM = 918, MESSAGE_MAX_UCS2 = 402;
/** NOT ESTABLISHED: how many calls the log keeps per type (no run has filled it). */
export const CALLLOG_MAX = 20;

export type Storage = 'sim' | 'phone';
export type NumberType = 'mobile' | 'telephone' | 'fax' | 'etc';

export interface Contact {
  /** 'sim:N' (ADN record N, 0-based) or 'phone:N' */
  id: string;
  storage: Storage;
  name: string;
  /** a SIM contact has exactly one, typed 'mobile' */
  numbers: Array<{ type: NumberType; number: string }>;
  /** phone contacts: a melody file name (Profiles' "Default melodies"), or '' for the default */
  ringtone?: string;
}

export type Box = 'inbox' | 'sentbox' | 'outbox' | 'drafts';

export interface Message {
  /** 'sim:N' (EF SMS record N, 0-based) or 'phone:N' */
  id: string;
  storage: Storage;
  box: Box;
  /** inbox: unread or read; sentbox: sent; outbox: unsent (a failed send); drafts: draft */
  status: 'unread' | 'read' | 'sent' | 'unsent' | 'draft';
  /** the sender (inbox) or the recipients (others, ';'-separated as the editor's To field) */
  number: string;
  text: string;
  /** phone local time, ms since 1970: the network's time stamp for a received message */
  time: number;
  protected?: boolean;
  /** a status report (a delivery report: wave 3C): its TP-ST, 0 delivered */
  report?: number;
  /** a received message's user data header's elements in hex (3C: an SOS message's marker) */
  udh?: string;
}

export interface Call {
  id: number;
  type: 'missed' | 'received' | 'dialled';
  number: string;
  /** phone local time at the start of the call (the ring, or the dial), ms since 1970 */
  time: number;
  /** seconds connected (0 for a missed or unanswered call) */
  duration: number;
  /** (wave 3B) a missed call the Auto reject list refused (its own icon in the call log) */
  rejected?: boolean;
}

type StoreEvents = { contacts: []; messages: []; calllog: [] };

interface PhoneRec<T> {
  [slot: number]: T;
}

class Stores extends Emitter<StoreEvents> {
  private phoneContacts: PhoneRec<Omit<Contact, 'id' | 'storage'>> = {};
  private phoneMessages: PhoneRec<Omit<Message, 'id' | 'storage'>> = {};
  private calls: Call[] = [];
  private nextCall = 1;

  constructor() {
    super();
    keep('nor', 'contacts', (v) => (this.phoneContacts = v as typeof this.phoneContacts), () => this.phoneContacts);
    keep('nor', 'messages', (v) => (this.phoneMessages = v as typeof this.phoneMessages), () => this.phoneMessages);
    keep('nor', 'calllog', (v) => {
      this.calls = v as Call[];
      this.nextCall = this.calls.reduce((m, c) => Math.max(m, c.id + 1), 1);
    }, () => this.calls);
    sim.on('adn', () => this.emit('contacts'));
    sim.on('sms', () => this.emit('messages'));
  }

  // ---------------------------------------------------------------- contacts

  contacts(where: Storage | 'both' = 'both'): Contact[] {
    const out: Contact[] = [];
    if (where !== 'phone' && sim.present)
      sim.adn.forEach((e, i) => {
        if (e) out.push({ id: 'sim:' + i, storage: 'sim', name: e.name, numbers: [{ type: 'mobile', number: e.number }] });
      });
    if (where !== 'sim')
      for (const [k, c] of Object.entries(this.phoneContacts)) out.push({ id: 'phone:' + k, storage: 'phone', ...c });
    return out;
  }

  capacity(kind: 'contacts' | 'messages', where: Storage): { used: number; total: number } {
    if (kind === 'contacts')
      return where === 'sim'
        ? { used: sim.present ? sim.usedAdn() : 0, total: sim.present ? SIM_ADN : 0 }
        : { used: Object.keys(this.phoneContacts).length, total: PHONE_CONTACTS };
    return where === 'sim'
      ? { used: sim.present ? sim.usedSms() : 0, total: sim.present ? SIM_SMS : 0 }
      : { used: Object.keys(this.phoneMessages).length, total: PHONE_MESSAGES };
  }

  /** Save a new contact; returns its id, or null when that memory is full. */
  addContact(where: Storage, c: Omit<Contact, 'id' | 'storage'>): string | null {
    if (where === 'sim') {
      const i = sim.freeAdn();
      if (i < 0 || !sim.present) return null;
      sim.writeAdn(i, { name: c.name.slice(0, SIM_NAME_MAX), number: (c.numbers[0]?.number ?? '').slice(0, SIM_NUMBER_MAX) });
      return 'sim:' + i;
    }
    const slot = this.freeSlot(this.phoneContacts, PHONE_CONTACTS);
    if (slot < 0) return null;
    this.phoneContacts[slot] = { ...c, name: c.name.slice(0, PHONE_NAME_MAX) };
    this.touch('contacts');
    return 'phone:' + slot;
  }

  updateContact(id: string, c: Omit<Contact, 'id' | 'storage'>) {
    const [where, n] = this.split(id);
    if (where === 'sim') sim.writeAdn(n, { name: c.name, number: c.numbers[0]?.number ?? '' });
    else if (this.phoneContacts[n]) {
      this.phoneContacts[n] = { ...c, name: c.name.slice(0, PHONE_NAME_MAX) };
      this.touch('contacts');
    }
  }

  deleteContact(id: string) {
    const [where, n] = this.split(id);
    if (where === 'sim') sim.writeAdn(n, null);
    else if (this.phoneContacts[n]) {
      delete this.phoneContacts[n];
      this.touch('contacts');
    }
  }

  /** The contact whose number matches (the call screens and lists show its name). */
  lookup(number: string): Contact | null {
    if (!number) return null;
    return this.contacts().find((c) => c.numbers.some((n) => n.number === number)) ?? null;
  }

  // ---------------------------------------------------------------- messages

  messages(box?: Box): Message[] {
    const out: Message[] = [];
    if (sim.present)
      sim.sms.forEach((m, i) => {
        if (!m || m.cont !== undefined) return;
        const b: Box = m.status === 'sent' ? 'sentbox' : m.status === 'unsent' ? 'outbox' : 'inbox';
        out.push({ id: 'sim:' + i, storage: 'sim', box: b, status: m.status, number: m.number, text: m.text, time: m.time,
          ...(m.report !== undefined ? { report: m.report } : {}), ...(m.udh ? { udh: m.udh } : {}) });
      });
    for (const [k, m] of Object.entries(this.phoneMessages)) out.push({ id: 'phone:' + k, storage: 'phone', ...m });
    return box ? out.filter((m) => m.box === box) : out;
  }

  unread(): number {
    return this.messages('inbox').filter((m) => m.status === 'unread').length;
  }

  /** A message received from the network: to the SIM while it has room, else the phone.
   *  Returns its id, or null when both are full ("SMS memory full"). */
  /** A status report from the network: kept in the phone (refs/hle/msg-report-row/01-inbox: its
   *  row has no SIM icon; "[phone] : 1 / 100" once deleted, the sent copy) */
  receiveReport(number: string, st: number, time: number): string | null {
    return this.addMessage('phone', { box: 'inbox', status: 'unread', number, text: '', time, report: st });
  }

  receive(number: string, text: string, time = wall().getTime(), parts = 1, udh?: string): string | null {
    const i = sim.present ? sim.freeSms() : -1;
    const h = udh ? { udh } : {};
    if (i >= 0 && sim.sms.filter((m) => !m).length >= parts) {
      sim.writeSms(i, { status: 'unread', number, text, time, ...h });
      // a long message's other parts take a record each (wave 3C: refs/hle/msg-long-receive/
      // 16-deleting: "[SIM] : 0 / 30" after deleting a message of two parts; where the parts
      // go when the SIM has room for some only is NOT ESTABLISHED)
      for (let p = 1; p < parts; p++) sim.writeSms(sim.freeSms(), { status: 'unread', number, text: '', time, cont: i });
      return 'sim:' + i;
    }
    return this.addMessage('phone', { box: 'inbox', status: 'unread', number, text, time, ...h });
  }

  addMessage(where: Storage, m: Omit<Message, 'id' | 'storage'>): string | null {
    if (where === 'sim') {
      const i = sim.present ? sim.freeSms() : -1;
      if (i < 0) return null;
      const status = m.status === 'draft' ? 'unsent' : (m.status as 'unread' | 'read' | 'sent' | 'unsent');
      sim.writeSms(i, { status, number: m.number, text: m.text, time: m.time });
      return 'sim:' + i;
    }
    const slot = this.freeSlot(this.phoneMessages, PHONE_MESSAGES);
    if (slot < 0) return null;
    this.phoneMessages[slot] = m;
    this.touch('messages');
    return 'phone:' + slot;
  }

  updateMessage(id: string, patch: Partial<Omit<Message, 'id' | 'storage'>>) {
    const [where, n] = this.split(id);
    if (where === 'sim') {
      const m = sim.sms[n];
      if (!m) return;
      const status = patch.status && patch.status !== 'draft' ? patch.status : m.status;
      sim.writeSms(n, { ...m, ...('text' in patch ? { text: patch.text! } : {}), ...('number' in patch ? { number: patch.number! } : {}), status });
    } else if (this.phoneMessages[n]) {
      this.phoneMessages[n] = { ...this.phoneMessages[n], ...patch };
      this.touch('messages');
    }
  }

  deleteMessage(id: string) {
    const [where, n] = this.split(id);
    if (where === 'sim') {
      sim.sms.forEach((m, i) => {
        if (m?.cont === n) sim.writeSms(i, null);
      });
      sim.writeSms(n, null);
    }
    else if (this.phoneMessages[n]) {
      delete this.phoneMessages[n];
      this.touch('messages');
    }
  }

  /** the SIM records a message takes (a long message's parts: wave 3C) */
  records(id: string): number {
    const [where, n] = this.split(id);
    return where === 'sim' ? 1 + sim.sms.filter((m) => m?.cont === n).length : 1;
  }

  /** Move a message between the memories (Inbox "Move to phone", Sentbox "Move to SIM"). */
  moveMessage(id: string, to: Storage): string | null {
    const m = this.messages().find((x) => x.id === id);
    if (!m || m.storage === to) return id;
    const { id: _id, storage: _s, ...rest } = m;
    const nid = this.addMessage(to, rest);
    if (nid) this.deleteMessage(id);
    return nid;
  }

  // ---------------------------------------------------------------- call log

  callLog(type?: Call['type']): Call[] {
    const l = [...this.calls].sort((a, b) => b.time - a.time || b.id - a.id);
    return type ? l.filter((c) => c.type === type) : l;
  }

  logCall(type: Call['type'], number: string, time: number, duration = 0, rejected = false): Call {
    const c: Call = { id: this.nextCall++, type, number, time, duration, ...(rejected ? { rejected } : {}) };
    this.calls.push(c);
    const same = this.calls.filter((x) => x.type === type);
    if (same.length > CALLLOG_MAX) this.calls.splice(this.calls.indexOf(same[0]), 1);
    this.touch('calllog');
    return c;
  }

  /** a call's duration, when it ends */
  endCall(id: number, duration: number) {
    const c = this.calls.find((x) => x.id === id);
    if (c) {
      c.duration = duration;
      this.touch('calllog');
    }
  }

  deleteCalls(ids: number[]) {
    this.calls = this.calls.filter((c) => !ids.includes(c.id));
    this.touch('calllog');
  }

  // ----------------------------------------------------------------

  private split(id: string): [Storage, number] {
    const [w, n] = id.split(':');
    return [w as Storage, +n];
  }

  private freeSlot(rec: object, max: number): number {
    for (let i = 0; i < max; i++) if (!(i in rec)) return i;
    return -1;
  }

  private touch(e: keyof StoreEvents) {
    changed();
    this.emit(e);
  }
}

export const stores = new Stores();
