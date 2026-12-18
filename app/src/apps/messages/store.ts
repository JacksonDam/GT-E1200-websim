import { changed, keep } from '../../model/persist';

/**
 * What the Messages app keeps in the phone's flash besides the messages themselves (those are
 * model/stores.ts's): the sending options, the text templates, the block list, the broadcast
 * and SOS settings and the voice server's number, at the firmware's defaults as a fresh phone
 * shows them (refs/hle/msg-settings*). Kept in `e1200.nor` with every change, as
 * apps/settings/store.ts keeps the phone's settings.
 */
/** a broadcast channel of My channels: its code (3 digits), title, ticked */
export interface Channel {
  code: string;
  title: string;
  on: boolean;
}

const defaults = {
  /** Sending options: Character support GSM alphabet (0; Unicode 1, Automatic 2), Validity
   *  period 24 hours (index 3 of 1 hour, 6 hours, 12 hours, 24 hours, 1 week, Maximum), Message
   *  type Text (0; Fax 1, Voice 2, ERMES 3), Reply path and Delivery report off, Keep a copy on
   *  (validity: index 2 of 1 hour, 6 hours, 24 hours, 1 week, Maximum) */
  charSupport: 0,
  validity: 2,
  msgType: 0,
  replyPath: false,
  deliveryReport: false,
  keepCopy: true,
  /** Text templates: ten slots, all empty on a fresh phone (msg-templates/01-list) */
  templates: new Array<string>(10).fill(''),
  /** Block number: ten slots (msg-settings) */
  blocked: new Array<string>(10).fill(''),
  /** Broadcast messages: Activation off, Receiving channels All channels (0; My channels 1) */
  cbActive: false,
  cbChannels: 0,
  /** My channels (wave 3C: msg-bcast-channels): none on a fresh phone */
  cbList: [] as Channel[],
  /** Language: the 17 languages' ticks, all on a fresh phone (msg-bcast-language/02-list) */
  cbLangs: new Array<boolean>(17).fill(true),
  /** SOS messages: Sending SOS off, no recipients, Repeats 1; Receiving options SOS (0) */
  sosOn: false,
  sosRecipients: [] as string[],
  /** the recipients already sent "You are registered as an SOS message recipient." (wave 3C) */
  sosNotified: [] as string[],
  sosRepeats: 1,
  /** the SOS message's text: the firmware's own, "I am in an emergency. Please help me" (650) */
  sosText: null as string | null,
  sosReceive: 0,
  /** Voicemail number: the voice server's number (none on a fresh phone) */
  voiceServer: '',
  /** its name (wave 3C's editor: Change name; '' shows "No name") */
  voiceServerName: '',
  /** Recent recipients (wave 3C: Block number's Add > Recent recipients): the numbers messages were
   *  sent to, the latest first */
  recent: [] as string[],
  /** the messages the user protected (Protection on), by store id */
  protectedIds: [] as string[],
};

export type MsgSettings = typeof defaults;

export const msgSettings: MsgSettings = new Proxy(defaults, {
  set(o, k, v) {
    (o as Record<string | symbol, unknown>)[k] = v;
    changed();
    return true;
  },
});
keep('nor', 'messages-app', (v) => Object.assign(defaults, v as object), () => defaults);

/** a change inside one of the arrays (the Proxy sees only assignments to its own keys) */
export function touched() {
  changed();
}

export function isProtected(id: string): boolean {
  return msgSettings.protectedIds.includes(id);
}

export function setProtected(id: string, on: boolean) {
  const l = msgSettings.protectedIds.filter((x) => x !== id);
  if (on) l.push(id);
  msgSettings.protectedIds = l;
}

/** what one screen of the app opens in another without importing it (settings.ts fills it) */
export const hooksLocal: { blockList: ((number: string) => void) | null } = { blockList: null };
